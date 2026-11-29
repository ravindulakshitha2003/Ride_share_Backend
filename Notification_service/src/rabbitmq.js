
import amqp from 'amqplib';

import { createNotification } from './services/notificationService.js';

const exchange =
  process.env.RABBITMQ_EXCHANGE || 'rideshare.events';

const queue =
  process.env.RABBITMQ_QUEUE || 'notification.events';

// Notification Service listens to notifications and ride requests.
// It does NOT subscribe to booking.lifecycle.accepted.
const routingPatterns = ['ride.*', 'booking.*'];


// =============================================================================
// 1. COMMON VALIDATION
// =============================================================================

function isNonEmptyString(value) {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.trim() !== 'null' &&
    value.trim() !== 'undefined'
  );
}


function isValidEventEnvelope(event) {
  return (
    event !== null &&
    typeof event === 'object' &&
    !Array.isArray(event) &&

    isNonEmptyString(event.eventId) &&
    isNonEmptyString(event.eventType) &&
    isNonEmptyString(event.timestamp) &&

    !Number.isNaN(Date.parse(event.timestamp)) &&

    event.data !== null &&
    typeof event.data === 'object' &&
    !Array.isArray(event.data)
  );
}


// =============================================================================
// 2. COMMON BOOKING DATA VALIDATION
//
// Matches the actual camelCase object returned by bookingLifecycleService.
//
// bookingId
// rideId
// passengerId
// driverId
// requestedSeats
// status
// =============================================================================

function isValidBookingData(data) {
  return (
    isNonEmptyString(data.bookingId) &&
    isNonEmptyString(data.rideId) &&
    isNonEmptyString(data.passengerId) &&
    isNonEmptyString(data.driverId) &&

    Number.isInteger(data.requestedSeats) &&
    data.requestedSeats > 0 &&

    isNonEmptyString(data.status)
  );
}


// =============================================================================
// 3. VALIDATE BOOKING NOTIFICATIONS
//
// Routing keys:
// booking.created
// booking.accepted
//
// Supports:
// - Passenger notifications
// - Driver notifications
// =============================================================================

function isValidBookingNotification(event, routingKey) {

  if (!isValidEventEnvelope(event)) {
    return false;
  }

  // Determine the expected event type from routing key.
  const expectedEventTypes = {
    'booking.created': 'booking.created',
    'booking.accepted': 'booking.accepted',
  };

  const expectedEventType = expectedEventTypes[routingKey];

  if (!expectedEventType) {
    return false;
  }

  if (event.eventType !== expectedEventType) {
    return false;
  }

  // Validate common booking information.
  if (!isValidBookingData(event.data)) {
    return false;
  }

  // Validate notification-specific fields.
  if (
    !isNonEmptyString(event.recipientUserId) ||
    !isNonEmptyString(event.title) ||
    !isNonEmptyString(event.body)
  ) {
    return false;
  }

  // Recipient must be either passenger or driver.
  const isPassenger =
    event.recipientUserId === event.data.passengerId;

  const isDriver =
    event.recipientUserId === event.data.driverId;

  if (!isPassenger && !isDriver) {
    return false;
  }

  // Check that booking status matches the event.
  if (
    routingKey === 'booking.created' &&
    event.data.status !== 'PENDING'
  ) {
    return false;
  }

  if (
    routingKey === 'booking.accepted' &&
    event.data.status !== 'CONFIRMED'
  ) {
    return false;
  }

  return true;
}


// =============================================================================
// 4. VALIDATE RIDE REQUEST DOMAIN EVENT
//
// Routing key: ride.request
//
// No recipientUserId, title or body required.
// =============================================================================

function isValidRideRequestEvent(event) {

  return (
    isValidEventEnvelope(event) &&

    event.eventType === 'booking.created' &&

    isValidBookingData(event.data) &&

    event.data.status === 'PENDING'
  );
}


// =============================================================================
// 5. VALIDATE BOOKING LIFECYCLE DOMAIN EVENT
//
// Routing key: booking.lifecycle.accepted
//
// This event is consumed by other microservices.
// It is NOT a user notification.
// =============================================================================

function isValidBookingAcceptedDomainEvent(event) {

  return (
    isValidEventEnvelope(event) &&

    event.eventType === 'booking.accepted' &&

    isValidBookingData(event.data) &&

    event.data.status === 'CONFIRMED'
  );
}


// =============================================================================
// 6. SELECT VALIDATION BASED ON ROUTING KEY
// =============================================================================

function validateIncomingEvent(event, routingKey) {

  // Booking created notification
  if (routingKey === 'booking.created') {

    return {
      valid: isValidBookingNotification(event, routingKey),
      type: 'notification',
    };
  }

  // Booking accepted notification
  if (routingKey === 'booking.accepted') {

    return {
      valid: isValidBookingNotification(event, routingKey),
      type: 'notification',
    };
  }

  // New booking request for other services
  if (routingKey === 'ride.request') {

    return {
      valid: isValidRideRequestEvent(event),
      type: 'domain',
    };
  }

  // Booking accepted lifecycle event
  if (routingKey === 'booking.lifecycle.accepted') {

    return {
      valid: isValidBookingAcceptedDomainEvent(event),
      type: 'domain',
    };
  }

  return {
    valid: false,
    type: 'unknown',
  };
}


// =============================================================================
// 7. BUILD NOTIFICATION DATA
// =============================================================================

function getNotificationData(event) {

  return {
    userId: event.recipientUserId,

    type: event.eventType,

    title: event.title,

    body: event.body,

    data: event.data || {},
  };
}


// =============================================================================
// 8. START RABBITMQ CONSUMER
// =============================================================================

export async function startEventConsumer() {

  const connection = await amqp.connect(
    process.env.RABBITMQ_URL
  );

  const channel = await connection.createChannel();

  // ---------------------------------------------------------------------------
  // Declare exchange
  // ---------------------------------------------------------------------------

  await channel.assertExchange(exchange, 'topic', {
    durable: true,
  });

  // ---------------------------------------------------------------------------
  // Declare notification queue
  // ---------------------------------------------------------------------------

  await channel.assertQueue(queue, {
    durable: true,
  });

  // ---------------------------------------------------------------------------
  // Bind routing patterns
  // ---------------------------------------------------------------------------

  for (const pattern of routingPatterns) {

    await channel.bindQueue(
      queue,
      exchange,
      pattern
    );
  }

  // Maximum unacknowledged messages
  channel.prefetch(10);


  // ===========================================================================
  // CONSUME MESSAGES
  // ===========================================================================

  await channel.consume(
    queue,
    async (message) => {

      if (!message) return;

      console.log('\n====================================');
      console.log('MESSAGE RECEIVED FROM RABBITMQ');
      console.log('====================================');

      const routingKey = message.fields.routingKey;

      console.log('Routing Key:', routingKey);

      let event;


      // -----------------------------------------------------------------------
      // STEP 1: PARSE MESSAGE
      // -----------------------------------------------------------------------

      try {

        event = JSON.parse(
          message.content.toString('utf8')
        );

        console.log('Parsed Event:', event);

      } catch (error) {

        console.error(
          'Invalid event JSON:',
          error.message
        );

        channel.nack(message, false, false);

        return;
      }


      // -----------------------------------------------------------------------
      // STEP 2: VALIDATE EVENT
      // -----------------------------------------------------------------------

      const validation = validateIncomingEvent(
        event,
        routingKey
      );

      if (!validation.valid) {

        console.error(
          'Invalid event for routing key:',
          routingKey
        );

        console.error('Event:', event);

        // Invalid message -> do not retry.
        channel.nack(message, false, false);

        return;
      }

      console.log('Event validation successful');

      console.log('Event category:', validation.type);


      // -----------------------------------------------------------------------
      // STEP 3: HANDLE DOMAIN EVENTS
      //
      // These events are not user notifications.
      // -----------------------------------------------------------------------

      if (validation.type === 'domain') {

        console.log('Valid domain event received.');

        console.log('Booking ID:', event.data.bookingId);

        console.log('Passenger ID:', event.data.passengerId);

        console.log('Driver ID:', event.data.driverId);

        console.log('Ride ID:', event.data.rideId);

        console.log(
          'Booking status:',
          event.data.status
        );

        console.log(
          'This event is not a user notification.'
        );

        // Other services should have their own queues
        // and consume their own domain events.

        channel.ack(message);

        console.log('Domain event acknowledged');

        console.log('====================================\n');

        return;
      }


      // -----------------------------------------------------------------------
      // STEP 4: CREATE USER NOTIFICATION
      // -----------------------------------------------------------------------

      try {

        const notificationData = getNotificationData(event);

        if (!isNonEmptyString(notificationData.userId)) {

          console.error('Notification recipient is missing.');

          channel.nack(message, false, false);

          return;
        }

        await createNotification({

          eventId: event.eventId,

          userId: notificationData.userId,

          type: notificationData.type,

          title: notificationData.title,

          body: notificationData.body,

          data: notificationData.data,

        });

        console.log('Notification saved successfully');

        console.log(
          'Recipient:',
          notificationData.userId
        );

        console.log(
          'Notification title:',
          notificationData.title
        );

        console.log(
          'Event ID:',
          event.eventId
        );

        // Acknowledge only after successful database saving.
        channel.ack(message);

        console.log('Message acknowledged');

        console.log('====================================\n');

      } catch (error) {

        console.error(
          'Could not save notification:',
          error.message
        );

        // Database or temporary processing failure.
        channel.nack(message, false, true);

        console.log('Message requeued');

        console.log('====================================\n');
      }
    },
    {
      noAck: false,
    }
  );


  // ===========================================================================
  // CONNECTION INFORMATION
  // ===========================================================================

  console.log(
    `Notification Service listening on exchange "${exchange}"`
  );

  console.log(
    `Routing patterns: ${routingPatterns.join(', ')}`
  );

  console.log(`Queue: ${queue}`);


  // ===========================================================================
  // CONNECTION ERROR HANDLING
  // ===========================================================================

  connection.on('error', (error) => {

    console.error(
      'RabbitMQ connection error:',
      error.message
    );
  });

  connection.on('close', () => {

    console.error('RabbitMQ connection closed');
  });

  channel.on('error', (error) => {

    console.error(
      'RabbitMQ channel error:',
      error.message
    );
  });
}

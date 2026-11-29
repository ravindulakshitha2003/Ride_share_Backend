
import amqp from 'amqplib';
import { createNotification } from './services/notificationService.js';

const exchange =
  process.env.RABBITMQ_EXCHANGE || 'rideshare.events';

const queue =
  process.env.RABBITMQ_QUEUE || 'notification.events';

const routingPatterns = ['ride.*', 'booking.*'];

// ============================================================
// 1. COMMON VALIDATION
// ============================================================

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

// ============================================================
// 2. COMMON BOOKING DATA VALIDATION
//
// Matches the Booking Service bookingData object.
//
// Uses camelCase:
// bookingId, passengerId, driverId, rideId
// ============================================================

function isValidBookingData(data) {
  return (
    isNonEmptyString(data.bookingId) &&
    isNonEmptyString(data.passengerId) &&
    isNonEmptyString(data.driverId) &&
    isNonEmptyString(data.rideId) &&

    Number.isInteger(data.requestedSeats) &&
    data.requestedSeats > 0 &&

    isNonEmptyString(data.status)
  );
}

// ============================================================
// 3. VALIDATE BOOKING NOTIFICATION
//
// Routing key: booking.created
//
// Supports BOTH:
// - Passenger notification
// - Driver notification
// ============================================================

function isValidBookingNotification(event) {
  if (!isValidEventEnvelope(event)) {
    return false;
  }

  if (event.eventType !== 'booking.created') {
    return false;
  }

  if (!isValidBookingData(event.data)) {
    return false;
  }

  // Notification-specific fields
  if (
    !isNonEmptyString(event.recipientUserId) ||
    !isNonEmptyString(event.title) ||
    !isNonEmptyString(event.body)
  ) {
    return false;
  }

  // Recipient must be either the passenger or driver.
  const isPassenger =
    event.recipientUserId === event.data.passengerId;

  const isDriver =
    event.recipientUserId === event.data.driverId;

  return isPassenger || isDriver;
}

// ============================================================
// 4. VALIDATE RIDE REQUEST DOMAIN EVENT
//
// Routing key: ride.request
//
// No recipientUserId, title or body required.
// ============================================================

function isValidRideRequestEvent(event) {
  return (
    isValidEventEnvelope(event) &&
    event.eventType === 'booking.created' &&
    isValidBookingData(event.data)
  );
}

// ============================================================
// 5. SELECT VALIDATION BASED ON ROUTING KEY
// ============================================================

function validateIncomingEvent(event, routingKey) {

  if (routingKey === 'booking.created') {
    return {
      valid: isValidBookingNotification(event),
      type: 'notification',
    };
  }

  if (routingKey === 'ride.request') {
    return {
      valid: isValidRideRequestEvent(event),
      type: 'domain',
    };
  }

  // Other notification events
  const valid =
    isValidEventEnvelope(event) &&
    isNonEmptyString(event.recipientUserId) &&
    isNonEmptyString(event.title);

  return {
    valid,
    type: 'notification',
  };
}

// ============================================================
// 6. BUILD NOTIFICATION DATA
// ============================================================

function getNotificationData(event) {

  return {
    userId: event.recipientUserId,
    type: event.eventType,
    title: event.title,
    body:
      event.body ||
      'You have received a new notification.',
    data: event.data || {},
  };
}

// ============================================================
// 7. START RABBITMQ CONSUMER
// ============================================================

export async function startEventConsumer() {

  const connection = await amqp.connect(
    process.env.RABBITMQ_URL
  );

  const channel = await connection.createChannel();

  await channel.assertExchange(exchange, 'topic', {
    durable: true,
  });

  await channel.assertQueue(queue, {
    durable: true,
  });

  // Listen to both Ride and Booking services.
  for (const pattern of routingPatterns) {
    await channel.bindQueue(queue, exchange, pattern);
  }

  channel.prefetch(10);

  await channel.consume(
    queue,
    async (message) => {

      if (!message) return;

      console.log('\n====================================');
      console.log('📩 MESSAGE RECEIVED FROM RABBITMQ');
      console.log('====================================');

      const routingKey = message.fields.routingKey;

      console.log('Routing Key:', routingKey);

      let event;

      // --------------------------------------------------------
      // STEP 1: PARSE MESSAGE
      // --------------------------------------------------------

      try {
        event = JSON.parse(
          message.content.toString('utf8')
        );

        console.log('Parsed Event:', event);

      } catch (error) {

        console.error(
          '❌ Invalid event JSON:',
          error.message
        );

        channel.nack(message, false, false);
        return;
      }

      // --------------------------------------------------------
      // STEP 2: VALIDATE EVENT
      // --------------------------------------------------------

      const validation = validateIncomingEvent(
        event,
        routingKey
      );

      if (!validation.valid) {

        console.error(
          '❌ Invalid event for routing key:',
          routingKey
        );

        console.error('Event:', event);

        // Permanently invalid messages are not retried.
        channel.nack(message, false, false);
        return;
      }

      console.log('✅ Event validation successful');
      console.log('Event category:', validation.type);

      // --------------------------------------------------------
      // STEP 3: HANDLE RIDE REQUEST DOMAIN EVENT
      // --------------------------------------------------------

      if (validation.type === 'domain') {

        console.log(
          'ℹ️ Valid ride request domain event received.'
        );

        console.log(
          'Booking ID:',
          event.data.bookingId
        );

        console.log(
          'Passenger ID:',
          event.data.passengerId
        );

        console.log(
          'Driver ID:',
          event.data.driverId
        );

        console.log(
          'This is not a notification. Skipping notification creation.'
        );

        channel.ack(message);

        console.log('✅ Domain event acknowledged');
        console.log('====================================\n');

        return;
      }

      // --------------------------------------------------------
      // STEP 4: CREATE NOTIFICATION
      // --------------------------------------------------------

      try {

        const notificationData = getNotificationData(event);

        if (!isNonEmptyString(notificationData.userId)) {

          console.error(
            '❌ Notification recipient is missing.'
          );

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

        console.log('✅ Notification saved successfully');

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

        // Acknowledge only after successful saving.
        channel.ack(message);

        console.log('✅ Message acknowledged');
        console.log('====================================\n');

      } catch (error) {

        console.error(
          '❌ Could not save notification:',
          error.message
        );

        // Retry if database or processing fails.
        channel.nack(message, false, true);

        console.log('🔄 Message requeued');
        console.log('====================================\n');
      }
    },
    {
      noAck: false,
    }
  );

  console.log(
    `🚀 Notification Service listening on exchange "${exchange}"`
  );

  console.log(
    `📌 Routing patterns: ${routingPatterns.join(', ')}`
  );

  console.log(`📦 Queue: ${queue}`);

  // ----------------------------------------------------------
  // CONNECTION ERROR HANDLING
  // ----------------------------------------------------------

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

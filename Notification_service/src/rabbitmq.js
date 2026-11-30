import amqp from 'amqplib';

import { createNotification } from './services/notificationService.js';

const exchange = process.env.RABBITMQ_EXCHANGE || 'rideshare.events';
const queue = process.env.RABBITMQ_QUEUE || 'notification.events';

// "booking.*" receives booking.created and the four user-notification events.
// It does NOT match booking.lifecycle.accepted (three routing-key segments).
const routingPatterns = ['ride.*', 'booking.*'];

// =============================================================================
// COMMON VALIDATION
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
// BOOKING NOTIFICATION VALIDATION
//
// Expected event envelope:
// {
//   eventId, eventType, timestamp,
//   recipientUserId, title, body, data
// }
//
// Both passenger and driver notifications use this same structure.
// =============================================================================

const BOOKING_NOTIFICATION_TYPES = {
  'booking.created': {
    eventType: 'booking.created',
    expectedStatus: 'PENDING',
  },
  'booking.accepted': {
    eventType: 'booking.accepted',
    expectedStatus: 'CONFIRMED',
  },
  'booking.rejected': {
    eventType: 'booking.rejected',
    expectedStatus: 'REJECTED',
  },
  'booking.cancelled': {
    eventType: 'booking.cancelled',
    expectedStatus: 'CANCELLED',
  },
  'booking.completed': {
    eventType: 'booking.completed',
    expectedStatus: 'COMPLETED',
  },
};

function isValidBookingNotification(event, routingKey) {
  if (!isValidEventEnvelope(event)) return false;

  const definition = BOOKING_NOTIFICATION_TYPES[routingKey];

  if (!definition || event.eventType !== definition.eventType) {
    return false;
  }

  if (!isValidBookingData(event.data)) return false;

  if (
    !isNonEmptyString(event.recipientUserId) ||
    !isNonEmptyString(event.title) ||
    !isNonEmptyString(event.body)
  ) {
    return false;
  }

  const isPassenger = event.recipientUserId === event.data.passengerId;
  const isDriver = event.recipientUserId === event.data.driverId;

  if (!isPassenger && !isDriver) return false;

  return event.data.status === definition.expectedStatus;
}

// =============================================================================
// RIDE REQUEST DOMAIN EVENT VALIDATION
//
// Routing key: ride.request
// This is not a user notification.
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
// EVENT CLASSIFICATION
// =============================================================================

function validateIncomingEvent(event, routingKey) {
  if (routingKey === 'ride.request') {
    return {
      valid: isValidRideRequestEvent(event),
      type: 'domain',
    };
  }

  if (Object.prototype.hasOwnProperty.call(BOOKING_NOTIFICATION_TYPES, routingKey)) {
    return {
      valid: isValidBookingNotification(event, routingKey),
      type: 'notification',
    };
  }

  return {
    valid: false,
    type: 'unknown',
  };
}

// =============================================================================
// BUILD NOTIFICATION DATA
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
// START RABBITMQ CONSUMER
// =============================================================================

export async function startEventConsumer() {
  const connection = await amqp.connect(process.env.RABBITMQ_URL);
  const channel = await connection.createChannel();

  await channel.assertExchange(exchange, 'topic', {
    durable: true,
  });

  await channel.assertQueue(queue, {
    durable: true,
  });

  for (const pattern of routingPatterns) {
    await channel.bindQueue(queue, exchange, pattern);
  }

  await channel.prefetch(10);

  await channel.consume(
    queue,
    async (message) => {
      if (!message) return;

      const routingKey = message.fields.routingKey;

      console.log('\n====================================');
      console.log('[notification] RabbitMQ message received');
      console.log('Routing Key:', routingKey);

      let event;

      // 1. Parse message.
      try {
        event = JSON.parse(message.content.toString('utf8'));
      } catch (error) {
        console.error('[notification] Invalid event JSON:', error.message);
        channel.nack(message, false, false);
        return;
      }

      console.log('Event ID:', event.eventId);
      console.log('Event Type:', event.eventType);

      // 2. Validate message.
      const validation = validateIncomingEvent(event, routingKey);

      if (!validation.valid) {
        console.error(
          '[notification] Invalid event for routing key:',
          routingKey,
        );
        console.dir(event, { depth: null });
        channel.nack(message, false, false);
        return;
      }

      // 3. Domain events are not stored as user notifications.
      // The ride.request event is acknowledged here because this consumer
      // only handles notifications. The Ride Service has its own queue.
      if (validation.type === 'domain') {
        console.log('[notification] Valid domain event; no notification created.');
        channel.ack(message);
        console.log('====================================\n');
        return;
      }

      // 4. Store notification.
      try {
        const notificationData = getNotificationData(event);

        if (!isNonEmptyString(notificationData.userId)) {
          console.error('[notification] Recipient is missing.');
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

        console.log('[notification] Notification saved successfully');
        console.log('Recipient:', notificationData.userId);
        console.log('Title:', notificationData.title);

        // Acknowledge only after the notification DB write succeeds.
        channel.ack(message);
        console.log('Message acknowledged');
        console.log('====================================\n');
      } catch (error) {
        console.error(
          '[notification] Could not save notification:',
          error.message,
        );

        // Requeue temporary database/processing failures.
        channel.nack(message, false, true);
        console.log('Message requeued');
        console.log('====================================\n');
      }
    },
    {
      noAck: false,
    },
  );

  console.log(`[notification] Listening on exchange "${exchange}"`);
  console.log(`[notification] Routing patterns: ${routingPatterns.join(', ')}`);
  console.log(`[notification] Queue: ${queue}`);

  connection.on('error', (error) => {
    console.error('[notification] RabbitMQ connection error:', error.message);
  });

  connection.on('close', () => {
    console.error('[notification] RabbitMQ connection closed');
  });

  channel.on('error', (error) => {
    console.error('[notification] RabbitMQ channel error:', error.message);
  });

  return { connection, channel };
}

---
name: rabbitmq-event-driven-messaging
description: Architecture, producer/consumer patterns, topic exchange conventions, and Transactional Outbox implementation for RabbitMQ messaging.
---

# RabbitMQ Event-Driven Messaging Skill

## 1. Purpose of the Skill
This skill guides engineers and AI agents in designing, producing, consuming, and operating asynchronous event streams in the Share-Ride microservices architecture using RabbitMQ and `amqplib`.

---

## 2. When to Use the Skill
- Publishing new domain events (e.g., booking created, ride status changed, driver departed).
- Consuming events in services like `Notification_service` or downstream workers.
- Configuring exchanges, queues, routing keys, or binding topologies.
- Implementing or tuning the Transactional Outbox Pattern to guarantee message delivery without distributed transactions.
- Handling messaging failure modes (retries, poison pills, dead-lettering, connection loss).

---

## 3. Existing Project Architecture & Topology

The platform uses an asynchronous event-driven model to decouple producers from consumers:

```
[Booking Service] ──(Direct Publish)────┐
                                        ├──► [Topic Exchange: 'rideshare.events']
[Ride Service] ──► (Transactional) ────►│
                   (Outbox Worker)       │
                                         ▼
                               [Queue: 'notification.events']
                               (Bindings: 'ride.*', 'booking.*')
                                         │
                                         ▼
                              [Notification Service]
```

### Messaging Specifications:
- **Exchange**: `rideshare.events` (Type: `topic`, `durable: true`).
- **Exchange Name Environment Variable**: `RABBITMQ_EXCHANGE` (default: `rideshare.events`).
- **Consumer Queue**: `notification.events` (Type: `durable: true`).
- **Routing Key Patterns**:
  - `booking.*` (`booking.created`, `booking.confirmed`, `booking.rejected`, `booking.cancelled`, `booking.completed`)
  - `ride.*` or `route.*` (`route.published`)
- **Message Persistence**: Outgoing messages are published with `{ persistent: true, contentType: 'application/json' }`.

---

## 4. Standard Event Payload Schema

All published events conform to a consistent envelope structure:

```json
{
  "eventId": "c7a6e19b-4b2a-4f51-b8ef-51a82f3ef29b",
  "eventType": "booking.confirmed",
  "timestamp": "2026-11-25T10:15:30.000Z",
  "recipientUserId": "user_123",
  "title": "Ride Confirmed!",
  "body": "Your driver has accepted your booking request.",
  "data": {
    "bookingId": "uuid-here",
    "rideId": "ride-uuid",
    "passengerId": "passenger-uuid",
    "driverId": "driver-uuid",
    "requestedSeats": 2,
    "status": "CONFIRMED"
  }
}
```

---

## 5. Step-by-Step Development Workflow

### Step 5.1: Publishing Direct Events (Booking Service Pattern)
Located in `bookin_service/src/events/bookingEvents.js`:
1. Generate unique `eventId` via `randomUUID()`.
2. Construct the standardized event envelope.
3. Catch and log publishing errors rather than throwing, ensuring committed database transactions do not fail if RabbitMQ is temporarily unreachable:

```javascript
import { randomUUID } from 'node:crypto';
import { publishEvent } from '../config/rabbitmq.js';

export async function publishBookingStatusChanged({ booking, previousStatus, newStatus, changedBy, reason }) {
  const routingKey = `booking.${newStatus.toLowerCase()}`;

  const event = {
    eventId: randomUUID(),
    eventType: routingKey,
    timestamp: new Date().toISOString(),
    recipientUserId: booking.passenger_id,
    title: `Booking ${newStatus}`,
    body: `Your booking status changed to ${newStatus}.`,
    data: {
      bookingId: booking.booking_id,
      rideId: booking.ride_id,
      passengerId: booking.passenger_id,
      driverId: booking.driver_id,
      requestedSeats: booking.requested_seats,
      previousStatus,
      status: newStatus,
      changedBy: changedBy.id,
      reason,
    },
  };

  try {
    await publishEvent(routingKey, event);
    console.log(`Published ${routingKey} for booking ${booking.booking_id}`);
  } catch (error) {
    console.error(`Failed to publish ${routingKey}:`, error.message);
  }
}
```

### Step 5.2: Publishing via Transactional Outbox (Rideshare Service Pattern)
For operations where guaranteed event delivery is mandatory (at-least-once):
1. **Write to Outbox within SQL Transaction**:
   ```sql
   INSERT INTO outbox_events (event_id, routing_key, payload, status)
   VALUES ($1, $2, $3, 'PENDING');
   ```
2. **Outbox Background Worker (`outboxWorker.js`)**:
   - Polls every 5s (`OUTBOX_POLL_MS`).
   - Claims pending events using `FOR UPDATE SKIP LOCKED`.
   - Sets status to `PROCESSING` with a lease timeout (`locked_until`).
   - Publishes to RabbitMQ.
   - On success: marks status `PUBLISHED`.
   - On error: increments `attempts` and reschedules or marks `FAILED`.

### Step 5.3: Consuming Events (Notification Service Pattern)
Located in `Notification_service/src/rabbitmq.js`:
1. Connect and assert durable exchange and queue.
2. Bind queue using routing patterns `["ride.*", "booking.*"]`.
3. Set prefetch limit: `channel.prefetch(10)`.
4. Validate incoming payload structure:
   - If invalid JSON or schema fails: call `channel.nack(message, false, false)` to discard poison pills.
   - If processing succeeds: call `channel.ack(message)`.
   - If transient processing error occurs: retry or handle according to DLQ policy.

```javascript
export async function startEventConsumer() {
  const connection = await amqp.connect(process.env.RABBITMQ_URL);
  const channel = await connection.createChannel();

  await channel.assertExchange(exchange, 'topic', { durable: true });
  await channel.assertQueue(queue, { durable: true });

  for (const pattern of ["ride.*", "booking.*"]) {
    await channel.bindQueue(queue, exchange, pattern);
  }

  channel.prefetch(10);

  await channel.consume(queue, async (message) => {
    if (!message) return;

    try {
      const event = JSON.parse(message.content.toString('utf8'));
      if (!isValidEvent(event)) {
        channel.nack(message, false, false); // discard invalid message
        return;
      }

      await handleEvent(event);
      channel.ack(message);
    } catch (err) {
      console.error('Consumer error:', err);
      channel.nack(message, false, false);
    }
  });
}
```

---

## 6. Coding Standards & Conventions

- **Topic Exchange Naming**: Use `rideshare.events`.
- **Routing Key Format**: Lowercase dot-notation: `<entity>.<action>` (e.g., `booking.created`, `booking.confirmed`, `route.published`).
- **Idempotency Requirement**: Consumers must be idempotent because RabbitMQ provides at-least-once delivery. Consumers can deduplicate using `event.eventId`.
- **Durable Infrastructure**: Exchanges and queues must always have `{ durable: true }`.

---

## 7. Common Mistakes to Avoid

- **Requeuing Poison Pills Indefinitely**: Calling `channel.nack(message, false, true)` on a malformed JSON message causes infinite requeuing loops, crashing consumer logs and spiking CPU. Set requeue to `false` for invalid payloads.
- **Throwing Inside HTTP Handlers when Publish Fails**: Allowing an event publish failure to abort an already-committed DB transaction gives users the false impression that their request failed.
- **Forgetting Channel Prefetch**: Omitting `channel.prefetch()` causes RabbitMQ to push all queued messages to the worker at once, risking Node.js memory exhaustion.
- **Omitting Message Acknowledgement**: Forgetting to call `channel.ack(message)` leaves messages unacknowledged in memory until the consumer disconnects.

---

## 8. Testing & Verification Requirements

- Verify consumer handles malformed JSON without crashing.
- Verify consumer acknowledges valid events and persists notifications in MongoDB.
- Verify outbox worker processes pending events and sets status to `PUBLISHED`.
- Verify services survive temporary RabbitMQ broker downtime without crashing the HTTP server.

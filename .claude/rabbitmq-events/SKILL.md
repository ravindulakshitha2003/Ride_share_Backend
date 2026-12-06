---
name: rabbitmq-events
description: How Share-Ride services send and receive RabbitMQ events (who sends what, the message format, notification messages, step-by-step recipes for adding a new event or a new listener). Use when adding a new event, a new notification, or a new consumer in Ride_share_Backend.
---

# RabbitMQ events — how our services talk to each other

## 1. The big picture (read this first)

Our 4 services don't call each other for everything. Instead, when something happens,
a service **posts a message** to RabbitMQ, and any service that cares **picks it up**.

Think of it like a **post office**:

| Real life        | In our project |
|------------------|----------------|
| The post office  | RabbitMQ       |
| The main sorting room | The exchange called **`rideshare.events`** (only one for the whole project) |
| The address on the letter | The **routing key**, e.g. `booking.accepted` |
| A mailbox | A **queue**, one per listening service |
| Sending a letter | **Publishing** an event |
| Reading your mail | **Consuming** an event |

```
 Booking service ──"booking.accepted"──►  ┌────────────────────┐ ──► Notification service
                                          │ rideshare.events   │       (saves a notification
 Ride service ────"ride.published"─────►  │   (exchange)       │        for the user)
                                          └────────────────────┘ ──► Ride service
 Booking service ──"ride.request"──────►                               (updates seats)
```

> Note: the SRS says Kafka. We switched to **RabbitMQ** — use RabbitMQ.

---

## 2. Who sends what (current events)

| Event (routing key) | Sent by | Received by | Purpose |
|---|---|---|---|
| `ride.published` | Ride service | Notification service | A driver published a ride |
| `ride.request` | Booking service | Ride service | A passenger requested seats |
| `booking.created` | Booking service | Notification service | 🔔 Tell passenger & driver about a new request |
| `booking.accepted` | Booking service | Notification service | 🔔 Tell the passenger "accepted" |
| `booking.rejected` | Booking service | Notification service | 🔔 Tell the passenger "rejected" |
| `booking.cancelled` | Booking service | Notification service | 🔔 Tell the other person "cancelled" |
| `booking.completed` | Booking service | Notification service | 🔔 Tell both "trip completed" |
| `booking.lifecycle.accepted` / `.rejected` / `.cancelled` / `.completed` | Booking service | Any other service that needs it | ⚙️ System event, **not** a user notification |

### Why two kinds of booking events? 🔔 vs ⚙️

The Notification service listens to **`booking.*`**. The `*` matches **exactly one word**:

| Routing key | Words after `booking.` | Does Notification get it? |
|---|---|---|
| `booking.accepted` | 1 (`accepted`) | ✅ Yes, it's a user notification |
| `booking.lifecycle.accepted` | 2 (`lifecycle.accepted`) | ❌ No, it's a system event |

**Rule:** user notifications get **2-part** names, system events get **3-part** names.

---

## 3. What a message looks like

### Every event (always this shape)
```js
{
  eventId:   randomUUID(),               // unique id - import { randomUUID } from 'node:crypto'
  eventType: 'booking.accepted',         // SAME text as the routing key
  timestamp: new Date().toISOString(),   // when it happened
  data: {                                // the details - ids always as strings
    bookingId, rideId, passengerId, driverId, requestedSeats, status
  }
}
```

### Notification events: add 3 more fields
The Notification service **throws the message away** if any of these are missing:
```js
recipientUserId: String(passengerId),                     // WHO gets the notification
title: 'Booking Accepted',                                // bold heading in the app
body:  'Your booking request was accepted by the driver.' // the message text
```
📌 **One message per person.** To notify both passenger and driver, send **two** messages.

---

## 4. Recipe A: send a new notification

Example: you want to notify the passenger when a driver starts the trip (`booking.started`).

**Step 1: Build the message** (in the Booking service controller or service)
```js
const event = {
  eventId: randomUUID(),
  eventType: 'booking.started',
  timestamp: new Date().toISOString(),
  recipientUserId: String(booking.passengerId),
  title: 'Trip Started',
  body: 'Your driver has started the trip.',
  data: { bookingId, rideId, passengerId, driverId, requestedSeats, status: 'STARTED' },
};
```

**Step 2: Send it AFTER the database is saved**
```js
// Save first (COMMIT), then publish.
// If publishing fails, only log it - the booking is already saved, so don't return an error.
try {
  await publishEvent('booking.started', event);   // from src/config/rabbitmq.js
} catch (err) {
  console.error('[notifications] Failed to publish booking.started', err);
}
```

**Step 3: Teach the Notification service the new type**
Open `Notification_service/src/rabbitmq.js` → find `BOOKING_NOTIFICATION_TYPES` → add:
```js
'booking.started': { eventType: 'booking.started', expectedStatus: 'STARTED' },
```
⚠️ If you skip this step, the Notification service rejects your message and nothing appears in the app.

**Step 4: Test it**: see section 7.

---

## 5. Recipe B: send an event from the Ride service

The Ride service is different. It uses an **outbox table** so no message is ever lost:

1. In the **same database transaction** that saves your data, also `INSERT` a row into `outbox_events`
   (`event_id`, `aggregate_type`, `aggregate_id`, `event_type`, `routing_key`, `payload`).
2. That's all. `workers/outboxWorker.js` checks the table every few seconds and sends it.

❌ **Never** call `channel.publish(...)` directly in the Ride service. The message would be sent twice.

| | Booking service | Ride service |
|---|---|---|
| How to send | `publishEvent(key, event)` | INSERT into `outbox_events` |
| When | After COMMIT | Inside the transaction |
| If RabbitMQ is down | Message is lost (logged) | Sent later automatically ✅ |

---

## 6. Recipe C: listen to events in a service

Copy `rideshare_service/src/consumer/bookingEventsConsumer.js` and change the names:

| Step | Code | What it means |
|---|---|---|
| 1 | `assertExchange('rideshare.events', 'topic', { durable: true })` | Connect to the sorting room |
| 2 | `assertQueue('<service>.<purpose>', { durable: true })` | Create **your** mailbox, e.g. `review-service.booking-events` |
| 3 | `bindQueue(queue, 'rideshare.events', 'booking.completed')` | "Put these letters in my mailbox" |
| 4 | `prefetch(1)` | Handle one message at a time |
| 5 | `consume(...)` → check the message → do the work → `ack(msg)` | Read it, then say "done" |
| 6 | Bad message → `nack(msg, false, false)` | Throw it away, don't retry forever |

✅ **Handle duplicates:** the same message can arrive twice. Check `eventId` before saving (the Notification service already stores it).

---

## 7. Testing

| Situation | What to do |
|---|---|
| RabbitMQ is not installed | `cd bookin_service` → `node scripts/dev-no-rabbitmq.js` (events are skipped, you'll see a warning) |
| RabbitMQ is running | `npm run dev` in both services → do the action in Postman → check the Notification service console and `GET /api/notifications` |
| Message not arriving? | 1) Routing key spelled the same everywhere? 2) Added to `BOOKING_NOTIFICATION_TYPES`? 3) All 3 notification fields present? 4) `status` matches `expectedStatus`? |

---

## 8. Privacy rules 🔒

Every listening service can read the message. So put **only**:
- ✅ ids, statuses, seat counts, trip places and times

**Never** put:
- ❌ emails, phone numbers, passwords, tokens, NIC/licence numbers, document images

---

## Quick checklist before committing
- [ ] Routing key follows the rule (2 parts = notification, 3 parts = system event)
- [ ] Message has `eventId`, `eventType`, `timestamp`, `data`
- [ ] Notification messages also have `recipientUserId`, `title`, `body`
- [ ] New notification type added to `BOOKING_NOTIFICATION_TYPES`
- [ ] Booking service: published **after** COMMIT. Ride service: used the **outbox**
- [ ] No personal data in the message
- [ ] Tested in Postman
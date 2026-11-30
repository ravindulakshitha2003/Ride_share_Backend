// =============================================================================
// Booking lifecycle domain events -> RabbitMQ
//
// These are domain events for other microservices, NOT user notifications.
//
// Routing keys:
//   booking.lifecycle.accepted
//   booking.lifecycle.rejected
//   booking.lifecycle.cancelled
//   booking.lifecycle.completed
//
// The Notification Service binds to "booking.*". Because lifecycle routing
// keys have three segments, they do not enter the notification queue.
// Other microservices should bind their own queues to "booking.lifecycle.*"
// or to the exact lifecycle routing keys they need.
//
// Seat reservation/release is NOT performed by these events.
// bookingLifecycleService.js already calls the Ride Service synchronously.
// =============================================================================

import { randomUUID } from 'node:crypto';
import { publishEvent } from '../config/rabbitmq.js';
import { BookingStatus } from '../domain/bookingStatus.js';

const ROUTING_KEY_BY_STATUS = {
  [BookingStatus.CONFIRMED]: 'booking.lifecycle.accepted',
  [BookingStatus.REJECTED]: 'booking.lifecycle.rejected',
  [BookingStatus.CANCELLED]: 'booking.lifecycle.cancelled',
  [BookingStatus.COMPLETED]: 'booking.lifecycle.completed',
};

/**
 * Publishes a lifecycle domain event after the booking DB transaction commits.
 *
 * This function intentionally does not throw after commit. If RabbitMQ is
 * unavailable, the booking remains saved and the error is logged.
 *
 * For guaranteed delivery, use a transactional outbox in a future improvement.
 */
export async function publishBookingStatusChanged({
  booking,
  previousStatus,
  newStatus,
  changedBy,
  reason = null,
}) {
  const routingKey = ROUTING_KEY_BY_STATUS[newStatus];

  if (!routingKey) {
    console.warn(`[booking-events] No routing key for status: ${newStatus}`);
    return;
  }

  const event = {
    eventId: randomUUID(),
    eventType: routingKey,
    timestamp: new Date().toISOString(),
    data: {
      bookingId: String(booking.booking_id),
      rideId: String(booking.ride_id),
      passengerId: String(booking.passenger_id),
      driverId: String(booking.driver_id),
      requestedSeats: booking.requested_seats,
      previousStatus,
      status: newStatus,
      changedBy: String(changedBy.id),
      changedByRole: changedBy.role,
      reason,
    },
  };

  try {
    await publishEvent(routingKey, event);

    console.log(
      `[booking-events] Published ${routingKey} for booking ${booking.booking_id}`,
    );
  } catch (error) {
    console.error(
      `[booking-events] Failed to publish ${routingKey}:`,
      error.message,
    );
  }
}

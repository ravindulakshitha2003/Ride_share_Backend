
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { revealCompletionCode } from '../services/completionCodeService.js';

import { publishEvent } from '../config/rabbitmq.js';

import {
  acceptBooking,
  cancelBooking,
  completeBooking,
  getDriverBookingDetails,
  getPassengerBookingDetails,
  listDriverBookings,
  rejectBooking,
} from '../services/bookingLifecycleService.js';

import { findBookingsForPassenger } from '../repositories/bookingLifecycleRepository.js';

import {
  bookingIdParamSchema,
  driverListQuerySchema,
  reasonBodySchema,
  validate,
} from '../validators/bookingLifecycleValidator.js';

import { getRideProfiles } from '../services/rideProfilesService.js';

// =============================================================================
// COMMON ASYNC HANDLER
// =============================================================================

const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

// =============================================================================
// BOOKING DATA FOR NOTIFICATIONS
// =============================================================================

function toBookingEventData(booking) {
  return {
    bookingId: String(booking.bookingId),
    rideId: String(booking.rideId),
    passengerId: String(booking.passengerId),
    driverId: String(booking.driverId),
    requestedSeats: booking.requestedSeats,
    note: booking.note ?? null,
    status: booking.status,
    passengerJourney: booking.passengerJourney ?? null,
    pickup: booking.pickup ?? null,
    dropoff: booking.dropoff ?? null,
    detour: booking.detour ?? null,
    rejectReason: booking.rejectReason ?? null,
    cancelReason: booking.cancelReason ?? null,
    cancelledBy: booking.cancelledBy ?? null,
    createdAt: booking.createdAt ?? null,
    respondedAt: booking.respondedAt ?? null,
    completedAt: booking.completedAt ?? null,
    updatedAt: booking.updatedAt ?? null,
    allowedActions: booking.allowedActions ?? [],
  };
}

// =============================================================================
// NOTIFICATION DEFINITIONS
// =============================================================================

const NOTIFICATION_BY_ACTION = {
  accepted: {
    routingKey: 'booking.accepted',
    eventType: 'booking.accepted',
    passenger: {
      title: 'Booking Accepted',
      body: 'Good news! The driver has accepted your booking request.',
    },
    driver: {
      title: 'Booking Successfully Accepted',
      body: 'You have successfully accepted a passenger booking request.',
    },
  },

  rejected: {
    routingKey: 'booking.rejected',
    eventType: 'booking.rejected',
    passenger: {
      title: 'Booking Rejected',
      body: 'The driver has rejected your booking request.',
    },
    driver: {
      title: 'Booking Rejected',
      body: 'You have rejected a passenger booking request.',
    },
  },

  cancelled: {
    routingKey: 'booking.cancelled',
    eventType: 'booking.cancelled',
    passenger: {
      title: 'Booking Cancelled',
      body: 'This booking has been cancelled.',
    },
    driver: {
      title: 'Booking Cancelled',
      body: 'This booking has been cancelled.',
    },
  },

  completed: {
    routingKey: 'booking.completed',
    eventType: 'booking.completed',
    passenger: {
      title: 'Ride Completed',
      body: 'Your ride has been marked as completed.',
    },
    driver: {
      title: 'Ride Completed',
      body: 'You have successfully marked this ride as completed.',
    },
  },
};

// =============================================================================
// COMMON NOTIFICATION PUBLISHER
//
// These are user notification events. Domain lifecycle events are published
// separately by bookingEvents.js from bookingLifecycleService.js.
// =============================================================================

async function publishBookingNotifications(booking, action) {
  const notification = NOTIFICATION_BY_ACTION[action];

  if (!notification) {
    console.warn(`[notifications] No notification definition for: ${action}`);
    return;
  }

  // Common booking data. All existing fields are preserved.
  const data = toBookingEventData(booking);
  const timestamp = new Date().toISOString();

  // Each recipient gets their own role.
  const recipients = [
    {
      recipientUserId: data.passengerId,
      role: 'PASSENGER',
      content: notification.passenger,
    },
    {
      recipientUserId: data.driverId,
      role: 'DRIVER',
      content: notification.driver,
    },
  ];

  const results = await Promise.allSettled(
    recipients.map(async ({ recipientUserId, role, content }) => {
      const event = {
        eventId: randomUUID(),
        eventType: notification.eventType,
        timestamp,
        recipientUserId,
        title: content.title,
        body: content.body,

        // Preserve all booking fields and add the recipient role.
        data: {
          ...data,
          role,
        },
      };

      await publishEvent(notification.routingKey, event);

      console.log(
        `[notifications] Published ${notification.routingKey} for booking ${data.bookingId} to ${recipientUserId} (${role})`,
      );
    }),
  );

  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      console.error(
        `[notifications] Failed to publish ${notification.routingKey} for recipient ${recipients[index].recipientUserId}:`,
        result.reason?.message || result.reason,
      );
    }
  });
}

// =============================================================================
// GET /api/v1/bookings/driver/requests
// =============================================================================

export const listDriverRequestsController = asyncHandler(async (req, res) => {
  const query = validate(driverListQuerySchema, req.query);
  const bookings = await listDriverBookings(req.user.id, query);
  res.set("Cache-Control", "private, no-store");

  return res.json({
    success: true,
    data: bookings,
    pagination: {
      limit: query.limit,
      offset: query.offset,
      count: bookings.length,
    },
  });
});

// =============================================================================
// GET /api/v1/bookings/driver/requests/:bookingId
// =============================================================================

export const getDriverRequestDetailsController = asyncHandler(async (req, res) => {
  const { bookingId } = validate(bookingIdParamSchema, req.params);
  const booking = await getDriverBookingDetails(req.user.id, bookingId);
  res.set("Cache-Control", "private, no-store");

  return res.json({
    success: true,
    data: booking,
  });
});

// =============================================================================
// GET /api/v1/bookings/:bookingId
// =============================================================================

export const getPassengerBookingController = asyncHandler(async (req, res) => {
  const { bookingId } = validate(bookingIdParamSchema, req.params);
  const booking = await getPassengerBookingDetails(req.user.id, bookingId);

  return res.json({
    success: true,
    data: booking,
  });
});

// =============================================================================
// GET /api/v1/bookings/passenger
// =============================================================================

export const listPassangerRequestsController = asyncHandler(async (req, res) => {
  const bookings = await findBookingsForPassenger(req.user.id);

  return res.json({
    success: true,
    data: bookings,
    pagination: {
      count: bookings.length,
    },
  });
});

// =============================================================================
// PATCH /api/v1/bookings/:bookingId/accept
// =============================================================================

export const acceptBookingController = asyncHandler(async (req, res) => {
  const { bookingId } = validate(bookingIdParamSchema, req.params);
  const driverId = String(req.user.id);

  // The lifecycle service commits the booking and synchronously reserves seats.
  // It then publishes the domain event through bookingEvents.js.
  const booking = await acceptBooking(driverId, bookingId);

  // Publish passenger + driver notification events.
  await publishBookingNotifications(booking, 'accepted');

  return res.json({
    success: true,
    message: 'Booking accepted successfully',
    data: booking,
  });
});

// =============================================================================
// PATCH /api/v1/bookings/:bookingId/reject
// =============================================================================

export const rejectBookingController = asyncHandler(async (req, res) => {
  const { bookingId } = validate(bookingIdParamSchema, req.params);
  const { reason } = validate(reasonBodySchema, req.body);

  const booking = await rejectBooking(
    String(req.user.id),
    bookingId,
    reason ?? null,
  );

  await publishBookingNotifications(booking, 'rejected');

  return res.json({
    success: true,
    message: 'Booking rejected',
    data: booking,
  });
});

// =============================================================================
// PATCH /api/v1/bookings/:bookingId/cancel
// =============================================================================

export const cancelBookingController = asyncHandler(async (req, res) => {
  const { bookingId } = validate(bookingIdParamSchema, req.params);
  const { reason } = validate(reasonBodySchema, req.body);

  // The lifecycle service releases seats synchronously only if the booking
  // was CONFIRMED before cancellation.
  const booking = await cancelBooking(
    req.user,
    bookingId,
    reason ?? null,
  );

  await publishBookingNotifications(booking, 'cancelled');

  return res.json({
    success: true,
    message: 'Booking cancelled',
    data: booking,
  });
});

// =============================================================================
// PATCH /api/v1/bookings/:bookingId/complete
// =============================================================================

export const revealCompletionCodeController = asyncHandler(async (req, res) => {
  const { bookingId } = validate(bookingIdParamSchema, req.params);
  const data = await revealCompletionCode(String(req.user.id), bookingId);
  res.set('Cache-Control', 'no-store');
  return res.json({ success: true, data });
});

export const completeBookingController = asyncHandler(async (req, res) => {
  const { bookingId } = validate(bookingIdParamSchema, req.params);

  const { code } = validate(z.object({ code: z.string().regex(/^\d{6}$/) }), req.body);
  const booking = await completeBooking(String(req.user.id), bookingId, code);

  // Completing a booking does not release seats.
  await publishBookingNotifications(booking, 'completed');

  return res.json({
    success: true,
    message: 'Booking completed',
    data: booking,
  });
});

// =============================================================================
// GET /api/v1/bookings/ride/:rideId/profiles
// Get driver and confirmed passenger profiles for a ride.
// =============================================================================

export const getRideProfilesController = asyncHandler(async (req, res) => {
  const { rideId, driverId } = req.params;

  if (!rideId || !String(rideId).trim()) {
    return res.status(400).json({
      success: false,
      message: 'rideId is required',
    });
  }

  const profiles = await getRideProfiles(
    String(rideId).trim(),
    driverId,
    req.user,
  );

  return res.json({
    success: true,
    data: profiles,
  });
});

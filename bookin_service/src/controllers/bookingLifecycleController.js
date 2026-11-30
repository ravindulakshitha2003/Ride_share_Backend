import { randomUUID } from 'node:crypto';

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

import {
  bookingIdParamSchema,
  driverListQuerySchema,
  reasonBodySchema,
  validate,
} from '../validators/bookingLifecycleValidator.js';

// =============================================================================
// COMMON ASYNC HANDLER
// =============================================================================

const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);


// =============================================================================
// COMMON EVENT PUBLISHER
// =============================================================================

async function publishBookingEvents(events) {
  const results = await Promise.allSettled(
    events.map(async (event) => {
      await publishEvent(event.routingKey, event.payload);

      console.log(`Successfully published: ${event.name}`);
    })
  );

  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      console.error(
        `Failed to publish ${events[index].name}:`,
        result.reason?.message || result.reason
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

  res.json({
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

  res.json({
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

  res.json({
    success: true,
    data: booking,
  });
});


// =============================================================================
// PATCH /api/v1/bookings/:bookingId/accept
//
// 1. Passenger notification
// 2. Driver notification
// 3. Other microservices lifecycle event
// =============================================================================

export const acceptBookingController = asyncHandler(async (req, res) => {

  // ---------------------------------------------------------------------------
  // STEP 1: Validate booking ID
  // ---------------------------------------------------------------------------

  const { bookingId } = validate(bookingIdParamSchema, req.params);

  // ---------------------------------------------------------------------------
  // STEP 2: Get authenticated driver ID
  // ---------------------------------------------------------------------------

  const driverId = String(req.user.id);

  // ---------------------------------------------------------------------------
  // STEP 3: Accept booking
  //
  // This service returns a camelCase booking object.
  // Do not use PostgreSQL snake_case property names here.
  // ---------------------------------------------------------------------------

  const booking = await acceptBooking(driverId, bookingId);

  console.log('BOOKING ACCEPTED', booking.bookingId, booking.status);


  // ---------------------------------------------------------------------------
  // STEP 4: Prepare common booking data
  // ---------------------------------------------------------------------------

  const bookingData = {
    bookingId: booking.bookingId,
    rideId: booking.rideId,

    passengerId: String(booking.passengerId),
    driverId: String(booking.driverId ?? driverId),

    requestedSeats: booking.requestedSeats,

    note: booking.note ?? null,

    status: booking.status,

    // Passenger journey information
    passengerJourney: booking.passengerJourney,

    // Matched pickup and dropoff information
    pickup: booking.pickup,
    dropoff: booking.dropoff,

    // Driver route detour information
    detour: booking.detour,

    // Booking lifecycle information
    rejectReason: booking.rejectReason ?? null,
    cancelReason: booking.cancelReason ?? null,
    cancelledBy: booking.cancelledBy ?? null,

    createdAt: booking.createdAt,
    respondedAt: booking.respondedAt,
    completedAt: booking.completedAt ?? null,
    updatedAt: booking.updatedAt,

    // Available booking actions
    allowedActions: booking.allowedActions ?? [],
  };

  // ---------------------------------------------------------------------------
  // STEP 5: Common event timestamp
  // ---------------------------------------------------------------------------

  const eventTimestamp = new Date().toISOString();

  // ---------------------------------------------------------------------------
  // EVENT 1: Passenger notification
  // ---------------------------------------------------------------------------

  const passengerEvent = {
    eventId: randomUUID(),

    eventType: 'booking.accepted',

    timestamp: eventTimestamp,

    recipientUserId: bookingData.passengerId,

    title: 'Booking Accepted',

    body: 'Good news! The driver has accepted your booking request.',

    data: bookingData,
  };

  // ---------------------------------------------------------------------------
  // EVENT 2: Driver notification
  // ---------------------------------------------------------------------------

  const driverEvent = {
    eventId: randomUUID(),

    eventType: 'booking.accepted',

    timestamp: eventTimestamp,

    recipientUserId: bookingData.driverId,

    title: 'Booking Successfully Accepted',

    body: 'You have successfully accepted a passenger booking request.',

    data: {
      ...bookingData,
      title: 'ACCEPTED',
    },
  };

  // --------------------------------------------------
  // -------------------------
  // EVENT 3: Other microservices
  //
  // This is a domain event, not a user notification.
  // ---------------------------------------------------------------------------

  const bookingAcceptedEvent = {
    eventId: randomUUID(),

    eventType: 'booking.accepted',

    timestamp: eventTimestamp,

    data: bookingData,
  };

  // ---------------------------------------------------------------------------
  // STEP 6: Publish all three events
  // ---------------------------------------------------------------------------

  const events = [
    {
      routingKey: 'booking.accepted',
      payload: passengerEvent,
      name: 'Passenger acceptance notification',
    },

    {
      routingKey: 'booking.accepted',
      payload: driverEvent,
      name: 'Driver acceptance notification',
    },

    {
      routingKey: 'booking.lifecycle.accepted',
      payload: bookingAcceptedEvent,
      name: 'Booking accepted domain event',
    },
  ];

  await publishBookingEvents(events);

  // ---------------------------------------------------------------------------
  // STEP 7: Return response
  // ---------------------------------------------------------------------------

  return res.json({
    success: true,
    message: 'Booking accepted successfully',
    data: bookingData,
  });
});


// =============================================================================
// PATCH /api/v1/bookings/:bookingId/reject
// =============================================================================

export const rejectBookingController = asyncHandler(async (req, res) => {
  const { bookingId } = validate(bookingIdParamSchema, req.params);

  const { reason } = validate(reasonBodySchema, req.body);

  const booking = await rejectBooking(
    req.user.id,
    bookingId,
    reason ?? null
  );

  res.json({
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

  const booking = await cancelBooking(
    req.user,
    bookingId,
    reason ?? null
  );

  res.json({
    success: true,
    message: 'Booking cancelled',
    data: booking,
  });
});


// =============================================================================
// PATCH /api/v1/bookings/:bookingId/complete
// =============================================================================

export const completeBookingController = asyncHandler(async (req, res) => {
  const { bookingId } = validate(bookingIdParamSchema, req.params);

  const booking = await completeBooking(req.user.id, bookingId);

  res.json({
    success: true,
    message: 'Booking completed',
    data: booking,
  });
});
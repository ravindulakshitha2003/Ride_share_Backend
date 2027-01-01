
import { randomUUID } from 'node:crypto';

import { publishEvent } from '../config/rabbitmq.js';
import { createBooking } from '../services/bookingService.js';
import { getRideById, verifyBookingMatch } from '../clients/rideServiceClient.js';
import { createBookingSchema } from '../validators/bookingValidator.js';

// Validate the selected ride and store the server quote before publishing creation events.
export async function createBookingController(req, res, next) {
  try {
    // 1. Validate the incoming request.
    const parsed = createBookingSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: 'Invalid booking request',
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    const passengerId = String(req.user.id);

    // 2. Ask the Ride Service who drives this ride.
    const ride = await getRideById(parsed.data.rideId);

    const driverId =
      ride.driverId ??
      (req.body.driverId ? String(req.body.driverId).toLowerCase() : null);

    if (!driverId) {
      return res.status(400).json({
        success: false,
        message: 'driver id required',
      });
    }

    // 3. Prevent passengers from booking their own rides.
    if (passengerId === driverId) {
      return res.status(400).json({
        success: false,
        message: 'You cannot book your own ride.',
      });
    }

    // 4. Check available seats.
    if (
      ride.availableSeats !== null &&
      parsed.data.requestedSeats > ride.availableSeats
    ) {
      return res.status(409).json({
        success: false,
        message: `Only ${ride.availableSeats} seat(s) available on this ride.`,
      });
    }

    if (ride.status && ride.status !== 'PUBLISHED') {
      return res.status(409).json({ success: false, code: 'RIDE_UNAVAILABLE', message: 'Ride is no longer available.' });
    }
    if (ride.driverId && parsed.data.matchedJourney.matchId !== parsed.data.rideId) {
      return res.status(400).json({ success: false, message: 'Selected match does not belong to this ride.' });
    }
    const fare = ride.fare ?? null;
    if (!fare && ride.driverId) {
      return res.status(502).json({ success: false, message: 'Ride fare is unavailable.' });
    }
    const expected = parsed.data.expectedFare;
    if (fare && expected && (Number(expected.perSeat) !== Number(fare.perSeat) || expected.currency !== fare.currency)) {
      return res.status(409).json({ success: false, code: 'FARE_CHANGED', message: 'The fare has changed. Review the updated price.', data: { fare } });
    }
    if (ride.driverId) {
      if (ride.departureAt && new Date(ride.departureAt).getTime() <= Date.now()) {
        return res.status(409).json({ success: false, code: 'RIDE_UNAVAILABLE', message: 'Ride has already departed.' });
      }
      await verifyBookingMatch(parsed.data.rideId, parsed.data.passengerJourney, parsed.data.matchedJourney);
    }
    parsed.data.fare = fare;
    parsed.data.driverId = driverId;

    // 5. Create booking in PostgreSQL.
    const booking = await createBooking(
      req.user.id,
      parsed.data,
    );

    // 6. Prepare common booking information.
    const bookingData = {
      bookingId: booking.booking_id,
      passengerId: booking.passenger_id,
      driverId,
      rideId: booking.ride_id,
      requestedSeats: booking.requested_seats,
      note: booking.note,
      status: booking.status,
      createdAt: booking.created_at,
    };

    // 7. Passenger notification.
    const passengerEvent = {
      eventId: randomUUID(),
      eventType: 'booking.created',
      timestamp: new Date().toISOString(),

      recipientUserId: String(booking.passenger_id),

      title: 'Booking Request Submitted',
      body: 'Your booking request has been submitted successfully. Waiting for the driver to respond.',

      data: {
        ...bookingData,
        role: 'PASSENGER',
      },
    };

    // 8. Driver notification.
    const driverEvent = {
      eventId: randomUUID(),
      eventType: 'booking.created',
      timestamp: new Date().toISOString(),

      recipientUserId: String(driverId),

      title: 'New Booking Request',
      body: 'A passenger has requested to join your ride. Review the booking request.',

      data: {
        ...bookingData,
        title: 'REQUEST',
        role: 'DRIVER',
      },
    };

    // 9. Ride request domain event.
    const rideRequestEvent = {
      eventId: randomUUID(),
      eventType: 'booking.created',
      timestamp: new Date().toISOString(),
      role: 'events',

      data: bookingData,
    };

    // 10. Publish all RabbitMQ events.
    // A RabbitMQ failure should not hide a successfully created booking.
    const events = [
      {
        routingKey: 'booking.created',
        payload: passengerEvent,
        name: 'Passenger notification',
      },
      {
        routingKey: 'booking.created',
        payload: driverEvent,
        name: 'Driver notification',
      },
      {
        routingKey: 'ride.request',
        payload: rideRequestEvent,
        name: 'Ride request event',
      },
    ];

    const publishResults = await Promise.allSettled(
      events.map(async (event) => {
        await publishEvent(event.routingKey, event.payload);
        console.log(` ${event.name} published successfully`);
      }),
    );

    publishResults.forEach((result, index) => {
      if (result.status === 'rejected') {
        console.error(
          `Failed to publish ${events[index].name}:`,
          result.reason?.message || result.reason,
        );
      }
    });

    // 11. Return successful booking response.
    return res.status(201).json({
      success: true,
      message: 'Booking request created successfully',
      data: { ...bookingData, fare },
    });
  } catch (error) {
    console.error('Create booking controller error:', error);
    next(error);
  }
}

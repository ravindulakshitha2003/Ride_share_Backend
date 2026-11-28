
import { randomUUID } from 'node:crypto';

import { pool } from '../config/db.js';
import { insertBooking } from '../repositories/bookingRepository.js';
import { insertOutboxEvent } from '../repositories/outboxRepository.js';
import { getRideById } from '../clients/rideServiceClient.js';
import { insertStatusHistory } from '../repositories/bookingLifecycleRepository.js';
import { HttpError } from '../utils/httpError.js';

export async function createBooking(passengerId, payload) {
  // 1. Get the actual ride and driver information from Ride Service
  const ride = await getRideById(payload.rideId);

  // 2. Prevent passengers from booking their own rides
  if (String(ride.driverId) === String(passengerId)) {
    throw new HttpError(400, 'You cannot book your own ride', {
      code: 'OWN_RIDE',
    });
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 3. Create booking
    const booking = await insertBooking(client, {
      passengerId,
      driverId: ride.driverId,
      rideId: payload.rideId,
      requestedSeats: payload.requestedSeats,
      note: payload.note,
      origin: payload.passengerJourney.origin,
      destination: payload.passengerJourney.destination,
      matchId: payload.matchedJourney.matchId,
      pickupMode: payload.matchedJourney.pickupMode,
      dropoffMode: payload.matchedJourney.dropoffMode,
      pickupPoint: payload.matchedJourney.pickupPoint,
      dropoffPoint: payload.matchedJourney.dropoffPoint,
      pickupWalkDistanceM: payload.matchedJourney.pickupWalkDistanceM,
      dropoffWalkDistanceM: payload.matchedJourney.dropoffWalkDistanceM,
      extraDistanceM: payload.matchedJourney.extraDistanceM,
      extraDurationSeconds: payload.matchedJourney.extraDurationSeconds,
    });

    // 4. Record initial booking status
    await insertStatusHistory(client, {
      bookingId: booking.booking_id,
      previousStatus: null,
      newStatus: 'PENDING',
      changedBy: `PASSENGER:${passengerId}`,
    });

    // 5. Shared notification data
    const bookingData = {
      bookingId: booking.booking_id,
      passengerId: booking.passenger_id,
      driverId: booking.driver_id,
      rideId: booking.ride_id,
      requestedSeats: booking.requested_seats,
      note: booking.note,
      status: booking.status,
      createdAt: booking.created_at,
    };

    const timestamp = new Date().toISOString();

    // 6. Passenger notification event
    const passengerEvent = {
      eventId: randomUUID(),
      eventType: 'booking.created',
      timestamp,
      recipientUserId: String(booking.passenger_id),
      title: 'Booking Request Submitted',
      body: 'Your booking request has been submitted successfully. Waiting for the driver to respond.',
      data: bookingData,
    };

    // 7. Driver notification event
    const driverEvent = {
      eventId: randomUUID(),
      eventType: 'booking.created',
      timestamp,
      recipientUserId: String(booking.driver_id),
      title: 'New Booking Request',
      body: 'A passenger has requested to join your ride. Review the booking request.',
      data: bookingData,
    };

    // 8. Save passenger event in Outbox
    await insertOutboxEvent(client, {
      eventId: passengerEvent.eventId,
      aggregateType: 'BOOKING',
      aggregateId: booking.booking_id,
      eventType: passengerEvent.eventType,
      routingKey: 'booking.created',
      payload: passengerEvent,
    });

    // 9. Save driver event in Outbox
    await insertOutboxEvent(client, {
      eventId: driverEvent.eventId,
      aggregateType: 'BOOKING',
      aggregateId: booking.booking_id,
      eventType: driverEvent.eventType,
      routingKey: 'booking.created',
      payload: driverEvent,
    });

    // 10. Commit booking, status history and both Outbox events
    await client.query('COMMIT');

    return booking;

  } catch (error) {
    await client.query('ROLLBACK');
    throw error;

  } finally {
    client.release();
  }
}

// =============================================================================
// Booking lifecycle service  (business logic)
//
// Every status change follows the SAME recipe, implemented once in
// `changeBookingStatus()`:
//
//   1. BEGIN transaction
//   2. Load the booking and LOCK its row          (no race conditions)
//   3. Check the caller owns it                   (security)
//   4. Ask the state machine if the move is legal (status rules)
//   5. Run any extra check (e.g. seats for ACCEPT)
//   6. UPDATE the status + INSERT a history row
//   7. SYNC THE RIDE SERVICE (seat update)  <-- part of the transaction:
//        if it fails -> ROLLBACK, the booking keeps its old status
//   8. COMMIT
//        if COMMIT itself fails after the seats were changed -> the seat
//        change is UNDONE (compensation call to the Ride Service)
//   9. Publish a RabbitMQ event (only after everything succeeded)
//
// Two databases (booking DB + ride DB) cannot share one real SQL transaction,
// so steps 7-8 are the standard "reserve, then commit, else compensate"
// approach: the booking change and the seat change either BOTH happen or
// NEITHER happens.
// =============================================================================

import { pool } from '../config/db.js';
import {
  ActorRole,
  BookingAction,
  BookingStatus,
  getAllowedActions,
  resolveTransition,
} from '../domain/bookingStatus.js';
import {
  findBookingById,
  findBookingByIdForUpdate,
  findBookingsForDriver,
  findStatusHistory,
  insertStatusHistory,
  lockRide,
  sumConfirmedSeats,
  updateBookingStatus,
} from '../repositories/bookingLifecycleRepository.js';
import { getRideById, updateRideSeats } from '../clients/rideServiceClient.js';
import { enrichDriverBooking, enrichDriverBookings } from './driverBookingViewService.js';
import { publishBookingStatusChanged } from '../events/bookingEvents.js';
import { toBookingResponse, toHistoryResponse } from '../utils/bookingMapper.js';
import { HttpError } from '../utils/httpError.js';
import { verifyCompletionCode } from './completionCodeService.js';

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

/**
 * Is this actor (driver or passenger) linked to this booking?
 *
 * If not, we answer 404 "not found" instead of 403 "forbidden". That way a
 * random user cannot discover which booking ids exist by guessing.
 */
function assertActorOwnsBooking(booking, actor) {
  const ownerId = actor.role === ActorRole.DRIVER ? booking.driver_id : booking.passenger_id;

  if (!ownerId || ownerId !== actor.id) {
    throw new HttpError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' });
  }
}

/** Load a booking with all details + history, already in app (camelCase) shape. */
async function loadBookingView(bookingId, actor) {
  const row = await findBookingById(bookingId);
  if (!row) {
    throw new HttpError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' });
  }
  assertActorOwnsBooking(row, actor);

  const history = await findStatusHistory(bookingId);

  return {
    ...toBookingResponse(row),
    history: history.map(toHistoryResponse),
    // Tells the app which buttons to show for THIS user right now.
    allowedActions: getAllowedActions(actor.role, row.status),
  };
}

// -----------------------------------------------------------------------------
// The generic status-change recipe
//
// extraCheck(client, lockedBooking)  - optional validation inside the transaction
// syncRide(lockedBooking)            - optional. Calls the Ride Service (seat
//                                      update). Must THROW on failure. May return
//                                      an async "undo" function; it is called if
//                                      the DB COMMIT fails afterwards.
// -----------------------------------------------------------------------------
async function changeBookingStatus({
  bookingId,
  actor,
  action,
  reason = null,
  extraCheck,
  syncRide,
}) {
  const client = await pool.connect(); // one dedicated DB connection for the transaction
  let lockedBooking;
  let bookingActor = actor;
  let previousStatus;
  let newStatus;
  let undoRideSync = null;

  try {
    await client.query('BEGIN'); // ---- step 1

    lockedBooking = await findBookingByIdForUpdate(client, bookingId); // ---- step 2
    if (!lockedBooking) {
      throw new HttpError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' });
    }

    if (action === BookingAction.CANCEL && lockedBooking.passenger_id === actor.id) {
      bookingActor = { id: actor.id, role: ActorRole.PASSENGER };
    }
    assertActorOwnsBooking(lockedBooking, bookingActor); // ---- step 3

    previousStatus = lockedBooking.status;
    newStatus = resolveTransition(action, bookingActor.role, previousStatus); // ---- step 4

    if (extraCheck) {
      const verificationError = await extraCheck(client, lockedBooking);
      if (verificationError) {
        await client.query('COMMIT');
        return { verificationError };
      }
    }

    const updated = await updateBookingStatus(client, {
      // ---- step 6
      bookingId,
      fromStatus: previousStatus,
      toStatus: newStatus,
      reason,
      cancelledBy: action === BookingAction.CANCEL ? bookingActor.role : null,
    });

    if (!updated) {
      // Should not happen thanks to FOR UPDATE, but never assume.
      throw new HttpError(409, 'Booking was changed by someone else, please refresh', {
        code: 'CONCURRENT_UPDATE',
      });
    }

    await insertStatusHistory(client, {
      bookingId,
      previousStatus,
      newStatus,
      changedBy: `${bookingActor.role}:${bookingActor.id}`,
      reason,
    });
    if (action === BookingAction.COMPLETE || action === BookingAction.CANCEL) {
      await client.query('DELETE FROM booking_completion_codes WHERE booking_id = $1', [bookingId]);
    }

    // ---- step 7: seat update in the Ride Service.
    // If this throws, the catch block below ROLLS BACK steps 6 (status + history),
    // so the booking is NOT accepted / cancelled.
    if (syncRide) {
      undoRideSync = (await syncRide(lockedBooking)) || null;
    }

    await client.query('COMMIT'); // ---- step 8
  } catch (error) {
    // Anything failed -> undo every change made in this transaction.
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error('[lifecycle] ROLLBACK failed:', rollbackError.message);
    }

    // The Ride Service already changed the seats but the DB did not commit:
    // put the seats back so both services stay consistent.
    if (undoRideSync) {
      try {
        await undoRideSync();
        console.warn(`[lifecycle] seats restored after failed commit (booking ${bookingId})`);
      } catch (undoError) {
        console.error(
          `[lifecycle] CRITICAL: seats are OUT OF SYNC for booking ${bookingId}:`,
          undoError.message,
        );
      }
    }

    throw error;
  } finally {
    // ALWAYS give the connection back to the pool, or the server will
    // eventually run out of connections and freeze.
    client.release();
  }

  // ---- step 9 (outside the transaction: the data is safely saved now)
  await publishBookingStatusChanged({
    booking: lockedBooking,
    previousStatus,
    newStatus,
    changedBy: bookingActor,
    reason,
  });

  // Return the fresh full booking so the app can update the screen at once.
  return loadBookingView(bookingId, bookingActor);
}

// =============================================================================
// PUBLIC FUNCTIONS (called by the controller)
// =============================================================================

/** D1 - Incoming requests list for a driver. */
export async function listDriverBookings(driverId, query) {
  const rows = await findBookingsForDriver(driverId, query);
  return enrichDriverBookings(rows.map(toBookingResponse));
}

/** D2 - Request details for a driver. */
export async function getDriverBookingDetails(driverId, bookingId) {
  const booking = await loadBookingView(bookingId, { id: driverId, role: ActorRole.DRIVER });
  return enrichDriverBooking(booking);
}

/** Passenger view of their own booking (handy for the passenger "status" screen). */
export async function getPassengerBookingDetails(passengerId, bookingId) {
  return loadBookingView(bookingId, { id: passengerId, role: ActorRole.PASSENGER });
}

/**
 * Driver ACCEPTS a pending request.
 *
 *  - read-only look at the ride BEFORE the transaction (quick seat pre-check)
 *  - inside the transaction: status change + history + SEAT UPDATE (-N)
 *  - seat update fails  -> everything rolls back, booking stays PENDING
 */
export async function acceptBooking(driverId, bookingId) {
  const row = await findBookingById(bookingId);

  if (!row || row.driver_id !== driverId) {
    throw new HttpError(404, 'Booking not found', { code: 'BOOKING_NOT_FOUND' });
  }

  const ride = await getRideById(row.ride_id);

  return changeBookingStatus({
    bookingId,
    actor: { id: driverId, role: ActorRole.DRIVER },
    action: BookingAction.ACCEPT,

    // Runs INSIDE the transaction, after the booking row is locked.
    extraCheck: async (client, booking) => {
      if (ride.availableSeats === null) return; // Ride Service gave no seat info -> skip

      await lockRide(client, booking.ride_id); // one accept per ride at a time

      // With a real Ride Service, available_seats is ALREADY reduced by earlier
      // accepts, so do not subtract them again. Only count confirmed bookings
      // ourselves in dev mode (no Ride Service, availableSeats = total seats).
      const alreadyTaken = process.env.RIDE_SERVICE_URL
        ? 0
        : await sumConfirmedSeats(client, booking.ride_id);
      const seatsLeft = ride.availableSeats - alreadyTaken;

      if (booking.requested_seats > seatsLeft) {
        throw new HttpError(
          409,
          `Not enough seats: ${seatsLeft} left, ${booking.requested_seats} requested`,
          { code: 'NOT_ENOUGH_SEATS' },
        );
      }
    },

    // Runs INSIDE the transaction, before COMMIT.
    syncRide: async (booking) => {
      await updateRideSeats(booking.ride_id, -booking.requested_seats); // throws on failure
      // undo = give the seats back if the DB commit fails afterwards
      return () => updateRideSeats(booking.ride_id, +booking.requested_seats);
    },
  });
}

/** Driver REJECTS a pending request (reason is optional). No seats involved. */
export async function rejectBooking(driverId, bookingId, reason) {
  return changeBookingStatus({
    bookingId,
    actor: { id: driverId, role: ActorRole.DRIVER },
    action: BookingAction.REJECT,
    reason,
  });
}

/**
 * Passenger OR driver CANCELS. The state machine decides what each may do.
 *
 * If the booking was CONFIRMED its seats were taken on accept, so they are
 * given back (+N) INSIDE the transaction. If that fails, the cancel fails too.
 */
export async function cancelBooking(actor, bookingId, reason) {
  return changeBookingStatus({
    bookingId,
    actor,
    action: BookingAction.CANCEL,
    reason,

    syncRide: async (booking) => {
      // booking is the locked row as it was BEFORE this change.
      if (booking.status !== BookingStatus.CONFIRMED) return null; // nothing to restore

      await updateRideSeats(booking.ride_id, +booking.requested_seats); // throws on failure
      return () => updateRideSeats(booking.ride_id, -booking.requested_seats);
    },
  });
}

/** Driver marks a CONFIRMED booking as COMPLETED (trip done). */
export async function completeBooking(driverId, bookingId, code) {
  const result = await changeBookingStatus({
    bookingId,
    actor: { id: driverId, role: ActorRole.DRIVER },
    action: BookingAction.COMPLETE,
    extraCheck: (client) => verifyCompletionCode(client, bookingId, code),
  });
  if (result.verificationError) throw result.verificationError;
  return result;
}

// Re-exported so the controller/validator can use the list of statuses.
export { BookingStatus };

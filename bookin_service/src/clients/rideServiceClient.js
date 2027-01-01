// =============================================================================
// Ride Service client
//
// The RIDE (driver, route, seat count) lives in the Ride Service's database.
// The booking service talks to it over HTTP, ONLY through this file.
//
//   GET   {RIDE_SERVICE_URL}/api/v1/rides/:rideId        -> ride details
//   PATCH {RIDE_SERVICE_URL}/api/v1/rides/:rideId/seats  -> { delta }
//
// IMPORTANT: updateRideSeats() THROWS when the seat update does not happen.
// The booking lifecycle runs it INSIDE the DB transaction, so a failure here
// rolls the whole accept / cancel back (no half-finished state).
//
// It never skips silently. If RIDE_SERVICE_URL is empty the request fails with
// a clear configuration error, unless you explicitly set
// DEV_SKIP_RIDE_SERVICE=true in .env (local development without Ride Service).
// =============================================================================

import { HttpError } from '../utils/httpError.js';

const REQUEST_TIMEOUT_MS = 5000; // never let a slow service hang our request

/**
 * Returns the Ride Service base URL, or null ONLY in explicit dev-skip mode.
 * Throws if it is missing, so a bad .env can never go unnoticed again.
 */
function getBaseUrl() {
  const baseUrl = (process.env.RIDE_SERVICE_URL || '').trim();
  if (baseUrl) return baseUrl.replace(/\/+$/, '');

  if (process.env.DEV_SKIP_RIDE_SERVICE === 'true') return null;

  console.error('[rideServiceClient] RIDE_SERVICE_URL is empty in .env');
  throw new HttpError(500, 'RIDE_SERVICE_URL is not configured on the booking service', {
    code: 'RIDE_SERVICE_NOT_CONFIGURED',
  });
}

/**
 * @param {string} rideId
 * @returns {Promise<{ rideId: string, driverId: string|null, availableSeats: number|null }>}
 */
export async function getRideById(rideId) {
  const baseUrl = getBaseUrl();

  // ---- Development fallback (explicit DEV_SKIP_RIDE_SERVICE=true only) -----
  if (!baseUrl) {
    return {
      rideId,
      driverId: null, // unknown in dev mode -> the controller falls back to the request body
      availableSeats: Number(process.env.DEV_RIDE_TOTAL_SEATS || 4),
    };
  }

  // ---- Real call to the Ride Service ----------------------------------------
  let response;
  try {
    response = await fetch(`${baseUrl}/api/v1/rides/${encodeURIComponent(rideId)}`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { Accept: 'application/json', 'X-Booking-Service-Token': process.env.BOOKING_RIDE_SERVICE_TOKEN || '' },
    });
  } catch (error) {
    console.error('[rideServiceClient] GET ride failed:', error.message);
    throw new HttpError(502, 'Ride service is unavailable, please try again', {
      code: 'RIDE_SERVICE_UNAVAILABLE',
    });
  }

  if (response.status === 404) {
    throw new HttpError(404, 'Ride not found', { code: 'RIDE_NOT_FOUND' });
  }

  if (!response.ok) {
    console.error('[rideServiceClient] GET ride returned status', response.status);
    throw new HttpError(502, 'Ride service is unavailable, please try again', {
      code: 'RIDE_SERVICE_UNAVAILABLE',
    });
  }

  const body = await response.json();
  return normaliseRide(rideId, body);
}

// Converts whatever the Ride Service returns into the small object we need.
// Accepts both { data: {...} } and a bare object, and camelCase or snake_case.
function normaliseRide(rideId, body) {
  const ride = body?.data ?? body;
  const driverId = ride?.driverId ?? ride?.driver_id;
  const seats =
    ride?.availableSeats ??
    ride?.available_seats ??
    ride?.totalSeats ??
    ride?.total_seats ??
    ride?.seats;

  if (String(ride?.route_id ?? ride?.rideId ?? rideId) !== String(rideId) || !driverId) {
    throw new HttpError(502, 'Ride service returned a ride without a driver', {
      code: 'RIDE_SERVICE_BAD_RESPONSE',
    });
  }

  return {
    rideId,
    driverId: String(driverId).toLowerCase(),
    // Seats STILL FREE on the ride (the Ride Service already subtracts every
    // accepted booking). null = unknown -> the seat-capacity check is skipped.
    availableSeats: seats != null && Number.isFinite(Number(seats)) ? Number(seats) : null,
    status: ride.status,
    fare: Number(ride.price_per_seat ?? ride.pricePerSeat) > 0 && ride.currency
      ? { perSeat: Number(ride.price_per_seat ?? ride.pricePerSeat).toFixed(2), currency: ride.currency }
      : null,
    origin: { name: ride.origin_name, latitude: ride.origin_latitude == null ? null : Number(ride.origin_latitude), longitude: ride.origin_longitude == null ? null : Number(ride.origin_longitude) },
    destination: { name: ride.destination_name, latitude: ride.destination_latitude == null ? null : Number(ride.destination_latitude), longitude: ride.destination_longitude == null ? null : Number(ride.destination_longitude) },
    departureAt: ride.departure_at ?? null,
    routeGeometry: ride.route_geometry ?? null,
  };
}

/**
 * Change available_seats on a ride.
 *   delta = -N  -> take N seats      (booking accepted)
 *   delta = +N  -> give N seats back (confirmed booking cancelled / compensation)
 *
 * THROWS if the Ride Service did not apply the change. Callers run this inside
 * the booking DB transaction so the throw triggers a ROLLBACK.
 */
export async function updateRideSeats(rideId, delta) {
  const baseUrl = getBaseUrl();

  if (!baseUrl) {
    console.warn('[rideServiceClient] DEV_SKIP_RIDE_SERVICE=true -> seat update skipped');
    return;
  }

  console.log('[rideServiceClient] updateRideSeats called', { rideId, delta });

  let response;
  try {
    response = await fetch(`${baseUrl}/api/v1/rides/${encodeURIComponent(rideId)}/seats`, {
      method: 'PATCH',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Booking-Service-Token': process.env.BOOKING_RIDE_SERVICE_TOKEN || '' },
      body: JSON.stringify({ delta }),
    });
  } catch (error) {
    console.error('[rideServiceClient] seat update network error:', error.message);
    throw new HttpError(502, 'Ride service is unavailable, seats were not updated', {
      code: 'RIDE_SERVICE_UNAVAILABLE',
    });
  }

  if (response.status === 404) {
    throw new HttpError(404, 'Ride not found', { code: 'RIDE_NOT_FOUND' });
  }

  if (response.status === 409) {
    throw new HttpError(409, 'Not enough seats left on this ride', { code: 'NOT_ENOUGH_SEATS' });
  }

  if (!response.ok) {
    console.error('[rideServiceClient] seat update failed, status', response.status);
    throw new HttpError(502, 'Ride service failed to update seats', {
      code: 'RIDE_SEAT_UPDATE_FAILED',
    });
  }

  console.log('[rideServiceClient] seat update OK for ride', rideId);
}

// Verify the selected walking meeting points against the Ride Service's actual route projection.
export async function verifyBookingMatch(rideId, passengerJourney, matchedJourney) {
  const baseUrl = getBaseUrl();
  if (!baseUrl) return;
  let response;
  try {
    response = await fetch(`${baseUrl}/api/v1/rides/${encodeURIComponent(rideId)}/match`, {
      method: 'POST', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { 'Content-Type': 'application/json', 'X-Booking-Service-Token': process.env.BOOKING_RIDE_SERVICE_TOKEN || '' },
      body: JSON.stringify({ passengerJourney, matchedJourney }),
    });
  } catch {
    throw new HttpError(502, 'Ride match validation unavailable', { code: 'RIDE_SERVICE_UNAVAILABLE' });
  }
  if (response.status === 400 || response.status === 409 || response.status === 404) {
    throw new HttpError(409, 'Pickup or drop-off no longer matches the selected ride. Search again.', { code: 'MATCH_CHANGED' });
  }
  if (!response.ok) throw new HttpError(502, 'Ride match validation unavailable', { code: 'RIDE_SERVICE_UNAVAILABLE' });
  const { data } = await response.json();
  if (matchedJourney.pickupMode === 'WALK_TO_ROUTE') matchedJourney.pickupWalkDistanceM = data.pickupWalkDistanceM;
  if (matchedJourney.dropoffMode === 'WALK_TO_ROUTE') matchedJourney.dropoffWalkDistanceM = data.dropoffWalkDistanceM;
  if (matchedJourney.pickupMode === 'WALK_TO_ROUTE' && matchedJourney.dropoffMode === 'WALK_TO_ROUTE') {
    matchedJourney.extraDistanceM = 0;
    matchedJourney.extraDurationSeconds = 0;
  }
}

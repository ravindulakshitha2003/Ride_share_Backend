// =============================================================================
// Unit tests for ride publishing and ride search input checks.
// Every case here is rejected BEFORE the database is used, so no PostgreSQL
// connection is needed (the pool is created but never connects).
// Run:  npm test
// Uses Node's built-in test runner (node:test), the same as the booking service.
// =============================================================================

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { publishSelectedRoute, searchRoutes } from '../src/modules/routeMatching/routeMatching.service.js';
import AppError from '../src/utils/AppError.js';

// ---------- a valid "publish ride" request; each test breaks one part of it ----------
const validRide = () => ({
  vehicleId: 'vehicle-1',
  origin: { placeName: 'Matara', latitude: 5.9549, longitude: 80.555 },
  destination: { placeName: 'Colombo', latitude: 6.9271, longitude: 79.8612 },
  geometry: {
    type: 'LineString',
    coordinates: [[80.555, 5.9549], [80.217, 6.0535], [79.8612, 6.9271]], // [lng, lat]
  },
  distanceMeters: 160000,
  durationSeconds: 10800,
  availableSeats: 3,
  pricePerSeat: 800,
  departureDate: '2026-12-20',
  departureTime: '07:30',
});

const driver = { sub: 'driver-1', name: 'Nimal' };

// Checks that a call is rejected with the expected HTTP status and message.
async function rejectsWith(promise, status, messagePart) {
  await assert.rejects(promise, (err) => {
    assert.ok(err instanceof AppError, 'should be an AppError');
    assert.equal(err.statusCode, status);
    assert.match(err.message, messagePart);
    return true;
  });
}

// ----------------------------------------------------------------------------
// Publishing a ride (FR-15 to FR-21)
// ----------------------------------------------------------------------------

test('publish: missing origin, destination, vehicle or route -> 400', async () => {
  const ride = validRide();
  delete ride.origin;
  await rejectsWith(publishSelectedRoute(ride, driver), 400, /required/);
});

test('publish: coordinates outside the world range -> 400', async () => {
  const ride = validRide();
  ride.origin.latitude = 120; // latitude must be -90..90
  await rejectsWith(publishSelectedRoute(ride, driver), 400, /coordinates are invalid/);
});

test('publish: place name is required for start and destination (FR-16)', async () => {
  const ride = validRide();
  ride.destination.placeName = '   ';
  await rejectsWith(publishSelectedRoute(ride, driver), 400, /destination.placeName/);
});

test('publish: route must be a GeoJSON line with at least 2 points (FR-17)', async () => {
  const ride = validRide();
  ride.geometry = { type: 'Point', coordinates: [80.5, 5.9] };
  await rejectsWith(publishSelectedRoute(ride, driver), 400, /LineString/);

  const shortRide = validRide();
  shortRide.geometry.coordinates = [[80.5, 5.9]];
  await rejectsWith(publishSelectedRoute(shortRide, driver), 400, /at least 2/);
});

test('publish: route points must be valid [longitude, latitude] pairs', async () => {
  const ride = validRide();
  ride.geometry.coordinates[1] = [80.2, 999];
  await rejectsWith(publishSelectedRoute(ride, driver), 400, /longitude, latitude/);
});

test('publish: distance and duration must be greater than zero', async () => {
  const ride = validRide();
  ride.distanceMeters = 0;
  await rejectsWith(publishSelectedRoute(ride, driver), 400, /distanceMeters/);

  const ride2 = validRide();
  ride2.durationSeconds = -5;
  await rejectsWith(publishSelectedRoute(ride2, driver), 400, /durationSeconds/);
});

test('publish: seats must be a whole number from 1 to 20 (FR-21)', async () => {
  for (const seats of [0, 21, 2.5]) {
    const ride = validRide();
    ride.availableSeats = seats;
    await rejectsWith(publishSelectedRoute(ride, driver), 400, /availableSeats/);
  }
});

test('publish: price per seat must be greater than zero', async () => {
  const ride = validRide();
  ride.pricePerSeat = 0;
  await rejectsWith(publishSelectedRoute(ride, driver), 400, /pricePerSeat/);
});

test('publish: date must be YYYY-MM-DD and a real day (FR-20)', async () => {
  for (const date of ['20-12-2026', '2026-02-30']) {
    const ride = validRide();
    ride.departureDate = date;
    await rejectsWith(publishSelectedRoute(ride, driver), 400, /departureDate/);
  }
});

test('publish: time must be HH:mm in 24-hour format (FR-20)', async () => {
  for (const time of ['7.30', '25:00', '12:60']) {
    const ride = validRide();
    ride.departureTime = time;
    await rejectsWith(publishSelectedRoute(ride, driver), 400, /departureTime/);
  }
});

test('publish: a valid ride without a logged-in user -> 401', async () => {
  await rejectsWith(publishSelectedRoute(validRide(), {}), 401, /user ID is missing/);
});

test('publish: logged-in user must have a name -> 400', async () => {
  await rejectsWith(publishSelectedRoute(validRide(), { sub: 'driver-1' }), 400, /name is missing/);
});

// ----------------------------------------------------------------------------
// Searching for rides (FR-27, FR-28)
// ----------------------------------------------------------------------------

const validSearch = () => ({
  pickup: { latitude: 6.0535, longitude: 80.217 },
  dropoff: { latitude: 6.9271, longitude: 79.8612 },
  seats: 1,
  departureDate: '2026-12-20',
});

test('search: pickup and drop-off are required', async () => {
  await rejectsWith(searchRoutes({ pickup: validSearch().pickup }), 400, /pickup and dropoff/);
});

test('search: invalid pickup or drop-off coordinates -> 400', async () => {
  const s = validSearch();
  s.dropoff.longitude = 500;
  await rejectsWith(searchRoutes(s), 400, /coordinates are invalid/);
});

test('search: requested seats must be from 1 to 20', async () => {
  const s = validSearch();
  s.seats = 0;
  await rejectsWith(searchRoutes(s), 400, /seats/);
});

test('search: search distance must be between 1 m and 50 km', async () => {
  const s = validSearch();
  s.maxDistanceMeters = 60000;
  await rejectsWith(searchRoutes(s), 400, /maxDistanceMeters/);
});

test('search: date must be a valid YYYY-MM-DD date', async () => {
  const s = validSearch();
  s.departureDate = 'tomorrow';
  await rejectsWith(searchRoutes(s), 400, /departureDate/);
});

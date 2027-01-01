import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBookingSchema } from '../src/validators/bookingValidator.js';
import { toBookingResponse } from '../src/utils/bookingMapper.js';
import { enrichDriverBooking, enrichDriverBookings } from '../src/services/driverBookingViewService.js';

test('request validator keeps independent journey locations, notes and unknown metrics', () => {
  const point = (name, latitude) => ({ name, latitude, longitude: 79 });
  const payload = {
    rideId: 'ride', requestedSeats: 2, note: '  Meet at gate  ',
    passengerJourney: { origin: point('Home', 6.9), destination: point('Work', 7.1) },
    matchedJourney: {
      matchId: 'ride', pickupPoint: point('Pickup', 6.91), dropoffPoint: point('Dropoff', 7.09),
      pickupMode: 'WALK_TO_ROUTE', dropoffMode: 'DRIVER_DETOUR',
      pickupWalkDistanceM: 0,
    },
    requestedTravel: { date: '2027-01-12', time: null, timezone: 'Asia/Colombo' },
    expectedFare: { perSeat: '250.25', currency: 'LKR' },
  };
  const parsed = createBookingSchema.parse(payload);
  assert.equal(parsed.note, 'Meet at gate');
  assert.equal(parsed.matchedJourney.pickupWalkDistanceM, 0);
  assert.equal(parsed.matchedJourney.extraDistanceM, null);
  assert.equal(parsed.passengerJourney.origin.name, 'Home');
  assert.equal(parsed.matchedJourney.pickupPoint.name, 'Pickup');
  assert.equal(createBookingSchema.safeParse({ ...payload, requestedTravel: { date: '2027-02-31', timezone: 'invalid' } }).success, false);
});

test('booking mapper preserves the saved quote and date and legacy unknown fields', () => {
  const mapped = toBookingResponse({ requested_seats: 3, fare_per_seat: '250.25', fare_currency: 'LKR',
    requested_travel_date: '2027-01-12', requested_travel_time: '08:30:00', requested_travel_timezone: 'Asia/Colombo' });
  assert.deepEqual(mapped.fare, { perSeat: '250.25', total: '750.75', currency: 'LKR' });
  assert.equal(mapped.requestedTravel.time, '08:30');
  assert.equal(toBookingResponse({}).fare, null);
});

test('driver enrichment maps the correct passenger for each booking and tolerates unavailable ride', async (t) => {
  const passengerId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const otherId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
  const old = process.env.RIDE_SERVICE_URL;
  const oldSkip = process.env.DEV_SKIP_RIDE_SERVICE;
  process.env.RIDE_SERVICE_URL = '';
  process.env.DEV_SKIP_RIDE_SERVICE = 'true';
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    calls.push(JSON.parse(options.body).userIds);
    return { ok: true, json: async () => ({ data: [
      { id: otherId, name: 'Other', email: 'private' },
      { id: passengerId, name: 'Passenger', emailVerified: true, rating: { average: 4, count: 2 } }
    ] }) };
  });
  try {
    const booking = { bookingId: 'one', passengerId, rideId: 'route', driverId: 'driver' };
    const list = await enrichDriverBookings([booking, { ...booking, bookingId: 'two', passengerId: otherId }]);
    assert.deepEqual(calls[0], [passengerId, otherId]);
    assert.equal(list[0].passenger.name, 'Passenger');
    assert.equal(list[1].passenger.name, 'Other');
    assert.equal('email' in list[1].passenger, false);
    const detail = await enrichDriverBooking(booking);
    assert.equal(detail.passenger.rating.count, 2);
    assert.equal(detail.ride, null);
    assert.equal(detail.availability.ride, 'UNAVAILABLE');
  } finally {
    if (old == null) delete process.env.RIDE_SERVICE_URL; else process.env.RIDE_SERVICE_URL = old;
    if (oldSkip == null) delete process.env.DEV_SKIP_RIDE_SERVICE; else process.env.DEV_SKIP_RIDE_SERVICE = oldSkip;
  }
});

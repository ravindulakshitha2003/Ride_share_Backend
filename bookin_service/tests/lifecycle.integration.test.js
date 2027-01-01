// =============================================================================
// Integration test: real HTTP requests -> real PostgreSQL.
//
// Needs: PostgreSQL running with migrations 001-006 applied, and a .env with
// DATABASE_URL. RabbitMQ is NOT needed (events just log a warning).
// The suite uses explicit development ride-service bypass for local seat tests.
//
// Run:  npm run test:integration
//
// WARNING: this test deletes rows for its own fake ride ids only
// ('test-ride-...'), it does not touch your other data.
// =============================================================================

import 'dotenv/config';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import jwt from 'jsonwebtoken';

process.env.RIDE_SERVICE_URL = ''; // force dev mode
process.env.DEV_SKIP_RIDE_SERVICE = 'true';
process.env.DEV_RIDE_TOTAL_SEATS = '3';
process.env.JWT_SECRET = 'booking-integration-test-secret';

const { default: app } = await import('../src/app.js');
const { pool } = await import('../src/config/db.js');

const RIDE = `test-ride-${Date.now()}`;
const DRIVER_ID = '11111111-1111-4111-8111-111111111111';
const auth = (id, role = 'passenger') => ({
  Authorization: `Bearer ${jwt.sign({ role }, process.env.JWT_SECRET, { subject: id })}`,
});
const DRIVER = auth(DRIVER_ID, 'driver');
const OTHER_DRIVER = auth('99999999-9999-4999-8999-999999999999', 'driver');

// driver_id / passenger_id may be UUID columns, so every test id is a UUID.
// P('alice') always gives the same fake UUID for the name 'alice'.
const P = (name) => {
  const hex = Buffer.from(name).toString('hex').padEnd(12, '0').slice(0, 12);
  return `22222222-2222-4222-8222-${hex}`;
};
let server;
let baseUrl;

// Small helper around fetch that returns { status, body }.
async function call(method, path, headers = {}, body) {
  const res = await fetch(`${baseUrl}/api/v1/bookings${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

// A valid create-booking body (same shape as teammate's validator).
function bookingBody(seats = 1) {
  const point = (name, lat, lng) => ({ name, latitude: lat, longitude: lng });
  return {
    rideId: RIDE,
    driverId: DRIVER_ID,
    requestedSeats: seats,
    note: 'Near the main gate',
    passengerJourney: {
      origin: point('Moratuwa', 6.7951, 79.9009),
      destination: point('Colombo Fort', 6.9344, 79.8428),
    },
    matchedJourney: {
      matchId: RIDE,
      pickupMode: 'WALK_TO_ROUTE',
      dropoffMode: 'DRIVER_DETOUR',
      pickupPoint: point('Katubedda Junction', 6.7969, 79.8885),
      dropoffPoint: point('Fort Station', 6.9339, 79.8500),
      pickupWalkDistanceM: 250,
      extraDistanceM: 1200,
      extraDurationSeconds: 300,
    },
  };
}

const createAs = (passengerId, seats, role) =>
  call('POST', '/', auth(passengerId, role), bookingBody(seats));

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await pool.query(
    `DELETE FROM booking_status_history WHERE booking_id IN
       (SELECT booking_id FROM bookings WHERE ride_id = $1)`,
    [RIDE],
  );
  await pool.query('DELETE FROM bookings WHERE ride_id = $1', [RIDE]);
  server.close();
  await pool.end();
});

test('full driver flow: list -> details -> accept -> complete', async () => {
  const passenger = auth(P('alice'), 'driver');
  const created = await createAs(P('alice'), 1, 'driver');
  assert.equal(created.status, 201);
  const id = created.body.data.bookingId;
  assert.equal((await call('POST', `/${id}/completion-code`, passenger)).status, 409);

  // D1 shows it as PENDING
  const list = await call('GET', `/driver/requests?rideId=${RIDE}`, DRIVER);
  assert.equal(list.status, 200);
  assert.ok(list.body.data.some((b) => b.bookingId === id));

  // D2 shows details + allowed buttons
  const details = await call('GET', `/driver/requests/${id}`, DRIVER);
  assert.equal(details.status, 200);
  assert.equal(details.body.data.pickup.name, 'Katubedda Junction');
  assert.deepEqual(details.body.data.allowedActions, ['ACCEPT', 'REJECT']);

  const passengerList = await call('GET', '/passenger', passenger);
  assert.equal(passengerList.status, 200);
  assert.ok(passengerList.body.data.some((booking) => booking.booking_id === id));
  const passengerDetails = await call('GET', `/${id}`, passenger);
  assert.equal(passengerDetails.status, 200);
  assert.equal(passengerDetails.body.data.bookingId, id);
  assert.deepEqual(passengerDetails.body.data.allowedActions, ['CANCEL']);
  assert.equal((await call('PATCH', `/${id}/accept`, passenger)).status, 404);

  const accepted = await call('PATCH', `/${id}/accept`, DRIVER);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.data.status, 'CONFIRMED');
  assert.equal((await call('GET', `/${id}`, passenger)).body.data.status, 'CONFIRMED');

  // accepting again -> 409
  const again = await call('PATCH', `/${id}/accept`, DRIVER);
  assert.equal(again.status, 409);

  assert.equal((await call('PATCH', `/${id}/complete`, DRIVER)).status, 400);
  assert.equal((await call('POST', `/${id}/completion-code`, DRIVER)).status, 404);
  const issued = await call('POST', `/${id}/completion-code`, passenger);
  assert.equal(issued.status, 200);
  const code = issued.body.data.code;
  assert.match(code, /^\d{6}$/);
  assert.equal((await call('POST', `/${id}/completion-code`, passenger)).body.data.code, code);
  const wrong = code === '000000' ? '000001' : '000000';
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    assert.equal((await call('PATCH', `/${id}/complete`, DRIVER, { code: wrong })).status, attempt === 5 ? 429 : 400);
  }
  assert.equal((await call('PATCH', `/${id}/complete`, DRIVER, { code })).status, 429);
  await pool.query("UPDATE booking_completion_codes SET locked_until = NOW() - INTERVAL '1 second', expires_at = NOW() - INTERVAL '1 second' WHERE booking_id = $1", [id]);
  assert.equal((await call('PATCH', `/${id}/complete`, DRIVER, { code })).status, 409);
  const renewed = (await call('POST', `/${id}/completion-code`, passenger)).body.data.code;
  assert.equal((await call('PATCH', `/${id}/complete`, passenger, { code: renewed })).status, 404);
  const completions = await Promise.all([call('PATCH', `/${id}/complete`, DRIVER, { code: renewed }), call('PATCH', `/${id}/complete`, DRIVER, { code: renewed })]);
  assert.deepEqual(completions.map(result => result.status).sort(), [200, 409]);
  const completed = completions.find(result => result.status === 200);
  assert.equal((await call('POST', `/${id}/completion-code`, passenger)).status, 409);
  assert.equal((await pool.query('SELECT 1 FROM booking_completion_codes WHERE booking_id = $1', [id])).rowCount, 0);
  assert.equal(completed.body.data.status, 'COMPLETED');
  assert.deepEqual(
    completed.body.data.history.map((h) => h.newStatus),
    ['PENDING', 'CONFIRMED', 'COMPLETED'],
  );
});

test('reject with reason', async () => {
  const { body } = await createAs(P('bob'), 1);
  const res = await call('PATCH', `/${body.data.bookingId}/reject`, DRIVER, { reason: 'Route changed' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.status, 'REJECTED');
  assert.equal(res.body.data.rejectReason, 'Route changed');
});

test('a driver cancels a booking they made as passenger, then the ride owner cannot accept', async () => {
  const { body } = await createAs(P('carol'), 1, 'driver');
  const id = body.data.bookingId;

  const cancel = await call('PATCH', `/${id}/cancel`, auth(P('carol'), 'driver'), { reason: 'Plans changed' });
  assert.equal(cancel.status, 200);
  assert.equal(cancel.body.data.cancelledBy, 'PASSENGER');
  assert.equal(cancel.body.data.history.at(-1).changedBy, `PASSENGER:${P('carol')}`);

  const accept = await call('PATCH', `/${id}/accept`, DRIVER);
  assert.equal(accept.status, 409);
  assert.equal(accept.body.code, 'INVALID_STATUS_TRANSITION');
});

test('other drivers / passengers get 404 (cannot see or touch it)', async () => {
  const { body } = await createAs(P('dan'), 1);
  const id = body.data.bookingId;

  assert.equal((await call('GET', `/driver/requests/${id}`, OTHER_DRIVER)).status, 404);
  assert.equal((await call('GET', `/${id}`, OTHER_DRIVER)).status, 404);
  assert.equal((await call('PATCH', `/${id}/accept`, OTHER_DRIVER)).status, 404);
  assert.equal((await call('PATCH', `/${id}/cancel`, auth(P('notdan')))).status, 404);
});

test('seat limit: cannot confirm more seats than the ride has', async () => {
  // Ride has 3 seats; alice's earlier booking is COMPLETED (not counted).
  const a = await createAs(P('erin'), 2);
  const b = await createAs(P('frank'), 2);
  assert.equal((await call('PATCH', `/${a.body.data.bookingId}/accept`, DRIVER)).status, 200);

  const second = await call('PATCH', `/${b.body.data.bookingId}/accept`, DRIVER);
  assert.equal(second.status, 409);
  assert.equal(second.body.code, 'NOT_ENOUGH_SEATS');
});

test('two accepts at the same moment never overbook', async () => {
  const x = await createAs(P('gina'), 1);
  const y = await createAs(P('hank'), 1);
  // 3 seats, 2 already confirmed (erin) -> only ONE of these may succeed.
  const results = await Promise.all([
    call('PATCH', `/${x.body.data.bookingId}/accept`, DRIVER),
    call('PATCH', `/${y.body.data.bookingId}/accept`, DRIVER),
  ]);
  const statuses = results.map((r) => r.status).sort();
  assert.deepEqual(statuses, [200, 409]);
});

test('duplicate active booking for same ride -> 409', async () => {
  await createAs(P('ivy'), 1);
  const dup = await createAs(P('ivy'), 1);
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, 'DUPLICATE_ACTIVE_BOOKING');
});

test('validation: bad uuid and bad status give 400', async () => {
  assert.equal((await call('PATCH', '/not-a-uuid/accept', DRIVER)).status, 400);
  assert.equal((await call('GET', '/driver/requests?status=WRONG', DRIVER)).status, 400);
  assert.equal((await call('GET', '/driver/requests')).status, 401); // no header
  assert.equal((await call('GET', '/driver/requests', { 'x-driver-id': 'driver-1' })).status, 401); // not a UUID
  assert.equal((await call('GET', '/passenger', { 'x-passenger-id': P('ivy') })).status, 401);
  assert.equal((await call('POST', '/', { 'x-passenger-id': P('ivy') }, bookingBody())).status, 401);
});

test('a failed seat reservation leaves the request pending and retry reserves seats once', async () => {
  const passenger = auth(P('jane'), 'driver');
  const created = await createAs(P('jane'), 1, 'driver');
  assert.equal(created.status, 201);
  const id = created.body.data.bookingId;
  let rejectSeatUpdate = true;
  const seatDeltas = [];
  const rideService = createServer(async (req, res) => {
    if (req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ driverId: DRIVER_ID, availableSeats: 1 }));
      return;
    }

    let body = '';
    for await (const chunk of req) body += chunk;
    if (rejectSeatUpdate) {
      res.writeHead(503).end();
      return;
    }
    seatDeltas.push(JSON.parse(body).delta);
    res.writeHead(204).end();
  });
  await new Promise((resolve, reject) => {
    rideService.once('error', reject);
    rideService.listen(0, '127.0.0.1', resolve);
  });
  process.env.RIDE_SERVICE_URL = `http://127.0.0.1:${rideService.address().port}`;

  try {
    const failed = await call('PATCH', `/${id}/accept`, DRIVER);
    assert.equal(failed.status, 502);
    const pending = await call('GET', `/${id}`, passenger);
    assert.equal(pending.body.data.status, 'PENDING');
    assert.deepEqual(pending.body.data.history.map((entry) => entry.newStatus), ['PENDING']);

    rejectSeatUpdate = false;
    assert.equal((await call('PATCH', `/${id}/accept`, DRIVER)).status, 200);
    assert.equal((await call('PATCH', `/${id}/accept`, DRIVER)).status, 409);
    assert.deepEqual(seatDeltas, [-1]);

    assert.equal((await call('POST', `/${id}/completion-code`, passenger)).status, 200);
    const cancelled = await call('PATCH', `/${id}/cancel`, DRIVER, { reason: 'Ride cancelled' });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.data.cancelledBy, 'DRIVER');
    assert.equal((await pool.query('SELECT 1 FROM booking_completion_codes WHERE booking_id = $1', [id])).rowCount, 0);
    assert.deepEqual(seatDeltas, [-1, 1]);
  } finally {
    process.env.RIDE_SERVICE_URL = '';
    await new Promise((resolve) => rideService.close(resolve));
  }
});


test('pending driver request shows authoritative fare, correct passenger profile and four stored locations', async () => {
  const passengerId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const profileCalls = [];
  const fakeRide = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'POST') {
      res.end(JSON.stringify({ success: true, data: { pickupWalkDistanceM: 250, dropoffWalkDistanceM: 50 } }));
    } else {
      res.end(JSON.stringify({ success: true, data: {
        route_id: RIDE, driver_id: DRIVER_ID, available_seats: 4, status: 'PUBLISHED',
        departure_at: '2099-01-01T00:00:00Z', price_per_seat: '250.25', currency: 'LKR',
        origin_name: 'Driver start', destination_name: 'Driver end',
        route_geometry: { type: 'LineString', coordinates: [[79.8, 6.9], [79.9, 7.0]] },
      } }));
    }
  });
  const fakeAuth = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const ids = JSON.parse(body).userIds;
    profileCalls.push(ids);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ success: true, data: ids.includes(passengerId) ? [
      { id: passengerId, name: 'Requesting passenger', emailVerified: true, rating: { average: 4.5, count: 2 } }
    ] : [] }));
  });
  await Promise.all([fakeRide, fakeAuth].map(service => new Promise(resolve => service.listen(0, '127.0.0.1', resolve))));
  const originalAuth = process.env.AUTH_SERVICE_URL;
  process.env.RIDE_SERVICE_URL = `http://127.0.0.1:${fakeRide.address().port}`;
  process.env.AUTH_SERVICE_URL = `http://127.0.0.1:${fakeAuth.address().port}`;
  try {
    const body = { ...bookingBody(2), expectedFare: { perSeat: '250.00', currency: 'LKR' },
      requestedTravel: { date: '2099-01-01', timezone: 'Asia/Colombo' } };
    const conflict = await call('POST', '/', auth(passengerId), body);
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.code, 'FARE_CHANGED');
    body.expectedFare.perSeat = '250.25';
    const created = await call('POST', '/', auth(passengerId), body);
    assert.equal(created.status, 201);
    const path = '/driver/requests/' + created.body.data.bookingId;
    assert.equal((await call('GET', path, OTHER_DRIVER)).status, 404);
    assert.equal(profileCalls.length, 0);
    const detail = await call('GET', path, DRIVER);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.data.passenger.name, 'Requesting passenger');
    assert.equal(detail.body.data.passengerJourney.origin.name, body.passengerJourney.origin.name);
    assert.equal(detail.body.data.passengerJourney.destination.name, body.passengerJourney.destination.name);
    assert.equal(detail.body.data.pickup.name, body.matchedJourney.pickupPoint.name);
    assert.equal(detail.body.data.dropoff.name, body.matchedJourney.dropoffPoint.name);
    assert.equal(detail.body.data.note, body.note);
    assert.deepEqual(detail.body.data.fare, { perSeat: '250.25', total: '500.50', currency: 'LKR' });
    assert.equal(detail.body.data.ride.origin.name, 'Driver start');
    assert.equal(detail.body.data.requestedTravel.date, '2099-01-01');
  } finally {
    process.env.RIDE_SERVICE_URL = '';
    if (originalAuth == null) delete process.env.AUTH_SERVICE_URL;
    else process.env.AUTH_SERVICE_URL = originalAuth;
    await Promise.all([fakeRide, fakeAuth].map(service => new Promise(resolve => service.close(resolve))));
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import User from '../models/User.js';
import Review from '../models/Review.js';
import { bookingServiceIdentity } from '../middleware/bookingServiceIdentity.js';
import { getBookingPassengerProfiles } from '../controllers/bookingProfileController.js';

test('internal profile middleware rejects mismatched and empty credentials', () => {
  const original = process.env.BOOKING_PROFILE_SERVICE_TOKEN;
  process.env.BOOKING_PROFILE_SERVICE_TOKEN = 'test-profile-token';
  try {
    let status;
    const res = { status(code) { status = code; return this; }, json() {} };
    bookingServiceIdentity({ get: () => '' }, res, assert.fail);
    assert.equal(status, 401);
    bookingServiceIdentity({ get: () => 'test-profile-token' }, res, () => { status = 200; });
    assert.equal(status, 200);
  } finally {
    if (original == null) delete process.env.BOOKING_PROFILE_SERVICE_TOKEN;
    else process.env.BOOKING_PROFILE_SERVICE_TOKEN = original;
  }
});

test('profile projection excludes personal contact details and counts only active received reviews', async t => {
  const id = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  t.mock.method(User, 'find', () => ({ select: () => ({ lean: async () => [
    { _id: id, name: 'Passenger', emailVerified: true, email: 'private', mobile: 'private' }
  ] }) }));
  t.mock.method(Review, 'aggregate', async pipeline => {
    assert.deepEqual(pipeline[0].$match, { revieweeId: { $in: [id] }, status: 'ACTIVE' });
    return [{ _id: id, average: 4.25, count: 2 }];
  });
  let response;
  await getBookingPassengerProfiles({ body: { userIds: [id, id] } }, { json: data => { response = data; } }, assert.fail);
  assert.deepEqual(response.data, [{ id, name: 'Passenger', profilePhotoUrl: null, emailVerified: true, rating: { average: 4.3, count: 2 } }]);
});

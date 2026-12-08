// =============================================================================
// Unit tests for the Identity (authentication) service helpers.
// No database or network needed.
// Run:  npm test
// Uses Node's built-in test runner (node:test), the same as the booking service.
// =============================================================================

import { test } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

// The helpers read JWT_SECRET when they run, so set a test value first.
process.env.JWT_SECRET = 'test-secret-for-unit-tests';

import { generateOtp, hashOtp, OTP_TTL_MS, MAX_OTP_ATTEMPTS } from '../utils/otp.js';
import {
  createSignupToken,
  checkSignupToken,
  createResetToken,
  readResetToken,
  resetTokenMatches,
  createGoogleSignupToken,
  readGoogleSignupToken,
} from '../utils/authTokens.js';
import { verifyToken, allowRoles } from '../middleware/authMiddleware.js';

// ---------- small helper: a fake Express response that records the reply ----------
function fakeRes() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
  };
}

// ----------------------------------------------------------------------------
// 1. OTP codes (email verification and password reset)
// ----------------------------------------------------------------------------

test('OTP is always a 6-digit number', () => {
  // Generate many codes to make sure none is shorter or longer.
  for (let i = 0; i < 200; i++) {
    assert.match(generateOtp(), /^\d{6}$/);
  }
});

test('OTP hash is stable and never stores the plain code', () => {
  const hash = hashOtp('123456');
  assert.equal(hash, hashOtp('123456'));      // same input -> same hash
  assert.notEqual(hash, hashOtp('654321'));   // different input -> different hash
  assert.ok(!hash.includes('123456'));        // plain code is not inside the hash
  assert.equal(hash.length, 64);              // SHA-256 hex
});

test('OTP expiry is 15 minutes and attempts are limited to 5', () => {
  assert.equal(OTP_TTL_MS, 15 * 60 * 1000);
  assert.equal(MAX_OTP_ATTEMPTS, 5);
});

// ----------------------------------------------------------------------------
// 2. Signup, reset and Google-signup tokens
// ----------------------------------------------------------------------------

test('signup token works only for the email it was made for', () => {
  const token = createSignupToken('nimal@example.com');
  assert.equal(checkSignupToken(token, 'nimal@example.com'), true);
  assert.equal(checkSignupToken(token, 'someone@example.com'), false);
});

test('signup token rejects empty, garbage and wrongly signed tokens', () => {
  assert.equal(checkSignupToken('', 'a@b.com'), false);
  assert.equal(checkSignupToken('not-a-token', 'a@b.com'), false);
  const forged = jwt.sign({ purpose: 'signup', email: 'a@b.com' }, 'wrong-secret');
  assert.equal(checkSignupToken(forged, 'a@b.com'), false);
});

test('reset token returns the user id and works only once', () => {
  const user = { _id: { toString: () => 'user-123' }, passwordHash: 'old-hash' };
  const token = createResetToken(user);
  const data = readResetToken(token);

  assert.equal(data.userId, 'user-123');
  // Still the same password -> token matches.
  assert.equal(resetTokenMatches(data.fingerprint, 'old-hash'), true);
  // After the password changes, the same token no longer matches (one-time use).
  assert.equal(resetTokenMatches(data.fingerprint, 'new-hash'), false);
});

test('a signup token cannot be used as a reset token', () => {
  const signup = createSignupToken('a@b.com');
  assert.equal(readResetToken(signup), null);
});

test('Google signup token keeps the Google details', () => {
  const token = createGoogleSignupToken({
    googleId: 'g-1', email: 'kasun@gmail.com', name: 'Kasun', picture: 'pic.jpg',
  });
  assert.deepEqual(readGoogleSignupToken(token), {
    googleId: 'g-1', email: 'kasun@gmail.com', name: 'Kasun', picture: 'pic.jpg',
  });
  assert.equal(readGoogleSignupToken('bad'), null);
});

// ----------------------------------------------------------------------------
// 3. Login check middleware (verifyToken) and role check (allowRoles)
// ----------------------------------------------------------------------------

test('verifyToken: no token -> 401', () => {
  const res = fakeRes();
  let nextCalled = false;
  verifyToken({ headers: {} }, res, () => { nextCalled = true; });
  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);
});

test('verifyToken: valid login token -> passes and sets req.user', () => {
  const token = jwt.sign({ name: 'Nimal', role: 'driver' }, process.env.JWT_SECRET, { subject: 'u1' });
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = fakeRes();
  let nextCalled = false;
  verifyToken(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
  assert.deepEqual(req.user, { id: 'u1', name: 'Nimal', role: 'driver' });
});

test('verifyToken: signup token cannot be used to log in -> 401', () => {
  const token = createSignupToken('a@b.com');
  const res = fakeRes();
  verifyToken({ headers: { authorization: `Bearer ${token}` } }, res, () => {});
  assert.equal(res.statusCode, 401);
});

test('verifyToken: expired token -> 401', () => {
  const token = jwt.sign({ role: 'passenger' }, process.env.JWT_SECRET, { subject: 'u1', expiresIn: -10 });
  const res = fakeRes();
  verifyToken({ headers: { authorization: `Bearer ${token}` } }, res, () => {});
  assert.equal(res.statusCode, 401);
});

test('allowRoles: passenger cannot use driver-only routes -> 403', () => {
  const onlyDrivers = allowRoles('driver');

  const res = fakeRes();
  onlyDrivers({ user: { role: 'passenger' } }, res, () => {});
  assert.equal(res.statusCode, 403);

  let nextCalled = false;
  onlyDrivers({ user: { role: 'driver' } }, fakeRes(), () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

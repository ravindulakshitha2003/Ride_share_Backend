---
name: backend-testing-and-verification
description: Testing strategies, unit testing state machines, integration testing database lifecycles, and verification workflows using Node.js built-in test runner.
---

# Backend Testing & Verification Skill

## 1. Purpose of the Skill
This skill defines testing standards, test suite architecture, and verification workflows across backend services using Node.js's built-in test runner (`node:test`) and assertion library (`node:assert/strict`).

---

## 2. When to Use the Skill
- Writing unit tests for business logic, status transitions, validation schemas, or utilities.
- Writing integration tests for database operations, API endpoints, or repository queries.
- Verifying bug fixes or regressions before committing changes.
- Executing automated test suites across backend microservices.

---

## 3. Existing Project Architecture & Testing Conventions

The project avoids heavy test runners (like Jest or Mocha) in favor of the lightweight, zero-dependency Node.js native test runner:

- **Runner**: `node --test` (available in Node.js 18+).
- **Assertions**: `node:assert/strict`.
- **Test Scripts (`package.json`)**:
  ```json
  "scripts": {
    "test:unit": "node --test tests/bookingStatus.test.js",
    "test:integration": "node --test --test-concurrency=1 tests/lifecycle.integration.test.js",
    "test": "npm run test:unit"
  }
  ```

### Two-Tier Testing Strategy:
1. **Unit Tests (`tests/*.test.js`)**:
   - Pure, isolated in-memory tests.
   - Zero database, zero network, zero external mocks needed.
   - Fast execution (<100ms).
   - Primary target: Domain state machines (e.g. `domain/bookingStatus.js`), utility mappers, and validation logic.
2. **Integration Tests (`tests/*.integration.test.js`)**:
   - Tests full request/response lifecycles against a real database.
   - Uses `--test-concurrency=1` to prevent database deadlock and dirty reads.
   - Verifies SQL queries, transactions, row locks, and foreign key constraints.

---

## 4. Step-by-Step Development Workflow

### Step 4.1: Writing a Pure Unit Test
In `tests/<module>.test.js`:
```javascript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BookingStatus,
  ActorRole,
  BookingAction,
  resolveTransition
} from '../src/domain/bookingStatus.js';

test('driver can accept a PENDING booking', () => {
  const nextStatus = resolveTransition(
    BookingAction.ACCEPT,
    ActorRole.DRIVER,
    BookingStatus.PENDING
  );
  assert.equal(nextStatus, BookingStatus.CONFIRMED);
});

test('passenger cannot accept a booking (returns 403)', () => {
  assert.throws(
    () => resolveTransition(BookingAction.ACCEPT, ActorRole.PASSENGER, BookingStatus.PENDING),
    { status: 403 }
  );
});

test('cannot accept an already cancelled booking (returns 409)', () => {
  assert.throws(
    () => resolveTransition(BookingAction.ACCEPT, ActorRole.DRIVER, BookingStatus.CANCELLED),
    { status: 409 }
  );
});
```

### Step 4.2: Writing an Integration Test
In `tests/<module>.integration.test.js`:
```javascript
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/config/db.js';
import * as service from '../src/services/bookingLifecycleService.js';

let testBookingId;

before(async () => {
  // Clean up or seed test data
  await pool.query('DELETE FROM bookings WHERE passenger_id = $1', ['test-passenger']);
  const res = await pool.query(`
    INSERT INTO bookings (passenger_id, ride_id, driver_id, status, requested_seats, ...)
    VALUES ('test-passenger', 'ride-1', 'driver-1', 'PENDING', 2, ...)
    RETURNING booking_id
  `);
  testBookingId = res.rows[0].booking_id;
});

after(async () => {
  // Teardown test artifacts
  await pool.query('DELETE FROM bookings WHERE booking_id = $1', [testBookingId]);
  await pool.end();
});

test('full lifecycle: driver accepts pending booking', async () => {
  const updated = await service.acceptBooking(testBookingId, { id: 'driver-1', role: 'DRIVER' });

  assert.equal(updated.status, 'CONFIRMED');

  // Verify in database directly
  const { rows } = await pool.query('SELECT status FROM bookings WHERE booking_id = $1', [testBookingId]);
  assert.equal(rows[0].status, 'CONFIRMED');
});
```

---

## 5. Coding Standards & Conventions

- **Strict Assertions**: Always use `assert.equal()`, `assert.deepEqual()`, and `assert.throws()` from `node:assert/strict`.
- **Descriptive Test Names**: State the actor, the action, and the expected outcome in plain English:
  - Good: `'driver cannot cancel a PENDING booking without rejecting (409)'`
  - Bad: `'test cancel'`
- **Error Assertions**: When asserting exceptions, verify both the status code and error details where applicable:
  ```javascript
  assert.throws(
    () => functionThatFails(),
    (err) => err.status === 400 && err.code === 'VALIDATION_ERROR'
  );
  ```

---

## 6. Important Implementation Rules

1. **Always Set Concurrency to 1 for Integration Tests**: Database tests running in parallel will collide on shared rows and foreign keys. Use `--test-concurrency=1`.
2. **Never Leave Orphan Connections**: In integration tests, always close connection pools in an `after()` hook (`await pool.end()`), otherwise the test process will hang.
3. **Isolate Domain Logic**: Extract business rules into pure JavaScript functions with no dependencies on Express `req`/`res` or database clients, making them 100% unit-testable in milliseconds.

---

## 7. Common Mistakes to Avoid

- **Mocking the Entire Database for Integration Tests**: Mocking `pg` or `mongoose` entirely in integration tests tests your mock rather than the real SQL queries or constraints. Test against a real local test DB whenever possible.
- **Flaky Timestamp Comparisons**: Comparing timestamps with exact string equality (`assert.equal(res.createdAt, new Date().toISOString())`) fails due to millisecond discrepancies. Compare order (`Date.parse(a) <= Date.parse(b)`) instead.

---

## 8. Verification Workflow Before Merging

Before submitting any code changes:
1. Run unit test suite:
   ```bash
   npm run test:unit
   ```
2. Run integration test suite (if database is running):
   ```bash
   npm run test:integration
   ```
3. Test the service health endpoint:
   ```bash
   curl http://localhost:<PORT>/health
   ```

---
name: add-backend-endpoint
description: Step-by-step recipe for adding a REST endpoint to a Share-Ride backend service (route, auth middleware, zod validation, controller, service, repository or mongoose model, error handling, response format, Postman test). Use whenever creating or changing an API in Ride_share_Backend.
---

# Adding a backend endpoint

First decide **which service owns the data** (see `backend-structure`). Then follow the layout of that service.
The steps below use the `bookin_service` layered pattern, which is the team's reference.

## 1. Route — `src/routes/<resource>Routes.js`
```js
// GET /api/v1/bookings/driver/requests  -> list a driver's incoming requests
router.get('/driver/requests', driverIdentity, listDriverRequestsController);
```
- Every route that touches user data gets an **auth middleware** (`driverIdentity`, `passengerIdentity`, `verifyToken`, `requireAuth`, `authenticateToken` — use the one already in that service).
- **Order matters**: register fixed paths (`/driver/requests`) **before** param paths (`/:bookingId`), or Express treats the word as an id.
- Prefix new APIs with `/api/v1/<resource>` (booking and rideshare already do; auth uses `/api/<resource>`).

## 2. Validation — `src/validators/<resource>Validator.js` (zod)
```js
// UUID check gives a clean 400 instead of a PostgreSQL 500
export const bookingIdParamSchema = z.object({
  bookingId: z.string().uuid('bookingId must be a valid UUID'),
});
// query strings arrive as strings -> z.coerce
export const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
```
Use the existing `validate(schema, input)` helper — it throws `HttpError(400, 'Invalid request', { code: 'VALIDATION_ERROR', errors: [{ field, message }] })`.
Validate `req.params`, `req.query` **and** `req.body`. Set max lengths on every string (e.g. `reason` ≤ 500).

## 3. Controller — `src/controllers/<resource>Controller.js`
Thin: read `req`, validate, call the service, send the response. Wrap with `asyncHandler` so thrown errors reach the error handler.
```js
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const acceptBookingController = asyncHandler(async (req, res) => {
  const { bookingId } = validate(bookingIdParamSchema, req.params);
  const booking = await acceptBooking(bookingId, req.user);   // req.user comes from auth middleware
  res.json({ success: true, data: { booking } });
});
```
**Never** read the acting user's id from `req.body` — always from `req.user`.

## 4. Service — `src/services/<resource>Service.js`
Business rules, ownership checks, transactions, events.
- Throw `new HttpError(status, safeMessage, { code })` for expected failures (`utils/httpError.js`; in rideshare it's `AppError(message, statusCode)`).
- Not the owner? Answer **404 `BOOKING_NOT_FOUND`**, not 403, so ids can't be probed.
- Status changes go through `domain/bookingStatus.js` (`resolveTransition`, `getAllowedActions`) — don't scatter `if (status === ...)` checks.
- Multi-step writes: `const client = await pool.connect(); BEGIN ... SELECT ... FOR UPDATE ... COMMIT / ROLLBACK; finally client.release()`.
- Publish RabbitMQ events **after** COMMIT (see `rabbitmq-events`).

## 5. Data access
**PostgreSQL (booking, rideshare)** — `src/repositories/<resource>Repository.js`, SQL only:
```js
const { rows } = await pool.query(
  'SELECT booking_id, status FROM bookings WHERE booking_id = $1', [bookingId]);   // always $1 placeholders
```
- PostGIS points: read with `ST_Y(col::geometry) AS lat, ST_X(col::geometry) AS lng`.
- Map snake_case rows to camelCase in `utils/bookingMapper.js`-style mappers before sending.
- New columns/tables → new migration (see `postgres-migrations`).

**MongoDB (auth, notification)** — mongoose model in `models/<Name>.js`; sensitive fields `select: false` (like `passwordHash`); use `trim`, `maxlength`, `enum`, `unique`/`sparse` as `User.js` does.

## 6. Response format
```json
{ "success": true,  "data": { ... } }
{ "success": false, "message": "Safe text for the user", "code": "MACHINE_CODE", "errors": [{ "field": "x", "message": "..." }] }
```
Status codes: 200 read/update, 201 create, 400 validation, 401 no/bad token, 404 not found/not yours, 409 conflict/invalid transition, 500 unexpected (message is always `Internal server error`).
The booking `errorHandler` already maps PostgreSQL `23505` → 409 and `22P02` → 400.

## 7. Comment the code
Team convention: a header block at the top of each new file explaining what it does, plus short comments on non-obvious lines (see `bookingLifecycleService.js` for the style).

## 8. Test with Postman
For every new endpoint, add a named Postman request:
- **Name**: `<Service> - <Action>` (e.g. `Booking - Accept booking`)
- **URL**: `http://localhost:<port>/api/v1/...`
- **Headers**: `Authorization: Bearer {{token}}`, `Content-Type: application/json`
- **Expected**: the success status + JSON, then also try: no token (401), bad id (400), someone else's id (404).

Pure logic (validators, state machine) → add a `node --test` file in `tests/`.

## 9. Tell the app team
If the mobile app will call it, write the contract (method, path, body, response) in a comment at the top of the matching `api/*.js` file in the app repo — see `api/reviewApi.js` there for the format.

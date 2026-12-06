---
name: backend-security-checklist
description: Security and user-data-privacy checklist for Share-Ride backend code (JWT verification, ownership checks, secrets, SQL injection, uploads, logging). Use before committing any backend change, and when reviewing a teammate's PR. Share-Ride is built for a client, so user data privacy is a hard requirement.
---

# Backend security & privacy checklist

Go through every item before committing. Share-Ride handles real users' names, phone numbers, emails, locations and driver documents for a client.

## Authentication
- [ ] Tokens are checked with **`jwt.verify(token, process.env.JWT_SECRET)`** — never by just base64-decoding the payload. A decoded-but-unverified token can be forged by anyone.
- [ ] The user id comes from the verified token: `payload.sub` (the identity service sets `subject: user._id`). Role is `payload.role` (`driver` | `passenger`).
- [ ] Tokens with a `purpose` claim (`signup`, `reset`, google signup) are **rejected** as login tokens — copy the check in `authentication_service/middleware/authMiddleware.js`.
- [ ] **Never trust ids sent by the client** in headers (`x-passenger-id`, `x-driver-id`, `x-user-id`) or in the body for "who am I". Use `req.user.id`.
- [ ] Service-to-service routes (e.g. rideshare `GET /api/v1/rides/:id`, `PATCH /api/v1/rides/:id/seats`) must not be reachable from the internet: protect them with a shared internal secret header or keep them off the Nginx gateway.

## Authorization
- [ ] Every read/write of a booking, ride, vehicle, review or notification checks that `req.user.id` owns it (or is the other party).
- [ ] Not the owner → **404**, not 403 (don't reveal that the id exists).
- [ ] Role-only actions check the role (`allowRoles('driver')` in auth, `driverIdentity` in booking).

## Input
- [ ] Every param, query and body field is validated (zod in booking/rideshare, manual checks in auth): type, format (UUID / ObjectId), length, enum.
- [ ] SQL uses `$1, $2` placeholders only — no string concatenation with user input.
- [ ] Mongo queries never pass raw `req.body` objects as filters (blocks `{ "$gt": "" }` injection) — pick fields explicitly.
- [ ] Uploads go through the multer middleware with file type and size limits.

## Secrets
- [ ] No secrets, connection strings, API keys or IPs with credentials in code — use `process.env.X`.
- [ ] `.env` is in `.gitignore` (it is, in every service). New env var → add its **name** to `backend-structure`.
- [ ] Passwords hashed with bcrypt; OTP codes stored hashed (`utils/otp.js`); `passwordHash` is `select: false`.

## Responses & logs
- [ ] Responses never include `passwordHash`, OTP hashes, tokens of other users, or another user's email/phone unless the feature needs it (use a `publicUser()`-style mapper).
- [ ] 500 responses say only `Internal server error` — no stack traces or SQL to the client.
- [ ] Don't `console.log` full request bodies, tokens or personal data. Remove debug `console.log(data)` before committing.
- [ ] Rate limits exist on login/OTP/reset routes (`middleware/rateLimiters.js` + Nginx `auth_limit`). Add one for any new endpoint that sends emails or checks codes.

## Known items to fix (as of Dec 2026)
- `bookin_service/src/middleware/passengerIdentity.js` accepts `x-passenger-id` and decodes the JWT **without verifying it**. Replace with `jwt.verify` like `driverIdentity.js`.
- rideshare internal seat/ride routes have no auth.
- `rideshare_service/src/config/env.js`, `middleware/validate.js`, `middleware/auth.js` use CommonJS `require` in an ESM package and are not loaded — the live auth is `middleware/authMiddleware.js`. Don't import the old files.

---
name: backend-structure
description: Map of the Share-Ride backend (4 Node.js microservices, ports, databases, folders, env vars, how to run). Use first whenever working anywhere in Ride_share_Backend, or when unsure which service owns a feature.
---

# Share-Ride backend — structure

Monorepo of **4 independent Node.js (ESM, `"type": "module"`) services** plus an Nginx config.
Each service has its own `package.json`, `node_modules`, `.env` and database. Run `npm install` /
`npm run dev` **inside the service folder**, never at the repo root.

| Folder | Service | Port | Database | Express | Owns |
|---|---|---|---|---|---|
| `authentication_service/` | Identity | 4001 | MongoDB (mongoose) | 5 | register/login, email OTP, Google sign-in, JWT, `/me`, drivers, vehicles (Cloudinary uploads) |
| `rideshare_service/` | Ride / route matching | 4002 (set `PORT`, code default is 5000) | PostgreSQL + PostGIS | 5 | publish route, search matching routes, seats, outbox → RabbitMQ |
| `bookin_service/` | Booking | 5001 | PostgreSQL + PostGIS (`DATABASE_URL`) | 4 | create booking, booking lifecycle (accept/reject/cancel/complete) |
| `Notification_service/` | Notifications | 4003 | MongoDB | 5 | consumes RabbitMQ events, stores notifications, read/unread API |
| `nginx/` | Gateway | 8080 | — | — | proxies `/api/auth`, `/me`, `/api/vehicles`, `/api/drivers` → 4001 and `/api/v1/route-matching` → 4002, with rate limits |

Folder names are historical (`bookin_service`, `Notification_service`). **Do not rename them** — the
mobile app, scripts and teammates depend on them.

## Folder layout per service

Three layouts exist. When adding code, **follow the layout of the service you are in**.

**bookin_service (cleanest — use as the model for new work)**
```
src/
  app.js            express app, CORS, routes, errorHandler
  server.js         connects PostgreSQL + RabbitMQ, then listens
  config/           db.js (pg Pool), rabbitmq.js (publishEvent)
  routes/           URL -> middleware -> controller
  controllers/      read req, validate, call service, send res
  services/         business rules, transactions, events
  repositories/     SQL only ($1 placeholders)
  validators/       zod schemas + validate()
  domain/           pure rules (bookingStatus.js state machine)
  events/           RabbitMQ publishers
  clients/          HTTP calls to other services (rideServiceClient.js)
  middleware/       identity / auth, errorHandler
  utils/            HttpError, mappers (snake_case -> camelCase)
database/migrations/  001_*.sql ... numbered SQL files
tests/              node --test
scripts/dev-no-rabbitmq.js   run without RabbitMQ for Postman testing
```

**rideshare_service** — feature modules: `src/modules/<feature>/<feature>.{routes,controller,service,repository,sql}.js`,
plus `db/pool.js`, `db/migrate.js`, `migrations/`, `workers/outboxWorker.js`, `consumer/`, `utils/AppError.js`, `utils/asyncHandler.js`.

**authentication_service / Notification_service** — flat MVC: `routes/`, `controllers/`, `models/` (mongoose),
`middleware/`, `utils/`. Notification puts it all under `src/`; auth has it at the service root.

## Environment variables (names only — values live in each service's `.env`, never in code)

- **authentication_service**: `PORT MONGO_URI JWT_SECRET JWT_EXPIRES_IN GOOGLE_CLIENT_IDS SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS MAIL_FROM` + Cloudinary keys
- **bookin_service**: `PORT DATABASE_URL JWT_SECRET RABBITMQ_URL RABBITMQ_EXCHANGE RIDE_SERVICE_URL` (+ dev only: `DEV_SKIP_RIDE_SERVICE DEV_DRIVER_ID DEV_RIDE_TOTAL_SEATS`)
- **rideshare_service**: `PORT PG_HOST PG_PORT PG_USER PG_PASSWORD PG_DATABASE JWT_SECRET RABBITMQ_URL RABBITMQ_EXCHANGE OUTBOX_POLL_MS OUTBOX_BATCH_SIZE OUTBOX_MAX_ATTEMPTS APP_TIMEZONE_OFFSET`
- **Notification_service**: `PORT MONGO_URI JWT_SECRET RABBITMQ_URL RABBITMQ_EXCHANGE RABBITMQ_QUEUE`

`JWT_SECRET` **must be identical in all four services** — the identity service signs tokens, the others verify them.
When you add a new env var, add it to this list and tell the team; never commit `.env`.

## Running

```bash
cd <service> && npm install && npm run dev      # nodemon
cd rideshare_service && npm run migrate          # apply pending SQL migrations
cd bookin_service && node scripts/dev-no-rabbitmq.js   # booking without RabbitMQ
cd bookin_service && npm test                    # unit tests (node --test)
```
Every service exposes `GET /health`.

## How the services talk

- **Mobile app → services**: HTTP with `Authorization: Bearer <JWT>` (directly to each port in dev, or via Nginx on 8080).
- **Booking → Ride**: synchronous HTTP (`clients/rideServiceClient.js`, `RIDE_SERVICE_URL`) to read a ride and reserve/release seats.
- **Everything async**: RabbitMQ topic exchange `rideshare.events`. See the `rabbitmq-events` skill.

## Related skills
`add-backend-endpoint`, `postgres-migrations`, `rabbitmq-events`, `backend-security-checklist`.

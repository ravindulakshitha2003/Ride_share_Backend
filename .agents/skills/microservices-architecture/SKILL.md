---
name: microservices-architecture
description: Guidelines and conventions for designing, developing, coordinating, and operating microservices within the Share-Ride distributed system.
---

# Microservices Architecture Skill

## 1. Purpose of the Skill
This skill guides software engineers and AI agents in maintaining, creating, and evolving the distributed microservices architecture of the Share-Ride platform. It enforces service isolation, explicit port allocation, API Gateway routing conventions via Nginx, resilient inter-service HTTP communication, and database-per-service boundaries.

---

## 2. When to Use the Skill
- Adding a new microservice or modifying an existing service boundary.
- Configuring or updating reverse proxy routing in Nginx (`backend/Ride_share_Backend/nginx/nginx.conf`).
- Implementing inter-service synchronous HTTP calls (e.g., Booking Service querying Ride Service).
- Adding or modifying health check endpoints (`/health`).
- Managing service ports, environment configuration, and local multi-service orchestration.

---

## 3. Existing Project Architecture & Service Inventory

The backend is organized into decoupled microservices and a central reverse proxy API Gateway:

| Service Name | Directory | Runtime & Framework | Port | Database | Primary Responsibility |
|---|---|---|---|---|---|
| **API Gateway** | `backend/Ride_share_Backend/nginx` | Nginx 1.31.x | `8080` | None | Reverse proxy, rate limiting, SSL/CORS gateway, route aggregation. |
| **Identity Service** | `backend/Ride_share_Backend/authentication_service` | Node.js (ES Modules), Express 5.2.1 | `4001` | MongoDB (Mongoose) | User signup/login, OTP email verification, driver onboarding, vehicle management, Cloudinary uploads. |
| **Ride-Share Service** | `backend/Ride_share_Backend/rideshare_service` | Node.js (ES Modules), Express 5.3.0 | `4002` | PostgreSQL + PostGIS | Driver route publishing, spatial route matching, intermediate stops, outbox pattern producer. |
| **Notification Service** | `backend/Ride_share_Backend/Notification_service` | Node.js (ES Modules), Express 5.3.0 | `4003` | MongoDB (Mongoose) | RabbitMQ event consumer (`rideshare.events`), push/in-app notification persistence and history. |
| **Booking Service** | `backend/Ride_share_Backend/bookin_service` | Node.js (ES Modules), Express 4.21.2 | `5001` (dev fallback: `5004`) | PostgreSQL + PostGIS | Booking requests, state machine lifecycle (PENDING -> CONFIRMED/REJECTED/CANCELLED/COMPLETED), seat hold coordination. |

### Architecture Principles:
1. **Database-Per-Service**: Services never query or mutate another service's database directly. Booking Service connects exclusively to `Bookingdb` (Postgres); Ride Service connects to its own Postgres instance; Identity & Notification maintain separate MongoDB databases.
2. **Reverse Proxy Single Entry**: The mobile client accesses APIs through the Nginx gateway at `http://<SERVER_IP>:8080/` (or directly per port in decoupled local development).
3. **Decoupled Inter-Service Communication**:
   - **Synchronous (HTTP)**: Used only when an immediate response is required before proceeding (e.g. Booking Service calling Ride Service to verify seat capacity before confirming a booking). Always implement timeout safeguards and fallback mock modes.
   - **Asynchronous (RabbitMQ)**: Used for event notifications, downstream state updates, and fire-and-forget side effects via the `rideshare.events` topic exchange.

---

## 4. Step-by-Step Development Workflow

### Step 4.1: Creating or Extending a Service
1. **Assign Ports & Identity**: Check existing ports (`4001`, `4002`, `4003`, `5001`, `8080`) to prevent port collision.
2. **Setup ESM Configuration**: Define `"type": "module"` in `package.json`. Use explicit `.js` extensions for local module imports.
3. **Health Check Requirement**: Every service MUST implement a lightweight `GET /health` endpoint that returns:
   ```json
   {
     "status": "ok",
     "service": "<service-name>",
     "uptime": 123.45
   }
   ```
4. **Environment Configuration**: Define `.env.example` documenting all required keys (`PORT`, `DATABASE_URL` / `MONGO_URI`, `RABBITMQ_URL`, etc.). Validate required keys at startup before binding the server port.
5. **Nginx Integration**: When exposing new endpoints to clients:
   - Add upstream block in `backend/Ride_share_Backend/nginx/nginx.conf`.
   - Configure a `location` block with `limit_req` and include `proxy_headers.conf`.
   - Add a `/service/health` health check location.

### Step 4.2: Implementing Inter-Service HTTP Clients
When Service A needs data from Service B:
1. Create a dedicated client module under `src/clients/<serviceName>Client.js` (following the pattern in `bookin_service/src/clients/rideServiceClient.js`).
2. Always wrap the external HTTP call in `AbortSignal.timeout(REQUEST_TIMEOUT_MS)` (default 3000ms - 5000ms).
3. Support local mock fallback when the target service URL is unset in `.env`, enabling developers to run and test single services in isolation.
4. Normalize the remote response into a clean internal contract so external API changes affect only the client file.

---

## 5. Coding Standards & Conventions

- **Module System**: Strict ECMAScript Modules (`import` / `export`). Never mix `require()` unless dealing with a legacy CommonJS dependency.
- **Port Naming**: Standardized environment variable `PORT` with fallback default:
  ```javascript
  const PORT = Number(process.env.PORT || 4001);
  ```
- **Listening on 0.0.0.0**: To ensure physical mobile devices on the local Wi-Fi network and Nginx containers can connect, bind to `0.0.0.0`:
  ```javascript
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Service running on port ${PORT}`);
  });
  ```
- **Reverse Proxy Header Trust**: In Express services behind Nginx:
  ```javascript
  app.set('trust proxy', 'loopback');
  ```

---

## 6. Important Implementation Rules

1. **No Shared Database Tables**: Never use SQL cross-database joins or cross-database transactions.
2. **Failure Isolation**: If a downstream service (like Notification or RabbitMQ) is unreachable, core transactions that are already committed (such as booking status updates) must not fail. Log errors with descriptive context.
3. **Clean Teardown / Graceful Shutdown**: Handle `SIGTERM` and `SIGINT` signals to close active database connections and message channels before terminating:
   ```javascript
   process.on('SIGTERM', () => shutdown('SIGTERM'));
   process.on('SIGINT', () => shutdown('SIGINT'));
   ```

---

## 7. Common Mistakes to Avoid

- **Direct Cross-Service Database Queries**: Trying to import a repository or Mongoose model across service boundaries.
- **Missing Request Timeouts**: Calling `fetch()` without an `AbortSignal`, which causes worker threads to hang indefinitely if the target service is frozen.
- **Hardcoding Localhost for Mobile Clients**: Mobile devices cannot resolve `localhost` back to the host machine. Use dynamic host resolution (`Constants.expoConfig?.hostUri`) or gateway configuration.
- **Missing Nginx Body Size Limits**: For services accepting large payloads (such as GeoJSON routes or image uploads), forgetting to increase `client_max_body_size` in `nginx.conf` results in `413 Request Entity Too Large`.

---

## 8. Testing & Verification Requirements

- **Health Endpoint Probing**: Verify every service responds `200 OK` on `/health`.
- **Gateway Forwarding Verification**: Verify routing via Nginx on port `8080`:
  - `curl -i http://localhost:8080/identity/health`
  - `curl -i http://localhost:8080/rideshare/health`
- **Fallback Verification**: Run the service with remote service URLs unset in `.env` to verify mock fallbacks function properly without crashing.

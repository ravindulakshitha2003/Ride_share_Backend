---
name: express-backend-development
description: Standards, layered architecture patterns, validation conventions, and error handling for Express.js backend services.
---

# Express.js Backend Development Skill

## 1. Purpose of the Skill
This skill defines coding standards, layered architectural patterns, error-handling conventions, and request validation techniques across all Express.js microservices in the Share-Ride codebase.

---

## 2. When to Use the Skill
- Creating new API endpoints, routes, controllers, or services in any Node.js/Express service.
- Structuring request validation using Zod.
- Refactoring business logic into service and repository layers.
- Standardizing error responses and status codes.
- Implementing cross-cutting Express middleware (CORS, body parsers, logging).

---

## 3. Existing Project Architecture & Conventions

Across the backend services (`bookin_service`, `rideshare_service`, `authentication_service`), the application follows a strict layered separation of concerns:

```
src/
├── routes/          # Express router definitions (maps paths + HTTP methods to controllers)
├── controllers/     # Request/response orchestration, schema validation, status codes
├── services/        # Business logic, state transitions, transaction management, events
├── repositories/    # Database queries only (SQL / Mongoose), zero HTTP awareness
├── middleware/      # Auth, error handling, rate limiting, file upload hooks
├── utils/           # Error classes (HttpError, AppError), helpers, mappers
└── validators/      # Zod validation schemas
```

### Response Envelopes
Standardized JSON responses used across the project:

- **Successful operations**:
  ```json
  {
    "success": true,
    "message": "Optional human-readable confirmation",
    "data": { ... }
  }
  ```
- **Error responses**:
  ```json
  {
    "success": false,
    "code": "MACHINE_READABLE_CODE",
    "message": "User-friendly error message",
    "errors": [
      { "field": "email", "message": "Invalid email address" }
    ]
  }
  ```

---

## 4. Step-by-Step Development Workflow

### Step 4.1: Define Request Validation Schema (Zod)
In `src/validators/<entity>Validator.js`:
```javascript
import { z } from 'zod';
import { HttpError } from '../utils/httpError.js';

export const createRideSchema = z.object({
  vehicleId: z.string().trim().min(1, 'vehicleId is required'),
  totalSeats: z.coerce.number().int().min(1).max(8),
  departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD'),
  departureTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Must be HH:mm'),
  note: z.string().max(500).optional()
});

export function validate(schema, input) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new HttpError(400, 'Validation failed', {
      code: 'VALIDATION_ERROR',
      errors: parsed.error.issues.map((i) => ({
        field: i.path.join('.'),
        message: i.message,
      })),
    });
  }
  return parsed.data;
}
```

### Step 4.2: Implement the Controller
In `src/controllers/<entity>Controller.js`:
- Controllers must remain thin. Extract parameters, validate, invoke the service, and return HTTP status:
```javascript
import { validate, createRideSchema } from '../validators/rideValidator.js';
import * as rideService from '../services/rideService.js';

export async function createRide(req, res, next) {
  try {
    const validatedData = validate(createRideSchema, req.body);
    const actor = { id: req.user.id, role: req.user.role };

    const result = await rideService.createRide(validatedData, actor);

    return res.status(201).json({
      success: true,
      message: 'Ride published successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}
```

### Step 4.3: Implement the Service
In `src/services/<entity>Service.js`:
- Contains domain rules, coordinates transactions, invokes repositories, triggers asynchronous events:
```javascript
import { HttpError } from '../utils/httpError.js';
import * as rideRepo from '../repositories/rideRepository.js';

export async function createRide(rideData, actor) {
  if (actor.role !== 'DRIVER') {
    throw new HttpError(403, 'Only registered drivers can publish rides', {
      code: 'FORBIDDEN_ROLE',
    });
  }

  return await rideRepo.insertRide({
    ...rideData,
    driverId: actor.id,
  });
}
```

### Step 4.4: Wire the Route
In `src/routes/<entity>Routes.js`:
```javascript
import { Router } from 'express';
import { createRide } from '../controllers/rideController.js';
import { verifyToken } from '../middleware/authMiddleware.js';

const router = Router();

router.post('/', verifyToken, createRide);

export default router;
```

---

## 5. Coding Standards & Error Handling

### Custom Error Class: `HttpError`
Located in `src/utils/httpError.js`:
```javascript
export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = extra.code;
    this.errors = extra.errors;
  }
}
```

### Central Error Handling Middleware
Placed as the final middleware in `src/middleware/errorHandler.js` or `index.js`:
```javascript
export function errorHandler(error, req, res, next) {
  if (error.status && error.status < 500) {
    console.warn(`${req.method} ${req.originalUrl} -> ${error.status} ${error.message}`);
  } else {
    console.error(error);
  }

  if (res.headersSent) {
    return next(error);
  }

  // Handle PostgreSQL unique violations
  if (error.code === '23505') {
    return res.status(409).json({
      success: false,
      code: 'DUPLICATE_ENTRY',
      message: 'A duplicate record already exists.',
    });
  }

  // Handle PostgreSQL UUID format errors
  if (error.code === '22P02') {
    return res.status(400).json({
      success: false,
      code: 'INVALID_ID_FORMAT',
      message: 'One of the provided IDs has an invalid UUID format.',
    });
  }

  // Handle Malformed JSON
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      code: 'INVALID_JSON',
      message: 'Request body contains malformed JSON.',
    });
  }

  return res.status(error.status || 500).json({
    success: false,
    message: error.status ? error.message : 'Internal server error',
    code: error.code,
    errors: error.errors,
  });
}
```

---

## 6. Important Implementation Rules

1. **Never Send Direct DB Objects**: Always map database entities (snake_case columns, internal ids) through a mapper (e.g. `bookingMapper.js`) to produce clean camelCase API contracts.
2. **Never Return 500 for Client Mistakes**: Non-existent entities, bad UUID formats, duplicate submissions, and missing fields must return 400, 404, or 409 status codes with informative error structures.
3. **Handle Express 5 Specifics**: In Express 5 (`rideshare_service` and `authentication_service`), `req.query` is a read-only getter. When mutating validated query parameters, use `Object.defineProperty(req, 'query', { value: ... })`.
4. **Always Forward to `next(error)`**: Never swallow async errors inside controllers without calling `next(error)`. Alternatively use an `asyncHandler` wrapper.

---

## 7. Common Mistakes to Avoid

- **Scattering SQL or Queries in Controllers**: Never write SQL statements (`SELECT ... FROM ...`) or Mongoose queries directly in route handlers or controllers.
- **Forgetting `return` before `res.status().json()`**: Omitting `return` can lead to `"Cannot set headers after they are sent to the client"` errors if code execution continues.
- **Leaking Internal Stack Traces in Production**: Unhandled 500 errors must mask system traces and return `"Internal server error"`.

---

## 8. Testing & Verification Requirements

- Verify all new endpoints validate invalid, missing, or malformed payloads and return appropriate 400 status codes.
- Verify authentication-protected endpoints return 401 when the token is missing and 403 when forbidden.
- Verify responses adhere to `{ success: true, data: ... }` contracts.

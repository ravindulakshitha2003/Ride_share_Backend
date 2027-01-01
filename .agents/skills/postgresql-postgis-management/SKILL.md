---
name: postgresql-postgis-management
description: Database conventions, PostGIS geospatial modeling, migration management, and transactional concurrency for PostgreSQL services.
---

# PostgreSQL & PostGIS Management Skill

## 1. Purpose of the Skill
This skill guides database schema design, geospatial operations with PostGIS, SQL query authoring, database migration workflows, connection pooling, and transactional concurrency control in the Share-Ride backend.

---

## 2. When to Use the Skill
- Creating new tables, columns, indexes, or constraints in PostgreSQL services (`rideshare_service`, `bookin_service`).
- Writing or updating database migration scripts (`.sql` files).
- Handling spatial queries (storing locations, calculating distances, proximity searches, GeoJSON routes).
- Implementing transactions, row locking (`FOR UPDATE`), or concurrent task claiming (`FOR UPDATE SKIP LOCKED`).
- Debugging PostgreSQL connection pools, deadlocks, or constraint violations.

---

## 3. Existing Project Architecture & Conventions

### Services Utilizing PostgreSQL:
1. **`rideshare_service`**: Manages driver routes, intermediate stops, line strings, preferences, and the transactional outbox table.
2. **`bookin_service`**: Manages passenger ride bookings, pickup/dropoff points, walking distance metrics, detour metrics, and booking status audit histories.

### PostGIS Conventions:
- **Spatial Type**: `GEOGRAPHY(POINT, 4326)` is used for exact GPS coordinates on Earth (WGS84).
- **Coordinate Conventions**:
  - In GeoJSON / GIS standards: `[longitude, latitude]` (`[X, Y]`).
  - In Mobile UI & Google Maps: `latitude, longitude` (`Y, X`).
  - Extraction: In SQL queries, geography must be cast to geometry to extract numbers:
    ```sql
    ST_Y(pickup_location::geometry) AS pickup_lat,
    ST_X(pickup_location::geometry) AS pickup_lng
    ```
- **Spatial Indexing**: All geography and geometry columns MUST have a GiST index:
  ```sql
  CREATE INDEX IF NOT EXISTS idx_bookings_pickup_location
      ON bookings USING GIST(pickup_location);
  ```

---

## 4. Step-by-Step Development Workflow

### Step 4.1: Writing a Migration Script
Place migration scripts in the respective service's migration folder:
- For `rideshare_service`: `src/migrations/00X_<descriptive_name>.sql`
- For `bookin_service`: `database/migrations/00X_<descriptive_name>.sql`

#### Migration Standards:
1. **Idempotence & Safety**: Use `IF NOT EXISTS` for tables, columns, and indexes.
2. **Constraint Checks**: For constraints that do not support `IF NOT EXISTS`, guard with a PL/pgSQL block:
   ```sql
   DO $$
   BEGIN
       IF NOT EXISTS (
           SELECT 1 FROM pg_constraint WHERE conname = 'chk_bookings_status'
       ) THEN
           ALTER TABLE bookings
               ADD CONSTRAINT chk_bookings_status
               CHECK (status IN ('PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'COMPLETED'));
       END IF;
   END $$;
   ```
3. **Tracking Migrations**: In `rideshare_service`, the migration runner `node src/db/migrate.js` records applied migrations in `schema_migrations`. Run migrations via:
   ```bash
   npm run migrate
   ```

### Step 4.2: Writing Repositories & Queries
All SQL statements must reside strictly inside repository files (e.g., `bookingLifecycleRepository.js`, `routeMatching.repository.js`).

#### Parameterized SQL (Anti-SQL-Injection):
```javascript
// ALWAYS use $1, $2 placeholders
export async function findBookingById(bookingId) {
  const query = `
    SELECT b.booking_id, b.status, b.requested_seats,
           ST_Y(b.pickup_location::geometry) AS pickup_lat,
           ST_X(b.pickup_location::geometry) AS pickup_lng
    FROM   bookings b
    WHERE  b.booking_id = $1
  `;
  const { rows } = await pool.query(query, [bookingId]);
  return rows[0] || null;
}
```

### Step 4.3: Implementing Transactions & Row Locking
When mutating state dependent on current values (such as accepting a booking or updating seats), wrap logic in a transaction with row locking:

```javascript
const client = await pool.connect();
try {
  await client.query('BEGIN');

  // Lock the row to prevent race conditions from concurrent updates
  const { rows } = await client.query(
    'SELECT * FROM bookings WHERE booking_id = $1 FOR UPDATE',
    [bookingId]
  );
  const booking = rows[0];

  if (!booking) {
    throw new HttpError(404, 'Booking not found');
  }

  // Perform updates
  await client.query(
    'UPDATE bookings SET status = $1, updated_at = NOW() WHERE booking_id = $2',
    ['CONFIRMED', bookingId]
  );

  await client.query('COMMIT');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release(); // Crucial: return connection to pool
}
```

---

## 5. Concurrency Patterns: The Outbox Worker

For processing background task queues without worker contention, use `FOR UPDATE SKIP LOCKED`:

```sql
UPDATE outbox_events
SET    status       = 'PROCESSING',
       locked_until = NOW() + INTERVAL '60 seconds'
WHERE  event_id IN (
    SELECT event_id
    FROM   outbox_events
    WHERE  (status = 'PENDING' OR (status = 'PROCESSING' AND locked_until < NOW()))
      AND  attempts < $1
    ORDER  BY created_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT  $2
)
RETURNING event_id, routing_key, payload;
```

---

## 6. Coding Standards & Conventions

- **Identifier Casing in DB**: Use `snake_case` for database tables and column names (`booking_id`, `requested_seats`, `created_at`).
- **Primary Keys**: Use `UUID` with `DEFAULT gen_random_uuid()`.
- **Timestamps**: Always use `TIMESTAMPTZ` (with timezone), defaulting to `NOW()`.
- **Coordinate Order when Inserting**:
  ```sql
  -- PostGIS ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)
  INSERT INTO bookings (pickup_location)
  VALUES (ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography);
  -- $1 is LONGITUDE, $2 is LATITUDE
  ```

---

## 7. Common Mistakes to Avoid

- **Inverting Longitude and Latitude**: In PostGIS `ST_MakePoint(x, y)`, `x` is Longitude (-180 to 180) and `y` is Latitude (-90 to 90). Passing `(lat, lng)` corrupts spatial queries and causes out-of-range geography errors.
- **Forgetting `client.release()`**: Forgetting to release a acquired pool client inside a `finally` block leads to pool exhaustion, freezing the microservice.
- **String Concatenation in Queries**: Concatenating variables into SQL strings creates severe SQL injection vulnerabilities. Always use parameterized `$1`, `$2` arguments.
- **Missing Spatial Indexes**: Omitting `USING GIST` on geography columns causes spatial filters (`ST_DWithin`) to perform slow sequential table scans.

---

## 8. Testing & Verification Requirements

- Verify migrations run cleanly on fresh databases and can be safely re-run without errors.
- Verify that coordinates extracted with `ST_X` and `ST_Y` match expected latitude and longitude values.
- Verify rollbacks correctly undo mutations when an error occurs halfway through a transaction.

---
name: postgres-migrations
description: How to change the PostgreSQL/PostGIS schema in the Share-Ride booking and rideshare services (numbered SQL migration files, idempotent SQL, PostGIS columns, running them). Use when adding or altering a table, column, index or constraint.
---

# PostgreSQL migrations

Two services use PostgreSQL + PostGIS, each with **its own database and its own migrations folder**:

| Service | Folder | How it runs |
|---|---|---|
| `rideshare_service` | `src/migrations/` | `npm run migrate` → `src/db/migrate.js` applies pending files in order and records them in `schema_migrations` |
| `bookin_service` | `database/migrations/` | no runner yet — run each new file manually (psql / pgAdmin) against `DATABASE_URL`, in order |

MongoDB services (auth, notification) have no migrations — change the mongoose model instead.

## Rules

1. **Never edit a migration that has already been run** on anyone's database. Add a new file instead.
2. **File name**: next 3-digit number + short snake_case description: `009_add_vehicle_type_to_routes.sql`.
   Check the folder for the highest number first (rideshare is at `008`, booking at `004`).
3. **Make it safe to run twice**:
   ```sql
   CREATE TABLE IF NOT EXISTS ...;
   ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reject_reason TEXT;
   CREATE INDEX IF NOT EXISTS idx_x ON t (col);
   -- constraints have no IF NOT EXISTS -> check the catalog
   DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_bookings_cancelled_by') THEN
       ALTER TABLE bookings ADD CONSTRAINT chk_bookings_cancelled_by CHECK (cancelled_by IN ('PASSENGER','DRIVER'));
     END IF;
   END $$;
   ```
4. **Start with a comment header** explaining what the migration does and why (see `004_booking_lifecycle.sql`).
5. **User ids are `TEXT`** (they come from MongoDB ObjectIds in the identity service — see rideshare `008_use_text_for_user_ids.sql`). Booking/ride ids are `UUID`.
6. **Locations**: `GEOGRAPHY(Point, 4326)`. Insert with `ST_SetSRID(ST_MakePoint($lng, $lat), 4326)::geography` (longitude first!). Read with `ST_Y(col::geometry)` = lat, `ST_X(col::geometry)` = lng.
7. **Timestamps**: `TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
8. Use `CHECK` constraints for status columns so bad values can't get in.
9. Add an index for every column you filter or join on often (e.g. `driver_id`, `status`), and partial indexes where they fit (`WHERE status = 'PENDING'`).

## After writing the migration
1. Run it on your local DB (`npm run migrate`, or psql for booking).
2. Run it a **second time** — it must not fail.
3. Update the repository SQL and the mapper that converts rows to camelCase.
4. Commit the `.sql` file in the same commit as the code that needs it, and tell the team to run it.

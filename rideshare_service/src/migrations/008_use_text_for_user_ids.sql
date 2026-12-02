-- 008_use_text_for_user_ids.sql
-- driver_id and vehicle_id hold MongoDB ObjectIds from the auth service.
-- The booking service stores the same ids as TEXT, so the ride service
-- now uses TEXT too, for consistency across services.
--
-- VARCHAR -> TEXT is a metadata-only change in PostgreSQL: no table
-- rewrite, existing data and indexes are kept.

ALTER TABLE driver_routes
    ALTER COLUMN driver_id  TYPE TEXT,
    ALTER COLUMN vehicle_id TYPE TEXT;
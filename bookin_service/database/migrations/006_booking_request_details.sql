ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS fare_per_seat NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS fare_currency TEXT,
  ADD COLUMN IF NOT EXISTS requested_travel_date DATE,
  ADD COLUMN IF NOT EXISTS requested_travel_time TIME,
  ADD COLUMN IF NOT EXISTS requested_travel_timezone TEXT;
ALTER TABLE bookings
  ALTER COLUMN pickup_walk_distance_m DROP NOT NULL,
  ALTER COLUMN pickup_walk_distance_m DROP DEFAULT,
  ALTER COLUMN dropoff_walk_distance_m DROP NOT NULL,
  ALTER COLUMN dropoff_walk_distance_m DROP DEFAULT,
  ALTER COLUMN extra_distance_m DROP NOT NULL,
  ALTER COLUMN extra_distance_m DROP DEFAULT,
  ALTER COLUMN extra_duration_seconds DROP NOT NULL,
  ALTER COLUMN extra_duration_seconds DROP DEFAULT;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_quote_valid' AND conrelid = 'bookings'::regclass) THEN
    ALTER TABLE bookings ADD CONSTRAINT booking_quote_valid CHECK (
      (fare_per_seat IS NULL AND fare_currency IS NULL) OR
      (fare_per_seat IS NOT NULL AND fare_per_seat > 0 AND fare_currency IS NOT NULL AND length(trim(fare_currency)) > 0)
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_travel_valid' AND conrelid = 'bookings'::regclass) THEN
    ALTER TABLE bookings ADD CONSTRAINT booking_travel_valid CHECK (
      (requested_travel_date IS NULL AND requested_travel_time IS NULL AND requested_travel_timezone IS NULL) OR
      (requested_travel_date IS NOT NULL AND requested_travel_timezone IS NOT NULL AND length(trim(requested_travel_timezone)) > 0)
    );
  END IF;
END $$;

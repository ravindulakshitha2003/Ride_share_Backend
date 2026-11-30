ALTER TABLE driver_routes DROP CONSTRAINT IF EXISTS driver_routes_available_seats_check;
ALTER TABLE driver_routes ADD CONSTRAINT driver_routes_available_seats_check
  CHECK (available_seats BETWEEN 0 AND 20);

# Booking database setup

1. Create the database once (in psql or pgAdmin, as the postgres user):
   CREATE DATABASE bookingdb;

2. Connect to bookingdb and run the migrations in order:
   001_enable_postgis.sql
   002_create_bookings.sql
   003_create_booking_status_history.sql
   004_booking_lifecycle.sql
   005_completion_verification.sql
   006_booking_request_details.sql

3. Set DATABASE_URL in .env, e.g.
   postgresql://postgres:<password>@localhost:5432/bookingdb

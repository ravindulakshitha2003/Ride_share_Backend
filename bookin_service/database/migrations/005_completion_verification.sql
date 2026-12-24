CREATE TABLE IF NOT EXISTS booking_completion_codes (
    booking_id UUID PRIMARY KEY REFERENCES bookings(booking_id) ON DELETE CASCADE,
    nonce UUID NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ
);

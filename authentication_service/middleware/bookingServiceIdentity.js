import { timingSafeEqual } from 'node:crypto';

// Authenticate only the configured Booking Service credential before processing internal requests.
export function bookingServiceIdentity(req, res, next) {
  const expected = Buffer.from(process.env.BOOKING_PROFILE_SERVICE_TOKEN || '');
  const provided = Buffer.from(req.get('X-Booking-Service-Token') || '');
  if (!expected.length || provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return res.status(401).json({ success: false, message: 'Invalid service credential' });
  }
  next();
}

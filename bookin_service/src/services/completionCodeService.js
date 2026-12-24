import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { pool } from '../config/db.js';
import { findBookingByIdForUpdate } from '../repositories/bookingLifecycleRepository.js';
import { HttpError } from '../utils/httpError.js';

function deriveCode(bookingId, nonce) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('Completion code secret is unavailable');
  const digest = createHmac('sha256', secret).update(`booking-completion:${bookingId}:${nonce}`).digest();
  return String(digest.readUInt32BE(0) % 1000000).padStart(6, '0');
}

export async function revealCompletionCode(passengerId, bookingId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const booking = await findBookingByIdForUpdate(client, bookingId);
    if (!booking || booking.passenger_id !== passengerId) throw new HttpError(404, 'Booking not found');
    if (booking.status !== 'CONFIRMED') throw new HttpError(409, 'Booking must be confirmed');
    const result = await client.query(`INSERT INTO booking_completion_codes (booking_id, nonce, expires_at)
      VALUES ($1, $2, NOW() + INTERVAL '10 minutes')
      ON CONFLICT (booking_id) DO UPDATE SET
        nonce = CASE WHEN booking_completion_codes.expires_at <= NOW() THEN EXCLUDED.nonce ELSE booking_completion_codes.nonce END,
        expires_at = CASE WHEN booking_completion_codes.expires_at <= NOW() THEN EXCLUDED.expires_at ELSE booking_completion_codes.expires_at END
      RETURNING nonce, expires_at`, [bookingId, randomUUID()]);
    const row = result.rows[0];
    const code = deriveCode(bookingId, row.nonce);
    await client.query('COMMIT');
    return { code, expiresAt: row.expires_at };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Called under the booking row lock. Failed attempts must commit even when completion fails.
export async function verifyCompletionCode(client, bookingId, code) {
  const { rows: [row] } = await client.query('SELECT * FROM booking_completion_codes WHERE booking_id = $1', [bookingId]);
  if (row?.locked_until > new Date()) return new HttpError(429, 'Too many attempts. Try again in five minutes.', { code: 'OTP_LOCKED' });
  if (!row || row.expires_at <= new Date()) return new HttpError(409, 'Ask the passenger to show a new completion code.', { code: 'OTP_EXPIRED' });
  const expected = deriveCode(bookingId, row.nonce);
  if (typeof code === 'string' && /^\d{6}$/.test(code) && timingSafeEqual(Buffer.from(code), Buffer.from(expected))) return;

  const attempts = (row.locked_until ? 0 : row.failed_attempts) + 1;
  await client.query(`UPDATE booking_completion_codes SET failed_attempts = $2,
    locked_until = CASE WHEN $2 >= 5 THEN NOW() + INTERVAL '5 minutes' ELSE NULL END WHERE booking_id = $1`, [bookingId, attempts]);
  return new HttpError(attempts >= 5 ? 429 : 400, attempts >= 5 ? 'Too many attempts. Try again in five minutes.' : 'Incorrect completion code.', { code: attempts >= 5 ? 'OTP_LOCKED' : 'OTP_INVALID' });
}

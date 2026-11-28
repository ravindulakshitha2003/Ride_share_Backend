
import { pool } from '../config/db.js';

// 1. Insert an event into the Outbox table.
export async function insertOutboxEvent(client, event) {
  const query = `
    INSERT INTO outbox_events (
      event_id,
      aggregate_type,
      aggregate_id,
      event_type,
      routing_key,
      payload
    )
    VALUES ($1, $2, $3, $4, $5, $6::jsonb)
  `;

  await client.query(query, [
    event.eventId,
    event.aggregateType,
    event.aggregateId,
    event.eventType,
    event.routingKey,
    JSON.stringify(event.payload),
  ]);
}

// 2. Claim pending events.
export async function claimOutboxEvents(limit = 20) {
  const query = `
    WITH selected_events AS (
      SELECT event_id
      FROM outbox_events
      WHERE
        (status = 'PENDING' AND next_attempt_at <= NOW())
        OR
        (status = 'PROCESSING' AND locked_until < NOW())
      ORDER BY created_at
      FOR UPDATE SKIP LOCKED
      LIMIT $1
    )
    UPDATE outbox_events AS events
    SET
      status = 'PROCESSING',
      attempts = events.attempts + 1,
      locked_until = NOW() + INTERVAL '60 seconds'
    FROM selected_events
    WHERE events.event_id = selected_events.event_id
    RETURNING events.*;
  `;

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const result = await client.query(query, [limit]);

    await client.query('COMMIT');

    return result.rows;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// 3. Mark event as published.
export async function markOutboxEventPublished(eventId) {
  await pool.query(
    `UPDATE outbox_events
     SET
       status = 'PUBLISHED',
       published_at = NOW(),
       locked_until = NULL,
       last_error = NULL
     WHERE event_id = $1`,
    [eventId]
  );
}

// 4. Retry failed events.
export async function markOutboxEventFailed(eventId, errorMessage) {
  await pool.query(
    `UPDATE outbox_events
     SET
       status = 'PENDING',
       next_attempt_at = NOW() + LEAST(
         POWER(2, LEAST(attempts, 8)) * INTERVAL '1 second',
         INTERVAL '5 minutes'
       ),
       locked_until = NULL,
       last_error = $2
     WHERE event_id = $1`,
    [eventId, String(errorMessage).slice(0, 4000)]
  );
}

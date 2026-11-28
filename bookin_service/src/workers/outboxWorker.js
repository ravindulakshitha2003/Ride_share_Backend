
import {
  claimOutboxEvents,
  markOutboxEventPublished,
  markOutboxEventFailed,
} from '../repositories/outboxRepository.js';

import { publishEvent } from '../config/rabbitmq.js';

let workerTimer = null;
let isProcessing = false;

async function processOutboxEvents() {
  if (isProcessing) return;

  isProcessing = true;

  try {
    const events = await claimOutboxEvents(20);

    for (const event of events) {
      try {
        await publishEvent(event.routing_key, event.payload);

        await markOutboxEventPublished(event.event_id);

        console.log(
          `Outbox event published: ${event.event_id}`
        );
      } catch (error) {
        console.error(
          `Outbox event failed: ${event.event_id}`,
          error.message
        );

        await markOutboxEventFailed(
          event.event_id,
          error.message
        );
      }
    }
  } catch (error) {
    console.error('Outbox worker error:', error);
  } finally {
    isProcessing = false;
  }
}

export function startOutboxWorker() {
  if (workerTimer) return;

  console.log('Outbox worker started');

  processOutboxEvents();

  workerTimer = setInterval(() => {
    processOutboxEvents();
  }, 2000);
}

export function stopOutboxWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}

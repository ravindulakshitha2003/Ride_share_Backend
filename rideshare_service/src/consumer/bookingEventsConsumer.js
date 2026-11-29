
import { getChannel } from '../config/rabbitmq.js';

import {
  updateRequestSeatsById,
} from '../modules/routeMatching/routeMatching.service.js';

const EXCHANGE_NAME = 'rideshare.events';
const QUEUE_NAME = 'ride-service.booking-events';
const ROUTING_KEY = 'ride.request';

export async function startBookingEventsConsumer() {
  try {
    const channel = getChannel();

    // 1. Declare exchange
    await channel.assertExchange(EXCHANGE_NAME, 'topic', {
      durable: true,
    });

    // 2. Declare queue
    await channel.assertQueue(QUEUE_NAME, {
      durable: true,
    });

    // 3. Bind queue
    await channel.bindQueue(
      QUEUE_NAME,
      EXCHANGE_NAME,
      ROUTING_KEY
    );

    // 4. Process one message at a time
    await channel.prefetch(1);

    // 5. Consume events
    await channel.consume(
      QUEUE_NAME,
      async (message) => {
        if (!message) return;

        try {
          const event = JSON.parse(
            message.content.toString()
          );

          console.log('\n================================');
          console.log('🚗 RIDE REQUEST EVENT RECEIVED');
          console.log('================================');

          console.log('Routing Key:', message.fields.routingKey);
          console.log('Event ID:', event.eventId);
          console.log('Event Type:', event.eventType);
          console.log('Timestamp:', event.timestamp);

          console.log('\n📦 EVENT DATA:');

          console.dir(event.data, {
            depth: null,
            colors: true,
          });

          // 6. Extract booking information
          const { rideId, requestedSeats } = event.data;

          if (!rideId || !Number.isInteger(requestedSeats) || requestedSeats < 1) {
            throw new Error('Invalid rideId or requestedSeats');
          }

          // 7. Update request count
          const updatedRoute = await updateRequestSeatsById(
            rideId,
            requestedSeats
          );

          if (!updatedRoute) {
            throw new Error(`Ride route not found: ${rideId}`);
          }

          console.log('✅ Request count updated successfully');
          console.log('Route ID:', updatedRoute.route_id);
          console.log('Total Requests:', updatedRoute.no_of_requests);

          console.log('================================\n');

          // 8. Acknowledge after successful database update
          channel.ack(message);

        } catch (error) {
          console.error('❌ Consumer processing error:', error);

          // Reject failed messages without requeueing
          channel.nack(message, false, false);
        }
      },
      {
        noAck: false,
      }
    );

    console.log(
      `✅ Booking events consumer listening on "${ROUTING_KEY}"`
    );

  } catch (error) {
    console.error('❌ Failed to start booking events consumer:', error);
    throw error;
  }
}

import 'dotenv/config';
import app from './app.js';
import { connectRabbitMQ } from './config/rabbitmq.js';
import { startOutboxWorker } from './workers/outboxWorker.js';
import { startBookingEventsConsumer } from '../src/consumer/bookingEventsConsumer.js';

const PORT = Number(process.env.PORT || 5000);

async function startServer() {
  try {
    // 1. Connect RabbitMQ
    await connectRabbitMQ();

    // 2. Start producer
    startOutboxWorker();

    // 3. Start consumer
    await startBookingEventsConsumer();

    // 4. Start Express
    app.listen(PORT, () => {
      console.log(`Share-Ride API listening on port ${PORT}`);
    });

  } catch (error) {
    console.error('Failed to start application:', error);
    process.exit(1);
  }
}

startServer();
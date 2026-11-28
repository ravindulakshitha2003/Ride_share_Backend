import dotenv from 'dotenv';
import app from './app.js';
import { pool } from './config/db.js';
import { connectRabbitMQ } from './config/rabbitmq.js';
import { startOutboxWorker } from './workers/outboxWorker.js';

dotenv.config();

const PORT = process.env.PORT || 5001;

async function startServer() {
  try {
    await pool.query('SELECT 1');
    console.log('PostgreSQL connection successful');

    await connectRabbitMQ();

    startOutboxWorker();

    app.listen(PORT, () => {
      console.log(`Booking Service running on port ${PORT}`);
    });
  } catch (error) {
    console.error('Failed to start Booking Service:', error);
    process.exit(1);
  }
}

startServer();
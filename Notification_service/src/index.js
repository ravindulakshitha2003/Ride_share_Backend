import 'dotenv/config';
import app from './app.js';
import { startEventConsumer } from './rabbitmq.js';
import { connectDatabase } from './config/database.js';

const port = Number(process.env.PORT || 4003);
async function start() {
    if (!process.env.RABBITMQ_URL) throw new Error('RABBITMQ_URL is missing from .env');
    if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing from .env');
    await connectDatabase();
    await startEventConsumer();
    app.listen(port, '0.0.0.0', () => console.log('Notification service listening on port', port));
}

start().catch(error => {
    console.error('Notification service failed to start:', error.message);
    process.exit(1);
});

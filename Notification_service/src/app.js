import express from 'express';
import cors from 'cors';
import notificationRoutes from './notificationRoutes.js';

const app = express();
app.use(cors());
app.use(express.json());
app.use('/api/notifications', notificationRoutes);
app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'notification-service' }));
app.use((error, _req, res, _next) => {
  console.error('[notification] HTTP request failed:', error.name);
  res.status(500).json({ success: false, message: 'Internal server error' });
});

export default app;

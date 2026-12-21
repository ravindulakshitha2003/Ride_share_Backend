import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import amqp from 'amqplib';
import mongoose from 'mongoose';
import Notification from '../src/models/Notification.js';
import { startEventConsumer } from '../src/rabbitmq.js';
import { createNotification } from '../src/services/notificationService.js';
import { bookingEvent, rideEvent } from './fixtures.js';

test('real broker delivers ride and booking lifecycle notifications to MongoDB', { timeout: 25000 }, async () => {
    const suffix = randomUUID().replaceAll('-', '');
    const dbName = 'notification_broker_test_' + suffix;
    const exchange = 'notification.test.' + suffix;
    const queue = 'notification.test.' + suffix;
    const url = process.env.TEST_RABBITMQ_URL || process.env.RABBITMQ_URL || 'amqp://127.0.0.1:5672';
    let consumer, producer;
    try {
        await mongoose.connect(process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017', { dbName, serverSelectionTimeoutMS: 5000 });
        await Notification.init();
        producer = await amqp.connect(url, { timeout: 5000 });
        const channel = await producer.createConfirmChannel();
        const events = [rideEvent()];
        for (const action of ['created', 'accepted', 'rejected', 'cancelled', 'completed']) {
            events.push(bookingEvent(action, 'driver'), bookingEvent(action, 'passenger'));
        }
        events.at(-1).data.completionCode = '012345';
        const retryId = events[1].eventId;
        let retryAttempts = 0;
        consumer = await startEventConsumer({ url, exchange, queue, persist: async record => {
            if (record.eventId === retryId && ++retryAttempts === 1) throw new Error('Simulated transient database failure');
            return createNotification(record);
        } });
        for (const event of events) channel.publish(exchange, event.eventType, Buffer.from(JSON.stringify(event)), { persistent: true });
        channel.publish(exchange, events[0].eventType, Buffer.from(JSON.stringify(events[0])));
        channel.publish(exchange, 'booking.created', Buffer.from('null'));
        channel.publish(exchange, 'ride.request', Buffer.from(JSON.stringify(bookingEvent())));
        await channel.waitForConfirms();
        const deadline = Date.now() + 10000;
        while (await Notification.countDocuments() !== events.length && Date.now() < deadline) await wait(100);
        assert.equal(await Notification.countDocuments(), events.length);
        assert.equal(retryAttempts, 2);
        for (const event of events) {
            const record = await Notification.findOne({ eventId: event.eventId });
            assert.equal(record.userId, event.recipientUserId);
            assert.equal(record.data.completionCode, undefined);
        }
    } finally {
        if (consumer) {
            await consumer.channel.deleteQueue(queue);
            await consumer.channel.deleteExchange(exchange);
            await consumer.connection.close();
        }
        if (producer) await producer.close();
        if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    }
});

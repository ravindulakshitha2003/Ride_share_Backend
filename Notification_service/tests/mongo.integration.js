import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import Notification from '../src/models/Notification.js';
import { createNotification } from '../src/services/notificationService.js';
import { getNotificationData, handleDelivery } from '../src/rabbitmq.js';
import { bookingEvent, delivery } from './fixtures.js';

const dbName = 'notification_test_' + randomUUID().replaceAll('-', '');
const secret = randomUUID();
let server;
let base;
const token = (id, claims = {}, options = {}) => jwt.sign(claims, secret, { subject: id, ...options });

before(async () => {
    process.env.JWT_SECRET = secret;
    await mongoose.connect(process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017', { dbName, serverSelectionTimeoutMS: 5000 });
    await Notification.init();
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

async function call(path, user = 'passenger', method = 'GET', authorization) {
    const response = await fetch(base + '/api/notifications' + path, {
        method,
        headers: authorization !== undefined ? (authorization ? { Authorization: authorization } : {}) : { Authorization: 'Bearer ' + token(user) },
    });
    return { status: response.status, body: await response.json() };
}

async function insert(user, eventId = randomUUID()) {
    return createNotification({ eventId, userId: user, type: 'booking.created', title: 'Request', body: 'Message', data: {} });
}

test('health endpoint is available', async () => {
    const response = await fetch(base + '/health');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).service, 'notification-service');
});

test('every API endpoint requires a valid access token', async () => {
    const routes = [['','GET'], ['/unread','GET'], ['/unread-count','GET'], ['/read-all','PATCH'], ['/' + new mongoose.Types.ObjectId() + '/read','PATCH']];
    for (const [path, method] of routes) {
        for (const authorization of ['', 'Bearer garbage', 'Bearer ' + jwt.sign({}, 'wrong', { subject: 'passenger' }), 'Bearer ' + token('passenger', {}, { expiresIn: -1 }), 'Bearer ' + token('passenger', { purpose: 'reset' }), 'Bearer ' + jwt.sign({}, secret)]) {
            assert.equal((await call(path, 'passenger', method, authorization)).status, 401);
        }
    }
});

test('concurrent duplicate events are stored once per recipient and preserve original content', async () => {
    const eventId = randomUUID();
    const results = await Promise.all(Array.from({ length: 12 }, () => insert('duplicate-user', eventId)));
    assert.equal(new Set(results.map(record => String(record._id))).size, 1);
    await createNotification({ eventId, userId: 'duplicate-user', type: 'booking.created', title: 'Changed', body: 'Changed' });
    await insert('another-user', eventId);
    assert.equal(await Notification.countDocuments({ eventId }), 2);
    assert.equal((await Notification.findOne({ eventId, userId: 'duplicate-user' })).title, 'Request');
});

test('notifications paginate in stable chronological order and normalize malformed parameters', async () => {
    for (let i = 0; i < 5; i++) await insert('pages');
    const first = await call('?page=1&limit=2', 'pages');
    const second = await call('?page=2&limit=2', 'pages');
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.pagination, { page: 1, limit: 2, total: 5, totalPages: 3 });
    assert.equal(new Set([...first.body.notifications, ...second.body.notifications].map(item => item._id)).size, 4);
    const dates = [...first.body.notifications, ...second.body.notifications].map(item => Date.parse(item.createdAt));
    assert.deepEqual(dates, [...dates].sort((a, b) => b - a));
    const malformed = await call('?page=1.5&limit=Infinity', 'pages');
    assert.equal(malformed.status, 200);
    assert.equal(malformed.body.pagination.page, 1);
    assert.equal(malformed.body.pagination.limit, 20);
    assert.equal((await call('?limit=999', 'pages')).body.pagination.limit, 100);
});

test('unread counts and read operations remain scoped to the authenticated user', async () => {
    const first = await insert('reader');
    await insert('reader');
    await insert('other-reader');
    const read = '/' + first._id + '/read';
    assert.equal((await call('/unread-count', 'reader')).body.unreadCount, 2);
    assert.equal((await call('/unread', 'reader')).body.count, 2);
    assert.equal((await call(read, 'other-reader', 'PATCH')).status, 404);
    assert.equal((await call('/bad-id/read', 'reader', 'PATCH')).status, 400);
    assert.equal((await call('/' + new mongoose.Types.ObjectId() + '/read', 'reader', 'PATCH')).status, 404);
    const one = await call(read, 'reader', 'PATCH');
    const again = await call(read, 'reader', 'PATCH');
    assert.equal(one.body.notification.readAt, again.body.notification.readAt);
    assert.equal((await call('/unread-count', 'reader')).body.unreadCount, 1);
    assert.equal((await call('/read-all', 'reader', 'PATCH')).body.modifiedCount, 1);
    assert.equal((await call('/read-all', 'reader', 'PATCH')).body.modifiedCount, 0);
    assert.equal((await call('/unread', 'reader')).body.count, 0);
    assert.equal((await call('/unread-count', 'other-reader')).body.unreadCount, 1);
});

test('real consumer persistence stores the booking role and removes OTP fields', async () => {
    const event = bookingEvent('completed');
    event.data.completionCode = '012345';
    event.data.role = 'DRIVER';
    let acked = 0;
    const channel = { ack: () => acked++, nack: () => assert.fail('message rejected') };
    await handleDelivery(channel, delivery(event));
    await handleDelivery(channel, delivery(event));
    assert.equal(acked, 2);
    const result = await call('', 'passenger');
    const stored = result.body.notifications.find(item => item.eventId === event.eventId);
    assert.equal(stored.data.role, 'PASSENGER');
    assert.equal(stored.data.completionCode, undefined);
    assert.equal(await Notification.countDocuments({ eventId: event.eventId }), 1);
    assert.equal(getNotificationData(event).data.role, 'PASSENGER');
});

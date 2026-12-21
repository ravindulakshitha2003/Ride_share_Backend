import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { setTimeout as wait } from 'node:timers/promises';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import Notification from '../src/models/Notification.js';
import { startEventConsumer } from '../src/rabbitmq.js';
import notificationApp from '../src/app.js';

const bookingRoot = new URL('../../bookin_service/', import.meta.url);
const rideRoot = new URL('../../rideshare_service/', import.meta.url);
const requireBooking = createRequire(new URL('package.json', bookingRoot));

test('real ride and booking producers deliver publish, request, acceptance and OTP completion alerts', { timeout: 60000 }, async () => {
    const suffix = randomUUID().replaceAll('-', '');
    const dbName = 'notification_flow_test_' + suffix;
    const exchange = 'notification.flow.' + suffix;
    const queue = 'notification.flow.' + suffix;
    const brokerUrl = process.env.TEST_RABBITMQ_URL || process.env.RABBITMQ_URL || 'amqp://127.0.0.1:5672';
    const { Client } = requireBooking('pg');
    const config = requireBooking('dotenv').parse(readFileSync(new URL('.env', bookingRoot)));
    const dbUrl = new URL(process.env.TEST_DATABASE_URL || config.DATABASE_URL);
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(dbUrl.hostname), 'A local PostgreSQL database is required');
    const admin = new Client({ connectionString: dbUrl.href, connectionTimeoutMillis: 5000 });
    const servers = [];
    const pools = [];
    const channels = [];
    let consumer, worker, createdDatabase = false, adminConnected = false;

    async function listen(app) {
        const server = app.listen(0, '127.0.0.1');
        servers.push(server);
        await once(server, 'listening');
        return 'http://127.0.0.1:' + server.address().port;
    }

    async function call(base, path, token, method = 'GET', body) {
        const response = await fetch(base + path, {
            method,
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const result = await response.json();
        assert.ok(response.ok, method + ' ' + path + ': ' + result.message);
        return result.data;
    }

    async function expectAlerts(type, recipients, bookingId, rideId) {
        const query = { type, 'data.rideId': rideId, ...(bookingId ? { 'data.bookingId': bookingId } : {}) };
        const deadline = Date.now() + 10000;
        let records;
        do {
            records = await Notification.find(query).lean();
            if (records.length >= recipients.length) break;
            await wait(100);
        } while (Date.now() < deadline);
        assert.deepEqual(records.map(record => record.userId).sort(), [...recipients].sort());
        for (const record of records) {
            if (bookingId) assert.equal(record.data.role, record.userId === 'driver-flow' ? 'DRIVER' : 'PASSENGER');
            assert.equal(record.data.completionCode, undefined);
            assert.equal(record.data.otp, undefined);
        }
    }

    try {
        await mongoose.connect(process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017', { dbName, serverSelectionTimeoutMS: 5000 });
        await Notification.init();
        // Fail quickly if a real broker cannot be reached.
        consumer = await startEventConsumer({ url: brokerUrl, exchange, queue });
        await admin.connect();
        adminConnected = true;
        await admin.query('CREATE DATABASE "' + dbName + '"');
        createdDatabase = true;
        dbUrl.pathname = '/' + dbName;
        const migrationClient = new Client({ connectionString: dbUrl.href });
        await migrationClient.connect();
        try {
            for (const dir of [new URL('src/migrations/', rideRoot), new URL('database/migrations/', bookingRoot)]) {
                for (const file of readdirSync(dir).filter(name => name.endsWith('.sql')).sort()) {
                    await migrationClient.query(readFileSync(new URL(file, dir), 'utf8'));
                }
            }
        } finally {
            await migrationClient.end();
        }

        Object.assign(process.env, {
            DATABASE_URL: dbUrl.href, PG_HOST: dbUrl.hostname, PG_PORT: dbUrl.port || '5432',
            PG_DATABASE: dbName, PG_USER: decodeURIComponent(dbUrl.username), PG_PASSWORD: decodeURIComponent(dbUrl.password),
            JWT_SECRET: randomUUID(), RABBITMQ_URL: brokerUrl, RABBITMQ_EXCHANGE: exchange,
            DEV_SKIP_RIDE_SERVICE: 'false', OUTBOX_POLL_MS: '200',
        });
        const rideApp = (await import(new URL('src/app.js', rideRoot))).default;
        pools.push((await import(new URL('src/db/pool.js', rideRoot))).default);
        process.env.RIDE_SERVICE_URL = await listen(rideApp);
        const bookingApp = (await import(new URL('src/app.js', bookingRoot))).default;
        pools.push((await import(new URL('src/config/db.js', bookingRoot))).pool);
        const bookingUrl = await listen(bookingApp);
        channels.push(await (await import(new URL('src/config/rabbitmq.js', rideRoot))).connectRabbitMQ());
        channels.push(await (await import(new URL('src/config/rabbitmq.js', bookingRoot))).connectRabbitMQ());
        worker = await import(new URL('src/workers/outboxWorker.js', rideRoot));
        worker.startOutboxWorker();

        const driverId = 'driver-flow', passengerId = 'passenger-flow';
        const token = id => jwt.sign({ role: 'driver', name: id }, process.env.JWT_SECRET, { subject: id });
        const driver = token(driverId), passenger = token(passengerId);
        const origin = { placeName: 'Colombo', latitude: 6.9271, longitude: 79.8612 };
        const destination = { placeName: 'Moratuwa', latitude: 6.7951, longitude: 79.9009 };
        const ride = await call(process.env.RIDE_SERVICE_URL, '/api/v1/route-matching/publish', driver, 'POST', {
            vehicleId: 'vehicle-flow', origin, destination,
            geometry: { type: 'LineString', coordinates: [[79.8612,6.9271], [79.9009,6.7951]] },
            distanceMeters: 18000, durationSeconds: 2500, availableSeats: 3, pricePerSeat: 800,
            departureDate: new Date(Date.now() + 3 * 86400000).toISOString().slice(0,10), departureTime: '12:00',
        });
        const rideId = String(ride.route_id ?? ride.routeId);
        await expectAlerts('ride.published', [driverId], null, rideId);
        const point = value => ({ name: value.placeName, latitude: value.latitude, longitude: value.longitude });
        const createRequest = () => call(bookingUrl, '/api/v1/bookings', passenger, 'POST', {
            rideId, requestedSeats: 1,
            passengerJourney: { origin: point(origin), destination: point(destination) },
            matchedJourney: {
                matchId: rideId, pickupMode: 'WALK_TO_ROUTE', dropoffMode: 'WALK_TO_ROUTE',
                pickupPoint: point(origin), dropoffPoint: point(destination),
            },
        });
        const booking = await createRequest();
        const bookingId = booking.bookingId;
        await expectAlerts('booking.created', [driverId, passengerId], bookingId, rideId);
        const path = '/api/v1/bookings/' + bookingId;
        await call(bookingUrl, path + '/accept', driver, 'PATCH');
        await expectAlerts('booking.accepted', [driverId, passengerId], bookingId, rideId);
        const { code } = await call(bookingUrl, path + '/completion-code', passenger, 'POST');
        const completed = await call(bookingUrl, path + '/complete', driver, 'PATCH', { code });
        assert.equal(completed.status, 'COMPLETED');
        await expectAlerts('booking.completed', [driverId, passengerId], bookingId, rideId);

        const rejected = await createRequest();
        await expectAlerts('booking.created', [driverId, passengerId], rejected.bookingId, rideId);
        await call(bookingUrl, '/api/v1/bookings/' + rejected.bookingId + '/reject', driver, 'PATCH', { reason: 'Test rejection' });
        await expectAlerts('booking.rejected', [driverId, passengerId], rejected.bookingId, rideId);

        const cancelled = await createRequest();
        await expectAlerts('booking.created', [driverId, passengerId], cancelled.bookingId, rideId);
        await call(bookingUrl, '/api/v1/bookings/' + cancelled.bookingId + '/cancel', passenger, 'PATCH', { reason: 'Test cancellation' });
        await expectAlerts('booking.cancelled', [driverId, passengerId], cancelled.bookingId, rideId);

        const notificationUrl = await listen(notificationApp);
        const inbox = '/api/notifications';
        const driverFeed = await fetch(notificationUrl + inbox, { headers: { Authorization: 'Bearer ' + driver } });
        const passengerFeed = await fetch(notificationUrl + inbox, { headers: { Authorization: 'Bearer ' + passenger } });
        assert.equal(driverFeed.status, 200);
        assert.equal(passengerFeed.status, 200);
        const driverNotifications = (await driverFeed.json()).notifications;
        const passengerNotifications = (await passengerFeed.json()).notifications;
        assert.equal(driverNotifications.length, 8);
        assert.equal(passengerNotifications.length, 7);
        assert.ok(driverNotifications.every(record => record.userId === driverId));
        assert.ok(passengerNotifications.every(record => record.userId === passengerId));
    } finally {
        worker?.stopOutboxWorker();
        for (const server of servers) await new Promise(resolve => server.close(resolve));
        for (const pool of pools) await pool.end();
        for (const channel of channels) await promisify(channel.connection.close.bind(channel.connection))();
        if (consumer) {
            await consumer.channel.deleteQueue(queue);
            await consumer.channel.deleteExchange(exchange);
            await consumer.connection.close();
        }
        if (createdDatabase) await admin.query('DROP DATABASE "' + dbName + '"');
        if (adminConnected) await admin.end();
        if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    }
});


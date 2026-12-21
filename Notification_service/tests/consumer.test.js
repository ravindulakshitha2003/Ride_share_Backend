import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { getNotificationData, handleDelivery, startEventConsumer, validateIncomingEvent } from '../src/rabbitmq.js';
import { bookingEvent, bookingStatuses, delivery, rideEvent } from './fixtures.js';

function channelProbe() {
    const calls = [];
    return {
        calls,
        ack: message => calls.push(['ack', message]),
        nack: (message, all, requeue) => calls.push(['nack', message, all, requeue]),
    };
}

for (const action of Object.keys(bookingStatuses)) {
    for (const recipient of ['driver', 'passenger']) {
        test('booking.' + action + ' is stored for ' + recipient + ' before acknowledgement', async () => {
            const channel = channelProbe();
            const event = bookingEvent(action, recipient);
            // Account roles are irrelevant; use booking ownership.
            event.data.role = recipient === 'driver' ? 'PASSENGER' : 'DRIVER';
            const message = delivery(event);
            await handleDelivery(channel, message, async (record) => {
                assert.equal(channel.calls.length, 0);
                assert.equal(record.userId, recipient);
                assert.equal(record.eventId, event.eventId);
                assert.equal(record.data.role, recipient.toUpperCase());
                channel.calls.push(['persist']);
            });
            assert.deepEqual(channel.calls, [['persist'], ['ack', message]]);
        });
    }
}

test('ride publication preserves journey and recipient', async () => {
    const event = rideEvent();
    const channel = channelProbe();
    await handleDelivery(channel, delivery(event), async record => {
        assert.equal(record.userId, 'driver');
        assert.deepEqual(record.data, event.data);
    });
    assert.equal(channel.calls[0][0], 'ack');
});

test('ride.request domain event is acknowledged without creating a notification', async () => {
    const event = bookingEvent();
    delete event.recipientUserId;
    const message = delivery(event, 'ride.request');
    const channel = channelProbe();
    await handleDelivery(channel, message, () => assert.fail('Domain event was persisted'));
    assert.deepEqual(channel.calls, [['ack', message]]);
});

const invalidCases = {
    'null JSON': () => delivery(null, 'booking.created'),
    'array JSON': () => delivery([], 'booking.created'),
    'string JSON': () => delivery('text', 'booking.created'),
    'malformed JSON': () => ({ fields: { routingKey: 'booking.created' }, content: Buffer.from('{') }),
    'missing event ID': () => delivery({ ...bookingEvent(), eventId: '' }),
    'invalid timestamp': () => delivery({ ...bookingEvent(), timestamp: 'bad' }),
    'missing title': () => delivery({ ...bookingEvent(), title: '' }),
    'missing body': () => delivery({ ...bookingEvent(), body: '  ' }),
    'unrelated recipient': () => delivery(bookingEvent('created', 'stranger')),
    'missing booking ID': () => { const e = bookingEvent(); delete e.data.bookingId; return delivery(e); },
    'invalid requested seats': () => { const e = bookingEvent(); e.data.requestedSeats = 0; return delivery(e); },
    'mismatched booking status': () => { const e = bookingEvent(); e.data.status = 'COMPLETED'; return delivery(e); },
    'mismatched routing key': () => delivery(bookingEvent('created'), 'booking.accepted'),
    'same driver and passenger': () => { const e = bookingEvent(); e.data.driverId = e.data.passengerId; return delivery(e); },
    'missing ride destination': () => { const e = rideEvent(); delete e.data.destination; return delivery(e); },
    'unsupported event': () => delivery(bookingEvent(), 'booking.unknown'),
    'invalid domain event': () => delivery(bookingEvent('accepted'), 'ride.request'),
};

for (const [name, build] of Object.entries(invalidCases)) {
    test(name + ' is rejected without requeue or storage', async () => {
        const channel = channelProbe();
        const message = build();
        await handleDelivery(channel, message, () => assert.fail('Invalid event was persisted'));
        assert.deepEqual(channel.calls, [['nack', message, false, false]]);
    });
}

test('consumer cancellation is ignored', async () => {
    const channel = channelProbe();
    await handleDelivery(channel, null, () => assert.fail('Unexpected persistence'));
    assert.deepEqual(channel.calls, []);
});

test('database write failure requests redelivery', async () => {
    const channel = channelProbe();
    const message = delivery(bookingEvent());
    await handleDelivery(channel, message, async () => { throw new Error('Database unavailable'); });
    assert.deepEqual(channel.calls, [['nack', message, false, true]]);
});

test('private OTP fields are omitted, including nested fields', () => {
    const event = bookingEvent('completed');
    event.data.completionCode = '012345';
    event.data.otp = '012345';
    event.data.verification = { completion_code: '012345', status: 'verified' };
    const record = getNotificationData(event);
    assert.equal(record.data.completionCode, undefined);
    assert.equal(record.data.otp, undefined);
    assert.deepEqual(record.data.verification, { status: 'verified' });
    assert.equal(event.data.completionCode, '012345');
});

test('consumer subscribes with durable topology and manual acknowledgement', async () => {
    const calls = [];
    const channel = Object.assign(new EventEmitter(), {
        assertExchange: async (...args) => calls.push(['exchange', ...args]),
        assertQueue: async (...args) => calls.push(['queue', ...args]),
        bindQueue: async (...args) => calls.push(['bind', ...args]),
        prefetch: async (...args) => calls.push(['prefetch', ...args]),
        consume: async (queue, callback, options) => {
            calls.push(['consume', queue, options]);
            await callback(null);
        },
    });
    const connection = Object.assign(new EventEmitter(), { createChannel: async () => channel });
    await startEventConsumer({ url: 'amqp://test', exchange: 'test.events', queue: 'test.queue', connect: async url => {
        assert.equal(url, 'amqp://test');
        return connection;
    } });
    assert.deepEqual(calls, [
        ['exchange', 'test.events', 'topic', { durable: true }],
        ['queue', 'test.queue', { durable: true }],
        ['bind', 'test.queue', 'test.events', 'ride.*'],
        ['bind', 'test.queue', 'test.events', 'booking.*'],
        ['prefetch', 10],
        ['consume', 'test.queue', { noAck: false }],
    ]);
    assert.equal(validateIncomingEvent(rideEvent(), 'ride.published').valid, true);
});

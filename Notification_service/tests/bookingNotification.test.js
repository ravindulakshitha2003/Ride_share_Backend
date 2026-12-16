import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getNotificationData } from '../src/rabbitmq.js';

test('all booking notifications store the recipient role from the booking participants', () => {
  for (const action of ['created', 'accepted', 'rejected', 'cancelled', 'completed']) {
    const event = {
      eventType: `booking.${action}`,
      title: 'Booking update',
      body: 'Open for details.',
      data: { passengerId: 'driver-booking-as-passenger', driverId: 'ride-owner', role: 'DRIVER' },
    };
    const passenger = getNotificationData({ ...event, recipientUserId: event.data.passengerId });
    const driver = getNotificationData({ ...event, recipientUserId: event.data.driverId });

    assert.equal(passenger.data.role, 'PASSENGER');
    assert.equal(passenger.userId, event.data.passengerId);
    assert.equal(driver.data.role, 'DRIVER');
    assert.equal(driver.userId, event.data.driverId);
    assert.equal(event.data.role, 'DRIVER');
  }
});

test('published ride notifications retain their existing data', () => {
  const data = { rideId: 'ride', origin: 'Colombo', destination: 'Galle' };
  const notification = getNotificationData({ eventType: 'ride.published', recipientUserId: 'driver', data });
  assert.deepEqual(notification.data, data);
});

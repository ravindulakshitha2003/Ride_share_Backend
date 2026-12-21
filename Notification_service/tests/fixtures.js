import { randomUUID } from 'node:crypto';

export const bookingStatuses = {
    created: 'PENDING', accepted: 'CONFIRMED', rejected: 'REJECTED',
    cancelled: 'CANCELLED', completed: 'COMPLETED',
};

export function bookingEvent(action = 'created', recipient = 'passenger') {
    return {
        eventId: randomUUID(),
        eventType: 'booking.' + action,
        timestamp: new Date().toISOString(),
        recipientUserId: recipient,
        title: 'Booking update',
        body: 'Your booking has changed.',
        data: {
            bookingId: 'booking-1', rideId: 'ride-1', passengerId: 'passenger',
            driverId: 'driver', requestedSeats: 1, status: bookingStatuses[action],
        },
    };
}

export function rideEvent() {
    return {
        eventId: randomUUID(), eventType: 'ride.published', timestamp: new Date().toISOString(),
        recipientUserId: 'driver', title: 'Ride published', body: 'Ride is live.',
        data: { rideId: 'ride-1', origin: 'Colombo', destination: 'Galle' },
    };
}

export function delivery(event, routingKey = event?.eventType) {
    return { fields: { routingKey }, content: Buffer.from(JSON.stringify(event)) };
}

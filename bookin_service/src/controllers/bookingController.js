
import { randomUUID } from 'node:crypto';

import { publishEvent } from '../config/rabbitmq.js';
import { createBooking } from '../services/bookingService.js';
import { createBookingSchema } from '../validators/bookingValidator.js';

export async function createBookingController(req, res, next) {
  try {

   
    // 1. Validate the incoming request
    const parsed = createBookingSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: 'Invalid booking request',
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    const passengerId = String(req.user.id);
    const driverId = String(req.body.driverId);

    if ( driverId == null || undefined ) {
      return res.status(400).json({
        success: false,
        message: 'driver id required',
      });
    }

    // 2. Prevent passengers from booking their own rides
    if (passengerId === driverId) {
      return res.status(400).json({
        success: false,
        message: 'You cannot book your own ride.',
      });
    }

    // set the paylord with driverID

      parsed.data.driverId=driverId;

    // 3. Create booking in PostgreSQL
    const booking = await createBooking(
      req.user.id,
      parsed.data
    );

    
  

    // 4. Prepare common booking information
    const bookingData = {
      bookingId: booking.booking_id,
      passengerId: booking.passenger_id,
      driverId: driverId,
      rideId: booking.ride_id,
      requestedSeats: booking.requested_seats,
      note: booking.note,
      status: booking.status,
      createdAt: booking.created_at,
    };
   



    // 5. Prepare passenger notification
    const passengerEvent = {
      eventId: randomUUID(),
      eventType: 'booking.created',
      timestamp: new Date().toISOString(),

      recipientUserId: String(booking.passenger_id),

      title: 'Booking Request Submitted',
      body: 'Your booking request has been submitted successfully. Waiting for the driver to respond.',

      data: bookingData,
    };

    // 6. Prepare driver notification

    
    const driverEvent = {
      eventId: randomUUID(),
      eventType: 'booking.created',
      timestamp: new Date().toISOString(),

      recipientUserId: String(driverId),

      title: 'New Booking Request',
      body: 'A passenger has requested to join your ride. Review the booking request.',

      data: {
        ...bookingData,
        title: 'REQUEST',
      },
    };

    // 7. Prepare ride request event for other services
    const rideRequestEvent = {
      eventId: randomUUID(),
      eventType: 'booking.created',
      timestamp: new Date().toISOString(),

      data: bookingData,
    };

    // 8. Publish all RabbitMQ events
    // A RabbitMQ failure should not hide a successfully created booking.
    const events = [
      {
        routingKey: 'booking.created',
        payload: passengerEvent,
        name: 'Passenger notification',
      },
      {
        routingKey: 'booking.created',
        payload: driverEvent,
        name: 'Driver notification',
      },
      {
        routingKey: 'ride.request',
        payload: rideRequestEvent,
        name: 'Ride request event',
      },
    ];

    const publishResults = await Promise.allSettled(
      events.map(async (event) => {
        await publishEvent(event.routingKey, event.payload);
        console.log(` ${event.name} published successfully`);
      })
    );

    publishResults.forEach((result, index) => {
      if (result.status === 'rejected') {
        console.error(
          `Failed to publish ${events[index].name}:`,
          result.reason?.message || result.reason
        );
      }
    });

    // 9. Return successful booking response
    return res.status(201).json({
      success: true,
      message: 'Booking request created successfully',

      data: bookingData,
    });

  } catch (error) {
    console.error('Create booking controller error:', error);
    next(error);
  }
}

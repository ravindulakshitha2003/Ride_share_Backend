import { getPassengerProfiles } from '../clients/passengerProfileClient.js';
import { getRideById } from '../clients/rideServiceClient.js';

// Enrich only rows already scoped to the authenticated driver; keep stored requests on dependency failure.
export async function enrichDriverBookings(bookings) {
  try {
    const profiles = await getPassengerProfiles(bookings.map(booking => booking.passengerId));
    return bookings.map(booking => ({ ...booking, passenger: profiles.get(booking.passengerId) ?? null }));
  } catch {
    return bookings.map(booking => ({ ...booking, passenger: null }));
  }
}

// Load optional profile and ride context independently after the booking ownership check.
export async function enrichDriverBooking(booking) {
  const [profileResult, rideResult] = await Promise.allSettled([
    getPassengerProfiles([booking.passengerId]),
    getRideById(booking.rideId),
  ]);
  const passenger = profileResult.status === 'fulfilled' ? profileResult.value.get(booking.passengerId) ?? null : null;
  const data = rideResult.status === 'fulfilled' ? rideResult.value : null;
  const ride = data && data.driverId === booking.driverId ? {
    rideId: data.rideId,
    origin: data.origin,
    destination: data.destination,
    departureAt: data.departureAt,
    routeGeometry: data.routeGeometry,
  } : null;
  return {
    ...booking, passenger, ride,
    availability: {
      profile: passenger ? 'AVAILABLE' : profileResult.status === 'fulfilled' ? 'NOT_FOUND' : 'UNAVAILABLE',
      ride: ride ? 'AVAILABLE' : rideResult.status === 'rejected' && rideResult.reason?.status === 404 ? 'NOT_FOUND' : 'UNAVAILABLE',
    },
  };
}

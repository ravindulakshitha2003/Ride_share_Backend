import { findRideProfileIds } from '../repositories/bookingLifecycleRepository.js';
import { getRideById } from '../clients/rideServiceClient.js';
import { HttpError } from '../utils/httpError.js';

// Return the ride's actual driver and confirmed passenger summaries; restrict passenger contact data to participants.
export async function getRideProfiles(rideId, driverId, actor) {
  const ride = await getRideById(rideId);
  if (ride.driverId !== driverId) throw new HttpError(404, 'Ride not found');
  const { passengerIds } = await findRideProfileIds(rideId, driverId);
  const ids = [...new Set([driverId, ...passengerIds])];
  const profiles = [];
  const base = (process.env.AUTH_SERVICE_URL || 'http://localhost:4001').replace(/\/+$/, '');
  for (let index = 0; index < ids.length; index += 50) {
    const response = await fetch(base + '/api/auth/users/profiles/batch', {
      method: 'POST',
      signal: AbortSignal.timeout(4000),
      headers: {
        'Content-Type': 'application/json',
        'X-Booking-Service-Token': process.env.BOOKING_PROFILE_SERVICE_TOKEN || '',
      },
      body: JSON.stringify({ userIds: ids.slice(index, index + 50) }),
    });
    if (!response.ok) throw new HttpError(502, 'Unable to retrieve ride profiles');
    const result = await response.json();
    if (!Array.isArray(result.data)) throw new HttpError(502, 'Invalid profile response');
    profiles.push(...result.data);
  }
  const driver = profiles.find(profile => profile.id === driverId);
  if (!driver) throw new HttpError(404, 'Driver profile not found');
  const participant = actor.id === driverId || passengerIds.includes(actor.id);
  const passengers = profiles.filter(profile => passengerIds.includes(profile.id)).map(profile =>
    participant ? profile : { id: profile.id, name: profile.name, profilePhotoUrl: profile.profilePhotoUrl }
  );
  return { driver, passengers };
}

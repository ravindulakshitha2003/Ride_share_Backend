// =============================================================================
// RIDE PROFILES SERVICE
//
// Gets driver and confirmed passenger profiles from Authentication Service.
// =============================================================================

import { findRideProfileIds } from '../repositories/bookingLifecycleRepository.js';

const AUTH_SERVICE_URL =
  process.env.AUTH_SERVICE_URL || 'http://localhost:4001';

// Example endpoint - change this when your Authentication Service endpoint
// is confirmed.
const AUTH_PROFILE_ENDPOINT = '/api/v1/users/profiles/batch';

export async function getRideProfiles(rideId, driverId, authorization) {
  // 1. Get driver and passenger IDs from Booking Database.
  const { driverId: authenticatedDriverId, passengerIds } =
    await findRideProfileIds(rideId, driverId);

  // 2. Combine all IDs into one array.
  const userIds = [
    authenticatedDriverId,
    ...passengerIds,
  ];

  // 3. Send all IDs to Authentication Service.
  const response = await fetch(
    `${AUTH_SERVICE_URL}${AUTH_PROFILE_ENDPOINT}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authorization ? { Authorization: authorization } : {}),
      },
      body: JSON.stringify({
        userIds,
      }),
    },
  );

  if (!response.ok) {
    const errorText = await response.text();

    console.error(
      '[rideProfilesService] Authentication Service error:',
      response.status,
      errorText,
    );

    const error = new Error('Unable to retrieve user profiles');
    error.statusCode = 502;
    throw error;
  }

  const result = await response.json();

  // 4. Read the returned profile list.
  const profiles = result.data ?? result;

  if (!Array.isArray(profiles)) {
    const error = new Error(
      'Invalid profile response from Authentication Service',
    );
    error.statusCode = 502;
    throw error;
  }

  // 5. Separate driver and passengers.
  const driver = profiles.find(
    (profile) => String(profile._id) === authenticatedDriverId,
  );

  const passengers = profiles.filter((profile) =>
    passengerIds.includes(String(profile._id)),
  );

  if (!driver) {
    const error = new Error('Driver profile was not found');
    error.statusCode = 404;
    throw error;
  }

  return {
    driver,
    passengers,
  };
}
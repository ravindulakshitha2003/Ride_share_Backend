// Retrieve safe passenger profiles in batches of at most 50, with bounded dependency calls.
export async function getPassengerProfiles(ids) {
  const unique = [...new Set(ids.map(String))].filter(id => /^[a-f0-9]{24}$/i.test(id));
  const batches = [];
  for (let index = 0; index < unique.length; index += 50) {
    batches.push(unique.slice(index, index + 50));
  }
  const results = await Promise.all(batches.map(async userIds => {
    const baseUrl = (process.env.AUTH_SERVICE_URL || 'http://localhost:4001').replace(/\/+$/, '');
    const response = await fetch(baseUrl + '/internal/v1/booking-passenger-profiles/batch', {
      method: 'POST',
      signal: AbortSignal.timeout(4000),
      headers: {
        'Content-Type': 'application/json',
        'X-Booking-Service-Token': process.env.BOOKING_PROFILE_SERVICE_TOKEN || '',
      },
      body: JSON.stringify({ userIds }),
    });
    if (!response.ok) throw new Error('Passenger profile service unavailable');
    const result = await response.json();
    if (!Array.isArray(result.data)) throw new Error('Invalid passenger profile response');
    return result.data.filter(profile => userIds.includes(profile.id)).map(profile => ({
      id: profile.id,
      name: profile.name ?? null,
      profilePhotoUrl: profile.profilePhotoUrl ?? null,
      emailVerified: profile.emailVerified ?? null,
      rating: profile.rating ? { average: profile.rating.average ?? null, count: profile.rating.count } : null,
    }));
  }));
  return new Map(results.flat().map(profile => [profile.id, profile]));
}

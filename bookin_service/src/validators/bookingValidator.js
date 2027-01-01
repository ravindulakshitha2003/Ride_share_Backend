import { z } from 'zod';

const locationSchema = z.object({
  name: z.string().trim().min(1).max(255),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

const matchedJourneySchema = z.object({
  matchId: z.string().trim().min(1),
  pickupMode: z.enum(['WALK_TO_ROUTE', 'DRIVER_DETOUR']),
  dropoffMode: z.enum(['WALK_TO_ROUTE', 'DRIVER_DETOUR']),
  pickupPoint: locationSchema,
  dropoffPoint: locationSchema,
  pickupWalkDistanceM: z.number().int().min(0).nullable().default(null),
  dropoffWalkDistanceM: z.number().int().min(0).nullable().default(null),
  extraDistanceM: z.number().int().min(0).nullable().default(null),
  extraDurationSeconds: z.number().int().min(0).nullable().default(null),
});

// Validate the selected local travel date, time and IANA timezone.
const requestedTravelSchema = z.object({
  date: z.string().date(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  timezone: z.string().min(1).refine((value) => {
    try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; }
    catch { return false; }
  }, 'Invalid timezone'),
});

export const createBookingSchema = z.object({
  rideId: z.string().trim().min(1),
  requestedSeats: z.number().int().min(1).max(8),
  note: z.string().trim().max(1000).optional().nullable(),
  passengerJourney: z.object({
    origin: locationSchema,
    destination: locationSchema,
  }),
  matchedJourney: matchedJourneySchema,
  requestedTravel: requestedTravelSchema.optional().nullable(),
  expectedFare: z.object({ perSeat: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/), currency: z.string().trim().min(1).max(20) }).optional(),
});

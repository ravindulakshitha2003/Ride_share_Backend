import asyncHandler from "../../utils/asyncHandler.js";
import {
  publishSelectedRoute,
  searchRoutes,
  getRouteDetails
} from "./routeMatching.service.js";
import { updateSeatsById, findRouteById, verifyRouteMatch } from './routeMatching.repository.js';

export const publishRoute = asyncHandler(async (req, res) => {
  // Save the route + stops in PostgreSQL. The 'ride.published' event is written
  // to the outbox table in the same transaction and sent to RabbitMQ by
  // outboxWorker.js, so we must NOT publish again here.
  const data = await publishSelectedRoute(req.body, req.user);

  return res.status(201).json({
    success: true,
    message: 'Selected driver route published successfully',
    data
  });
});

export const searchMatchingRoutes = asyncHandler(async (req, res) => {
  const data = await searchRoutes(req.body);


     console.log(data);

  res.status(200).json({
    success: true,
    count: data.length,
    data,
  });
});

export const getRoute = asyncHandler(async (req, res) => {
  const data = await getRouteDetails(req.params.id);

  res.status(200).json({
    success: true,
    data
  });
});

export const updateRideSeats = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const delta = Number(req.body?.delta);

  if (!Number.isInteger(delta) || delta === 0) {
    return res.status(400).json({ success: false, message: 'delta must be a non-zero integer' });
  }

  const updated = await updateSeatsById(id, delta);

  if (!updated) {
    // No row updated: either the ride does not exist, or the change is not allowed.
    const route = await findRouteById(id);
    if (!route) {
      return res.status(404).json({ success: false, message: 'Route not found' });
    }
    return res.status(409).json({
      success: false,
      message: `Seat change not allowed (available: ${route.available_seats}, delta: ${delta})`
    });
  }

  console.log(`[ride-service] seats updated for ${id}: delta ${delta} -> available ${updated.available_seats}`);

  return res.status(200).json({ success: true, data: updated });
});

// Validate a trusted booking-service request against the selected published route.
export const validateBookingMatch = asyncHandler(async (req, res) => {
  const { passengerJourney, matchedJourney } = req.body ?? {};
  const { origin, destination } = passengerJourney ?? {};
  const { pickupPoint, dropoffPoint, pickupMode, dropoffMode } = matchedJourney ?? {};
  const validPoint = point => Number.isFinite(point?.latitude) && Math.abs(point.latitude) <= 90 &&
    Number.isFinite(point?.longitude) && Math.abs(point.longitude) <= 180;
  if (![origin, destination, pickupPoint, dropoffPoint].every(validPoint) ||
      ![pickupMode, dropoffMode].every(mode => ['WALK_TO_ROUTE', 'DRIVER_DETOUR'].includes(mode))) {
    return res.status(400).json({ success: false, message: 'Invalid journey points' });
  }
  const data = await verifyRouteMatch(req.params.id, origin, destination, pickupPoint, dropoffPoint, pickupMode, dropoffMode);
  if (!data) return res.status(409).json({ success: false, message: 'Selected route no longer matches' });
  return res.json({ success: true, data });
});

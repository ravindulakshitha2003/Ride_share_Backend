import pool from '../../db/pool.js';
import { FIND_MATCHING_ROUTES, GET_ROUTE_BY_ID } from './routeMatching.sql.js';

export async function saveSelectedDriverRoute(routeData, createEvent) {
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // 1. Save the main route in driver_routes
        const routeQuery = `
            INSERT INTO driver_routes (
                driver_id,
                driver_name,
                vehicle_id,

                origin_name,
                origin_latitude,
                origin_longitude,

                destination_name,
                destination_latitude,
                destination_longitude,

                route_line,
                distance_meters,
                duration_seconds,

                departure_at,
                available_seats,

                price_per_seat,
                currency,
                status,

                ride_preferences,
                max_passenger_waiting_minutes,

                no_of_requests,
                no_of_bookings
            )
            VALUES (
                $1, $2, $3,
                $4, $5, $6,
                $7, $8, $9,
                ST_SetSRID(ST_GeomFromGeoJSON($10), 4326),
                $11, $12,
                $13, $14,
                $15, $16, 'PUBLISHED',
                $17::jsonb, $18,
                $19, $20
            )
            RETURNING
                route_id,
                driver_id,
                driver_name,
                vehicle_id,

                origin_name,
                origin_latitude,
                origin_longitude,

                destination_name,
                destination_latitude,
                destination_longitude,

                ST_AsGeoJSON(route_line)::json AS route_geometry,

                distance_meters,
                duration_seconds,
                departure_at,
                available_seats,

                price_per_seat,
                currency,

                ride_preferences,
                max_passenger_waiting_minutes,

                no_of_requests,
                no_of_bookings,

                status,
                created_at;
        `;

        const routeValues = [
            routeData.driverId,
            routeData.driverName,
            routeData.vehicleId,

            routeData.originName,
            routeData.originLatitude,
            routeData.originLongitude,

            routeData.destinationName,
            routeData.destinationLatitude,
            routeData.destinationLongitude,

            JSON.stringify(routeData.geometry),

            routeData.distanceMeters,
            routeData.durationSeconds,

            routeData.departureAt,
            routeData.availableSeats,

            routeData.pricePerSeat,
            routeData.currency,

            JSON.stringify(routeData.ridePreferences || {}),
            routeData.maxPassengerWaitingMinutes ?? 5,

            0,
            0
        ];

        const result = await client.query(routeQuery, routeValues);
        const savedRide = result.rows[0];

        // 2. Save intermediate stops
        const savedStops = [];

        if (
            Array.isArray(routeData.intermediateStops) &&
            routeData.intermediateStops.length > 0
        ) {
            for (let i = 0; i < routeData.intermediateStops.length; i++) {
                const stop = routeData.intermediateStops[i];

                const stopQuery = `
                    INSERT INTO driver_route_stops (
                        route_id,
                        stop_order,
                        location,
                        reason,
                        arrival_time,
                        duration_minutes,
                        description,
                        flexible_time
                    )
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                    RETURNING
                        stop_id,
                        route_id,
                        stop_order,
                        location,
                        reason,
                        arrival_time,
                        duration_minutes,
                        description,
                        flexible_time;
                `;

                const stopValues = [
                    savedRide.route_id,
                    i + 1,
                    stop.location || '',
                    stop.reason || null,
                    stop.arrivalTime || null,
                    Number(stop.durationMinutes) || 0,
                    stop.description || null,
                    Boolean(stop.flexibleTime)
                ];

                const stopRes = await client.query(stopQuery, stopValues);
                savedStops.push(stopRes.rows[0]);
            }
        }

        savedRide.intermediate_stops = savedStops;

        // 3. Build notification event
        const event = createEvent(savedRide);

        // 4. Save event in Outbox table
        const outboxQuery = `
            INSERT INTO outbox_events (
                event_id,
                aggregate_type,
                aggregate_id,
                event_type,
                routing_key,
                payload
            )
            VALUES ($1, $2, $3, $4, $5, $6::jsonb);
        `;

        await client.query(outboxQuery, [
            event.eventId,
            'ride',
            savedRide.route_id,
            event.eventType,
            'ride.published',
            JSON.stringify(event)
        ]);

        // 5. Commit transaction
        await client.query('COMMIT');

        return savedRide;

    } catch (error) {
        try {
            await client.query('ROLLBACK');
        } catch (rollbackError) {
            console.error(
                'Transaction rollback failed:',
                rollbackError.message
            );
        }

        throw error;

    } finally {
        client.release();
    }
}

export async function findMatchingRoutes(p) {
    const result = await pool.query(FIND_MATCHING_ROUTES, [
        p.pickupLng, p.pickupLat, p.dropoffLng, p.dropoffLat,
        p.seats, p.departFrom, p.departTo, p.maxDistanceMeters
    ]);
    return result.rows;
}

export async function findRouteById(routeId) {
    const result = await pool.query(GET_ROUTE_BY_ID, [routeId]);
    return result.rows[0] || null;
}

export async function updateSeatsById(routeId, delta) {
  // The WHERE clause makes this safe: if the change would push available_seats
  // below 0 (or above 20) NO row is updated and null is returned, so the caller
  // can answer 409 instead of silently clamping.
  const result = await pool.query(
    `UPDATE driver_routes
        SET available_seats = available_seats + $2,
            no_of_bookings = GREATEST(0, COALESCE(no_of_bookings, 0) - $2),
            updated_at = NOW()
      WHERE route_id = $1
        AND available_seats + $2 BETWEEN 0 AND 20
      RETURNING route_id, available_seats, no_of_bookings, status`,
    [routeId, delta]
  );

  return result.rows[0] || null;
}

export async function updateRequestSeats(routeId, delta) {
  const result = await pool.query(
    `UPDATE driver_routes
        SET no_of_requests = GREATEST(0, COALESCE(no_of_requests, 0) + $2),
            updated_at = NOW()
      WHERE route_id = $1
      RETURNING route_id, no_of_requests, status`,
    [routeId, delta]
  );

  return result.rows[0] || null;
}

// Reuse the search matcher's UTM closest-point and pickup-before-drop-off calculations for a selected ride.
export async function verifyRouteMatch(rideId, origin, destination, pickup, dropoff, pickupMode, dropoffMode) {
  const result = await pool.query(`
    WITH points AS (
      SELECT ST_Transform(route_line, 32644) AS line,
        ST_Transform(ST_SetSRID(ST_MakePoint($2, $3), 4326), 32644) AS origin,
        ST_Transform(ST_SetSRID(ST_MakePoint($4, $5), 4326), 32644) AS destination,
        ST_Transform(ST_SetSRID(ST_MakePoint($6, $7), 4326), 32644) AS pickup,
        ST_Transform(ST_SetSRID(ST_MakePoint($8, $9), 4326), 32644) AS dropoff
      FROM driver_routes WHERE route_id = $1 AND status = 'PUBLISHED' AND departure_at > NOW()
    )
    SELECT ROUND(ST_Distance(line, origin))::int AS "pickupWalkDistanceM",
           ROUND(ST_Distance(line, destination))::int AS "dropoffWalkDistanceM"
    FROM points
    WHERE ST_LineLocatePoint(line, origin) < ST_LineLocatePoint(line, destination)
      AND ($10 <> 'WALK_TO_ROUTE' OR ST_DWithin(ST_ClosestPoint(line, origin), pickup, 5))
      AND ($11 <> 'WALK_TO_ROUTE' OR ST_DWithin(ST_ClosestPoint(line, destination), dropoff, 5))
  `, [rideId, origin.longitude, origin.latitude, destination.longitude, destination.latitude,
    pickup.longitude, pickup.latitude, dropoff.longitude, dropoff.latitude, pickupMode, dropoffMode]);
  return result.rows[0] ?? null;
}

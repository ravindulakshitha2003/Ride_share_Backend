import crypto from "node:crypto";

/*
  Called after a lorry is saved. Developer 05 (Kumarinda): publish `event` here with the existing
  RabbitMQ publisher and the agreed exchange and routing key. `dedupeKey` is the same every time
  for this lorry, so a consumer can ignore a repeat and avoid duplicate notifications.
*/
export async function publishLorryRegistered(vehicle, driverUserId) {
  const event = {
    eventId: crypto.randomUUID(),
    dedupeKey: `vehicle.lorry.registered:${vehicle._id}`,
    eventType: "vehicle.lorry.registered",
    driverId: String(driverUserId), // the User id, which is who gets the notification
    vehicleId: String(vehicle._id),
    registrationNumber: vehicle.plateNumber,
    occurredAt: new Date().toISOString(),
  };

  // TODO(Developer 05): publish the event here
  console.info("[lorry-event]", event.eventType, event.vehicleId);
  return event;
}
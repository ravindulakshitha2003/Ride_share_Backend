// The lorry as the API returns it: flat fields, as the app expects.
// Never includes the Cloudinary public id.
export function toLorryResponse(vehicle) {
  const v = typeof vehicle.toObject === "function" ? vehicle.toObject() : vehicle;

  return {
    _id: String(v._id),
    driver: String(v.driver), // the Driver document id, the same as for every other vehicle
    vehicleType: "Lorry",     // stored as "lorry", shown the way the app writes it
    brand: v.brand,
    color: v.color,
    lorryCategory: v.lorryCategory,
    bodyType: v.bodyType,
    plateNumber: v.plateNumber,
    crNumber: v.crNumber,
    overallHeightM: v.overallHeightM,
    cargoLengthM: v.cargoLengthM,
    cargoWidthM: v.cargoWidthM,
    cargoInternalHeightM: v.cargoInternalHeightM,
    maxLoadCapacityKg: v.maxLoadCapacityKg,
    revenueLicenceExpiry: v.revenueLicenceExpiry,
    insuranceExpiry: v.insuranceExpiry,
    vehiclePhotoUrl: v.vehiclePhotoUrl, // the same name the other vehicles use
    vehiclePhoto: v.vehiclePhotoUrl,    // the same URL under the name of the app's form field
    status: v.status ?? "Pending",
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
  };
}

// For the vehicle lists: lorries are shaped for the app, every other vehicle stays exactly as it was.
export function toVehicleResponse(vehicle) {
  return vehicle?.vehicleType === "lorry" ? toLorryResponse(vehicle) : vehicle;
}
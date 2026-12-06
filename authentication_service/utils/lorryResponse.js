// The lorry as the API returns it. Never includes Cloudinary public IDs.
export function toLorryResponse(vehicle) {
  const v = typeof vehicle.toObject === "function" ? vehicle.toObject() : vehicle;

  return {
    id: String(v._id),
    driverId: String(v.driver), // the Driver document's id, like every other vehicle
    vehicleType: v.vehicleType,
    plateNumber: v.plateNumber, // the lorry's registration number
    brand: v.brand,             // manufacturer
    model: v.model,
    year: v.year,               // manufacturing year
    crNumber: v.crNumber ?? null,
    vehicleDescription: v.vehicleDescription ?? "",
    revenueLicenceExpiry: v.revenueLicenceExpiry ?? null,
    insuranceExpiry: v.insuranceExpiry ?? null,
    lorry: v.lorry
      ? {
          bodyType: v.lorry.bodyType,
          maxPayloadKg: v.lorry.maxPayloadKg,
          cargoLengthCm: v.lorry.cargoLengthCm,
          cargoWidthCm: v.lorry.cargoWidthCm,
          cargoHeightCm: v.lorry.cargoHeightCm,
          cargoVolumeM3: v.lorry.cargoVolumeM3,
          hasCover: v.lorry.hasCover,
          hasRefrigeration: v.lorry.hasRefrigeration,
        }
      : null,
    photos: (v.photos ?? []).map((p) => ({ url: p.url, isPrimary: Boolean(p.isPrimary) })),
    // Only present when the documents were loaded. Details only, never a link.
    ...(Array.isArray(v.documents) && {
      documents: v.documents.map((d) => ({
        type: d.type,
        mimeType: d.mimeType ?? null,
        format: d.format ?? null,
        uploadedAt: d.uploadedAt,
      })),
    }),
    verificationStatus: v.verificationStatus ?? null,
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
  };
}
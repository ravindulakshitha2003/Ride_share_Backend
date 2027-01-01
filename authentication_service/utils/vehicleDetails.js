// =====================================================================
// Vehicle details helpers  (Developer 03 – Lorry Details Backend)
//
// Small functions used by the vehicle details APIs:
//   GET /api/vehicles/me?type=lorry
//   GET /api/vehicles/:id
//   GET /api/vehicles/:id/documents/:documentType
//
// They never touch the database, so they can be unit tested on their own
// (see tests/vehicleDetails.test.js).
// =====================================================================

import { toLorryResponse } from "./lorryResponse.js";
import { DOCUMENT_LABELS, LORRY_DOCUMENT_TYPES } from "./lorryConstants.js";

// Every vehicle type the Vehicle model accepts (models/Vehicle.js).
export const VEHICLE_TYPES = ["car", "van", "suv", "other", "lorry"];

// How long a signed document link works, in seconds (10 minutes).
// Short on purpose: documents are private (CR book, licence, insurance).
export const DOCUMENT_LINK_TTL_SECONDS = 600;

// ---------------------------------------------------------------------
// Reads the optional ?type= filter from the query string.
//
//   no ?type            -> { type: null }      (return every vehicle, as before)
//   ?type=lorry         -> { type: "lorry" }
//   ?type=LORRY         -> { type: "lorry" }   (case does not matter)
//   ?type=boat          -> { error: "..." }    (controller answers 400)
//   ?type=car&type=van  -> { error: "..." }    (only one type at a time)
// ---------------------------------------------------------------------
export function parseVehicleTypeFilter(query = {}) {
  const raw = query.type;

  // No filter given: keep the old behaviour of returning all vehicles.
  if (raw === undefined || raw === "") {
    return { type: null };
  }

  // Express turns ?type=a&type=b into an array. Only one type is allowed.
  if (typeof raw !== "string") {
    return { error: "type must be a single value" };
  }

  const type = raw.trim().toLowerCase();

  if (!VEHICLE_TYPES.includes(type)) {
    return { error: `type must be one of: ${VEHICLE_TYPES.join(", ")}` };
  }

  return { type };
}

// ---------------------------------------------------------------------
// Builds the API response for ONE vehicle.
//
//   Lorry      -> the lorry shape from Developer 02 (utils/lorryResponse.js)
//                 plus a readable "label" on every document.
//                 Never contains Cloudinary public IDs or document links.
//   Car/van/.. -> the vehicle as the existing endpoints already return it,
//                 so nothing changes for passenger vehicles.
// ---------------------------------------------------------------------
export function toVehicleDetailsResponse(vehicle) {
  // Works with both a Mongoose document and a plain .lean() object.
  const v = typeof vehicle.toObject === "function" ? vehicle.toObject() : { ...vehicle };

  if (v.vehicleType !== "lorry") {
    // Documents are a lorry feature. Keep them out so a car looks exactly
    // like it does in GET /api/vehicles/me.
    delete v.documents;
    delete v.vehiclePhotoPublicId; // private Cloudinary id, never sent
    return v;
  }

  const body = toLorryResponse(v);
  // Older lorry records use a nested details shape. Keep that response compatible
  // while retaining the current flat lorry fields and excluding private asset IDs.
  if (v.lorry) {
    body.id = String(v._id);
    body.vehicleType = "lorry";
    body.lorry = {
      bodyType: v.lorry.bodyType,
      maxPayloadKg: v.lorry.maxPayloadKg,
      cargoLengthCm: v.lorry.cargoLengthCm,
      cargoWidthCm: v.lorry.cargoWidthCm,
      cargoHeightCm: v.lorry.cargoHeightCm,
      cargoVolumeM3: v.lorry.cargoVolumeM3,
      hasCover: v.lorry.hasCover,
      hasRefrigeration: v.lorry.hasRefrigeration,
    };
    body.verificationStatus = v.verificationStatus;
    body.photos = (v.photos || []).map(photo => ({ url: photo.url, isPrimary: photo.isPrimary }));
    body.documents = (v.documents || []).map(doc => ({ type: doc.type, mimeType: doc.mimeType }));
  }

  // Add a human-readable name for each document, e.g. "Revenue licence",
  // so the details page does not need its own copy of the labels.
  if (Array.isArray(body.documents)) {
    body.documents = body.documents.map((doc) => ({
      ...doc,
      label: DOCUMENT_LABELS[doc.type] ?? doc.type,
    }));
  }

  return body;
}

// True when the value is one of the lorry document types
// ("crBook", "revenueLicence", "insuranceCertificate").
export function isLorryDocumentType(value) {
  return LORRY_DOCUMENT_TYPES.includes(value);
}

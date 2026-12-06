// =====================================================================
// Vehicle details controller  (Developer 03 – Lorry Details Backend)
//
//   GET /api/vehicles/:id                          one vehicle, full lorry details
//   GET /api/vehicles/:id/documents/:documentType  short-lived link to one document
//
// The list endpoint (GET /api/vehicles/me) stays in vehicleController.js;
// it only gained an optional ?type= filter.
//
// Security rules used in this file:
//   - The driver is always taken from the login token (req.user.id),
//     never from the URL or the body.
//   - A vehicle that belongs to another driver gets the SAME 404 as a
//     vehicle that does not exist, so nobody can find out which IDs exist.
//   - Cloudinary public IDs are never returned. Documents are only opened
//     through a signed link that expires after 10 minutes.
// =====================================================================

import mongoose from "mongoose";

import Vehicle from "../models/Vehicle.js";
import Driver from "../models/Driver.js";
import { DOCUMENT_LABELS } from "../utils/lorryConstants.js";
import { signedDocumentUrl } from "../utils/lorryUploads.js";
import {
  DOCUMENT_LINK_TTL_SECONDS,
  isLorryDocumentType,
  toVehicleDetailsResponse,
} from "../utils/vehicleDetails.js";

// ---------------------------------------------------------------------
// Shared helper: find a vehicle that belongs to the logged-in driver.
//
// Returns one of:
//   { vehicle }                      found and owned by this driver
//   { status: 400 | 404, message }   send this back to the app
// ---------------------------------------------------------------------
async function findMyVehicle(userId, vehicleId) {
  // 1. The ID must look like a MongoDB ObjectId (24 hex characters).
  //    isObjectIdOrHexString is stricter than isValidObjectId, which also
  //    accepts any 12-character word.
  if (!mongoose.isObjectIdOrHexString(vehicleId)) {
    return { status: 400, message: "Invalid vehicle ID" };
  }

  // 2. Vehicles point at the Driver document, not at the User,
  //    so look up the driver profile of the logged-in user first.
  const driver = await Driver.findOne({ driverId: userId }).select("_id").lean();

  if (!driver) {
    return { status: 404, message: "Driver profile not found" };
  }

  // 3. Search by vehicle ID AND owner in one query.
  //    "+documents" asks for the private document details, which the
  //    Vehicle model hides from normal queries (select: false).
  const vehicle = await Vehicle.findOne({ _id: vehicleId, driver: driver._id })
    .select("+documents")
    .lean();

  if (!vehicle) {
    // Same answer for "does not exist" and "belongs to someone else".
    return { status: 404, message: "Vehicle not found" };
  }

  return { vehicle };
}

// ---------------------------------------------------------------------
// GET /api/vehicles/:id
//
// Returns one of the logged-in driver's vehicles.
// For a lorry this includes: basic details, cargo specs, body type,
// cover/refrigeration, photos, document details (no links),
// verification status and the registration date (createdAt).
// ---------------------------------------------------------------------
export async function getMyVehicleById(req, res, next) {
  try {
    const result = await findMyVehicle(req.user.id, req.params.id);

    if (!result.vehicle) {
      return res.status(result.status).json({ message: result.message });
    }

    return res.status(200).json({
      message: "Vehicle retrieved successfully",
      vehicle: toVehicleDetailsResponse(result.vehicle),
    });
  } catch (error) {
    // Unexpected problems go to the central error handler in index.js.
    return next(error);
  }
}

// ---------------------------------------------------------------------
// GET /api/vehicles/:id/documents/:documentType
//
// documentType is one of: crBook, revenueLicence, insuranceCertificate
//
// Returns a link that opens the private document for 10 minutes.
// The app calls this only when the driver taps "View" on a document,
// so links are never stored or shown in lists.
// ---------------------------------------------------------------------
export async function getMyVehicleDocumentLink(req, res, next) {
  try {
    const { id, documentType } = req.params;

    // 1. Only the three known document types are allowed.
    if (!isLorryDocumentType(documentType)) {
      return res.status(400).json({ message: "Invalid document type" });
    }

    // 2. The vehicle must exist and belong to this driver.
    const result = await findMyVehicle(req.user.id, id);

    if (!result.vehicle) {
      return res.status(result.status).json({ message: result.message });
    }

    // 3. Find the requested document on the lorry.
    //    Cars and vans have no documents, so they also end up here as 404.
    const doc = (result.vehicle.documents ?? []).find((d) => d.type === documentType);

    if (!doc) {
      return res.status(404).json({ message: "Document not found" });
    }

    // 4. Create the signed link (helper written by Developer 02).
    const url = signedDocumentUrl(doc, DOCUMENT_LINK_TTL_SECONDS);
    const expiresAt = new Date(Date.now() + DOCUMENT_LINK_TTL_SECONDS * 1000);

    // The link is private: tell browsers and proxies not to keep a copy.
    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      documentType,
      label: DOCUMENT_LABELS[documentType],
      mimeType: doc.mimeType ?? null,
      url,
      expiresAt,
    });
  } catch (error) {
    return next(error);
  }
}

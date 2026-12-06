import mongoose from "mongoose";

import {
  LORRY_BODY_TYPES,
  LORRY_DOCUMENT_TYPES,
  VERIFICATION_STATUSES,
} from "../utils/lorryConstants.js";

// Passenger seats, luggage space, colour and the licence expiry dates only make sense for
// cars, vans and SUVs. They stay required for those and are optional for lorries.
// "this" is the vehicle being validated.
const isLorry = function () {
  return this.vehicleType === "lorry";
};
const notLorry = function () {
  return this.vehicleType !== "lorry";
};

// Lorry-specific specifications
const lorrySchema = new mongoose.Schema(
  {
    bodyType: { type: String, enum: LORRY_BODY_TYPES, required: true },
    maxPayloadKg: { type: Number, required: true, min: 100, max: 40000 },
    cargoLengthCm: { type: Number, required: true, min: 100, max: 2000 },
    cargoWidthCm: { type: Number, required: true, min: 100, max: 300 },
    cargoHeightCm: { type: Number, required: true, min: 100, max: 400 },
    cargoVolumeM3: { type: Number, required: true, min: 0.1, max: 240 },
    hasCover: { type: Boolean, required: true },
    hasRefrigeration: { type: Boolean, required: true },
  },
  { _id: false }
);

// Public vehicle photos (the same visibility as the existing vehicle photo)
const photoSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, trim: true },
    publicId: { type: String, required: true },
    isPrimary: { type: Boolean, default: false },
  },
  { _id: false }
);

// Private documents. There is no public URL: a short-lived signed link is created when needed.
const documentSchema = new mongoose.Schema(
  {
    type: { type: String, enum: LORRY_DOCUMENT_TYPES, required: true },
    publicId: { type: String, required: true },
    resourceType: { type: String, required: true }, // "image" (also used for PDFs by Cloudinary)
    format: { type: String },
    mimeType: { type: String },
    sizeBytes: { type: Number },
    originalName: { type: String },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const vehicleSchema = new mongoose.Schema(
  {
    // Link the vehicle to the registered driver/user
    driver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    // Vehicle information
    vehicleType: {
      type: String,
      enum: ["car", "van", "suv", "other", "lorry"],
      required: true,
      lowercase: true,
      trim: true,
    },

    brand: {
      type: String,
      required: true,
      trim: true,
    },

    model: {
      type: String,
      required: true,
      trim: true,
    },

    year: {
      type: Number,
      required: true,
      min: 1900,
      max: new Date().getFullYear() + 1,
    },

    color: {
      type: String,
      required: notLorry,
      trim: true,
    },

    plateNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
    },

    passengerSeats: {
      type: Number,
      required: notLorry,
      min: 1,
      max: 100,
    },

    airConditioning: {
      type: Boolean,
      default: false,
    },

    luggageSpace: {
      type: String,
      enum: ["available", "limited", "unavailable"],
      required: notLorry,
      lowercase: true,
    },

    vehicleDescription: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    // Unique when present (see the index below). Optional for lorries.
    crNumber: {
      type: String,
      required: notLorry,
      trim: true,
    },

    revenueLicenceExpiry: {
      type: Date,
      required: notLorry,
    },

    insuranceExpiry: {
      type: Date,
      required: notLorry,
    },

    // Uploaded vehicle photo. For a lorry this is the first (primary) photo, so existing
    // screens that show one photo keep working.
    vehiclePhotoUrl: {
      type: String,
      required: true,
      trim: true,
    },

    vehiclePhotoPublicId: {
      type: String,
      required: true,
      select: false,
    },

    // Lorry only 
    lorry: {
      type: lorrySchema,
      required: isLorry,
      default: undefined, // cars, vans and SUVs have no "lorry" object
    },

    photos: {
      type: [photoSchema],
      default: [],
    },

    // select: false keeps private document details out of every normal query.
    // The lorry details API asks for them explicitly with .select("+documents").
    documents: {
      type: [documentSchema],
      select: false,
      default: [],
    },

    // Lorries start as "pending". Cars, vans and SUVs have no vehicle-level status yet.
    verificationStatus: {
      type: String,
      enum: VERIFICATION_STATUSES,
      default: function () {
        return this.vehicleType === "lorry" ? "pending" : undefined;
      },
    },
  },
  { timestamps: true }
);

vehicleSchema.index({ driver: 1, createdAt: -1 });

// Admin review queue: "pending lorries, oldest first"
vehicleSchema.index({ vehicleType: 1, verificationStatus: 1, createdAt: -1 });

// A CR number must be unique, but only when the vehicle has one. A normal unique index would
// treat every lorry without a CR number as a duplicate of the others.
// Created for existing databases by migrations/001-lorry-support.js
vehicleSchema.index(
  { crNumber: 1 },
  {
    unique: true,
    name: "crNumber_unique_when_present",
    partialFilterExpression: { crNumber: { $type: "string" } },
  }
);

export default mongoose.model("Vehicle", vehicleSchema);
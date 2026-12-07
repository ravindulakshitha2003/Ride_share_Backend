import mongoose from "mongoose";

import {
  LORRY_BODY_TYPES,
  LORRY_CATEGORIES,
  LORRY_LIMITS,
  LORRY_STATUSES,
} from "../utils/lorryConstants.js";

// Model, year, passenger seats and luggage space are not collected for lorries.
// They stay required for cars, vans and SUVs. "this" is the vehicle being validated.
const isLorry = function () {
  return this.vehicleType === "lorry";
};
const notLorry = function () {
  return this.vehicleType !== "lorry";
};

const vehicleSchema = new mongoose.Schema(
  {
    // Link the vehicle to the registered driver/user
    driver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    // Vehicle information.
    // "Lorry" from the app is stored as "lorry", like "car" and "van" (lowercase: true).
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
      required: notLorry,
      trim: true,
    },

    year: {
      type: Number,
      required: notLorry,
      min: 1900,
      max: new Date().getFullYear() + 1,
    },

    color: {
      type: String,
      required: true,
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

    crNumber: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },

    revenueLicenceExpiry: {
      type: Date,
      required: true,
    },

    insuranceExpiry: {
      type: Date,
      required: true,
    },

    // Uploaded vehicle photo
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

    // Lorry only (cars, vans and SUVs leave these empty) ----------------
    lorryCategory: {
      type: String,
      enum: LORRY_CATEGORIES,
      required: isLorry,
    },

    bodyType: {
      type: String,
      enum: LORRY_BODY_TYPES,
      required: isLorry,
    },

    overallHeightM: { type: Number, required: isLorry, ...LORRY_LIMITS.overallHeightM },
    cargoLengthM: { type: Number, required: isLorry, ...LORRY_LIMITS.cargoLengthM },
    cargoWidthM: { type: Number, required: isLorry, ...LORRY_LIMITS.cargoWidthM },
    cargoInternalHeightM: { type: Number, required: isLorry, ...LORRY_LIMITS.cargoInternalHeightM },

    // The permanent maximum payload of the lorry. How much of it is offered on one journey
    // belongs to that journey (Publish journey), never to the vehicle.
    maxLoadCapacityKg: { type: Number, required: isLorry, ...LORRY_LIMITS.maxLoadCapacityKg },

    // Lorries start as "Pending". Cars, vans and SUVs have no vehicle-level status yet.
    status: {
      type: String,
      enum: LORRY_STATUSES,
      default: function () {
        return this.vehicleType === "lorry" ? "Pending" : undefined;
      },
    },
  },
  { timestamps: true }
);

vehicleSchema.index({ driver: 1, createdAt: -1 });

// Admin review queue: "pending lorries, oldest first"
vehicleSchema.index({ vehicleType: 1, status: 1, createdAt: -1 });

export default mongoose.model("Vehicle", vehicleSchema);
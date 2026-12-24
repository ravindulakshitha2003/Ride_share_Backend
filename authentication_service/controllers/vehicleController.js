import mongoose from "mongoose";

import Vehicle from "../models/Vehicle.js";
import Driver from "../models/Driver.js";
import cloudinary from "../cloudinary.js";

import { toLorryResponse } from "../utils/lorryResponse.js";
import { parseVehicleTypeFilter } from "../utils/vehicleDetails.js";

const toResponse = (vehicle) =>
  vehicle.vehicleType === "lorry" ? toLorryResponse(vehicle) : vehicle;
// LORRY: lorry registration has its own controller, validation and response shape
import { registerLorry } from "./lorryController.js";
import { toVehicleResponse } from "../utils/lorryResponse.js";
import { isValidVehicleTypeParam, vehicleTypeFilter } from "../utils/vehicleTypeFilter.js";

const allowedTypes = ["car", "van", "suv", "other"];

// Upload a vehicle photo to Cloudinary.
function uploadVehiclePhoto(buffer) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "share-ride/vehicle-photos",
        resource_type: "image",
        allowed_formats: ["jpg", "jpeg", "png", "webp"],
      },
      (error, result) => {
        if (error) return reject(error);

        if (!result) {
          return reject(new Error("Cloudinary upload failed"));
        }

        resolve(result);
      }
    );

    stream.end(buffer);
  });
}

// Find the Driver document associated with the logged-in User.
async function findMyDriver(userId) {
  return Driver.findOne({ driverId: userId });
}

// Validate YYYY-MM-DD dates.
function parseDate(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return null;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? date
    : null;
}

// Register an additional vehicle for the logged-in driver.
export async function registerVehicle(req, res, next) {
  // LORRY: lorries have their own fields and rules (controllers/lorryController.js).
  // Cars, vans and SUVs continue below exactly as before.
  if (String(req.body?.vehicleType ?? "").trim().toLowerCase() === "lorry") {
    return registerLorry(req, res, next);
  }

  let uploadedPhoto;

  try {
    const driver = await findMyDriver(req.user.id);

    if (!driver) {
      return res.status(404).json({
        message: "Driver profile not found",
      });
    }

    const {
      vehicleType,
      brand,
      model,
      year,
      color,
      plateNumber,
      crNumber,
      passengerSeats,
      airConditioning,
      luggageSpace,
      vehicleDescription,
      revenueLicenceExpiry,
      insuranceExpiry,
    } = req.body ?? {};

    // Required fields.
    const requiredFields = {
      vehicleType,
      brand,
      model,
      year,
      color,
      plateNumber,
      crNumber,
      passengerSeats,
      luggageSpace,
      revenueLicenceExpiry,
      insuranceExpiry,
    };

    const missingFields = Object.entries(requiredFields)
      .filter(([, value]) =>
        value === undefined ||
        value === null ||
        String(value).trim() === ""
      )
      .map(([field]) => field);

    if (missingFields.length) {
      return res.status(400).json({
        message: "Required vehicle fields are missing",
        fields: missingFields,
      });
    }

    // Normalize values.
    const normalizedType = String(vehicleType).trim().toLowerCase();
    const normalizedLuggage = String(luggageSpace).trim().toLowerCase();
    const normalizedCR = String(crNumber).trim().toUpperCase();
    const normalizedPlateNumber = String(plateNumber)
      .trim()
      .toUpperCase();

    if (!allowedTypes.includes(normalizedType)) {
      return res.status(400).json({
        message: "Invalid vehicle type",
      });
    }

    if (!["available", "limited", "unavailable"].includes(normalizedLuggage)) {
      return res.status(400).json({
        message: "Invalid luggage space option",
      });
    }

    // Validate air conditioning.
    const ac = String(airConditioning ?? "false").toLowerCase();

    if (!["true", "false"].includes(ac)) {
      return res.status(400).json({
        message: "airConditioning must be true or false",
      });
    }

    // Validate year and seats.
    const parsedYear = Number(year);
    const parsedSeats = Number(passengerSeats);

    if (
      !Number.isInteger(parsedYear) ||
      parsedYear < 1900 ||
      parsedYear > new Date().getFullYear() + 1
    ) {
      return res.status(400).json({
        message: "Invalid vehicle year",
      });
    }

    if (
      !Number.isInteger(parsedSeats) ||
      parsedSeats < 1 ||
      parsedSeats > 100
    ) {
      return res.status(400).json({
        message: "Passenger seats must be a whole number between 1 and 100",
      });
    }

    // Validate expiry dates.
    const revenueExpiry = parseDate(revenueLicenceExpiry);
    const insuranceExpiryDate = parseDate(insuranceExpiry);

    if (!revenueExpiry || !insuranceExpiryDate) {
      return res.status(400).json({
        message: "Expiry dates must use YYYY-MM-DD format",
      });
    }

    // Vehicle photo is required.
    if (!req.file) {
      return res.status(400).json({
        message: "Vehicle photo is required",
      });
    }

    // Upload photo after validation.
    uploadedPhoto = await uploadVehiclePhoto(req.file.buffer);

    // Save vehicle.
    const vehicle = await Vehicle.create({
      driver: driver._id,
      vehicleType: normalizedType,
      brand: String(brand).trim(),
      model: String(model).trim(),
      year: parsedYear,
      color: String(color).trim(),

      plateNumber: normalizedPlateNumber,

      crNumber: normalizedCR,
      passengerSeats: parsedSeats,
      airConditioning: ac === "true",
      luggageSpace: normalizedLuggage,
      vehicleDescription: String(vehicleDescription || "").trim(),
      revenueLicenceExpiry: revenueExpiry,
      insuranceExpiry: insuranceExpiryDate,
      vehiclePhotoUrl: uploadedPhoto.secure_url,
      vehiclePhotoPublicId: uploadedPhoto.public_id,
    });

    return res.status(201).json({
      message: "Vehicle registered successfully",
      vehicle,
    });

  } catch (error) {
    // Delete uploaded photo if saving fails.
    if (uploadedPhoto?.public_id) {
      try {
        await cloudinary.uploader.destroy(uploadedPhoto.public_id);
      } catch (cleanupError) {
        console.error("Vehicle photo cleanup failed:", cleanupError.message);
      }
    }

    if (error.code === 11000) {
      return res.status(409).json({
        message: "A vehicle with this plate number or CR number already exists",
      });
    }

    next(error);
  }
}

// Get all vehicles belonging to the logged-in driver.
// Optional filter (Developer 03): GET /api/vehicles/me?type=lorry
// returns only the driver's lorries. Without ?type it works exactly as before.
export async function getMyVehicles(req, res, next) {
  try {
    // Check the filter first, so a bad value never reaches the database.
    const { type, error } = parseVehicleTypeFilter(req.query);

    if (error) {
      return res.status(400).json({
        message: error,
// LORRY: optional ?type=lorry | passenger | all (default: all).
// Lorries are returned in the app's shape, other vehicles exactly as before.
export async function getMyVehicles(req, res, next) {
  try {
    if (!isValidVehicleTypeParam(req.query.type)) {
      return res.status(400).json({
        message: "type must be lorry, passenger or all",
      });
    }

    const driver = await findMyDriver(req.user.id);

    if (!driver) {
      return res.status(404).json({
        message: "Driver profile not found",
      });
    }

    // Always limited to this driver's vehicles; add the type only when given.
    const filter = { driver: driver._id };

    if (type) {
      filter.vehicleType = type;
    }

    const vehicles = await Vehicle.find(filter).sort({ createdAt: -1 });
    const vehicles = await Vehicle.find({
      driver: driver._id,
      ...vehicleTypeFilter(req.query.type),
    }).sort({ createdAt: -1 });

    return res.status(200).json({
      count: vehicles.length,
      vehicles: vehicles.map(toVehicleResponse),
    });

  } catch (error) {
    next(error);
  }
}

// Get driver data to the other users (ride details + driver details).
export async function getdriverVehicles(req, res, next) {

  try {
    const { driverID, vehicalID } = req.body;

    const driver = await findMyDriver(driverID);

    if (!driver) {
      return res.status(404).json({
        success: false,
        message: 'Driver profile not found',
      });
    }

    // Make sure this vehicle belongs to this driver
    const vehicle = await Vehicle.findOne({
      _id: vehicalID,
      driver: driver._id,
    }).select(
      'vehicleType brand model year color passengerSeats airConditioning luggageSpace vehicleDescription vehiclePhotoUrl'
    );

    if (!vehicle) {
      return res.status(404).json({
        success: false,
        message: 'Vehicle not found',
      });
    }

    // Return only necessary driver information
    const driverDetails = {
      verificationStatus: driver.verificationStatus,
    };

    // Return only necessary vehicle information
    const vehicleDetails = {
      _id: vehicle._id,
      vehicleType: vehicle.vehicleType,
      brand: vehicle.brand,
      model: vehicle.model,
      year: vehicle.year,
      color: vehicle.color,
      passengerSeats: vehicle.passengerSeats,
      airConditioning: vehicle.airConditioning,
      luggageSpace: vehicle.luggageSpace,
      vehicleDescription: vehicle.vehicleDescription,
      vehiclePhotoUrl: vehicle.vehiclePhotoUrl,
    };

    return res.status(200).json({
      success: true,
      message: 'Vehicle and driver details retrieved successfully',
      data: {
        vehicle: vehicleDetails,
        driver: driverDetails,
      },
    });

  } catch (error) {
    next(error);
  }
}

// Get vehicles using the driver's User ID.
export const getVehiclesByDriverId = async (req, res) => {
  try {
    const { driverId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(driverId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid driver ID",
      });
    }

    const driver = await Driver.findOne({ driverId });

    if (!driver) {
      return res.status(404).json({
        success: false,
        message: "Driver not found",
      });
    }

    const vehicles = await Vehicle.find({
      driver: driver._id,
    }).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: vehicles.length,
      vehicles,
    });

  } catch (error) {
    console.error("Get vehicles by driver ID error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve driver vehicles",
    });
  }
};

// Delete a vehicle belonging to the logged-in driver.
export async function deleteMyVehicle(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid vehicle ID",
      });
    }

    const driver = await findMyDriver(req.user.id);

    if (!driver) {
      return res.status(404).json({
        message: "Driver profile not found",
      });
    }

    const vehicle = await Vehicle.findOne({
      _id: req.params.id,
      driver: driver._id,
    }).select("+vehiclePhotoPublicId");

    if (!vehicle) {
      return res.status(404).json({
        message: "Vehicle not found",
      });
    }

    await vehicle.deleteOne();

    if (vehicle.vehiclePhotoPublicId) {
      try {
        await cloudinary.uploader.destroy(
          vehicle.vehiclePhotoPublicId
        );
      } catch (cleanupError) {
        console.error(
          "Vehicle photo deletion failed:",
          cleanupError.message
        );
      }
    }

    return res.status(200).json({
      message: "Vehicle deleted successfully",
    });

  } catch (error) {
    next(error);
  }
}

// Update vehicle profile.
export async function updateMyVehicle(req, res, next) {
  let uploadedPhoto;
  let saved = false;

  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        message: "Invalid vehicle ID",
      });
    }

    const driver = await findMyDriver(req.user.id);

    if (!driver) {
      return res.status(404).json({
        message: "Driver profile not found",
      });
    }

    const vehicle = await Vehicle.findOne({
      _id: req.params.id,
      driver: driver._id,
    }).select("+vehiclePhotoPublicId");

    if (!vehicle) {
      return res.status(404).json({
        message: "Vehicle not found",
      });
    }

    const body = req.body ?? {};

    const allowedFields = [
      "vehicleType",
      "brand",
      "model",
      "year",
      "color",
      "plateNumber",
      "crNumber",
      "passengerSeats",
      "airConditioning",
      "luggageSpace",
      "vehicleDescription",
      "revenueLicenceExpiry",
      "insuranceExpiry",
    ];

    for (const field of allowedFields) {
      if (body[field] === undefined) continue;

      const value = body[field];

      switch (field) {
        case "vehicleType": {
          const type = String(value).trim().toLowerCase();

          if (!allowedTypes.includes(type)) {
            return res.status(400).json({
              message: "Invalid vehicle type",
            });
          }

          vehicle.vehicleType = type;
          break;
        }

        case "brand":
        case "model":
        case "color": {
          if (typeof value !== "string" || !value.trim()) {
            return res.status(400).json({
              message: `${field} must be a non-empty string`,
            });
          }

          vehicle[field] = value.trim();
          break;
        }

        case "plateNumber": {
          if (typeof value !== "string" || !value.trim()) {
            return res.status(400).json({
              message: "Vehicle plate number is required",
            });
          }

          vehicle.plateNumber = value.trim().toUpperCase();
          break;
        }

        case "year": {
          const parsedYear = Number(value);

          if (
            !Number.isInteger(parsedYear) ||
            parsedYear < 1900 ||
            parsedYear > new Date().getFullYear() + 1
          ) {
            return res.status(400).json({
              message: "Invalid vehicle year",
            });
          }

          vehicle.year = parsedYear;
          break;
        }

        case "passengerSeats": {
          const seats = Number(value);

          if (!Number.isInteger(seats) || seats < 1 || seats > 100) {
            return res.status(400).json({
              message: "Passenger seats must be between 1 and 100",
            });
          }

          vehicle.passengerSeats = seats;
          break;
        }

        case "airConditioning": {
          if (![true, false, "true", "false"].includes(value)) {
            return res.status(400).json({
              message: "airConditioning must be true or false",
            });
          }

          vehicle.airConditioning =
            value === true || value === "true";
          break;
        }

        case "luggageSpace": {
          const luggage = String(value).trim().toLowerCase();

          if (!["available", "limited", "unavailable"].includes(luggage)) {
            return res.status(400).json({
              message: "Invalid luggage space value",
            });
          }

          vehicle.luggageSpace = luggage;
          break;
        }

        case "crNumber": {
          if (typeof value !== "string" || !value.trim()) {
            return res.status(400).json({
              message: "CR number is required",
            });
          }

          vehicle.crNumber = value.trim().toUpperCase();
          break;
        }

        case "vehicleDescription": {
          if (typeof value !== "string") {
            return res.status(400).json({
              message: "Vehicle description must be a string",
            });
          }

          vehicle.vehicleDescription = value.trim();
          break;
        }

        case "revenueLicenceExpiry":
        case "insuranceExpiry": {
          const date = parseDate(value);

          if (!date) {
            return res.status(400).json({
              message: `${field} must be a valid YYYY-MM-DD date`,
            });
          }

          vehicle[field] = date;
          break;
        }
      }
    }

    const oldPhotoPublicId = vehicle.vehiclePhotoPublicId;

    // Update vehicle photo if a new one was uploaded.
    if (req.file) {
      uploadedPhoto = await uploadVehiclePhoto(req.file.buffer);

      vehicle.vehiclePhotoUrl = uploadedPhoto.secure_url;
      vehicle.vehiclePhotoPublicId = uploadedPhoto.public_id;
    }

    await vehicle.save();
    saved = true;

    // Delete old photo after successful update.
    if (
      uploadedPhoto &&
      oldPhotoPublicId &&
      oldPhotoPublicId !== uploadedPhoto.public_id
    ) {
      try {
        await cloudinary.uploader.destroy(oldPhotoPublicId);
      } catch (cleanupError) {
        console.error(
          "Old vehicle photo cleanup failed:",
          cleanupError.message
        );
      }
    }

    return res.status(200).json({
      message: "Vehicle updated successfully",
      vehicle,
    });

  } catch (error) {
    if (uploadedPhoto?.public_id && !saved) {
      try {
        await cloudinary.uploader.destroy(uploadedPhoto.public_id);
      } catch (cleanupError) {
        console.error(
          "New vehicle photo cleanup failed:",
          cleanupError.message
        );
      }
    }

    if (error.code === 11000) {
      return res.status(409).json({
        message: "A vehicle with this plate number or CR number already exists",
      });
    }

    next(error);
  }
}
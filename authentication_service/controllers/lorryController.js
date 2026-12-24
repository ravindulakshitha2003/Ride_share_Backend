import Vehicle from "../models/Vehicle.js";
import Driver from "../models/Driver.js";
import { matchesSignature } from "../utils/fileSignature.js";
import { validateLorryInput } from "../utils/lorryValidation.js";
import { destroyLorryPhoto, uploadLorryPhoto } from "../utils/lorryUploads.js";
import { toLorryResponse } from "../utils/lorryResponse.js";
import { publishLorryRegistered } from "../utils/lorryEvents.js";

// Called by registerVehicle (controllers/vehicleController.js) when vehicleType is "Lorry".
// POST /api/vehicles  (multipart form: lorry fields + the vehiclePhoto file)
// The router has already checked the token and the "driver" role.
export async function registerLorry(req, res, next) {
  let uploadedPhoto;

  try {
    // 1. Who is registering? From the token, never from the request body.
    const driver = await Driver.findOne({ driverId: req.user.id });
    if (!driver) {
      return res.status(404).json({ success: false, message: "Driver profile not found" });
    }

    // 2. Check the text fields and the photo
    const { errors, value } = validateLorryInput(req.body ?? {});

    if (!req.file) {
      errors.vehiclePhoto = "Vehicle photo is required";
    } else if (!matchesSignature(req.file)) {
      errors.vehiclePhoto = "The vehicle photo is not a valid image file";
    }

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({
        success: false,
        message: "Lorry details are invalid",
        fields: Object.keys(errors), // the same list the car registration returns
        errors,                      // one message for each field
      });
    }

    // 3. Duplicates, before uploading anything (the unique indexes are the real guard)
    const duplicate = await Vehicle.findOne({
      $or: [{ plateNumber: value.plateNumber }, { crNumber: value.crNumber }],
    })
      .select("plateNumber crNumber")
      .lean();

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message:
          duplicate.plateNumber === value.plateNumber
            ? "A vehicle with this registration number already exists"
            : "A vehicle with this CR number already exists",
      });
    }

    // 4. Upload the photo
    uploadedPhoto = await uploadLorryPhoto(req.file.buffer);

    // 5. Save. The type is always "lorry" and the status always "Pending" here.
    const vehicle = await Vehicle.create({
      driver: driver._id,
      vehicleType: "lorry",
      brand: value.brand,
      color: value.color,
      lorryCategory: value.lorryCategory,
      bodyType: value.bodyType,
      plateNumber: value.plateNumber,
      crNumber: value.crNumber,
      overallHeightM: value.overallHeightM,
      cargoLengthM: value.cargoLengthM,
      cargoWidthM: value.cargoWidthM,
      cargoInternalHeightM: value.cargoInternalHeightM,
      maxLoadCapacityKg: value.maxLoadCapacityKg,
      revenueLicenceExpiry: value.revenueLicenceExpiry,
      insuranceExpiry: value.insuranceExpiry,
      vehiclePhotoUrl: uploadedPhoto.secure_url,
      vehiclePhotoPublicId: uploadedPhoto.public_id,
      status: "Pending",
    });

    // 6. Tell the notification side. A problem here must not undo the registration.
    publishLorryRegistered(vehicle, req.user.id).catch((error) => {
      console.error("Lorry registered event failed:", error.message);
    });

    return res.status(201).json({
      success: true,
      message: "Lorry registered successfully",
      vehicle: toLorryResponse(vehicle),
    });
  } catch (error) {
    await destroyLorryPhoto(uploadedPhoto?.public_id); // never leave an orphan photo

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A vehicle with this registration number or CR number already exists",
      });
    }

    return next(error);
  }
}
import Vehicle from "../models/Vehicle.js";
import Driver from "../models/Driver.js";
import { DOCUMENT_LABELS, LORRY_DOCUMENT_TYPES } from "../utils/lorryConstants.js";
import { matchesSignature } from "../utils/fileSignature.js";
import { validateLorryInput } from "../utils/lorryValidation.js";
import { destroyAssets, uploadLorryDocument, uploadLorryPhoto } from "../utils/lorryUploads.js";
import { toLorryResponse } from "../utils/lorryResponse.js";
import { publishLorryRegistered } from "../utils/lorryEvents.js";

// POST /api/vehicles/lorries  (multipart form: fields + vehiclePhotos + one file per document)
export async function registerLorry(req, res, next) {
  let uploaded = []; // everything sent to Cloudinary, so a failure can remove it all again

  try {
    // 1. Who is registering? From the token, never from the request body.
    //    The router already checked the token and the "driver" role.
    const driver = await Driver.findOne({ driverId: req.user.id });
    if (!driver) {
      return res.status(404).json({ message: "Driver profile not found" });
    }

    // 2. Check the text fields
    const { errors, value } = validateLorryInput(req.body ?? {});

    // 3. Check the files
    const photos = req.files?.vehiclePhotos ?? [];
    const documents = LORRY_DOCUMENT_TYPES.map((type) => ({ type, file: req.files?.[type]?.[0] }));

    if (photos.length === 0) {
      errors.vehiclePhotos = "At least one vehicle photo is required";
    } else if (!photos.every(matchesSignature)) {
      errors.vehiclePhotos = "One of the vehicle photos is not a valid image file";
    }
    for (const { type, file } of documents) {
      if (!file) errors[type] = `${DOCUMENT_LABELS[type]} is required`;
      else if (!matchesSignature(file)) errors[type] = `${DOCUMENT_LABELS[type]} is not a valid file`;
    }

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ message: "Lorry details are invalid", errors });
    }

    // 4. Duplicate check before uploading anything (the unique index below is the real guard)
    const duplicate = await Vehicle.findOne({
      $or: [
        { plateNumber: value.plateNumber },
        ...(value.crNumber ? [{ crNumber: value.crNumber }] : []),
      ],
    })
      .select("plateNumber")
      .lean();

    if (duplicate) {
      return res.status(409).json({
        message: "A vehicle with this registration number or CR number already exists",
      });
    }

    // 5. Upload. allSettled waits for every upload, so a failure can clean up the others.
    const settled = await Promise.allSettled([
      ...photos.map((file) => uploadLorryPhoto(file)),
      ...documents.map(({ file }) => uploadLorryDocument(file)),
    ]);
    uploaded = settled.filter((r) => r.status === "fulfilled").map((r) => r.value);

    const failure = settled.find((r) => r.status === "rejected");
    if (failure) throw failure.reason;

    const photoResults = settled.slice(0, photos.length).map((r) => r.value);
    const documentResults = settled.slice(photos.length).map((r) => r.value);
    const primary = photoResults[0];

    // 6. Save
    const vehicle = await Vehicle.create({
      driver: driver._id,
      vehicleType: "lorry",
      brand: value.brand,
      model: value.model,
      year: value.year,
      plateNumber: value.plateNumber,
      crNumber: value.crNumber,
      vehicleDescription: value.vehicleDescription,
      revenueLicenceExpiry: value.revenueLicenceExpiry,
      insuranceExpiry: value.insuranceExpiry,

      // The first photo also fills the old single-photo fields
      vehiclePhotoUrl: primary.secure_url,
      vehiclePhotoPublicId: primary.public_id,
      photos: photoResults.map((r, i) => ({ url: r.secure_url, publicId: r.public_id, isPrimary: i === 0 })),

      documents: documents.map(({ type, file }, i) => ({
        type,
        publicId: documentResults[i].public_id,
        resourceType: documentResults[i].resource_type,
        format: documentResults[i].format ?? (file.mimetype === "application/pdf" ? "pdf" : undefined),
        mimeType: file.mimetype,
        sizeBytes: file.size,
        originalName: String(file.originalname ?? "").replace(/[^\w.\- ]/g, "_").slice(0, 120),
      })),

      lorry: {
        bodyType: value.bodyType,
        maxPayloadKg: value.maxPayloadKg,
        cargoLengthCm: value.cargoLengthCm,
        cargoWidthCm: value.cargoWidthCm,
        cargoHeightCm: value.cargoHeightCm,
        cargoVolumeM3: value.cargoVolumeM3,
        hasCover: value.hasCover,
        hasRefrigeration: value.hasRefrigeration,
      },

      verificationStatus: "pending",
    });

    // 7. Tell the notification side. A problem here must not undo the registration.
    publishLorryRegistered(vehicle, req.user.id).catch((error) => {
      console.error("Lorry registered event failed:", error.message);
    });

    return res.status(201).json({
      message: "Lorry registered successfully",
      vehicle: toLorryResponse(vehicle),
    });
  } catch (error) {
    await destroyAssets(uploaded); // never leave orphan files behind

    if (error.code === 11000) {
      return res.status(409).json({
        message: "A vehicle with this registration number or CR number already exists",
      });
    }

    return next(error);
  }
}
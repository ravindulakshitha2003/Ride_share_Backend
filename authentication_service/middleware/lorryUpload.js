import multer from "multer";

import {
  DOCUMENT_MIME_TYPES,
  LORRY_DOCUMENT_TYPES,
  MAX_FILE_BYTES,
  MAX_LORRY_PHOTOS,
  PHOTO_MIME_TYPES,
} from "../utils/lorryConstants.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_BYTES,
    files: MAX_LORRY_PHOTOS + LORRY_DOCUMENT_TYPES.length,
  },
  fileFilter(req, file, callback) {
    const isPhoto = file.fieldname === "vehiclePhotos";
    const allowed = isPhoto ? PHOTO_MIME_TYPES : DOCUMENT_MIME_TYPES;

    if (!allowed.includes(file.mimetype)) {
      const error = new Error(
        isPhoto
          ? "Vehicle photos must be JPEG, PNG or WebP images"
          : "Documents must be JPEG, PNG, WebP or PDF files"
      );
      error.code = "LORRY_FILE_TYPE";
      return callback(error);
    }

    callback(null, true);
  },
}).fields([
  { name: "vehiclePhotos", maxCount: MAX_LORRY_PHOTOS },
  ...LORRY_DOCUMENT_TYPES.map((name) => ({ name, maxCount: 1 })),
]);

// Wraps multer so upload problems get clear 400 answers
// (the central error handler's messages are written for profile photos).
export default function lorryUpload(req, res, next) {
  upload(req, res, (error) => {
    if (!error) return next();

    if (error instanceof multer.MulterError) {
      const messages = {
        LIMIT_FILE_SIZE: "Each file must be 5 MB or smaller",
        LIMIT_FILE_COUNT: "Too many files uploaded",
        LIMIT_UNEXPECTED_FILE: `Unexpected file field "${error.field}". Allowed: vehiclePhotos, ${LORRY_DOCUMENT_TYPES.join(", ")}`,
      };
      return res.status(400).json({ message: messages[error.code] || "Invalid file upload" });
    }

    if (error.code === "LORRY_FILE_TYPE") {
      return res.status(400).json({ message: error.message });
    }

    return next(error);
  });
}
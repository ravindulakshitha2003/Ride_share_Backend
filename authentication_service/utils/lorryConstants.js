// Shared by the model, validation, upload middleware and controller.

export const LORRY_BODY_TYPES = [
  "flatbed",
  "box",
  "curtain_side",
  "tipper",
  "tanker",
  "refrigerated",
  "pickup",
  "other",
];

// All three are required to register a lorry. The UI sends one file field per name.
export const LORRY_DOCUMENT_TYPES = ["crBook", "revenueLicence", "insuranceCertificate"];

export const DOCUMENT_LABELS = {
  crBook: "Registration certificate (CR book)",
  revenueLicence: "Revenue licence",
  insuranceCertificate: "Insurance certificate",
};

export const MAX_LORRY_PHOTOS = 6;
export const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB, the same limit as the other uploads

export const PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const DOCUMENT_MIME_TYPES = [...PHOTO_MIME_TYPES, "application/pdf"];

export const LORRY_LIMITS = {
  payloadKg: { min: 100, max: 40000 },
  lengthCm: { min: 100, max: 2000 },
  widthCm: { min: 100, max: 300 },
  heightCm: { min: 100, max: 400 },
};

export const VERIFICATION_STATUSES = ["pending", "approved", "rejected"];
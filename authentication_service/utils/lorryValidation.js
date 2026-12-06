import { LORRY_BODY_TYPES, LORRY_LIMITS } from "./lorryConstants.js";

const PLATE_PATTERN = /^[A-Z0-9][A-Z0-9 -]{1,14}$/;

const text = (value) => (value === undefined || value === null ? "" : String(value).trim());

// YYYY-MM-DD that is a real calendar day
function parseDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

// Plain whole numbers only: "5000" yes, "5e3", "-1" and "12abc" no
function wholeNumber(value, { min, max }) {
  const s = text(value);
  if (!/^\d{1,6}$/.test(s)) return null;
  const n = Number(s);
  return n >= min && n <= max ? n : null;
}

// true or false. Missing means false. Anything else is invalid (returns null).
function readBoolean(value) {
  if (value === undefined || value === null || value === "") return false;
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return null;
}

/*
  Checks the text fields of a lorry registration (the files are checked in the controller).
  Returns { errors, value }:
    errors  { fieldName: "message" }, empty when everything is fine
    value   the cleaned values, ready to save
*/
export function validateLorryInput(body = {}, now = new Date()) {
  const errors = {};
  const value = {};

  // Registration number (stored as plateNumber, like cars)
  const plate = text(body.plateNumber).toUpperCase().replace(/\s+/g, " ");
  if (!plate) errors.plateNumber = "Registration number is required";
  else if (!PLATE_PATTERN.test(plate)) {
    errors.plateNumber = "Registration number may contain only letters, numbers, spaces and hyphens (2 to 15 characters)";
  } else value.plateNumber = plate;

  // Manufacturer (brand) and model
  for (const [field, label] of [["brand", "Manufacturer"], ["model", "Model"]]) {
    const v = text(body[field]);
    if (!v) errors[field] = `${label} is required`;
    else if (v.length > 60) errors[field] = `${label} must be 60 characters or fewer`;
    else value[field] = v;
  }

  // Manufacturing year
  const year = wholeNumber(body.year, { min: 1900, max: now.getFullYear() + 1 });
  if (year === null) errors.year = "Manufacturing year must be a valid year";
  else value.year = year;

  // Body type: "Curtain side", "curtain-side" and "curtain_side" are all accepted
  const bodyType = text(body.bodyType).toLowerCase().replace(/[\s-]+/g, "_");
  if (!bodyType) errors.bodyType = "Body type is required";
  else if (!LORRY_BODY_TYPES.includes(bodyType)) {
    errors.bodyType = `Body type must be one of: ${LORRY_BODY_TYPES.join(", ")}`;
  } else value.bodyType = bodyType;

  // Payload and cargo dimensions (whole numbers, kg and cm)
  const numbers = [
    ["maxPayloadKg", "Maximum payload (kg)", LORRY_LIMITS.payloadKg],
    ["cargoLengthCm", "Cargo length (cm)", LORRY_LIMITS.lengthCm],
    ["cargoWidthCm", "Cargo width (cm)", LORRY_LIMITS.widthCm],
    ["cargoHeightCm", "Cargo height (cm)", LORRY_LIMITS.heightCm],
  ];
  for (const [field, label, range] of numbers) {
    const n = wholeNumber(body[field], range);
    if (n === null) errors[field] = `${label} must be a whole number from ${range.min} to ${range.max}`;
    else value[field] = n;
  }

  // Cargo volume: worked out from the dimensions. If the app sends one, it must roughly agree.
  if (!errors.cargoLengthCm && !errors.cargoWidthCm && !errors.cargoHeightCm) {
    const computed = Number(((value.cargoLengthCm * value.cargoWidthCm * value.cargoHeightCm) / 1_000_000).toFixed(2));
    const sent = text(body.cargoVolumeM3);
    if (!sent) {
      value.cargoVolumeM3 = computed;
    } else if (!/^\d{1,3}(\.\d{1,2})?$/.test(sent) || Number(sent) <= 0) {
      errors.cargoVolumeM3 = "Cargo volume (m³) must be a positive number with at most 2 decimals";
    } else if (Math.abs(Number(sent) - computed) / computed > 0.15) {
      errors.cargoVolumeM3 = `Cargo volume does not match the cargo dimensions (about ${computed} m³ expected)`;
    } else {
      value.cargoVolumeM3 = Number(sent);
    }
  }

  // Covered cargo and refrigeration
  const hasCover = readBoolean(body.hasCover);
  const hasRefrigeration = readBoolean(body.hasRefrigeration);
  if (hasCover === null) errors.hasCover = "hasCover must be true or false";
  else value.hasCover = hasCover;
  if (hasRefrigeration === null) errors.hasRefrigeration = "hasRefrigeration must be true or false";
  else value.hasRefrigeration = hasRefrigeration;

  if (value.hasRefrigeration && value.hasCover === false) {
    errors.hasCover = "A refrigerated cargo area must be covered";
  }
  if (value.bodyType === "refrigerated" && value.hasRefrigeration === false) {
    errors.hasRefrigeration = "A refrigerated body type needs refrigeration";
  }

  // Optional fields
  const crNumber = text(body.crNumber).toUpperCase();
  if (crNumber) {
    if (crNumber.length > 40) errors.crNumber = "CR number must be 40 characters or fewer";
    else value.crNumber = crNumber;
  }

  const description = text(body.vehicleDescription);
  if (description.length > 1000) errors.vehicleDescription = "Description must be 1000 characters or fewer";
  else value.vehicleDescription = description;

  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  for (const field of ["revenueLicenceExpiry", "insuranceExpiry"]) {
    const raw = text(body[field]);
    if (!raw) continue;
    const date = parseDate(raw);
    if (!date) errors[field] = `${field} must be a valid YYYY-MM-DD date`;
    else if (date < today) errors[field] = `${field} must not be in the past`;
    else value[field] = date;
  }

  return { errors, value };
}
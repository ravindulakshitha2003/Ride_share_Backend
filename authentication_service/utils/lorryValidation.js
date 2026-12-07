import { LORRY_BODY_TYPES, LORRY_CATEGORIES, LORRY_LIMITS } from "./lorryConstants.js";

const PLATE_PATTERN = /^[A-Z0-9][A-Z0-9 -]{1,14}$/;
const CR_PATTERN = /^[A-Z0-9][A-Z0-9 /-]{1,39}$/;

const text = (value) => (value === undefined || value === null ? "" : String(value).trim());

// "light lorry", "Light-Lorry" and "LIGHT LORRY" all match "Light Lorry"
const key = (s) => text(s).toLowerCase().replace(/[\s_-]+/g, " ");
const pick = (list, input) => list.find((item) => key(item) === key(input)) ?? null;

// YYYY-MM-DD that is a real calendar day
function parseDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

// A positive number as it arrives from FormData: "6.0", "2.4" and 3.5 are fine.
// "abc", "-1", "0", "1e3" and "3,5" are not.
function positiveNumber(value, { min, max }, decimals) {
  const s = text(value);
  if (!new RegExp(`^\\d{1,6}(\\.\\d{1,${decimals}})?$`).test(s)) return null;
  const n = Number(s);
  return n >= min && n <= max ? n : null;
}

const MEASUREMENTS = [
  ["overallHeightM", "Overall height (m)"],
  ["cargoLengthM", "Cargo length (m)"],
  ["cargoWidthM", "Cargo width (m)"],
  ["cargoInternalHeightM", "Cargo internal height (m)"],
];

/*
  Checks the text fields of a lorry registration (the photo is checked in the controller).
  Returns { errors, value }:
    errors  { fieldName: "message" }, empty when everything is fine
    value   the cleaned values, numbers already converted, ready to save
*/
export function validateLorryInput(body = {}, now = new Date()) {
  const errors = {};
  const value = {};

  // Category and body type
  const category = pick(LORRY_CATEGORIES, body.lorryCategory);
  if (!text(body.lorryCategory)) errors.lorryCategory = "Lorry category is required";
  else if (!category) errors.lorryCategory = `Lorry category must be one of: ${LORRY_CATEGORIES.join(", ")}`;
  else value.lorryCategory = category;

  const bodyType = pick(LORRY_BODY_TYPES, body.bodyType);
  if (!text(body.bodyType)) errors.bodyType = "Body type is required";
  else if (!bodyType) errors.bodyType = `Body type must be one of: ${LORRY_BODY_TYPES.join(", ")}`;
  else value.bodyType = bodyType;

  // Brand and colour
  for (const [field, label, max] of [["brand", "Brand", 60], ["color", "Colour", 30]]) {
    const v = text(body[field]);
    if (!v) errors[field] = `${label} is required`;
    else if (v.length > max) errors[field] = `${label} must be ${max} characters or fewer`;
    else value[field] = v;
  }

  // Registration details: normalized, then checked
  const plate = text(body.plateNumber).toUpperCase().replace(/\s+/g, " ");
  if (!plate) errors.plateNumber = "Registration number is required";
  else if (!PLATE_PATTERN.test(plate)) {
    errors.plateNumber = "Registration number may contain only letters, numbers, spaces and hyphens (2 to 15 characters)";
  } else value.plateNumber = plate;

  const cr = text(body.crNumber).toUpperCase().replace(/\s+/g, " ");
  if (!cr) errors.crNumber = "CR number is required";
  else if (!CR_PATTERN.test(cr)) {
    errors.crNumber = "CR number may contain only letters, numbers, spaces, hyphens and slashes (2 to 40 characters)";
  } else value.crNumber = cr;

  // Dimensions in metres (positive numbers, up to 3 decimals)
  for (const [field, label] of MEASUREMENTS) {
    const range = LORRY_LIMITS[field];
    const n = positiveNumber(body[field], range, 3);
    if (n === null) errors[field] = `${label} must be a positive number, at most ${range.max}`;
    else value[field] = n;
  }
  if (value.cargoInternalHeightM !== undefined && value.overallHeightM !== undefined
    && value.cargoInternalHeightM >= value.overallHeightM) {
    errors.cargoInternalHeightM = "Cargo internal height must be lower than the overall height";
  }

  // Maximum load capacity in kilograms (positive number, up to 2 decimals)
  const load = positiveNumber(body.maxLoadCapacityKg, LORRY_LIMITS.maxLoadCapacityKg, 2);
  if (load === null) {
    errors.maxLoadCapacityKg = `Maximum load capacity (kg) must be a positive number, at most ${LORRY_LIMITS.maxLoadCapacityKg.max}`;
  } else value.maxLoadCapacityKg = load;

  // Document expiry dates: required, real dates, today or later
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  for (const [field, label] of [["revenueLicenceExpiry", "Revenue licence expiry"], ["insuranceExpiry", "Insurance expiry"]]) {
    const raw = text(body[field]);
    if (!raw) errors[field] = `${label} is required`;
    else {
      const date = parseDate(raw);
      if (!date) errors[field] = `${label} must be a valid date in the form YYYY-MM-DD`;
      else if (date < today) errors[field] = `${label} must not be in the past`;
      else value[field] = date;
    }
  }

  return { errors, value };
}
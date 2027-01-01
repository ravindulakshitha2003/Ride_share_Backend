// Shared by the model and the validation.
// These lists come from the app's requirements. Change them here if the app changes.

export const LORRY_CATEGORIES = ["Pickup", "Light Lorry", "Medium Lorry", "Heavy Lorry"];

export const LORRY_BODY_TYPES = ["Covered", "Open", "Container", "Refrigerated", "Flatbed"];

// Any positive number is valid. The upper limits only catch typing mistakes
// (for example 600 instead of 6.0). Measurements are in metres, the load in kilograms.
export const LORRY_LIMITS = {
  overallHeightM: { min: 0.01, max: 6 },
  cargoLengthM: { min: 0.01, max: 25 },
  cargoWidthM: { min: 0.01, max: 4 },
  cargoInternalHeightM: { min: 0.01, max: 5 },
  maxLoadCapacityKg: { min: 0.01, max: 100000 },
};

export const LORRY_STATUSES = ["Pending", "Approved", "Rejected"];
// Document types shared by the existing vehicle details controller and response mapper.
export const DOCUMENT_LABELS = {
  crBook: "Registration certificate (CR book)",
  revenueLicence: "Revenue licence",
  insuranceCertificate: "Insurance certificate",
};
export const LORRY_DOCUMENT_TYPES = Object.keys(DOCUMENT_LABELS);

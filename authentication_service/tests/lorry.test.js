import { test } from "node:test";
import assert from "node:assert/strict";

import { validateLorryInput } from "../utils/lorryValidation.js";
import { matchesSignature } from "../utils/fileSignature.js";
import { toLorryResponse, toVehicleResponse } from "../utils/lorryResponse.js";
import { isValidVehicleTypeParam, vehicleTypeFilter } from "../utils/vehicleTypeFilter.js";

const NOW = new Date("2026-12-06T00:00:00Z");

// The payload from the app (everything arrives as text through FormData)
const valid = {
  vehicleType: "Lorry",
  lorryCategory: "Light Lorry",
  bodyType: "Covered",
  brand: "Isuzu",
  color: "White",
  plateNumber: "ABC1234",
  crNumber: "12345",
  overallHeightM: "3.5",
  cargoLengthM: "6.0",
  cargoWidthM: "2.4",
  cargoInternalHeightM: "2.2",
  maxLoadCapacityKg: "5000",
  revenueLicenceExpiry: "2027-06-15",
  insuranceExpiry: "2027-09-20",
};

test("the app payload is valid and the numbers are converted", () => {
  const { errors, value } = validateLorryInput(valid, NOW);
  assert.deepEqual(errors, {});
  assert.equal(value.overallHeightM, 3.5);
  assert.equal(value.cargoLengthM, 6);
  assert.equal(value.cargoWidthM, 2.4);
  assert.equal(value.cargoInternalHeightM, 2.2);
  assert.equal(value.maxLoadCapacityKg, 5000);
  assert.equal(value.revenueLicenceExpiry.toISOString(), "2027-06-15T00:00:00.000Z");
  assert.equal(value.insuranceExpiry.toISOString(), "2027-09-20T00:00:00.000Z");
});

test("numbers sent as real numbers work too", () => {
  const { errors } = validateLorryInput({ ...valid, overallHeightM: 3.5, cargoLengthM: 6, maxLoadCapacityKg: 5000 }, NOW);
  assert.deepEqual(errors, {});
});

test("every allowed category and body type is accepted", () => {
  for (const lorryCategory of ["Pickup", "Light Lorry", "Medium Lorry", "Heavy Lorry"]) {
    assert.deepEqual(validateLorryInput({ ...valid, lorryCategory }, NOW).errors, {}, lorryCategory);
  }
  for (const bodyType of ["Covered", "Open", "Container", "Refrigerated", "Flatbed"]) {
    assert.deepEqual(validateLorryInput({ ...valid, bodyType }, NOW).errors, {}, bodyType);
  }
});

test("names are matched ignoring case and cleaned up", () => {
  const { errors, value } = validateLorryInput(
    { ...valid, lorryCategory: "heavy-lorry", bodyType: "container", plateNumber: " abc  1234 ", crNumber: "cr 12345" },
    NOW
  );
  assert.deepEqual(errors, {});
  assert.equal(value.lorryCategory, "Heavy Lorry");
  assert.equal(value.bodyType, "Container");
  assert.equal(value.plateNumber, "ABC 1234");
  assert.equal(value.crNumber, "CR 12345");
});

test("every required field is reported when missing", () => {
  const { errors } = validateLorryInput({}, NOW);
  for (const field of [
    "lorryCategory", "bodyType", "brand", "color", "plateNumber", "crNumber",
    "overallHeightM", "cargoLengthM", "cargoWidthM", "cargoInternalHeightM",
    "maxLoadCapacityKg", "revenueLicenceExpiry", "insuranceExpiry",
  ]) {
    assert.ok(errors[field], `${field} should be reported`);
  }
});

test("model, year and the passenger fields are not required for a lorry", () => {
  const { errors } = validateLorryInput(valid, NOW);
  for (const field of ["model", "year", "passengerSeats", "airConditioning", "luggageSpace"]) {
    assert.equal(errors[field], undefined);
  }
});

test("unknown category and body type are refused", () => {
  assert.ok(validateLorryInput({ ...valid, lorryCategory: "Spaceship" }, NOW).errors.lorryCategory);
  assert.ok(validateLorryInput({ ...valid, bodyType: "Submarine" }, NOW).errors.bodyType);
});

test("dimensions and capacity must be positive numbers", () => {
  for (const bad of ["abc", "-2", "3,5", "1e1", "0", "0.0", "99"]) {
    assert.ok(validateLorryInput({ ...valid, cargoLengthM: bad }, NOW).errors.cargoLengthM, `"${bad}" should be refused`);
  }
  for (const bad of ["12abc", "-1", "0", "5e3", "100001"]) {
    assert.ok(validateLorryInput({ ...valid, maxLoadCapacityKg: bad }, NOW).errors.maxLoadCapacityKg, `"${bad}" should be refused`);
  }
});

test("a small pickup is valid", () => {
  const { errors } = validateLorryInput(
    { ...valid, lorryCategory: "Pickup", bodyType: "Open", overallHeightM: "1.8", cargoLengthM: "1.8", cargoWidthM: "1.5", cargoInternalHeightM: "0.4", maxLoadCapacityKg: "1000" },
    NOW
  );
  assert.deepEqual(errors, {});
});

test("cargo internal height must be lower than the overall height", () => {
  const { errors } = validateLorryInput({ ...valid, overallHeightM: "2.2", cargoInternalHeightM: "2.2" }, NOW);
  assert.ok(errors.cargoInternalHeightM);
});

test("expiry dates are required, real, and not in the past", () => {
  assert.ok(validateLorryInput({ ...valid, insuranceExpiry: "2026-12-05" }, NOW).errors.insuranceExpiry);
  assert.ok(validateLorryInput({ ...valid, insuranceExpiry: "2027-02-30" }, NOW).errors.insuranceExpiry);
  assert.ok(validateLorryInput({ ...valid, insuranceExpiry: "15/06/2027" }, NOW).errors.insuranceExpiry);
  assert.deepEqual(validateLorryInput({ ...valid, insuranceExpiry: "2026-12-06" }, NOW).errors, {});
});

test("a registration number with odd characters is refused", () => {
  assert.ok(validateLorryInput({ ...valid, plateNumber: "AB<script>" }, NOW).errors.plateNumber);
});

test("photo contents must match the declared type", () => {
  const pad = Buffer.alloc(16);
  const jpeg = { mimetype: "image/jpeg", buffer: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), pad]) };
  const fake = { mimetype: "image/png", buffer: Buffer.concat([Buffer.from("<script>alert(1)</script>"), pad]) };
  assert.equal(matchesSignature(jpeg), true);
  assert.equal(matchesSignature(fake), false);
});

const storedLorry = {
  _id: "v1",
  driver: "d1",
  vehicleType: "lorry",
  brand: "Isuzu",
  color: "White",
  lorryCategory: "Light Lorry",
  bodyType: "Covered",
  plateNumber: "ABC1234",
  crNumber: "12345",
  overallHeightM: 3.5,
  cargoLengthM: 6,
  cargoWidthM: 2.4,
  cargoInternalHeightM: 2.2,
  maxLoadCapacityKg: 5000,
  vehiclePhotoUrl: "https://example.com/lorry.jpg",
  vehiclePhotoPublicId: "secret-photo-id",
  status: "Pending",
};

test("the lorry response is flat, in the app's shape, and hides the Cloudinary id", () => {
  const body = toLorryResponse(storedLorry);
  assert.equal(body._id, "v1");
  assert.equal(body.vehicleType, "Lorry");
  assert.equal(body.lorryCategory, "Light Lorry");
  assert.equal(body.maxLoadCapacityKg, 5000);
  assert.equal(body.status, "Pending");
  assert.equal(body.vehiclePhotoUrl, "https://example.com/lorry.jpg");
  assert.equal(body.vehiclePhoto, "https://example.com/lorry.jpg");
  assert.ok(!JSON.stringify(body).includes("secret-photo-id"));
});

test("the vehicle list shapes lorries and leaves other vehicles untouched", () => {
  const car = { _id: "c1", vehicleType: "car", passengerSeats: 4 };
  assert.equal(toVehicleResponse(car), car);
  assert.equal(toVehicleResponse(storedLorry).vehicleType, "Lorry");
});

test("the vehicle list filter", () => {
  assert.deepEqual(vehicleTypeFilter(undefined), {});
  assert.deepEqual(vehicleTypeFilter("all"), {});
  assert.deepEqual(vehicleTypeFilter("LORRY"), { vehicleType: "lorry" });
  assert.deepEqual(vehicleTypeFilter("passenger"), { vehicleType: { $ne: "lorry" } });
  assert.equal(isValidVehicleTypeParam(undefined), true);
  assert.equal(isValidVehicleTypeParam("lorry"), true);
  for (const bad of ["truck", "", ["lorry", "all"], { $ne: "x" }]) {
    assert.equal(isValidVehicleTypeParam(bad), false);
  }
});
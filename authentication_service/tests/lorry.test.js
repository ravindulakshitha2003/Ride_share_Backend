import { test } from "node:test";
import assert from "node:assert/strict";

import { validateLorryInput } from "../utils/lorryValidation.js";
import { matchesSignature } from "../utils/fileSignature.js";
import { toLorryResponse } from "../utils/lorryResponse.js";

const NOW = new Date("2026-12-06T00:00:00Z");

const valid = {
  plateNumber: " lb-4521 ",
  brand: "Tata",
  model: "LPT 1109",
  year: "2019",
  bodyType: "Box",
  maxPayloadKg: "5000",
  cargoLengthCm: "480",
  cargoWidthCm: "200",
  cargoHeightCm: "210",
  hasCover: "true",
  hasRefrigeration: "false",
};

test("valid input is cleaned and the volume is worked out", () => {
  const { errors, value } = validateLorryInput(valid, NOW);
  assert.deepEqual(errors, {});
  assert.equal(value.plateNumber, "LB-4521");
  assert.equal(value.year, 2019);
  assert.equal(value.bodyType, "box");
  assert.equal(value.cargoVolumeM3, 20.16);
  assert.equal(value.hasCover, true);
  assert.equal(value.hasRefrigeration, false);
});

test("missing required fields are all reported", () => {
  const { errors } = validateLorryInput({}, NOW);
  for (const field of ["plateNumber", "brand", "model", "year", "bodyType", "maxPayloadKg", "cargoLengthCm", "cargoWidthCm", "cargoHeightCm"]) {
    assert.ok(errors[field], `${field} should be reported`);
  }
});

test("numbers must be plain whole numbers in range", () => {
  for (const bad of ["12abc", "-5", "1e3", "50", "999999"]) {
    const { errors } = validateLorryInput({ ...valid, maxPayloadKg: bad }, NOW);
    assert.ok(errors.maxPayloadKg, `"${bad}" should be refused`);
  }
});

test("a volume that disagrees with the dimensions is refused", () => {
  assert.ok(validateLorryInput({ ...valid, cargoVolumeM3: "5" }, NOW).errors.cargoVolumeM3);
  assert.deepEqual(validateLorryInput({ ...valid, cargoVolumeM3: "20" }, NOW).errors, {});
});

test("an unknown body type is refused", () => {
  assert.ok(validateLorryInput({ ...valid, bodyType: "submarine" }, NOW).errors.bodyType);
});

test("refrigeration rules", () => {
  assert.ok(validateLorryInput({ ...valid, hasCover: "false", hasRefrigeration: "true" }, NOW).errors.hasCover);
  assert.ok(validateLorryInput({ ...valid, bodyType: "refrigerated", hasRefrigeration: "false" }, NOW).errors.hasRefrigeration);
  assert.deepEqual(validateLorryInput({ ...valid, bodyType: "refrigerated", hasRefrigeration: "true" }, NOW).errors, {});
});

test("expiry dates: real, and not in the past", () => {
  assert.ok(validateLorryInput({ ...valid, insuranceExpiry: "2026-12-05" }, NOW).errors.insuranceExpiry);
  assert.ok(validateLorryInput({ ...valid, insuranceExpiry: "2026-02-30" }, NOW).errors.insuranceExpiry);
  assert.deepEqual(validateLorryInput({ ...valid, insuranceExpiry: "2026-12-06" }, NOW).errors, {});
});

test("file contents must match the declared type", () => {
  const pad = Buffer.alloc(16);
  const jpeg = { mimetype: "image/jpeg", buffer: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), pad]) };
  const pdf = { mimetype: "application/pdf", buffer: Buffer.concat([Buffer.from("%PDF-1.7"), pad]) };
  const fake = { mimetype: "image/png", buffer: Buffer.concat([Buffer.from("<script>alert(1)</script>"), pad]) };
  assert.equal(matchesSignature(jpeg), true);
  assert.equal(matchesSignature(pdf), true);
  assert.equal(matchesSignature(fake), false);
});

test("the response never contains Cloudinary public ids", () => {
  const body = toLorryResponse({
    _id: "v1",
    driver: "d1",
    vehicleType: "lorry",
    plateNumber: "LB-4521",
    brand: "Tata",
    model: "LPT 1109",
    year: 2019,
    vehiclePhotoUrl: "https://x/y.jpg",
    vehiclePhotoPublicId: "secret-photo-id",
    lorry: { bodyType: "box", maxPayloadKg: 5000, cargoLengthCm: 480, cargoWidthCm: 200, cargoHeightCm: 210, cargoVolumeM3: 20.16, hasCover: true, hasRefrigeration: false },
    photos: [{ url: "https://x/y.jpg", publicId: "secret-photo-id", isPrimary: true }],
    documents: [{ type: "crBook", publicId: "secret-doc-id", resourceType: "image", format: "pdf", mimeType: "application/pdf" }],
    verificationStatus: "pending",
  });
  const json = JSON.stringify(body);
  assert.ok(!json.includes("secret-photo-id"));
  assert.ok(!json.includes("secret-doc-id"));
  assert.equal(body.documents[0].type, "crBook");
  assert.equal(body.verificationStatus, "pending");
});
// =====================================================================
// Tests for the vehicle details APIs  (Developer 03 – Lorry Details Backend)
//
// Run with:  npm test
//
// No database is needed. The Driver and Vehicle models are replaced with
// fakes (mock.method), so these tests check OUR logic: ownership, 400/404
// answers, the response shape and that no private IDs leak out.
// The real database is tested with Postman.
// =====================================================================

import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";

import cloudinary from "../cloudinary.js";
import Vehicle from "../models/Vehicle.js";
import Driver from "../models/Driver.js";
import {
  parseVehicleTypeFilter,
  toVehicleDetailsResponse,
  isLorryDocumentType,
} from "../utils/vehicleDetails.js";
import {
  getMyVehicleById,
  getMyVehicleDocumentLink,
} from "../controllers/vehicleDetailsController.js";

// Fake Cloudinary keys so a signed link can be built without the real .env.
cloudinary.config({ cloud_name: "test-cloud", api_key: "test-key", api_secret: "test-secret" });

// Put the real model functions back after every test.
afterEach(() => mock.restoreAll());

// ---------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------
const USER_ID = "64b000000000000000000001";    // the logged-in user (from the token)
const DRIVER_ID = "64b0000000000000000000d1";  // their Driver document
const LORRY_ID = "64b0000000000000000000a1";

const lorry = {
  _id: LORRY_ID,
  driver: DRIVER_ID,
  vehicleType: "lorry",
  plateNumber: "LB-4521",
  brand: "Tata",
  model: "LPT 1109",
  year: 2019,
  vehiclePhotoUrl: "https://res.cloudinary.com/x/photo.jpg",
  lorry: {
    bodyType: "box", maxPayloadKg: 5000, cargoLengthCm: 480, cargoWidthCm: 200,
    cargoHeightCm: 210, cargoVolumeM3: 20.16, hasCover: true, hasRefrigeration: false,
  },
  photos: [{ url: "https://res.cloudinary.com/x/photo.jpg", publicId: "secret-photo-id", isPrimary: true }],
  documents: [
    { type: "crBook", publicId: "secret-doc-id", resourceType: "image", format: "pdf", mimeType: "application/pdf" },
  ],
  verificationStatus: "pending",
  createdAt: new Date("2026-12-06T10:00:00Z"),
  updatedAt: new Date("2026-12-06T10:00:00Z"),
};

const car = {
  _id: "64b0000000000000000000c1",
  driver: DRIVER_ID,
  vehicleType: "car",
  plateNumber: "CAB-1234",
  brand: "Toyota",
  model: "Axio",
  year: 2015,
  passengerSeats: 4,
  documents: [], // Mongoose default; must not appear in the response
};

// Mongoose queries are chained: Model.findOne(...).select(...).lean().
// This builds a fake chain that finally returns "result".
function fakeQuery(result) {
  const query = { select: () => query, lean: async () => result };
  return query;
}

// Replaces the database: the logged-in user has a driver profile, and
// Vehicle.findOne only finds a vehicle when BOTH the id and owner match,
// exactly like the real query { _id, driver }.
function fakeDatabase({ hasDriver = true, vehicles = [lorry, car] } = {}) {
  mock.method(Driver, "findOne", () => fakeQuery(hasDriver ? { _id: DRIVER_ID } : null));
  mock.method(Vehicle, "findOne", (filter) =>
    fakeQuery(
      vehicles.find((v) => String(v._id) === String(filter._id) && String(v.driver) === String(filter.driver)) ?? null
    )
  );
}

// A tiny stand-in for Express's req/res, enough for the controllers.
function fakeRequest(params) {
  return { user: { id: USER_ID, role: "driver" }, params };
}
function fakeResponse() {
  return {
    statusCode: 200, body: undefined, headers: {},
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    set(name, value) { this.headers[name] = value; return this; },
  };
}

// =====================================================================
// 1. ?type= filter
// =====================================================================
test("no ?type means 'all vehicles' (old behaviour)", () => {
  assert.deepEqual(parseVehicleTypeFilter({}), { type: null });
  assert.deepEqual(parseVehicleTypeFilter({ type: "" }), { type: null });
});

test("?type is case-insensitive", () => {
  assert.deepEqual(parseVehicleTypeFilter({ type: "LORRY" }), { type: "lorry" });
  assert.deepEqual(parseVehicleTypeFilter({ type: " car " }), { type: "car" });
});

test("unknown or repeated ?type values are refused", () => {
  assert.ok(parseVehicleTypeFilter({ type: "boat" }).error);
  assert.ok(parseVehicleTypeFilter({ type: ["car", "van"] }).error);
});

// =====================================================================
// 2. Response shape
// =====================================================================
test("a lorry response has every field the details page needs", () => {
  const body = toVehicleDetailsResponse(lorry);

  assert.equal(body.id, LORRY_ID);
  assert.equal(body.plateNumber, "LB-4521");
  assert.equal(body.vehicleType, "lorry");
  assert.equal(body.lorry.maxPayloadKg, 5000);
  assert.equal(body.lorry.cargoVolumeM3, 20.16);
  assert.equal(body.verificationStatus, "pending");
  assert.ok(body.createdAt, "registration date is included");
  assert.equal(body.photos.length, 1);
  assert.equal(body.documents[0].label, "Registration certificate (CR book)");
});

test("a lorry response never leaks Cloudinary public IDs", () => {
  const json = JSON.stringify(toVehicleDetailsResponse(lorry));
  assert.ok(!json.includes("secret-photo-id"));
  assert.ok(!json.includes("secret-doc-id"));
});

test("a car response is unchanged and has no documents field", () => {
  const body = toVehicleDetailsResponse(car);
  assert.equal(body.plateNumber, "CAB-1234");
  assert.equal(body.passengerSeats, 4);
  assert.equal("documents" in body, false);
});

test("only the three lorry document types are accepted", () => {
  assert.equal(isLorryDocumentType("crBook"), true);
  assert.equal(isLorryDocumentType("insuranceCertificate"), true);
  assert.equal(isLorryDocumentType("passport"), false);
});

// =====================================================================
// 3. GET /api/vehicles/:id
// =====================================================================
test("owner gets their lorry with full details (200)", async () => {
  fakeDatabase();
  const res = fakeResponse();
  await getMyVehicleById(fakeRequest({ id: LORRY_ID }), res, assert.fail);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.vehicle.lorry.bodyType, "box");
});

test("owner can still open a car (200) - passenger vehicles unaffected", async () => {
  fakeDatabase();
  const res = fakeResponse();
  await getMyVehicleById(fakeRequest({ id: car._id }), res, assert.fail);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.vehicle.vehicleType, "car");
});

test("another driver's lorry looks exactly like a missing one (404)", async () => {
  const someoneElsesLorry = { ...lorry, driver: "64b0000000000000000000d2" };
  fakeDatabase({ vehicles: [someoneElsesLorry] });
  const res = fakeResponse();
  await getMyVehicleById(fakeRequest({ id: LORRY_ID }), res, assert.fail);

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.message, "Vehicle not found");
});

test("badly formed vehicle ID is refused (400) before any database call", async () => {
  fakeDatabase();
  const res = fakeResponse();
  await getMyVehicleById(fakeRequest({ id: "lorries" }), res, assert.fail);

  assert.equal(res.statusCode, 400);
  assert.equal(Vehicle.findOne.mock.callCount(), 0);
});

test("user without a driver profile gets 404", async () => {
  fakeDatabase({ hasDriver: false });
  const res = fakeResponse();
  await getMyVehicleById(fakeRequest({ id: LORRY_ID }), res, assert.fail);

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.message, "Driver profile not found");
});

// =====================================================================
// 4. GET /api/vehicles/:id/documents/:documentType
// =====================================================================
test("owner gets a short-lived, uncached document link (200)", async () => {
  fakeDatabase();
  const res = fakeResponse();
  await getMyVehicleDocumentLink(fakeRequest({ id: LORRY_ID, documentType: "crBook" }), res, assert.fail);

  assert.equal(res.statusCode, 200);
  assert.match(res.body.url, /^https:\/\//);
  assert.equal(res.headers["Cache-Control"], "no-store");

  // Link expires roughly 10 minutes from now.
  const minutesLeft = (new Date(res.body.expiresAt) - Date.now()) / 60000;
  assert.ok(minutesLeft > 9 && minutesLeft <= 10);
});

test("unknown document type is refused (400)", async () => {
  fakeDatabase();
  const res = fakeResponse();
  await getMyVehicleDocumentLink(fakeRequest({ id: LORRY_ID, documentType: "passport" }), res, assert.fail);
  assert.equal(res.statusCode, 400);
});

test("document the lorry does not have gives 404", async () => {
  fakeDatabase();
  const res = fakeResponse();
  await getMyVehicleDocumentLink(fakeRequest({ id: LORRY_ID, documentType: "revenueLicence" }), res, assert.fail);
  assert.equal(res.statusCode, 404);
});

test("cars have no documents (404)", async () => {
  fakeDatabase();
  const res = fakeResponse();
  await getMyVehicleDocumentLink(fakeRequest({ id: car._id, documentType: "crBook" }), res, assert.fail);
  assert.equal(res.statusCode, 404);
});

test("another driver's document is not reachable (404)", async () => {
  fakeDatabase({ vehicles: [{ ...lorry, driver: "64b0000000000000000000d2" }] });
  const res = fakeResponse();
  await getMyVehicleDocumentLink(fakeRequest({ id: LORRY_ID, documentType: "crBook" }), res, assert.fail);
  assert.equal(res.statusCode, 404);
});

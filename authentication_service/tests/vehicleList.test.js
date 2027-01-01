import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import Driver from "../models/Driver.js";
import Vehicle from "../models/Vehicle.js";
import { getMyVehicles } from "../controllers/vehicleController.js";

afterEach(() => mock.restoreAll());

// Capture the controller response without connecting to MongoDB.
function response() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test("vehicle list supports aggregate and individual types scoped to the logged-in driver", async () => {
  const driverId = "64b000000000000000000001";
  mock.method(Driver, "findOne", async filter => {
    assert.deepEqual(filter, { driverId: "current-user" });
    return { _id: driverId };
  });
  const filters = [];
  mock.method(Vehicle, "find", filter => {
    filters.push(filter);
    return { sort: async order => { assert.deepEqual(order, { createdAt: -1 }); return []; } };
  });

  for (const [type, expected] of [
    [undefined, {}], ["", {}], ["all", {}], ["passenger", { vehicleType: { $ne: "lorry" } }],
    ["LORRY", { vehicleType: "lorry" }], [" car ", { vehicleType: "car" }],
    ["van", { vehicleType: "van" }], ["suv", { vehicleType: "suv" }], ["other", { vehicleType: "other" }],
  ]) {
    const res = response();
    await getMyVehicles({ query: { type }, user: { id: "current-user" } }, res, assert.fail);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { count: 0, vehicles: [] });
    assert.deepEqual(filters.at(-1), { driver: driverId, ...expected });
  }
});

test("invalid list filters are rejected before database access", async () => {
  const findDriver = mock.method(Driver, "findOne", assert.fail);
  for (const type of ["boat", ["car", "van"], { unexpected: "car" }]) {
    const res = response();
    await getMyVehicles({ query: { type }, user: { id: "current-user" } }, res, assert.fail);
    assert.equal(res.statusCode, 400);
  }
  assert.equal(findDriver.mock.callCount(), 0);
});

test("vehicle listing returns 404 when the logged-in user has no driver profile", async () => {
  mock.method(Driver, "findOne", async () => null);
  const findVehicles = mock.method(Vehicle, "find", assert.fail);
  const res = response();
  await getMyVehicles({ query: {}, user: { id: "current-user" } }, res, assert.fail);
  assert.equal(res.statusCode, 404);
  assert.equal(findVehicles.mock.callCount(), 0);
});

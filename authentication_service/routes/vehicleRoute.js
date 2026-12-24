
import express from "express";

import {
  registerVehicle,
  getMyVehicles,
  getVehiclesByDriverId,
  deleteMyVehicle,
  updateMyVehicle,

} from "../controllers/vehicleController.js";

// Developer 03: single vehicle details + document links
import {
  getMyVehicleById,
  getMyVehicleDocumentLink,
} from "../controllers/vehicleDetailsController.js";

import {
  verifyToken,
  allowRoles,
} from "../middleware/authMiddleware.js";

import upload from "../middleware/uploadMiddleware.js";

const router = express.Router();

// All vehicle management endpoints require an authenticated driver.
router.use(verifyToken, allowRoles("driver"));

// Authenticated users can view a driver's vehicles
router.get(
  "/drivers/:driverId",
  verifyToken,
  getVehiclesByDriverId
); 


// Add another vehicle to the logged-in driver's profile.
router.post(
  "/",
  upload.single("vehiclePhoto"),
  registerVehicle
);

// Get all vehicles belonging to the logged-in driver.
// Optional: ?type=lorry (or car, van, suv, other) returns only that type.
router.get("/me", getMyVehicles);

// ---- Developer 03: vehicle / lorry details ----
// These MUST stay below "/me". Express checks routes from top to bottom,
// so if "/:id" came first, "me" would be treated as a vehicle ID.

// Short-lived link to one private lorry document
// (documentType = crBook | revenueLicence | insuranceCertificate).
router.get("/:id/documents/:documentType", getMyVehicleDocumentLink);

// One vehicle of the logged-in driver, with full lorry details.
router.get("/:id", getMyVehicleById);

//Update an existing vehicle.
router.put("/:id",  upload.single("vehiclePhoto"), updateMyVehicle);

// Delete a vehicle belonging to the logged-in driver.
router.delete("/:id", deleteMyVehicle);

export default router;


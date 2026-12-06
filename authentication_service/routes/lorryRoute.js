import express from "express";
import { rateLimit } from "express-rate-limit";

import { registerLorry } from "../controllers/lorryController.js";
import { verifyToken, allowRoles } from "../middleware/authMiddleware.js";
import lorryUpload from "../middleware/lorryUpload.js";

const router = express.Router();

// Only a signed-in driver may register a lorry.
router.use(verifyToken, allowRoles("driver"));

// Each registration uploads several files, so limit it per driver.
const registrationLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String(req.user.id),
  handler: (req, res) =>
    res.status(429).json({ message: "Too many lorry registrations. Try again later." }),
});

router.post("/", registrationLimit, lorryUpload, registerLorry);

export default router;
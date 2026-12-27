import { Router } from "express";

import { livenessCheck, readinessCheck } from "./health.controller.js";

const router = Router();

router.get("/live", livenessCheck);
router.get("/ready", readinessCheck);

export default router;
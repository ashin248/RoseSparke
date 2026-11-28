import { Router } from "express";
import { getPublicPricingConfig } from "../controllers/configController.js";
import { publicReadLimiter } from "../middlewares/rateLimiter.js";

const router = Router();

router.get("/pricing", publicReadLimiter, getPublicPricingConfig);

export default router;

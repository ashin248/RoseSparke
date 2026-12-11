import { Router } from "express";
import { getRewards, claimReward } from "../controllers/rewardController.js";
import { requireClient } from "../middlewares/authMiddleware.js";
import { financialActionLimiter } from "../middlewares/rateLimiter.js";

const router = Router();

router.get("/", requireClient, getRewards);
router.post("/:rewardId/claim", requireClient, financialActionLimiter, claimReward);

export default router;

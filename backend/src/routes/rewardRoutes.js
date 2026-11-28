import { Router } from "express";
import { getRewards, claimReward } from "../controllers/rewardController.js";
import { requireAuth } from "../middlewares/authMiddleware.js";
import { financialActionLimiter } from "../middlewares/rateLimiter.js";

const router = Router();

router.get("/", requireAuth, getRewards);
router.post("/:rewardId/claim", requireAuth, financialActionLimiter, claimReward);

export default router;

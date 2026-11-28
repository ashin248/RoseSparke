import { Router } from "express";
import {
  createPaymentOrder,
  verifyPayment,
  checkOrderStatus,
  handleCashfreeWebhook,
  handleCashfreePayoutWebhook,
} from "../controllers/paymentController.js";
import { requireAuth } from "../middlewares/authMiddleware.js";
import { financialActionLimiter } from "../middlewares/rateLimiter.js";

const router = Router();

// Cashfree server-to-server webhooks must NEVER be rate-limited
router.post("/webhook", handleCashfreeWebhook);
router.post("/cashfree-webhook", handleCashfreeWebhook);
router.post("/payout-webhook", handleCashfreePayoutWebhook);

router.post("/create-order", requireAuth, financialActionLimiter, createPaymentOrder);
router.post("/verify-payment", requireAuth, financialActionLimiter, verifyPayment);
router.get("/status/:orderId", requireAuth, checkOrderStatus);

export default router;

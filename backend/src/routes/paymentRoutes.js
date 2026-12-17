import { Router } from "express";
import {
  createPaymentOrder,
  verifyPayment,
  checkOrderStatus,
  getPaymentHistory,
  handleCashfreeWebhook,
  handleCashfreePayoutWebhook,
  reconcilePendingOrderSettlements,
} from "../controllers/paymentController.js";
import { handleReversePennyDropWebhook } from "../controllers/hostController.js";
import { requireClient } from "../middlewares/authMiddleware.js";
import { requireAdmin } from "../middlewares/adminMiddleware.js";
import {
  financialActionLimiter,
  orderStatusLimiter,
} from "../middlewares/rateLimiter.js";

const router = Router();

// Cashfree server-to-server webhooks must NEVER be rate-limited
router.post("/webhook", handleCashfreeWebhook);
router.post("/cashfree-webhook", handleCashfreeWebhook);
router.post("/payout-webhook", handleCashfreePayoutWebhook);
router.post("/verification-webhook", handleReversePennyDropWebhook);

router.post("/create-order", requireClient, financialActionLimiter, createPaymentOrder);
router.post("/verify-payment", requireClient, financialActionLimiter, verifyPayment);
router.get("/history", requireClient, orderStatusLimiter, getPaymentHistory);
router.get("/status/:orderId", requireClient, orderStatusLimiter, checkOrderStatus);
router.post(
  "/reconcile-settlements",
  requireAdmin,
  financialActionLimiter,
  reconcilePendingOrderSettlements
);

export default router;

import { Router } from "express";
import {
  verifyInvite,
  joinHostWithInvite,
  getHostDashboard,
  getHosts,
  login,
  logout,
  forgotPin,
  resetPin,
  getBlockedCallers,
  unblockCaller,
  registerHost,
  updateStatus,
  updateHostProfile,
  requestWithdrawal,
  getPayouts,
  createBankLinkIntent,
  getBankLinkStatus,
  handleReversePennyDropWebhook,
  withdrawAllBalance,
} from "../controllers/hostController.js";
import { requireAdmin, requireHost, requireHostOrAdmin } from "../middlewares/adminMiddleware.js";
import {
  hostPinIpBurstLimiter,
  hostPinLoginLimiter,
  hostForgotPinLimiter,
  hostPinResetVerifyLimiter,
  otpIpBurstLimiter,
  otpVerifyIpBurstLimiter,
  authLoginLimiter,
  financialActionLimiter,
  accountActionLimiter,
  orderStatusLimiter,
  publicReadLimiter,
} from "../middlewares/rateLimiter.js";

const router = Router();

// 1. Host Authentication & PIN Recovery
router.post("/login", hostPinIpBurstLimiter, hostPinLoginLimiter, login);
router.post("/logout", logout);
router.post("/forgot-pin", otpIpBurstLimiter, hostForgotPinLimiter, forgotPin);
router.post("/reset-pin", otpVerifyIpBurstLimiter, hostPinResetVerifyLimiter, resetPin);

// 2. Host Self-Registration via Secure Invite Link
router.get("/join", publicReadLimiter, verifyInvite);
router.post("/join", authLoginLimiter, joinHostWithInvite);

// 3. Host Workstation Dashboard (Protected by requireHost)
// MUST BE REGISTERED BEFORE /:hostId DYNAMIC PARAM
router.get("/dashboard", requireHost, getHostDashboard);

// 4. Host Cashout / Reverse Penny Drop Bank Verification & 1-Click Instant Withdrawal
// Cashfree server-to-server Reverse Penny Drop webhook (HMAC-verified, never rate-limited)
router.get("/payout/link-webhook", (_req, res) =>
  res.status(200).json({ success: true, ok: true, message: "Cashfree Reverse Penny Drop webhook endpoint active." })
);
router.post("/payout/link-webhook", handleReversePennyDropWebhook);
router.post("/payout/link-intent", requireHost, accountActionLimiter, createBankLinkIntent);
router.get("/payout/link-status/:refId", requireHost, orderStatusLimiter, getBankLinkStatus);
router.post("/payout/withdraw-all", requireHost, financialActionLimiter, withdrawAllBalance);

// Legacy / Admin-compatible Host Cashout & Blocked Callers (Auth BEFORE limiter)
router.post("/withdraw", requireHost, financialActionLimiter, requestWithdrawal);
router.post("/:hostId/withdraw", requireHostOrAdmin, financialActionLimiter, requestWithdrawal);
router.get("/payouts", requireHost, getPayouts);
router.get("/:hostId/payouts", requireHostOrAdmin, getPayouts);
router.get("/blocked-callers", requireHost, getBlockedCallers);
router.delete("/blocked-callers/:callerId", requireHost, accountActionLimiter, unblockCaller);
router.get("/:hostId/blocked-callers", requireHostOrAdmin, getBlockedCallers);
router.delete("/:hostId/blocked-callers/:callerId", requireHostOrAdmin, accountActionLimiter, unblockCaller);

// 5. Public Active Hosts Directory & Admin-Protected Host Registration
router.get("/", publicReadLimiter, getHosts);
router.post("/", requireAdmin, registerHost);

// 6. Host Specific Protected Management
// Legacy GET /:hostId and POST /:hostId/call-end endpoints are disabled to reduce attack surface
// (call billing is settled exclusively via authoritative Socket.IO billing ticks).
router.get("/:hostId/dashboard", requireHostOrAdmin, getHostDashboard);
router.put("/:hostId", requireHostOrAdmin, accountActionLimiter, updateHostProfile);
router.put("/:hostId/status", requireHostOrAdmin, updateStatus);

export default router;

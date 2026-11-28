import { Router } from "express";
import {
  getHostLoginStatus,
  verifyInvite,
  joinHostWithInvite,
  getHostDashboard,
  getHosts,
  getHost,
  login,
  logout,
  registerHost,
  updateStatus,
  updateHostProfile,
  recordCallEnd,
  requestWithdrawal,
  getPayouts,
} from "../controllers/hostController.js";
import { requireAdmin, requireHost, requireHostOrAdmin } from "../middlewares/adminMiddleware.js";
import { requireAuth } from "../middlewares/authMiddleware.js";
import {
  hostPinLoginLimiter,
  authLoginLimiter,
  financialActionLimiter,
  publicReadLimiter,
} from "../middlewares/rateLimiter.js";

const router = Router();

// 1. Host Authentication & Portal Readiness
router.get("/login", publicReadLimiter, getHostLoginStatus);
router.post("/login", hostPinLoginLimiter, login);
router.post("/logout", logout);

// 2. Host Self-Registration via Secure Invite Link
router.get("/join", publicReadLimiter, verifyInvite);
router.post("/join", authLoginLimiter, joinHostWithInvite);

// 3. Host Workstation Dashboard (Protected by requireHost)
// MUST BE REGISTERED BEFORE /:hostId DYNAMIC PARAM
router.get("/dashboard", requireHost, getHostDashboard);

// 4. Host Cashout / Withdrawal Requests (Auth BEFORE limiter)
router.post("/withdraw", requireHost, financialActionLimiter, requestWithdrawal);
router.post("/:hostId/withdraw", requireHostOrAdmin, financialActionLimiter, requestWithdrawal);
router.get("/payouts", requireHost, getPayouts);
router.get("/:hostId/payouts", requireHostOrAdmin, getPayouts);

// 5. Public Active Hosts Directory & Admin-Protected Host Registration
router.get("/", publicReadLimiter, getHosts);
router.post("/", requireAdmin, registerHost);

// 6. Host Specific Protected Management
router.get("/:hostId/dashboard", requireHostOrAdmin, getHostDashboard);
router.get("/:hostId", publicReadLimiter, getHost);
router.put("/:hostId", requireHostOrAdmin, updateHostProfile);
router.put("/:hostId/status", requireHostOrAdmin, updateStatus);

// 7. Call Billing & Coin Deduction (Requires Authenticated Session; Auth BEFORE limiter)
router.post("/:hostId/call-end", requireAuth, financialActionLimiter, recordCallEnd);

export default router;

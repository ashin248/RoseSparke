import { Router } from "express";
import {
  getAuthStatus,
  validateEmail,
  sendOtp,
  verifyOtp,
  googleAuth,
  logout,
  getMe,
  getCallHistory,
  updateProfile,
  checkNickname,
  blockUser,
  blockHost,
  unblockHost,
  rateHost,
  deleteAccount,
  reportIncident,
  submitGrievance,
} from "../controllers/authController.js";
import { requireAuth, requireClient } from "../middlewares/authMiddleware.js";
import { requireHostOrAdmin } from "../middlewares/adminMiddleware.js";
import {
  otpSendLimiter,
  otpEmailBurstLimiter,
  otpVerifyLimiter,
  otpVerifyIpBurstLimiter,
  otpIpBurstLimiter,
  authLoginLimiter,
  authIpBurstLimiter,
  financialActionLimiter,
  publicReadLimiter,
  grievanceLimiter,
  nicknameCheckLimiter,
  accountActionLimiter,
} from "../middlewares/rateLimiter.js";
import { getRewards, claimReward } from "../controllers/rewardController.js";

const router = Router();

// Base auth status endpoint: GET /auth or GET /api/auth
router.get("/", publicReadLimiter, getAuthStatus);

// Passwordless client authentication only (Email OTP + Google OAuth);
// legacy password routes (/register, /login, /forgot-password, /reset-password) are disabled.
router.post("/validate-email", publicReadLimiter, validateEmail);
router.post("/send-otp", otpIpBurstLimiter, otpEmailBurstLimiter, otpSendLimiter, sendOtp);
router.post("/verify-otp", otpVerifyIpBurstLimiter, otpVerifyLimiter, verifyOtp);
router.post("/google", authIpBurstLimiter, authLoginLimiter, googleAuth);
router.post("/logout", accountActionLimiter, logout);
router.get("/me", requireAuth, getMe);
router.get("/call-history", publicReadLimiter, requireAuth, getCallHistory);
router.put("/profile", requireAuth, accountActionLimiter, updateProfile);
router.post("/check-nickname", nicknameCheckLimiter, checkNickname);
router.post("/block-user", requireHostOrAdmin, accountActionLimiter, blockUser);
router.post("/block-host", requireClient, accountActionLimiter, blockHost);
router.delete("/block-host/:hostId", requireClient, accountActionLimiter, unblockHost);
router.post("/rate-host", requireClient, accountActionLimiter, rateHost);
router.delete("/account", requireClient, accountActionLimiter, deleteAccount);
router.post("/report", requireAuth, financialActionLimiter, reportIncident);
router.post("/grievance", grievanceLimiter, submitGrievance);
router.get("/rewards", requireClient, getRewards);
router.post("/rewards/:rewardId/claim", requireClient, financialActionLimiter, claimReward);

export default router;

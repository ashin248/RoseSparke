import { Router } from "express";
import {
  getAuthStatus,
  register,
  validateEmail,
  sendOtp,
  verifyOtp,
  googleAuth,
  login,
  logout,
  getMe,
  getCallHistory,
  updateProfile,
  checkNickname,
  forgotPassword,
  resetPassword,
  blockUser,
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

router.post("/register", authIpBurstLimiter, authLoginLimiter, register);
router.post("/validate-email", publicReadLimiter, validateEmail);
router.post("/send-otp", otpIpBurstLimiter, otpEmailBurstLimiter, otpSendLimiter, sendOtp);
router.post("/verify-otp", otpVerifyIpBurstLimiter, otpVerifyLimiter, verifyOtp);
router.post("/google", authIpBurstLimiter, authLoginLimiter, googleAuth);
router.post("/login", authIpBurstLimiter, authLoginLimiter, login);
router.post("/logout", accountActionLimiter, logout);
router.get("/me", requireAuth, getMe);
router.get("/call-history", publicReadLimiter, requireAuth, getCallHistory);
router.put("/profile", requireAuth, accountActionLimiter, updateProfile);
router.post("/check-nickname", nicknameCheckLimiter, checkNickname);
router.post("/forgot-password", otpIpBurstLimiter, otpEmailBurstLimiter, otpSendLimiter, forgotPassword);
router.post("/reset-password", otpVerifyIpBurstLimiter, otpVerifyLimiter, resetPassword);
router.post("/block-user", requireHostOrAdmin, accountActionLimiter, blockUser);
router.post("/report", requireAuth, financialActionLimiter, reportIncident);
router.post("/grievance", grievanceLimiter, submitGrievance);
router.get("/rewards", requireClient, getRewards);
router.post("/rewards/:rewardId/claim", requireClient, financialActionLimiter, claimReward);

export default router;

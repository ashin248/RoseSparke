import { Router } from "express";
import {
  getAuthStatus,
  register,
  browserQuickConnect,
  validateEmail,
  sendOtp,
  verifyOtp,
  resendOtp,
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
import { requireAuth } from "../middlewares/authMiddleware.js";
import { requireHostOrAdmin } from "../middlewares/adminMiddleware.js";
import {
  otpSendLimiter,
  otpVerifyLimiter,
  otpIpBurstLimiter,
  authLoginLimiter,
  financialActionLimiter,
  publicReadLimiter,
  grievanceLimiter,
  nicknameCheckLimiter,
} from "../middlewares/rateLimiter.js";
import { getRewards, claimReward } from "../controllers/rewardController.js";

const router = Router();

// Base auth status endpoint: GET /auth or GET /api/auth
router.get("/", publicReadLimiter, getAuthStatus);

router.post("/register", authLoginLimiter, register);
router.post("/browser-quick-connect", authLoginLimiter, browserQuickConnect);
router.post("/validate-email", publicReadLimiter, validateEmail);
router.post("/send-otp", otpIpBurstLimiter, otpSendLimiter, sendOtp);
router.post("/verify-otp", otpVerifyLimiter, verifyOtp);
router.post("/resend-otp", otpIpBurstLimiter, otpSendLimiter, resendOtp);
router.post("/google", authLoginLimiter, googleAuth);
router.post("/login", authLoginLimiter, login);
router.post("/logout", logout);
router.get("/me", requireAuth, getMe);
router.get("/call-history", publicReadLimiter, requireAuth, getCallHistory);
router.put("/profile", requireAuth, updateProfile);
router.post("/check-nickname", nicknameCheckLimiter, checkNickname);
router.post("/forgot-password", otpIpBurstLimiter, otpSendLimiter, forgotPassword);
router.post("/reset-password", otpVerifyLimiter, resetPassword);
router.post("/block-user", requireHostOrAdmin, blockUser);
router.post("/report", requireAuth, financialActionLimiter, reportIncident);
router.post("/grievance", grievanceLimiter, submitGrievance);
router.get("/rewards", requireAuth, getRewards);
router.post("/rewards/:rewardId/claim", requireAuth, financialActionLimiter, claimReward);

export default router;

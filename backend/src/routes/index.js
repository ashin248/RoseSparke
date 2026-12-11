import { Router } from "express";
import mongoose from "mongoose";
import authRoutes from "./authRoutes.js";
import hostRoutes from "./hostRoutes.js";
import adminRoutes from "./adminRoutes.js";
import paymentRoutes from "./paymentRoutes.js";
import rewardRoutes from "./rewardRoutes.js";
import webrtcRoutes from "./webrtcRoutes.js";
import configRoutes from "./configRoutes.js";
import { publicReadLimiter } from "../middlewares/rateLimiter.js";

const router = Router();

// Sub-routers
router.use("/auth", authRoutes);
router.use("/hosts", hostRoutes);
router.use("/host", hostRoutes); // Singular alias for /api/host/*
router.use("/admin", adminRoutes);
router.use("/payments", paymentRoutes);
router.use("/rewards", rewardRoutes);
router.use("/webrtc", webrtcRoutes);
router.use("/config", configRoutes);

// Base API index - responding to GET /api
router.get("/", publicReadLimiter, (_req, res) => {
  res.json({
    success: true,
    message: "🚀 RoseSparke Backend API Gateway is active",
    version: "1.0.0",
    endpoints: {
      auth: "/api/auth",
      host: "/api/host",
      hosts: "/api/hosts",
      admin: "/api/admin",
      payments: "/api/payments",
      rewards: "/api/rewards",
      webrtc: "/api/webrtc",
      config: "/api/config",
      health: "/api/health",
    },
    timestamp: new Date().toISOString(),
  });
});

// Health check endpoint with database readiness verification
router.get("/health", (_req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  return res.status(dbReady ? 200 : 503).json({
    status: dbReady ? "ok" : "degraded",
    db: dbReady ? "connected" : "disconnected",
    app: "RoseSparke Backend API",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

export default router;
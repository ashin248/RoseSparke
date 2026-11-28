import { Router } from "express";
import authRoutes from "./authRoutes.js";
import hostRoutes from "./hostRoutes.js";
import adminRoutes from "./adminRoutes.js";
import paymentRoutes from "./paymentRoutes.js";
import rewardRoutes from "./rewardRoutes.js";
import webrtcRoutes from "./webrtcRoutes.js";
import configRoutes from "./configRoutes.js";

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
router.get("/", (req, res) => {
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

// Health check endpoint
router.get("/health", (req, res) => {
  res.json({
    status: "ok",
    app: "RoseSparke Backend API",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

export default router;
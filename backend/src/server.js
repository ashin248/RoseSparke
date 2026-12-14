import "dotenv/config";
import http from "http";
import mongoose from "mongoose";
import { Server } from "socket.io";
import app, { corsOriginValidator } from "./app.js";
import { connectDB } from "./config/db.js";
import { Host } from "./models/Host.js";
import { getMainLedger } from "./models/PlatformLedger.js";
import { loadPlatformConfigCache } from "./models/PlatformConfig.js";
import { initSignalingSocket } from "./sockets/signalingSocket.js";
import { authenticateSocket } from "./sockets/socketAuth.js";
import { validateProductionSecurityConfig } from "./utils/tokenGenerator.js";
import { reconcilePendingOrderSettlementsInternal } from "./controllers/paymentController.js";
import { reconcileStuckProcessingPayouts } from "./services/payoutService.js";
import { logEmailServiceStartupStatus } from "./services/emailService.js";
import { logTurnStartupStatus } from "./config/turnConfig.js";
import { logCashfreePayoutStartupStatus } from "./config/cashfreePayout.js";

const PORT = process.env.PORT || 5858;
const SETTLEMENT_SYNC_INTERVAL_MS = Math.max(
  60 * 1000,
  Number(process.env.CASHFREE_SETTLEMENT_SYNC_INTERVAL_MS) || 15 * 60 * 1000
);
const PAYOUT_SYNC_INTERVAL_MS = Math.max(
  30 * 1000,
  Number(process.env.CASHFREE_PAYOUT_SYNC_INTERVAL_MS) || 2 * 60 * 1000
);

// Create HTTP server
const server = http.createServer(app);

// Initialize Socket.IO with WebRTC signaling
const io = new Server(server, {
  cors: {
    origin: corsOriginValidator,
    credentials: true,
  },
  transports: ["websocket", "polling"],
});

io.use(authenticateSocket);

app.set("io", io);

// Attach signaling handlers (defer DB stale-call recovery until AFTER connectDB completes)
const signaling = initSignalingSocket(io, { deferRecovery: true });
app.set("signaling", signaling);

let settlementReconcileTimer = null;
let payoutReconcileTimer = null;
let settlementSyncRunning = false;
let payoutSyncRunning = false;
let isShuttingDown = false;

const validateProductionGatewayModes = () => {
  if (process.env.NODE_ENV !== "production") return;
  const allowSandboxInProd =
    String(process.env.ALLOW_SANDBOX_IN_PROD || "").trim().toLowerCase() === "true";
  const pgEnv = String(process.env.CASHFREE_ENV || "").trim().toLowerCase();
  const payoutEnv = String(process.env.CASHFREE_PAYOUT_ENV || "").trim().toLowerCase();

  if (
    !allowSandboxInProd &&
    (pgEnv === "sandbox" || pgEnv === "test" || payoutEnv === "sandbox" || payoutEnv === "test")
  ) {
    throw new Error(
      "Security configuration error: CASHFREE_ENV / CASHFREE_PAYOUT_ENV cannot be set to 'sandbox' when NODE_ENV=production. Set them to 'production' (or set ALLOW_SANDBOX_IN_PROD=true explicitly for staging)."
    );
  }
};

const startBackgroundFinancialReconcilers = () => {
  // 1. Periodic Cashfree PG exact settlement fee reconciler (every 15 min)
  settlementReconcileTimer = setInterval(async () => {
    if (settlementSyncRunning) return;
    settlementSyncRunning = true;
    try {
      const res = await reconcilePendingOrderSettlementsInternal({ limit: 50 });
      if (res?.ok && res.reconciledCount > 0) {
        console.log(
          `[Auto-Reconcile PG] Synced exact Cashfree fees for ${res.reconciledCount}/${res.checkedCount} order(s) (fee delta ₹${res.totalFeeDeltaINR}, variance ₹${res.totalVarianceDeltaINR}).`
        );
      }
    } catch (err) {
      console.warn("[Auto-Reconcile PG Warning]:", err?.message || err);
    } finally {
      settlementSyncRunning = false;
    }
  }, SETTLEMENT_SYNC_INTERVAL_MS);

  // 2. Periodic Cashfree Payouts V2 stuck "processing" status reconciler (every 2 min)
  payoutReconcileTimer = setInterval(async () => {
    if (payoutSyncRunning) return;
    payoutSyncRunning = true;
    try {
      const res = await reconcileStuckProcessingPayouts({
        minAgeMs: 2 * 60 * 1000,
        limit: 30,
        io,
      });
      if (!res?.skipped && (res.completed > 0 || res.refunded > 0)) {
        console.log(
          `[Auto-Reconcile Payouts] Checked ${res.checked} stuck payout(s): ${res.completed} completed, ${res.refunded} refunded, ${res.stillProcessing} still processing.`
        );
      }
    } catch (err) {
      console.warn("[Auto-Reconcile Payouts Warning]:", err?.message || err);
    } finally {
      payoutSyncRunning = false;
    }
  }, PAYOUT_SYNC_INTERVAL_MS);
};

const shutdownGracefully = async (signalName) => {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`[Server] Received ${signalName}. Shutting down gracefully...`);
  if (settlementReconcileTimer) clearInterval(settlementReconcileTimer);
  if (payoutReconcileTimer) clearInterval(payoutReconcileTimer);

  const forceExitTimer = setTimeout(() => {
    console.error("[Server] Forced exit after 10s graceful shutdown timeout.");
    process.exit(1);
  }, 10000);
  forceExitTimer.unref?.();

  try {
    if (typeof signaling?.shutdownActiveCalls === "function") {
      await signaling.shutdownActiveCalls();
    } else {
      signaling?.cleanup?.();
    }
  } catch (err) {
    console.error("[Server Shutdown] Error finalizing active calls:", err?.message || err);
  }

  await new Promise((resolve) => {
    io.close(() => resolve());
  }).catch(() => {});

  await new Promise((resolve) => {
    server.close(() => resolve());
  }).catch(() => {});

  try {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close(false);
    }
  } catch (err) {
    console.error("[Server Shutdown] Error closing MongoDB connection:", err?.message || err);
  }

  clearTimeout(forceExitTimer);
  process.exit(0);
};

process.on("SIGINT", () => {
  shutdownGracefully("SIGINT");
});
process.on("SIGTERM", () => {
  shutdownGracefully("SIGTERM");
});
process.on("unhandledRejection", (reason) => {
  console.error("[Process] Unhandled Promise Rejection:", reason);
});
process.on("uncaughtException", (err) => {
  console.error("[Process] Uncaught Exception:", err);
  shutdownGracefully("uncaughtException");
});

// Start server after DB connection
const startServer = async () => {
  try {
    // Fail fast at startup if required production secrets, admin passwords, or sandbox modes are misconfigured
    validateProductionSecurityConfig();
    validateProductionGatewayModes();

    await connectDB();

    // Ensure singleton PlatformLedger exists with full schema defaults before any pipeline upserts
    await getMainLedger().catch((err) => {
      console.warn("[Server Startup] Failed to initialize PlatformLedger:", err?.message);
    });

    // Hydrate Admin-managed PlatformConfig overrides into memory
    await loadPlatformConfigCache().catch((err) => {
      console.warn("[Server Startup] Failed to load PlatformConfig:", err?.message);
    });

    // Reset stale online/busy host flags after server restart so hosts always start offline
    await Host.updateMany(
      { $or: [{ isOnline: true }, { online: true }, { isBusy: true }] },
      { $set: { isOnline: false, online: false, isBusy: false, currentCallWith: null } }
    ).catch((err) => {
      console.warn("[Server Startup] Failed to reset stale host online states:", err?.message);
    });

    // Now that MongoDB is connected, run startup stale call-session settlement recovery
    if (typeof signaling?.recoverStaleCallSessions === "function") {
      await signaling.recoverStaleCallSessions({ isStartup: true }).catch((err) => {
        console.warn("[Server Startup] Stale call session recovery error:", err?.message);
      });
    }

    startBackgroundFinancialReconcilers();

    const isProd = process.env.NODE_ENV === "production";
    server.listen(PORT, () => {
      console.log(`===============================================`);
      console.log(`🚀 RoseSparke Server running on port ${PORT} (${isProd ? "production" : "development"})`);
      if (!isProd) {
        console.log(`💻 Web Application: http://localhost:${PORT}`);
        console.log(`🌐 Base API Gateway: http://localhost:${PORT}/api`);
      }
      console.log(`📡 WebRTC Signaling & Socket.IO active`);
      console.log(`🔄 Financial Auto-Reconcilers active (PG: ${Math.round(SETTLEMENT_SYNC_INTERVAL_MS / 60000)}m, Payouts: ${Math.round(PAYOUT_SYNC_INTERVAL_MS / 60000)}m)`);
      logEmailServiceStartupStatus();
      logTurnStartupStatus();
      logCashfreePayoutStartupStatus();
      console.log(`===============================================`);
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
};

startServer();

// Export server and io for testing purposes
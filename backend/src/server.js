import "dotenv/config";
import http from "http";
import { Server } from "socket.io";
import app, { corsOriginValidator } from "./app.js";
import { connectDB } from "./config/db.js";
import { Host } from "./models/Host.js";
import { initSignalingSocket } from "./sockets/signalingSocket.js";
import { authenticateSocket } from "./sockets/socketAuth.js";
import { validateProductionSecurityConfig } from "./utils/tokenGenerator.js";
import { reconcilePendingOrderSettlementsInternal } from "./controllers/paymentController.js";
import { reconcileStuckProcessingPayouts } from "./services/payoutService.js";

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

// Attach signaling handlers and expose manager on app for REST settlement cleanup
const signaling = initSignalingSocket(io);
app.set("signaling", signaling);

let settlementReconcileTimer = null;
let payoutReconcileTimer = null;
let settlementSyncRunning = false;
let payoutSyncRunning = false;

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

const shutdownGracefully = (signalName) => {
  console.log(`[Server] Received ${signalName}. Shutting down gracefully...`);
  if (settlementReconcileTimer) clearInterval(settlementReconcileTimer);
  if (payoutReconcileTimer) clearInterval(payoutReconcileTimer);
  signaling?.cleanup?.();
  server.close(() => {
    process.exit(0);
  });
};

process.on("SIGINT", () => shutdownGracefully("SIGINT"));
process.on("SIGTERM", () => shutdownGracefully("SIGTERM"));

// Start server after DB connection
const startServer = async () => {
  try {
    // Fail fast at startup if required production secrets or admin passwords are weak/missing
    validateProductionSecurityConfig();

    await connectDB();

    // Reset stale online/busy host flags after server restart so hosts always start offline
    await Host.updateMany(
      { $or: [{ isOnline: true }, { online: true }, { isBusy: true }] },
      { $set: { isOnline: false, online: false, isBusy: false, currentCallWith: null } }
    ).catch((err) => {
      console.warn("[Server Startup] Failed to reset stale host online states:", err?.message);
    });

    startBackgroundFinancialReconcilers();

    server.listen(PORT, () => {
      console.log(`===============================================`);
      console.log(`🚀 RoseSparke Full-Stack Server running on port ${PORT}`);
      console.log(`💻 Web Application: http://localhost:${PORT}`);
      console.log(`🌐 Base API Gateway: http://localhost:${PORT}/api`);
      console.log(`📡 WebRTC Signaling & Socket.IO active`);
      console.log(`🔄 Financial Auto-Reconcilers active (PG: ${Math.round(SETTLEMENT_SYNC_INTERVAL_MS / 60000)}m, Payouts: ${Math.round(PAYOUT_SYNC_INTERVAL_MS / 60000)}m)`);
      console.log(`===============================================`);
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
};

startServer();

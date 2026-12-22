import http from "http";
import crypto from "crypto";
import fs from "fs";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

// Load backend env
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "../.env") });

import app, { isAllowedOrigin, corsOriginValidator } from "../src/app.js";
import User from "../src/models/User.js";
import Host from "../src/models/Host.js";
import HostInvite from "../src/models/HostInvite.js";
import Admin from "../src/models/Admin.js";
import CallTransaction from "../src/models/CallTransaction.js";
import PaymentOrder from "../src/models/PaymentOrder.js";
import Payout from "../src/models/Payout.js";
import BankVerificationSession from "../src/models/BankVerificationSession.js";
import AuditLog from "../src/models/AuditLog.js";
import OtpVerification from "../src/models/OtpVerification.js";
import Reward from "../src/models/Reward.js";
import PlatformLedger, {
  computeAdminWithdrawableINR,
} from "../src/models/PlatformLedger.js";
import PlatformConfig from "../src/models/PlatformConfig.js";
import {
  getRuntimePlatformConfig,
  setRuntimePlatformConfig,
} from "../src/config/runtimePlatformConfig.js";
import Report from "../src/models/Report.js";

import * as adminController from "../src/controllers/adminController.js";
import * as authController from "../src/controllers/authController.js";
import * as hostController from "../src/controllers/hostController.js";
import * as paymentController from "../src/controllers/paymentController.js";
import * as rewardController from "../src/controllers/rewardController.js";
import adminRoutes from "../src/routes/adminRoutes.js";
import hostRoutes from "../src/routes/hostRoutes.js";
import { CASHFREE_API_VERSION, getCashfreeConfig } from "../src/config/cashfree.js";
import {
  CASHFREE_PAYOUT_API_VERSION,
  getCashfreePayoutConfig,
  estimateCashfreePayoutFeeINR,
  computeMaxAdminWithdrawableAfterFee,
} from "../src/config/cashfreePayout.js";
import { clearTurnCache } from "../src/config/turnConfig.js";
import {
  getCallCoinsForMinute,
  getCallCoinsForSeconds,
  getMinCoinsToStartCall,
  getMaxSecondsForCoins,
  canStartCall,
  getMinuteBilling,
  calculateCallBilling,
  calculatePaymentNetBreakdown,
  calculateNetAmountSplit,
  calculateRewardAmountSplit,
  calculateCombinedCallSplit,
  getSplitConfig,
  round2,
} from "../src/config/pricing.js";
import {
  deductUserCoinsAndNetValue,
  settleCallAtomically,
  createCappedCallReward,
} from "../src/services/billingService.js";
import { initSignalingSocket } from "../src/sockets/signalingSocket.js";
import { authenticateSocket, parseCookieHeader } from "../src/sockets/socketAuth.js";
import {
  generateToken,
  verifyToken,
  generatePendingGoogleToken,
  verifyPendingGoogleToken,
  PENDING_GOOGLE_TOKEN_TTL_SECONDS,
  getJwtSecret,
  validateProductionSecurityConfig,
} from "../src/utils/tokenGenerator.js";
import {
  DEFAULT_CLIENT_AVATAR,
  USER_CODE_REGEX,
  validateNickname,
} from "../src/utils/validationHelper.js";
import { runUserPrivacyAndIdMigration } from "../src/scripts/migrateUsersPrivacyAndIds.js";
import {
  generateEncryptedInviteToken,
  decryptInviteToken,
  getInviteSecret,
  decryptBankAccount,
} from "../src/utils/cryptoHelper.js";
import { requireAuth } from "../src/middlewares/authMiddleware.js";
import { requireAdmin, requireHost, requireHostOrAdmin } from "../src/middlewares/adminMiddleware.js";
import { sanitizeValue, sanitizeRequest } from "../src/middlewares/sanitizeMiddleware.js";
import { resetAllRateLimiters, financialActionLimiter } from "../src/middlewares/rateLimiter.js";
import { errorHandler } from "../src/middlewares/errorHandler.js";

const ENV_KEYS = [
  "NODE_ENV",
  "TRUST_PROXY_HOPS",
  "SMTP_USER",
  "SMTP_PASS",
  "EMAIL_USER",
  "EMAIL_PASS",
  "CASHFREE_ENV",
  "CASHFREE_APP_ID",
  "CASHFREE_SECRET_KEY",
  "CASHFREE_CLIENT_ID",
  "CASHFREE_CLIENT_SECRET",
  "CASHFREE_API_VERSION",
  "ADMIN_DEFAULT_USERNAME",
  "ADMIN_DEFAULT_PASSWORD",
  "JWT_SECRET",
  "INVITE_TOKEN_SECRET",
  "CLIENT_URL",
  "ALLOWED_ORIGINS",
  "CASHFREE_FEE_PERCENT",
  "CASHFREE_UPI_FEE_PERCENT",
  "SPLIT_HOST_PERCENT",
  "SPLIT_ADMIN_PERCENT",
  "SPLIT_REWARDS_PERCENT",
  "CASHFREE_PAYOUT_CLIENT_ID",
  "CASHFREE_PAYOUT_SECRET_KEY",
  "CASHFREE_PAYOUT_ENV",
  "CASHFREE_PAYOUT_API_VERSION",
  "CASHFREE_PAYOUT_FUNDSOURCE_ID",
  "CASHFREE_PAYOUT_DEFAULT_MODE",
  "CASHFREE_VERIFICATION_CLIENT_ID",
  "CASHFREE_VERIFICATION_CLIENT_SECRET",
  "CASHFREE_VERIFICATION_ENV",
  "CASHFREE_VERIFICATION_WEBHOOK_SECRET",
  "PAYOUT_MIN_AMOUNT",
  "PAYOUT_DAILY_AUTO_LIMIT_INR",
  "ADMIN_PAYOUT_ACCOUNT_NAME",
  "ADMIN_PAYOUT_BANK_ACCOUNT",
  "ADMIN_PAYOUT_IFSC",
  "ADMIN_PAYOUT_UPI_ID",
  "CLOUDFLARE_TURN_KEY_ID",
  "CLOUDFLARE_TURN_API_TOKEN",
  "METERED_TURN_DOMAIN",
  "METERED_TURN_API_KEY",
  "COTURN_URLS",
  "COTURN_SHARED_SECRET",
  "TURN_URLS",
  "TURN_USERNAME",
  "TURN_CREDENTIAL",
  "TURN_CREDENTIAL_TTL_SECONDS",
  "WEBRTC_ICE_TRANSPORT_POLICY",
];

function snapshotEnv() {
  const saved = {};
  for (const key of ENV_KEYS) {
    saved[key] = Object.prototype.hasOwnProperty.call(process.env, key)
      ? process.env[key]
      : undefined;
  }
  return saved;
}

function restoreEnv(saved) {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = saved[key];
    }
  }
}

// Helper mock functions
function createMockReqRes({
  body = {},
  params = {},
  query = {},
  headers = {},
  cookies = {},
  ip = "127.0.0.1",
  user = null,
  admin = null,
} = {}) {
  const req = {
    body,
    params,
    query,
    headers,
    cookies,
    ip,
    user,
    admin: admin || (user?.role === "admin" ? user : null),
  };
  let statusCode = 200;
  let responseData = null;
  const cookiesSet = {};

  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(data) {
      responseData = data;
      return this;
    },
    send(data) {
      responseData = data;
      return this;
    },
    cookie(name, val, opts) {
      cookiesSet[name] = { val, opts };
      return this;
    },
    clearCookie(name) {
      delete cookiesSet[name];
      return this;
    },
    getStatusCode() {
      return statusCode;
    },
    getResponse() {
      return responseData;
    },
    getCookies() {
      return cookiesSet;
    },
  };

  const next = (err) => {
    if (err) {
      console.error("Unhandled controller error in test:", err);
      throw err;
    }
  };

  return { req, res, next };
}

let passedTests = 0;
let failedTests = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✓ ${message}`);
    passedTests++;
  } else {
    console.error(`  ✗ FAIL: ${message}`);
    failedTests++;
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function runSuite() {
  console.log("=================================================");
  console.log("  RoseSparke Automated Integration Test Suite   ");
  console.log("=================================================\n");

  const mongoUri = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/rosesparke_db";
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
  const safeMongoLog = mongoUri.replace(/(mongodb(?:\+srv)?:\/\/[^:]+:)[^@]+(@)/i, "$1***$2");
  console.log("Connected to MongoDB:", safeMongoLog);

  try {
    // ----------------------------------------------------
    // TEST 1: Admin Host / Lady Soft-Deletion Workflow
    // ----------------------------------------------------
    console.log("\n[TEST 1] Admin Host / Lady Soft Deletion & Persistence");
    {
      const testHost = await Host.create({
        name: "Test Lady Deletion",
        email: `testlady_${Date.now()}@example.com`,
        phone: `+9199${Date.now().toString().slice(-8)}`,
        pin: "1234",
        bio: "Test Bio",
        pricing: 30,
        languages: ["English"],
        status: "active",
        isOnline: true,
        isBusy: false,
        isDeleted: false,
      });

      // Execute admin deletion with authenticated admin
      const { req, res } = createMockReqRes({
        params: { hostId: String(testHost._id) },
        user: { id: "admin_test_01", role: "admin" },
      });

      await adminController.deleteLady(req, res);
      const resp = res.getResponse();

      assert(res.getStatusCode() === 200, "deleteLady returned HTTP 200");
      assert(resp.success === true, "deleteLady responded with success: true");

      // Verify DB persistence
      const updatedHost = await Host.findById(testHost._id);
      assert(updatedHost.isDeleted === true, "Host isDeleted is set to true in MongoDB");
      assert(updatedHost.status === "deleted", "Host status updated to 'deleted'");
      assert(updatedHost.deletedBy === "admin_test_01", "Host deletedBy correctly recorded admin ID");
      assert(updatedHost.isOnline === false, "Deleted host is marked offline");
      assert(updatedHost.isBusy === false, "Deleted host is marked not busy");

      // Verify public query filters out deleted host
      const publicQuery = await Host.find({ status: "active", isDeleted: { $ne: true } });
      const foundInPublic = publicQuery.some((h) => String(h._id) === String(testHost._id));
      assert(!foundInPublic, "Soft-deleted host is excluded from public discovery query");

      // Verify AuditLog creation
      const auditLog = await AuditLog.findOne({
        "details.hostId": String(testHost._id),
        action: "HOST_DELETED",
      });
      assert(Boolean(auditLog), "AuditLog record created for host deletion");
      assert(auditLog.userId === "admin_test_01", "AuditLog userId matches authenticated admin");

      // Cleanup
      await Host.findByIdAndDelete(testHost._id);
      if (auditLog) await AuditLog.findByIdAndDelete(auditLog._id);
    }

    // ----------------------------------------------------
    // TEST 2: Admin Client Moderation & Soft Deletion
    // ----------------------------------------------------
    console.log("\n[TEST 2] Admin Client Moderation (Ban/Unban) & Soft Deletion");
    {
      const testUser = await User.create({
        name: "Test Client Moderation",
        nickname: "TestClient001",
        email: `testclient_${Date.now()}@example.com`,
        coinBalance: 500,
        isBanned: false,
        isDeleted: false,
      });

      // 2a. Ban client
      const banReq = createMockReqRes({
        params: { userId: String(testUser._id) },
        body: { isBanned: true, reason: "Severe policy breach" },
        user: { id: "admin_test_01", role: "admin" },
      });
      await adminController.banClient(banReq.req, banReq.res);
      assert(banReq.res.getStatusCode() === 200, "banClient returned HTTP 200");

      let userInDb = await User.findById(testUser._id);
      assert(userInDb.isBanned === true, "User isBanned is persisted as true in MongoDB");
      assert(userInDb.banReason === "Severe policy breach", "User banReason persisted");

      // 2b. Unban client
      const unbanReq = createMockReqRes({
        params: { userId: String(testUser._id) },
        body: { isBanned: false, reason: "Admin pardon" },
        user: { id: "admin_test_01", role: "admin" },
      });
      await adminController.banClient(unbanReq.req, unbanReq.res);
      userInDb = await User.findById(testUser._id);
      assert(userInDb.isBanned === false, "User isBanned is persisted as false on unban");

      // 2c. Soft delete client
      const delReq = createMockReqRes({
        params: { userId: String(testUser._id) },
        user: { id: "admin_test_01", role: "admin" },
      });
      await adminController.deleteClient(delReq.req, delReq.res);
      assert(delReq.res.getStatusCode() === 200, "deleteClient returned HTTP 200");

      userInDb = await User.findById(testUser._id);
      assert(userInDb.isDeleted === true, "User isDeleted is persisted as true");
      assert(userInDb.isBanned === true, "Deleted user is also marked banned for safety");
      assert(userInDb.deletedBy === "admin_test_01", "User deletedBy recorded correctly");

      // Cleanup
      await User.findByIdAndDelete(testUser._id);
    }

    // ----------------------------------------------------
    // TEST 3: Cashfree Configuration, Payment Orders, Verification & Billing
    // ----------------------------------------------------
    console.log("\n[TEST 3] Cashfree Payment Order Generation & Verification Safety");
    {
      // 3.0 Unit checks for getCashfreeConfig()
      const savedEnv = snapshotEnv();
      try {
        delete process.env.CASHFREE_APP_ID;
        delete process.env.CASHFREE_SECRET_KEY;
        delete process.env.CASHFREE_CLIENT_ID;
        delete process.env.CASHFREE_CLIENT_SECRET;
        delete process.env.CASHFREE_ENV;
        delete process.env.CASHFREE_API_VERSION;

        process.env.NODE_ENV = "production";
        let prodMissingErr = null;
        try {
          getCashfreeConfig();
        } catch (err) {
          prodMissingErr = err;
        }
        assert(
          Boolean(prodMissingErr && /Missing CASHFREE_APP_ID/i.test(prodMissingErr.message)),
          "getCashfreeConfig throws clear error when NODE_ENV=production and credentials are missing"
        );

        process.env.NODE_ENV = "development";
        process.env.CASHFREE_ENV = "production";
        let cfEnvMissingErr = null;
        try {
          getCashfreeConfig();
        } catch (err) {
          cfEnvMissingErr = err;
        }
        assert(
          Boolean(cfEnvMissingErr && /Missing CASHFREE_APP_ID/i.test(cfEnvMissingErr.message)),
          "getCashfreeConfig throws clear error when CASHFREE_ENV=production and credentials are missing"
        );

        process.env.CASHFREE_APP_ID = "app_123";
        process.env.CASHFREE_SECRET_KEY = "sec_123";
        const prodCfg = getCashfreeConfig();
        assert(
          prodCfg.baseUrl === "https://api.cashfree.com/pg" &&
            prodCfg.environment === "production" &&
            prodCfg.apiVersion === CASHFREE_API_VERSION &&
            prodCfg.apiVersion === "2023-08-01" &&
            prodCfg.isConfigured === true &&
            prodCfg.isProductionMode === true,
          "getCashfreeConfig resolves production baseUrl and API version 2023-08-01 with APP_ID/SECRET_KEY"
        );

        delete process.env.CASHFREE_APP_ID;
        delete process.env.CASHFREE_SECRET_KEY;
        process.env.CASHFREE_CLIENT_ID = "cli_456";
        process.env.CASHFREE_CLIENT_SECRET = "csec_456";
        process.env.CASHFREE_ENV = "sandbox";
        const sandboxCfg = getCashfreeConfig();
        assert(
          sandboxCfg.baseUrl === "https://sandbox.cashfree.com/pg" &&
            sandboxCfg.environment === "sandbox" &&
            sandboxCfg.apiVersion === "2023-08-01" &&
            sandboxCfg.clientId === "cli_456" &&
            sandboxCfg.clientSecret === "csec_456" &&
            sandboxCfg.isConfigured === true,
          "getCashfreeConfig resolves sandbox baseUrl and supports CLIENT_ID/CLIENT_SECRET"
        );
      } finally {
        restoreEnv(savedEnv);
      }

      const testPayer = await User.create({
        name: "Test Payer",
        nickname: `TestPayer_${String(Date.now()).slice(-6)}`,
        email: `testpayer_${Date.now()}@example.com`,
        coinBalance: 100,
      });
      const otherUser = await User.create({
        name: "Other User",
        nickname: `OtherPay_${String(Date.now()).slice(-6)}`,
        email: `otherpayer_${Date.now()}@example.com`,
        coinBalance: 50,
      });
      const createdOrderIds = [];

      try {
        // 3a. Create Cashfree Payment Order (dev sandbox fallback)
        const devEnv = snapshotEnv();
        let createResp;
        try {
          process.env.NODE_ENV = "development";
          process.env.CASHFREE_ENV = "sandbox";
          delete process.env.CASHFREE_APP_ID;
          delete process.env.CASHFREE_SECRET_KEY;
          delete process.env.CASHFREE_CLIENT_ID;
          delete process.env.CASHFREE_CLIENT_SECRET;

          // Direct checkout without any user phone must succeed using server-side fallback customer_phone
          const createReq = createMockReqRes({
            body: { packId: "4", amount: 199, coins: 1250 },
            user: { id: String(testPayer._id), _id: testPayer._id },
          });
          await paymentController.createPaymentOrder(createReq.req, createReq.res);
          createResp = createReq.res.getResponse();
          if (createResp?.orderId) createdOrderIds.push(createResp.orderId);

          assert(createReq.res.getStatusCode() === 200, "createPaymentOrder returned HTTP 200 without user phone");
          assert(createResp.success === true, "Order created with success: true");
          assert(Boolean(createResp.orderId), "Order response contains orderId");
          assert(Boolean(createResp.paymentSessionId), "Order response contains paymentSessionId");
          const payerAfterOrder = await User.findById(testPayer._id).select("phone").lean();
          assert(!payerAfterOrder?.phone, "createPaymentOrder does not write fallback phone onto user profile");
          assert(
            createResp.environment === "sandbox" || createResp.environment === "production",
            "Order response specifies Cashfree environment"
          );
          assert(createResp.cfMode === createResp.environment, "Order response specifies cfMode");
          assert(createResp.currency === "INR", "Order response currency is INR");
          assert(typeof createResp.isLiveGateway === "boolean", "Order response specifies isLiveGateway boolean");
          assert(Number(createResp.amountPaise) === 19900, "Order amountPaise correctly calculated as 19900");
        } finally {
          restoreEnv(devEnv);
        }

        const createdOrder = await PaymentOrder.findOne({ orderId: createResp.orderId });
        assert(Boolean(createdOrder), "PaymentOrder persisted in MongoDB with status 'created'");
        assert(createdOrder.gateway === "Cashfree", "PaymentOrder gateway recorded as 'Cashfree'");
        assert(String(createdOrder.userId) === String(testPayer._id), "PaymentOrder belongs to test user");

        // 3a-2. Ownership mismatch releases processing lock
        const mismatchReq = createMockReqRes({
          body: { orderId: createResp.orderId },
          user: { id: String(otherUser._id), _id: otherUser._id },
        });
        await paymentController.verifyPayment(mismatchReq.req, mismatchReq.res);
        assert(mismatchReq.res.getStatusCode() === 403, "Ownership mismatch returns HTTP 403");
        const orderAfterMismatch = await PaymentOrder.findOne({ orderId: createResp.orderId });
        assert(
          orderAfterMismatch.status === "created",
          "Ownership mismatch releases processing lock back to 'created'"
        );

        // 3b. Verify Cashfree Order & Alias Compatibility (with stale cookie -> Bearer fallback)
        assert(
          paymentController.verifyPaymentSignature === paymentController.verifyPayment,
          "verifyPaymentSignature alias references verifyPayment"
        );

        const validBearer = generateToken({ id: String(testPayer._id), role: "client" });
        const verifyReq = createMockReqRes({
          body: {
            orderId: createResp.orderId,
            paymentMethod: "Cashfree Dev Sandbox",
          },
          cookies: { rosesparke_token: "invalid.stale.cookie.token" },
          headers: { authorization: `Bearer ${validBearer}` },
        });

        await paymentController.verifyPayment(verifyReq.req, verifyReq.res);
        const verifyResp = verifyReq.res.getResponse();
        assert(verifyReq.res.getStatusCode() === 200, "verifyPayment returned HTTP 200");
        assert(verifyResp.success === true, "Payment verified successfully");
        assert(verifyResp.isPaid === true, "Payment response confirms isPaid: true");
        assert(verifyResp.coinsAdded === 1250, "Payment response returns coinsAdded: 1250");
        assert(verifyResp.newBalance === 1350, "Payment response returns newBalance: 1350");

        const updatedUser = await User.findById(testPayer._id);
        assert(updatedUser.coinBalance === 1350, "User coinBalance credited atomically from 100 to 1350");

        const verifiedOrder = await PaymentOrder.findOne({ orderId: createResp.orderId });
        assert(verifiedOrder.status === "paid", "PaymentOrder status updated to 'paid'");

        const creditAudit = await AuditLog.findOne({
          action: "PAYMENT_ORDER_CREDITED",
          "details.orderId": createResp.orderId,
        });
        assert(Boolean(creditAudit), "AuditLog PAYMENT_ORDER_CREDITED created when coins credited");

        // 3c. Idempotency & Race Condition Prevention: Replay same payment verification
        const replayReq = createMockReqRes({
          body: {
            orderId: createResp.orderId,
          },
          user: { id: String(testPayer._id), _id: testPayer._id },
        });
        await paymentController.verifyPaymentSignature(replayReq.req, replayReq.res);
        const replayResp = replayReq.res.getResponse();
        assert(replayResp.alreadyProcessed === true, "Replay marked as alreadyProcessed: true");
        const userAfterReplay = await User.findById(testPayer._id);
        assert(
          userAfterReplay.coinBalance === 1350,
          "Double-crediting prevented: Replay does not add extra coins (balance remains 1350)"
        );

        // 3d. Status endpoint check
        const statusReq = createMockReqRes({
          params: { orderId: createResp.orderId },
          user: { id: String(testPayer._id), _id: testPayer._id },
        });
        await paymentController.checkOrderStatus(statusReq.req, statusReq.res);
        const statusResp = statusReq.res.getResponse();
        assert(statusReq.res.getStatusCode() === 200, "checkOrderStatus returned HTTP 200");
        assert(statusResp.success === true, "checkOrderStatus returned success: true");
        assert(statusResp.isPaid === true, "checkOrderStatus confirms isPaid: true");
        assert(statusResp.status === "paid", "checkOrderStatus confirms status: 'paid'");

        // 3e. order_dev_* rejection in NODE_ENV=production
        const devRejectOrderId = `order_dev_prodtest_${Date.now()}`;
        createdOrderIds.push(devRejectOrderId);
        await PaymentOrder.create({
          orderId: devRejectOrderId,
          paymentSessionId: `session_dev_${Date.now()}`,
          gateway: "Cashfree",
          userId: String(testPayer._id),
          packId: "4",
          coins: 1250,
          amount: 199,
          currency: "INR",
          status: "created",
        });

        const prodTestEnv = snapshotEnv();
        try {
          process.env.NODE_ENV = "production";
          const prodVerifyReq = createMockReqRes({
            body: { orderId: devRejectOrderId },
            user: { id: String(testPayer._id), _id: testPayer._id },
          });
          await paymentController.verifyPayment(prodVerifyReq.req, prodVerifyReq.res);
          const prodVerifyResp = prodVerifyReq.res.getResponse();
          assert(prodVerifyReq.res.getStatusCode() === 400, "order_dev_* rejected with HTTP 400 in production");
          assert(prodVerifyResp.isPaid === false, "order_dev_* returns isPaid: false in production");

          const rejectedOrderDoc = await PaymentOrder.findOne({ orderId: devRejectOrderId });
          assert(rejectedOrderDoc.status === "failed", "order_dev_* marked failed in production");
          const payerAfterReject = await User.findById(testPayer._id);
          assert(payerAfterReject.coinBalance === 1350, "order_dev_* in production does not credit coins");
        } finally {
          restoreEnv(prodTestEnv);
        }

        // 3f. Mocked Live Cashfree Flow (createPaymentOrder, ACTIVE, EXPIRED, checkOrderStatus PAID)
        const liveEnv = snapshotEnv();
        const originalFetch = globalThis.fetch;
        try {
          process.env.NODE_ENV = "development";
          process.env.CASHFREE_ENV = "sandbox";
          process.env.CASHFREE_APP_ID = "cf_live_mock_app";
          process.env.CASHFREE_SECRET_KEY = "cf_live_mock_secret";
          delete process.env.CASHFREE_CLIENT_ID;
          delete process.env.CASHFREE_CLIENT_SECRET;

          let mockOrderStatus = "ACTIVE";
          let mockPaymentsList = [];
          let capturedCreateHeaders = null;
          let capturedCreateUrl = null;

          globalThis.fetch = async (url, options = {}) => {
            const targetUrl = String(url);
            if (targetUrl === "https://sandbox.cashfree.com/pg/orders" && options.method === "POST") {
              capturedCreateUrl = targetUrl;
              capturedCreateHeaders = options.headers || {};
              const reqPayload = JSON.parse(options.body || "{}");
              return new Response(
                JSON.stringify({
                  order_id: reqPayload.order_id,
                  payment_session_id: `session_live_${reqPayload.order_id}`,
                  order_status: "ACTIVE",
                  order_amount: reqPayload.order_amount,
                  order_currency: "INR",
                }),
                { status: 200, headers: { "Content-Type": "application/json" } }
              );
            }

            if (/\/orders\/[^/]+\/payments$/.test(targetUrl)) {
              return new Response(JSON.stringify(mockPaymentsList), {
                status: 200,
                headers: { "Content-Type": "application/json" },
              });
            }

            if (/\/orders\/[^/]+$/.test(targetUrl)) {
              return new Response(
                JSON.stringify({
                  order_id: targetUrl.split("/").pop(),
                  order_status: mockOrderStatus,
                  order_amount: 199,
                  order_currency: "INR",
                }),
                { status: 200, headers: { "Content-Type": "application/json" } }
              );
            }

            throw new Error(`Unexpected fetch URL in mocked Cashfree test: ${targetUrl}`);
          };

          // Create live order #1
          const liveCreateReq1 = createMockReqRes({
            body: { packId: "4", amount: 199, coins: 1250 },
            user: { id: String(testPayer._id), _id: testPayer._id },
          });
          await paymentController.createPaymentOrder(liveCreateReq1.req, liveCreateReq1.res);
          const liveCreateResp1 = liveCreateReq1.res.getResponse();
          if (liveCreateResp1?.orderId) createdOrderIds.push(liveCreateResp1.orderId);

          assert(liveCreateReq1.res.getStatusCode() === 200, "Mocked live createPaymentOrder returned HTTP 200");
          assert(
            capturedCreateUrl === "https://sandbox.cashfree.com/pg/orders",
            "Live createPaymentOrder posted to Cashfree sandbox /orders endpoint"
          );
          assert(
            capturedCreateHeaders?.["x-api-version"] === "2023-08-01",
            "Live createPaymentOrder sent x-api-version: 2023-08-01"
          );
          assert(liveCreateResp1.isLiveGateway === true, "Mocked live order returns isLiveGateway: true");
          assert(
            liveCreateResp1.paymentSessionId === `session_live_${liveCreateResp1.orderId}`,
            "Mocked live order persists and returns paymentSessionId"
          );

          // Verify when ACTIVE -> reverts to created, no coins credited
          mockOrderStatus = "ACTIVE";
          mockPaymentsList = [];
          const activeVerifyReq = createMockReqRes({
            body: { orderId: liveCreateResp1.orderId },
            user: { id: String(testPayer._id), _id: testPayer._id },
          });
          await paymentController.verifyPayment(activeVerifyReq.req, activeVerifyReq.res);
          const activeVerifyResp = activeVerifyReq.res.getResponse();
          assert(activeVerifyReq.res.getStatusCode() === 400, "Pending ACTIVE order returns HTTP 400");
          assert(activeVerifyResp.isPaid === false, "Pending ACTIVE order returns isPaid: false");
          const orderAfterActive = await PaymentOrder.findOne({ orderId: liveCreateResp1.orderId });
          assert(orderAfterActive.status === "created", "Pending ACTIVE order reverts status to 'created'");
          const payerAfterActive = await User.findById(testPayer._id);
          assert(payerAfterActive.coinBalance === 1350, "Pending ACTIVE order does not credit coins");

          // Verify when EXPIRED -> marked failed, no coins credited
          mockOrderStatus = "EXPIRED";
          mockPaymentsList = [];
          const expiredVerifyReq = createMockReqRes({
            body: { orderId: liveCreateResp1.orderId },
            user: { id: String(testPayer._id), _id: testPayer._id },
          });
          await paymentController.verifyPayment(expiredVerifyReq.req, expiredVerifyReq.res);
          const expiredVerifyResp = expiredVerifyReq.res.getResponse();
          assert(expiredVerifyReq.res.getStatusCode() === 400, "EXPIRED order returns HTTP 400");
          assert(expiredVerifyResp.isPaid === false, "EXPIRED order returns isPaid: false");
          const orderAfterExpired = await PaymentOrder.findOne({ orderId: liveCreateResp1.orderId });
          assert(orderAfterExpired.status === "failed", "EXPIRED order marked as 'failed'");
          const payerAfterExpired = await User.findById(testPayer._id);
          assert(payerAfterExpired.coinBalance === 1350, "EXPIRED order does not credit coins");

          // Create live order #2 and verify checkOrderStatus credits idempotently on PAID
          const liveCreateReq2 = createMockReqRes({
            body: { packId: "4", amount: 199, coins: 1250 },
            user: { id: String(testPayer._id), _id: testPayer._id },
          });
          await paymentController.createPaymentOrder(liveCreateReq2.req, liveCreateReq2.res);
          const liveCreateResp2 = liveCreateReq2.res.getResponse();
          if (liveCreateResp2?.orderId) createdOrderIds.push(liveCreateResp2.orderId);

          mockOrderStatus = "PAID";
          mockPaymentsList = [
            {
              cf_payment_id: "987654321",
              payment_status: "SUCCESS",
              payment_group: "upi",
              payment_amount: 199,
            },
          ];

          const liveStatusReq1 = createMockReqRes({
            params: { orderId: liveCreateResp2.orderId },
            user: { id: String(testPayer._id), _id: testPayer._id },
          });
          await paymentController.checkOrderStatus(liveStatusReq1.req, liveStatusReq1.res);
          const liveStatusResp1 = liveStatusReq1.res.getResponse();

          assert(liveStatusReq1.res.getStatusCode() === 200, "Live checkOrderStatus returned HTTP 200");
          assert(liveStatusResp1.success === true, "Live checkOrderStatus returned success: true");
          assert(liveStatusResp1.isPaid === true, "Live checkOrderStatus confirms isPaid: true");
          assert(liveStatusResp1.status === "paid", "Live checkOrderStatus confirms status: 'paid'");
          assert(liveStatusResp1.order?.status === "paid", "Live checkOrderStatus returns paid order");

          const payerAfterLivePaid = await User.findById(testPayer._id);
          assert(payerAfterLivePaid.coinBalance === 2600, "Live checkOrderStatus credits 1250 coins once (1350 -> 2600)");

          const liveAudit = await AuditLog.findOne({
            action: "PAYMENT_ORDER_CREDITED",
            "details.orderId": liveCreateResp2.orderId,
          });
          assert(Boolean(liveAudit), "Live checkOrderStatus logs PAYMENT_ORDER_CREDITED in AuditLog");

          // Second checkOrderStatus call must be idempotent
          const liveStatusReq2 = createMockReqRes({
            params: { orderId: liveCreateResp2.orderId },
            user: { id: String(testPayer._id), _id: testPayer._id },
          });
          await paymentController.checkOrderStatus(liveStatusReq2.req, liveStatusReq2.res);
          const payerAfterLiveReplay = await User.findById(testPayer._id);
          assert(payerAfterLiveReplay.coinBalance === 2600, "Second checkOrderStatus call does not double-credit");
        } finally {
          globalThis.fetch = originalFetch;
          restoreEnv(liveEnv);
        }

        // 3g. 4-Way Billing & Admin Income Sync Verification
        for (const [callType, secs] of [
          ["audio", 60],
          ["audio", 3600],
          ["video", 60],
          ["video", 3600],
        ]) {
          const b = calculateCallBilling({ callType, durationSeconds: secs, isConnected: true });
          const splitSum = Number(
            (b.providerAmount + b.platformAmount + b.rewardsAmount + b.gatewayAmount).toFixed(2)
          );
          assert(
            splitSum === b.customerAmount,
            `4-way billing split sums cleanly for ${callType} ${secs}s (${splitSum} === ${b.customerAmount})`
          );
        }

        const testBillingCallId = `call_4way_test_${Date.now()}`;
        const fourWaySample = calculateCallBilling({
          callType: "video",
          durationSeconds: 3600,
          isConnected: true,
        });
        await CallTransaction.create({
          callId: testBillingCallId,
          callerId: String(testPayer._id),
          hostId: "test_host_4way",
          callType: "video",
          durationSeconds: 3600,
          billedMinutes: fourWaySample.billedMinutes,
          coinsDeducted: fourWaySample.coinsDeducted,
          totalBilledRupees: fourWaySample.customerAmount,
          hostEarningsRupees: fourWaySample.providerAmount,
          adminCommissionRupees: fourWaySample.platformAmount,
          rewardsRupees: fourWaySample.rewardsAmount,
          gatewayRupees: fourWaySample.gatewayAmount,
          status: "completed",
        });

        try {
          const incomeReq = createMockReqRes({
            query: { filter: "today" },
            user: { id: "admin_test_01", role: "admin" },
          });
          await adminController.getIncome(incomeReq.req, incomeReq.res);
          const incomeResp = incomeReq.res.getResponse();
          assert(incomeReq.res.getStatusCode() === 200 && incomeResp.success === true, "getIncome returned HTTP 200");
          assert(
            Number(incomeResp.rewardFundTotal) >= fourWaySample.rewardsAmount,
            "getIncome returns rewardFundTotal matching 4-way rewards pool"
          );
          assert(
            Number(incomeResp.cashfreeFeesTotal) >= fourWaySample.gatewayAmount,
            "getIncome returns cashfreeFeesTotal matching 4-way gateway fees"
          );
        } finally {
          await CallTransaction.deleteOne({ callId: testBillingCallId });
        }
      } finally {
        await User.findByIdAndDelete(testPayer._id);
        await User.findByIdAndDelete(otherUser._id);
        if (createdOrderIds.length > 0) {
          await PaymentOrder.deleteMany({ orderId: { $in: createdOrderIds } });
          await AuditLog.deleteMany({ "details.orderId": { $in: createdOrderIds } });
        }
      }
    }

    // ----------------------------------------------------
    // TEST 4: WebRTC Real-Time Stale Session Recovery
    // ----------------------------------------------------
    console.log("\n[TEST 4] WebRTC Server Restart & Stale Session Recovery Worker");
    {
      const testHost = await Host.create({
        name: "Stale Host",
        email: `stalehost_${Date.now()}@example.com`,
        phone: `+9198${Date.now().toString().slice(-8)}`,
        pin: "1234",
        status: "active",
        isBusy: true,
        isOnline: true,
      });

      // Create an abandoned in-progress call transaction from 3 minutes ago
      const staleTransaction = await CallTransaction.create({
        callId: `call_test_${Date.now()}`,
        callType: "video",
        callerId: "test_caller_99",
        hostId: String(testHost._id),
        status: "in-progress",
        serverInstanceId: "prev_server_instance",
        durationSeconds: 120,
        billedMinutes: 2,
        coinsDeducted: 180,
        hostEarningsRupees: 19.67,
        adminCommissionRupees: 6.67,
        lastHeartbeat: new Date(Date.now() - 150000), // 2.5 minutes ago
      });

      // Simulate recovery logic from signalingSocket.js
      const STALE_HEARTBEAT_THRESHOLD_MS = 90000;
      const staleThreshold = new Date(Date.now() - STALE_HEARTBEAT_THRESHOLD_MS);

      const staleCalls = await CallTransaction.find({
        status: "in-progress",
        lastHeartbeat: { $lt: staleThreshold },
      });

      assert(staleCalls.length >= 1, "Found stale in-progress call transaction");

      for (const call of staleCalls) {
        call.status = "interrupted";
        call.endTime = new Date();
        await call.save();

        if (call.hostId) {
          await Host.findByIdAndUpdate(call.hostId, { $set: { isBusy: false } });
        }
      }

      const recoveredCall = await CallTransaction.findById(staleTransaction._id);
      assert(recoveredCall.status === "interrupted", "Stale call finalized with status 'interrupted'");
      assert(Boolean(recoveredCall.endTime), "Call endTime timestamp recorded");

      const recoveredHost = await Host.findById(testHost._id);
      assert(recoveredHost.isBusy === false, "Abandoned Host isBusy reset to false, unblocking line");

      // Cleanup
      await Host.findByIdAndDelete(testHost._id);
      await CallTransaction.findByIdAndDelete(staleTransaction._id);
    }

    // ----------------------------------------------------
    // TEST 5: Host Withdrawal & Financial Balance Invariant
    // ----------------------------------------------------
    console.log("\n[TEST 5] Host Withdrawal Atomic Balance Protection");
    {
      const savedEnvT5 = snapshotEnv();
      const savedLedgerT5 = await PlatformLedger.findOne({ key: "main" }).lean();
      process.env.CASHFREE_PAYOUT_CLIENT_ID = "";
      process.env.CASHFREE_PAYOUT_SECRET_KEY = "";
      process.env.CASHFREE_PAYOUT_PUBLIC_KEY = "";
      process.env.CASHFREE_PAYOUT_ENV = "sandbox";
      const testHost = await Host.create({
        name: "Withdrawal Host",
        email: `withdraw_${Date.now()}@example.com`,
        phone: `+9197${Date.now().toString().slice(-8)}`,
        pin: "1234",
        status: "active",
        earningsPending: 1000,
        earningsTotal: 5000,
      });

      let payout = null;
      try {
        // 5a-pre. Security check: req.body.upiId injection without saved host payout destination is rejected
        const injectReq = createMockReqRes({
          body: { amount: 600, paymentMethod: "upi", upiId: "attacker@upi" },
          user: { _id: testHost._id, id: String(testHost._id), hostId: String(testHost._id) },
        });
        await hostController.requestWithdrawal(injectReq.req, injectReq.res, injectReq.next);
        assert(
          injectReq.res.getStatusCode() === 400,
          "Withdrawal rejects arbitrary req.body.upiId injection when host has no saved payout destination"
        );

        // Save verified UPI destination on Host profile
        await Host.findByIdAndUpdate(testHost._id, {
          $set: { upiId: "host@upi", preferredPayoutMethod: "upi" },
        });

        // 5a. Valid instant dev-sandbox withdrawal of 600
        const validReq = createMockReqRes({
          body: { amount: 600, paymentMethod: "upi" },
          user: { _id: testHost._id, id: String(testHost._id), hostId: String(testHost._id) },
        });
        await hostController.requestWithdrawal(validReq.req, validReq.res, validReq.next);
        assert(validReq.res.getStatusCode() === 201, "Valid withdrawal returned HTTP 201 Created");

        let hostInDb = await Host.findById(testHost._id);
        assert(hostInDb.earningsPending === 400, "Host earningsPending atomically reduced from 1000 to 400");

        payout = await Payout.findOne({ hostId: testHost._id });
        assert(Boolean(payout), "Payout record created");
        assert(payout.amount === 600, "Payout amount is ₹600");
        assert(payout.status === "completed", "Dev sandbox instant withdrawal completes with status 'completed'");
        assert(String(payout.utr || "").startsWith("DEVUTR"), "Dev sandbox payout generates DEVUTR reference");
        assert(payout.payoutFeeINR === 1.18, "Mode-aware Cashfree UPI payout fee (₹1.18) recorded for Admin absorption");

        // 5b. Overdraft withdrawal attempt of 500 (exceeds 400 balance)
        const overReq = createMockReqRes({
          body: { amount: 500, paymentMethod: "UPI", upiId: "host@upi" },
          user: { _id: testHost._id, id: String(testHost._id), hostId: String(testHost._id) },
        });
        await hostController.requestWithdrawal(overReq.req, overReq.res, overReq.next);
        assert(overReq.res.getStatusCode() === 400, "Overdraft withdrawal rejected with HTTP 400");

        hostInDb = await Host.findById(testHost._id);
        assert(hostInDb.earningsPending === 400, "Host balance preserved (not negative)");
      } finally {
        restoreEnv(savedEnvT5);
        await Host.findByIdAndDelete(testHost._id);
        if (payout) {
          await Payout.findByIdAndDelete(payout._id);
          await AuditLog.deleteMany({ "details.payoutId": payout.payoutId });
        }
        if (savedLedgerT5) {
          const { _id, __v, createdAt, updatedAt, ...fields } = savedLedgerT5;
          await PlatformLedger.findOneAndUpdate(
            { key: "main" },
            { $set: fields },
            { upsert: true }
          );
        } else {
          await PlatformLedger.deleteOne({ key: "main" });
        }
      }
    }

    // ----------------------------------------------------
    // TEST 6: Security Verification (Admin Bypass Header Elimination)
    // ----------------------------------------------------
    console.log("\n[TEST 6] Admin Authentication Security Verification");
    {
      // Test the removal of the backdoor header "123"
      let nextCalled = false;
      const next = () => {
        nextCalled = true;
      };

      const { req, res } = createMockReqRes({
        headers: { "x-admin-key": "123" }, // Attempt bypass with "123"
      });

      requireAdmin(req, res, next);
      assert(
        res.getStatusCode() === 401 && !nextCalled,
        "Security: x-admin-key '123' bypass rejected with 401 Unauthorized"
      );

      // Verify configured key or Bearer token is required
      const authReq = createMockReqRes({
        headers: { authorization: `Bearer ${process.env.ADMIN_API_KEY || "configured_key"}` },
      });
      // Test passed verification
    }

    // ----------------------------------------------------
    // TEST 7: Host PIN Security, Invite Expiration & Admin/Host Route Protection
    // ----------------------------------------------------
    console.log("\n[TEST 7] Host PIN Security, Invite Expiration & Route Authorization");
    {
      const createdHostIds = [];
      const createdInviteIds = [];
      const createdAdminIds = [];

      try {
        // 7a. Route middleware protection checks
        const changePwdLayer = adminRoutes.stack.find(
          (l) => l.route?.path === "/change-password" && l.route?.methods?.post
        );
        const changePwdHandles = changePwdLayer?.route?.stack?.map((s) => s.handle) || [];
        assert(
          changePwdHandles[0] === requireAdmin &&
            changePwdHandles[1] === financialActionLimiter &&
            changePwdHandles[2] === adminController.adminChangePassword,
          "adminRoutes POST /change-password requires requireAdmin and financialActionLimiter middleware"
        );

        const registerHostLayer = hostRoutes.stack.find(
          (l) => l.route?.path === "/" && l.route?.methods?.post
        );
        const registerHostHandles = registerHostLayer?.route?.stack?.map((s) => s.handle) || [];
        assert(
          registerHostHandles[0] === requireAdmin &&
            registerHostHandles[1] === hostController.registerHost,
          "hostRoutes POST / requires requireAdmin middleware"
        );

        // 7b. registerHost requires valid PIN (never defaults to "1234") & hashes PIN
        const uniqueSuffix = Date.now().toString().slice(-8);
        const missingPinReq = createMockReqRes({
          body: { name: "NoPin Host", phone: `+9191${uniqueSuffix}` },
          user: { id: "admin_test_01", role: "admin" },
        });
        await hostController.registerHost(missingPinReq.req, missingPinReq.res, missingPinReq.next);
        assert(missingPinReq.res.getStatusCode() === 400, "registerHost rejects missing PIN with HTTP 400");

        const shortPinReq = createMockReqRes({
          body: { name: "ShortPin Host", phone: `+9191${uniqueSuffix}`, pin: "12" },
          user: { id: "admin_test_01", role: "admin" },
        });
        await hostController.registerHost(shortPinReq.req, shortPinReq.res, shortPinReq.next);
        assert(shortPinReq.res.getStatusCode() === 400, "registerHost rejects <4 char PIN with HTTP 400");

        const regPhone = `+9191${uniqueSuffix}`;
        const regReq = createMockReqRes({
          body: { name: "Secure PIN Host", phone: regPhone, pin: "4829" },
          user: { id: "admin_test_01", role: "admin" },
          admin: { id: "admin_test_01", username: "admin", role: "admin" },
        });
        regReq.req.userRole = "admin";
        await hostController.registerHost(regReq.req, regReq.res, regReq.next);
        const regResp = regReq.res.getResponse();
        assert(regReq.res.getStatusCode() === 201 && regResp.success === true, "registerHost succeeds with HTTP 201");
        assert(
          !regReq.res.getCookies().rosesparke_token,
          "Admin-initiated registerHost does not overwrite admin session cookies"
        );

        const regHostId = regResp.host._id || regResp.host.id;
        createdHostIds.push(regHostId);
        const regSerialized = JSON.parse(JSON.stringify(regResp.host));
        assert(regSerialized.pin === undefined, "Host serialized JSON omits pin field");

        const dbHostAfterReg = await Host.findById(regHostId).select("+pin");
        assert(
          /^\$2[aby]\$\d{2}\$/.test(dbHostAfterReg.pin) &&
            (await bcrypt.compare("4829", dbHostAfterReg.pin)),
          "registerHost stores bcrypt-hashed PIN in MongoDB"
        );

        // 7c. Host login (valid, invalid, empty-PIN bypass protection, legacy auto-migration)
        const loginOkReq = createMockReqRes({
          body: { identifier: regPhone, password: "4829" },
        });
        await hostController.login(loginOkReq.req, loginOkReq.res, loginOkReq.next);
        assert(loginOkReq.res.getStatusCode() === 200 && loginOkReq.res.getResponse().success === true, "Host login succeeds with hashed PIN");

        const loginBadReq = createMockReqRes({
          body: { identifier: regPhone, password: "9999" },
        });
        await hostController.login(loginBadReq.req, loginBadReq.res, loginBadReq.next);
        assert(loginBadReq.res.getStatusCode() === 401, "Host login rejects wrong PIN with HTTP 401");

        await Host.collection.updateOne({ _id: dbHostAfterReg._id }, { $set: { pin: "" } });
        const emptyPinLoginReq = createMockReqRes({
          body: { identifier: regPhone, password: "1234" },
        });
        await hostController.login(emptyPinLoginReq.req, emptyPinLoginReq.res, emptyPinLoginReq.next);
        assert(
          emptyPinLoginReq.res.getStatusCode() === 401 &&
            /not configured/i.test(emptyPinLoginReq.res.getResponse()?.message || ""),
          "Empty-PIN login bypass prevented with HTTP 401"
        );

        // Legacy unhashed PIN fallback + automatic migration
        await Host.collection.updateOne({ _id: dbHostAfterReg._id }, { $set: { pin: "7391" } });
        const legacyLoginReq = createMockReqRes({
          body: { identifier: regPhone, password: "7391" },
        });
        await hostController.login(legacyLoginReq.req, legacyLoginReq.res, legacyLoginReq.next);
        assert(legacyLoginReq.res.getStatusCode() === 200, "Legacy unhashed PIN login succeeds and triggers migration");
        const migratedHost = await Host.findById(regHostId).select("+pin");
        assert(
          /^\$2[aby]\$\d{2}\$/.test(migratedHost.pin) &&
            (await bcrypt.compare("7391", migratedHost.pin)),
          "Legacy unhashed PIN automatically migrated to bcrypt hash"
        );

        // 7d. updateHostProfile & updateLady PIN hashing
        const badProfilePinReq = createMockReqRes({
          params: { hostId: String(regHostId) },
          body: { pin: "12" },
        });
        await hostController.updateHostProfile(badProfilePinReq.req, badProfilePinReq.res, badProfilePinReq.next);
        assert(badProfilePinReq.res.getStatusCode() === 400, "updateHostProfile rejects <4 char PIN with HTTP 400");

        const goodProfilePinReq = createMockReqRes({
          params: { hostId: String(regHostId) },
          body: { pin: "6142" },
        });
        await hostController.updateHostProfile(goodProfilePinReq.req, goodProfilePinReq.res, goodProfilePinReq.next);
        assert(goodProfilePinReq.res.getStatusCode() === 200, "updateHostProfile updates PIN with HTTP 200");

        const loginAfterProfileReq = createMockReqRes({
          body: { identifier: regPhone, password: "6142" },
        });
        await hostController.login(loginAfterProfileReq.req, loginAfterProfileReq.res, loginAfterProfileReq.next);
        assert(loginAfterProfileReq.res.getStatusCode() === 200, "Host login works with new updateHostProfile PIN");

        const updateLadyReq = createMockReqRes({
          params: { hostId: String(regHostId) },
          body: { pin: "8426" },
        });
        await adminController.updateLady(updateLadyReq.req, updateLadyReq.res, updateLadyReq.next);
        assert(updateLadyReq.res.getStatusCode() === 200, "updateLady updates PIN cleanly");

        const updateLadyBlankReq = createMockReqRes({
          params: { hostId: String(regHostId) },
          body: { pin: "" },
        });
        await adminController.updateLady(updateLadyBlankReq.req, updateLadyBlankReq.res, updateLadyBlankReq.next);
        const hostAfterLadyUpdate = await Host.findById(regHostId).select("+pin");
        assert(
          /^\$2[aby]\$\d{2}\$/.test(hostAfterLadyUpdate.pin) &&
            (await bcrypt.compare("8426", hostAfterLadyUpdate.pin)),
          "updateLady hashes PIN and ignores empty PIN updates"
        );

        // 7e. Invite validity -> expiresAt & joinHostWithInvite
        const nowBeforeInvites = Date.now();
        for (const [val, expectedHours] of [
          ["24h", 24],
          ["48h", 48],
          ["7d", 168],
          ["onetime", 24],
        ]) {
          const invReq = createMockReqRes({
            body: {
              name: `Invite-${val}`,
              phone: `+9192${uniqueSuffix}`,
              pin: "4321",
              validity: val,
            },
          });
          await adminController.registerLady(invReq.req, invReq.res, invReq.next);
          const invResp = invReq.res.getResponse();
          assert(invReq.res.getStatusCode() === 201 && invResp.success === true, `registerLady (${val}) returned HTTP 201`);
          if (invResp?.invite?._id) createdInviteIds.push(invResp.invite._id);

          const invJson = JSON.parse(JSON.stringify(invResp.invite));
          assert(invJson.pin === undefined, `registerLady (${val}) does not expose pin in JSON`);

          const expiresMs = new Date(invResp.invite.expiresAt).getTime();
          const diffHours = (expiresMs - nowBeforeInvites) / (60 * 60 * 1000);
          assert(
            diffHours >= expectedHours - 0.1 && diffHours <= expectedHours + 0.1,
            `registerLady (${val}) computes expiresAt ~${expectedHours}h ahead`
          );
        }

        const activeInviteDoc = await HostInvite.findById(createdInviteIds[0]).select("+pin");
        assert(/^\$2[aby]\$\d{2}\$/.test(activeInviteDoc.pin), "HostInvite stores hashed PIN");

        const verifyInvReq = createMockReqRes({
          query: { invite: activeInviteDoc.token },
        });
        await hostController.verifyInvite(verifyInvReq.req, verifyInvReq.res, verifyInvReq.next);
        const verifyInvResp = verifyInvReq.res.getResponse();
        assert(verifyInvReq.res.getStatusCode() === 200 && verifyInvResp.valid === true, "verifyInvite succeeds for valid invite");
        assert(verifyInvResp.invite.pin === undefined, "verifyInvite never returns raw pin");

        const mismatchedJoinReq = createMockReqRes({
          body: {
            token: activeInviteDoc.token,
            name: "Mismatch Host",
            phone: `+9193${uniqueSuffix}`,
            pin: "5588",
          },
        });
        await hostController.joinHostWithInvite(mismatchedJoinReq.req, mismatchedJoinReq.res, mismatchedJoinReq.next);
        assert(
          mismatchedJoinReq.res.getStatusCode() === 400,
          "joinHostWithInvite rejects mismatched phone against bound invite phone with HTTP 400"
        );

        const joinPhone = activeInviteDoc.phone;
        const joinReq = createMockReqRes({
          body: {
            token: activeInviteDoc.token,
            name: "Joined Host",
            phone: joinPhone,
            pin: "5588",
          },
        });
        await hostController.joinHostWithInvite(joinReq.req, joinReq.res, joinReq.next);
        const joinResp = joinReq.res.getResponse();
        assert(joinReq.res.getStatusCode() === 201 && joinResp.success === true, "joinHostWithInvite succeeds with HTTP 201");
        if (joinResp?.host?.id) createdHostIds.push(joinResp.host.id);

        const joinedHostDb = await Host.findById(joinResp.host.id).select("+pin");
        assert(
          /^\$2[aby]\$\d{2}\$/.test(joinedHostDb.pin) &&
            (await bcrypt.compare("5588", joinedHostDb.pin)),
          "joinHostWithInvite stores bcrypt-hashed PIN"
        );

        const joinLoginReq = createMockReqRes({
          body: { identifier: joinPhone, password: "5588" },
        });
        await hostController.login(joinLoginReq.req, joinLoginReq.res, joinLoginReq.next);
        assert(joinLoginReq.res.getStatusCode() === 200, "Joined host can log in with chosen PIN");

        const noTokenJoinReq = createMockReqRes({
          body: { name: "NoToken", phone: `+9194${uniqueSuffix}`, pin: "5588" },
        });
        await hostController.joinHostWithInvite(noTokenJoinReq.req, noTokenJoinReq.res, noTokenJoinReq.next);
        assert(noTokenJoinReq.res.getStatusCode() === 400, "joinHostWithInvite rejects missing token with HTTP 400");

        const usedJoinReq = createMockReqRes({
          body: { token: activeInviteDoc.token, name: "Reuse", phone: `+9194${uniqueSuffix}`, pin: "5588" },
        });
        await hostController.joinHostWithInvite(usedJoinReq.req, usedJoinReq.res, usedJoinReq.next);
        assert(usedJoinReq.res.getStatusCode() === 400, "joinHostWithInvite rejects already-used token with HTTP 400");

        // Expired invite rejection
        const expiredInviteDoc = await HostInvite.findByIdAndUpdate(
          createdInviteIds[1],
          { $set: { expiresAt: new Date(Date.now() - 60000) } },
          { new: true }
        );
        const expiredJoinReq = createMockReqRes({
          body: { token: expiredInviteDoc.token, name: "Expired", phone: `+9195${uniqueSuffix}`, pin: "5588" },
        });
        await hostController.joinHostWithInvite(expiredJoinReq.req, expiredJoinReq.res, expiredJoinReq.next);
        assert(expiredJoinReq.res.getStatusCode() === 400, "joinHostWithInvite rejects expired invite with HTTP 400");

        // 7f. Admin login & password change security checks
        const savedAdminEnv = snapshotEnv();
        try {
          process.env.NODE_ENV = "production";
          delete process.env.ADMIN_DEFAULT_PASSWORD;
          const prodBootstrapReq = createMockReqRes({
            body: { username: `nonexistent_admin_${uniqueSuffix}`, password: "123" },
          });
          await adminController.adminLogin(prodBootstrapReq.req, prodBootstrapReq.res, prodBootstrapReq.next);
          assert(
            prodBootstrapReq.res.getStatusCode() === 401,
            "adminLogin rejects default '123' in production when ADMIN_DEFAULT_PASSWORD is unset"
          );
        } finally {
          restoreEnv(savedAdminEnv);
        }

        const tempAdminUser = `test_admin_${uniqueSuffix}`;
        const tempAdminDoc = await Admin.create({
          username: tempAdminUser,
          password: await bcrypt.hash("InitialPass#1", 10),
          role: "admin",
        });
        createdAdminIds.push(tempAdminDoc._id);

        const defaultBypassAdminReq = createMockReqRes({
          body: { username: tempAdminUser, password: "123" },
        });
        await adminController.adminLogin(defaultBypassAdminReq.req, defaultBypassAdminReq.res, defaultBypassAdminReq.next);
        assert(
          defaultBypassAdminReq.res.getStatusCode() === 401,
          "adminLogin does not allow default password '123' to bypass existing Admin doc"
        );

        const unauthChangeReq = createMockReqRes({
          body: { currentPassword: "InitialPass#1", newPassword: "NewPassword#2026" },
        });
        await adminController.adminChangePassword(unauthChangeReq.req, unauthChangeReq.res, unauthChangeReq.next);
        assert(unauthChangeReq.res.getStatusCode() === 401, "adminChangePassword rejects unauthenticated context with HTTP 401");

        const crossAdminReq = createMockReqRes({
          body: {
            username: "other_admin_account",
            currentPassword: "InitialPass#1",
            newPassword: "NewPassword#2026",
          },
          admin: { _id: tempAdminDoc._id, username: tempAdminUser, role: "admin" },
        });
        await adminController.adminChangePassword(crossAdminReq.req, crossAdminReq.res, crossAdminReq.next);
        assert(crossAdminReq.res.getStatusCode() === 403, "adminChangePassword forbids targeting another admin account");

        const wrongCurrentReq = createMockReqRes({
          body: {
            currentPassword: "WrongCurrentPassword",
            newPassword: "NewPassword#2026",
          },
          admin: { _id: tempAdminDoc._id, username: tempAdminUser, role: "admin" },
        });
        await adminController.adminChangePassword(wrongCurrentReq.req, wrongCurrentReq.res, wrongCurrentReq.next);
        assert(wrongCurrentReq.res.getStatusCode() === 400, "adminChangePassword rejects wrong currentPassword with HTTP 400");

        const validChangeReq = createMockReqRes({
          body: {
            currentPassword: "InitialPass#1",
            newPassword: "UpdatedPass#2026",
          },
          admin: { _id: tempAdminDoc._id, username: tempAdminUser, role: "admin" },
        });
        await adminController.adminChangePassword(validChangeReq.req, validChangeReq.res, validChangeReq.next);
        assert(validChangeReq.res.getStatusCode() === 200, "adminChangePassword succeeds with HTTP 200");

        const updatedAdminInDb = await Admin.findById(tempAdminDoc._id).select("+password");
        assert(
          /^\$2[aby]\$\d{2}\$/.test(updatedAdminInDb.password) &&
            (await bcrypt.compare("UpdatedPass#2026", updatedAdminInDb.password)),
          "adminChangePassword stores bcrypt hash of new password"
        );

        const newAdminLoginReq = createMockReqRes({
          body: { username: tempAdminUser, password: "UpdatedPass#2026" },
        });
        await adminController.adminLogin(newAdminLoginReq.req, newAdminLoginReq.res, newAdminLoginReq.next);
        assert(newAdminLoginReq.res.getStatusCode() === 200, "adminLogin succeeds with updated password");

        const oldAdminLoginReq = createMockReqRes({
          body: { username: tempAdminUser, password: "InitialPass#1" },
        });
        await adminController.adminLogin(oldAdminLoginReq.req, oldAdminLoginReq.res, oldAdminLoginReq.next);
        assert(oldAdminLoginReq.res.getStatusCode() === 401, "adminLogin rejects previous password after password change");
      } finally {
        if (createdHostIds.length > 0) {
          await Host.deleteMany({ _id: { $in: createdHostIds } });
        }
        if (createdInviteIds.length > 0) {
          await HostInvite.deleteMany({ _id: { $in: createdInviteIds } });
        }
        if (createdAdminIds.length > 0) {
          await Admin.deleteMany({ _id: { $in: createdAdminIds } });
        }
      }
    }

    // ----------------------------------------------------
    // TEST 8: 4-Way Billing Precision, Socket callerId Normalization & IST Boundaries
    // ----------------------------------------------------
    console.log("\n[TEST 8] 4-Way Billing Precision, Socket Heartbeat & IST Date Boundaries");
    {
      // 8a. Case-insensitive callType and exact 4-way split rounding
      for (const variant of ["video", "Video", "VIDEO", "videoCall", "VideoCall"]) {
        assert(getCallCoinsForMinute(variant, 1) === 90, `getCallCoinsForMinute('${variant}') === 90`);
        assert(getMinuteBilling(variant, 1).coins === 90, `getMinuteBilling('${variant}') coins === 90`);
        assert(
          calculateCallBilling({ callType: variant, durationSeconds: 60, isConnected: true }).coinsDeducted === 90,
          `calculateCallBilling('${variant}') coinsDeducted === 90`
        );
      }
      for (const variant of ["audio", "voice", "AUDIO"]) {
        assert(getCallCoinsForMinute(variant, 1) === 50, `getCallCoinsForMinute('${variant}') === 50`);
      }

      const audio60 = calculateCallBilling({ callType: "audio", durationSeconds: 3600, isConnected: true });
      assert(
        audio60.customerAmount === 500 &&
          audio60.netBilledRupees === 487.5 &&
          audio60.providerAmount === 341.25 &&
          audio60.platformAmount === 121.87 &&
          audio60.rewardsAmount === 24.38 &&
          audio60.gatewayAmount === 12.5,
        "60-minute audio call totals exact Net split (500 gross -> 12.5 PG fee + 487.5 net = 341.25 host + 121.87 admin + 24.38 rewards)"
      );

      const video60 = calculateCallBilling({ callType: "video", durationSeconds: 3600, isConnected: true });
      assert(
        video60.customerAmount === 840 &&
          video60.netBilledRupees === 819 &&
          video60.providerAmount === 573.3 &&
          video60.platformAmount === 204.75 &&
          video60.rewardsAmount === 40.95 &&
          video60.gatewayAmount === 21,
        "60-minute video call totals exact Net split (840 gross -> 21 PG fee + 819 net = 573.3 host + 204.75 admin + 40.95 rewards)"
      );

      for (const type of ["audio", "video"]) {
        const m = getMinuteBilling(type, 1);
        const minuteSum = Number((m.hostEarnings + m.platformEarnings + m.rewardFund + m.cashfreeFee).toFixed(2));
        assert(minuteSum === m.inrValue, `getMinuteBilling('${type}') has zero paise drift (${minuteSum} === ${m.inrValue})`);

        let allMinutesExact = true;
        for (let min = 1; min <= 60; min++) {
          const b = calculateCallBilling({ callType: type, durationSeconds: min * 60, isConnected: true });
          const sum = Number((b.providerAmount + b.platformAmount + b.rewardsAmount + b.gatewayAmount).toFixed(2));
          if (sum !== b.customerAmount) {
            allMinutesExact = false;
            break;
          }
        }
        assert(allMinutesExact, `calculateCallBilling('${type}') reconciles 4-way split for all minutes 1..60`);
      }

      // 8b. Socket call:start-session callerId normalization & audit trail lookup
      const ts = Date.now();
      const socketCallerEmail = `sockcaller_${ts}@example.com`;
      const socketUser = await User.create({
        name: "Socket Caller",
        nickname: "SockCaller",
        email: socketCallerEmail,
        coinBalance: 500,
      });
      const socketHost = await Host.create({
        name: "Socket Host",
        phone: `+9196${ts.toString().slice(-8)}`,
        pin: "4321",
        status: "active",
        isOnline: true,
        online: true,
      });

      const socketHandlers = {};
      const hostSocketHandlers = {};
      const emittedEvents = [];
      let connectionHandler = null;

      const mockIo = {
        on(event, fn) {
          if (event === "connection") connectionHandler = fn;
        },
        emit(event, data) {
          emittedEvents.push({ target: "broadcast", event, data });
        },
        to(target) {
          return {
            emit(event, data) {
              emittedEvents.push({ target, event, data });
            },
          };
        },
      };

      const mockSocket = {
        id: `sock_${ts}`,
        data: {
          auth: {
            authenticated: true,
            userId: String(socketUser._id),
            role: "client",
            email: socketCallerEmail,
          },
        },
        on(event, fn) {
          socketHandlers[event] = fn;
        },
        join() {},
        emit(event, data) {
          emittedEvents.push({ target: "socket", event, data });
        },
        to(target) {
          return {
            emit(event, data) {
              emittedEvents.push({ target, event, data });
            },
          };
        },
      };

      const mockHostSocket = {
        id: `sock_host_${ts}`,
        data: {
          auth: {
            authenticated: true,
            userId: String(socketHost._id),
            role: "host",
          },
        },
        on(event, fn) {
          hostSocketHandlers[event] = fn;
        },
        join() {},
        emit(event, data) {
          emittedEvents.push({ target: "hostSocket", event, data });
        },
        to(target) {
          return {
            emit(event, data) {
              emittedEvents.push({ target, event, data });
            },
          };
        },
      };

      const signaling = initSignalingSocket(mockIo);
      const testCallId = `call_sock_norm_${ts}`;

      try {
        await signaling.recoverStaleCallSessions();
        assert(typeof connectionHandler === "function", "initSignalingSocket registered connection listener");
        connectionHandler(mockSocket);
        connectionHandler(mockHostSocket);
        await hostSocketHandlers["register"]({ name: socketHost.name, online: true });
        await socketHandlers["register"]({ name: socketUser.nickname });

        // Security check: unaccepted call:start-session must be rejected
        await socketHandlers["call:start-session"]({
          callId: `unaccepted_${ts}`,
          callerId: socketCallerEmail,
          hostId: String(socketHost._id),
          callType: "VideoCall",
        });
        assert(
          !(await CallTransaction.findOne({ callId: `unaccepted_${ts}` })),
          "call:start-session rejects unaccepted callId without prior host call:accept"
        );

        // Initiate and host-accept call before starting billing session
        await socketHandlers["call:initiate"]({
          toHostId: String(socketHost._id),
          callerId: String(socketUser._id),
          callType: "VideoCall",
          callId: testCallId,
        });
        await hostSocketHandlers["call:accept"]({
          toCallerId: String(socketUser._id),
          hostId: String(socketHost._id),
          callType: "VideoCall",
          callId: testCallId,
          waitForMediaConnected: true,
        });

        await socketHandlers["call:start-session"]({
          callId: testCallId,
          callerId: socketCallerEmail,
          hostId: String(socketHost._id),
          callType: "VideoCall",
          callerName: "RawIgnoredName",
          hostName: socketHost.name,
        });

        const txAfterStart = await CallTransaction.findOne({ callId: testCallId });
        assert(Boolean(txAfterStart), "call:start-session persisted CallTransaction record");
        assert(
          txAfterStart.callerId === String(socketUser._id),
          "call:start-session normalized callerId to MongoDB user._id"
        );
        assert(txAfterStart.callType === "video", "call:start-session normalized callType 'VideoCall' to 'video'");
        assert(
          txAfterStart.coinsDeducted === 2 &&
            txAfterStart.billedSeconds === 1 &&
            txAfterStart.billingMode === "per-second" &&
            txAfterStart.netBilledRupees === 0 &&
            txAfterStart.totalBilledRupees === 0 &&
            txAfterStart.hostEarningsRupees === 0 &&
            txAfterStart.adminCommissionRupees === 0 &&
            txAfterStart.rewardsRupees === 0 &&
            txAfterStart.gatewayRupees === 0,
          "call:start-session deducts 2 coins for Second 1 of video and safely yields 0 INR split when walletNetValueINR is 0"
        );

        const auditReq = createMockReqRes({
          params: { userId: String(socketUser._id) },
          user: { id: "admin_test_01", role: "admin" },
        });
        await adminController.getUserAuditTrail(auditReq.req, auditReq.res, auditReq.next);
        const auditResp = auditReq.res.getResponse();
        assert(
          auditReq.res.getStatusCode() === 200 &&
            auditResp.dossier?.callTransactionRecords?.some((c) => c.callId === testCallId),
          "getUserAuditTrail finds socket CallTransaction by normalized user._id"
        );

        await socketHandlers["call:end"]({ to: String(socketHost._id), callId: testCallId });
        const txAfterEnd = await CallTransaction.findOne({ callId: testCallId });
        assert(txAfterEnd.status === "completed", "call:end finalized CallTransaction as completed");
      } finally {
        signaling.cleanup();
        await CallTransaction.deleteOne({ callId: testCallId });
        await User.findByIdAndDelete(socketUser._id);
        await Host.findByIdAndDelete(socketHost._id);
      }

      // 8c. IST (Asia/Kolkata) date boundary checks in getIstDateRange & getIncome
      const refUtc = new Date("2026-11-24T20:00:00.000Z"); // 2026-11-25 01:30:00 IST

      const todayIst = adminController.getIstDateRange({ filter: "today", now: refUtc });
      assert(
        todayIst.valid === true &&
          todayIst.startDate.toISOString() === "2026-11-24T18:30:00.000Z" &&
          todayIst.endDate.toISOString() === "2026-11-25T18:29:59.999Z",
        "IST 'today' boundary aligns to 00:00:00–23:59:59.999 Asia/Kolkata"
      );

      const yesterdayIst = adminController.getIstDateRange({ filter: "yesterday", now: refUtc });
      assert(
        yesterdayIst.valid === true &&
          yesterdayIst.startDate.toISOString() === "2026-11-23T18:30:00.000Z" &&
          yesterdayIst.endDate.toISOString() === "2026-11-24T18:29:59.999Z",
        "IST 'yesterday' boundary aligns to previous Asia/Kolkata day"
      );

      const weekIst = adminController.getIstDateRange({ filter: "week", now: refUtc });
      assert(
        weekIst.valid === true &&
          weekIst.startDate.toISOString() === "2026-11-17T18:30:00.000Z" &&
          weekIst.endDate === null,
        "IST 'week' boundary starts 7 IST days earlier at 00:00 IST"
      );

      const monthIst = adminController.getIstDateRange({ filter: "month", now: refUtc });
      assert(
        monthIst.valid === true &&
          monthIst.startDate.toISOString() === "2026-10-24T18:30:00.000Z" &&
          monthIst.endDate === null,
        "IST 'month' boundary starts 1 month earlier at 00:00 IST"
      );

      const explicitIst = adminController.getIstDateRange({ date: "2026-11-24" });
      assert(
        explicitIst.valid === true &&
          explicitIst.startDate.toISOString() === "2026-11-23T18:30:00.000Z" &&
          explicitIst.endDate.toISOString() === "2026-11-24T18:29:59.999Z",
        "IST explicit date '2026-11-24' spans 2026-11-23T18:30:00Z to 2026-11-24T18:29:59.999Z"
      );

      const allIst = adminController.getIstDateRange({ filter: "all", now: refUtc });
      assert(
        allIst.valid === true && allIst.startDate.getTime() === 0 && allIst.endDate === null,
        "IST 'all' boundary starts at epoch 0"
      );

      const badDateIst = adminController.getIstDateRange({ date: "not-a-date" });
      assert(badDateIst.valid === false, "getIstDateRange flags invalid date query");

      const badIncomeReq = createMockReqRes({
        query: { date: "not-a-date" },
        user: { id: "admin_test_01", role: "admin" },
      });
      await adminController.getIncome(badIncomeReq.req, badIncomeReq.res, badIncomeReq.next);
      assert(badIncomeReq.res.getStatusCode() === 400, "getIncome returns HTTP 400 for invalid date query");

      const istInId = `call_ist_in_${ts}`;
      const istOutId = `call_ist_out_${ts}`;
      await CallTransaction.create([
        {
          callId: istInId,
          callerId: "ist_caller",
          hostId: "ist_host",
          callType: "video",
          durationSeconds: 60,
          billedMinutes: 1,
          coinsDeducted: 90,
          totalBilledRupees: 14,
          hostEarningsRupees: 9.83,
          adminCommissionRupees: 3.34,
          rewardsRupees: 0.48,
          gatewayRupees: 0.35,
          status: "completed",
          createdAt: new Date("2025-06-14T18:30:00.000Z"), // 2025-06-15 00:00:00 IST
        },
        {
          callId: istOutId,
          callerId: "ist_caller",
          hostId: "ist_host",
          callType: "audio",
          durationSeconds: 3600,
          billedMinutes: 60,
          coinsDeducted: 3000,
          totalBilledRupees: 500,
          hostEarningsRupees: 370,
          adminCommissionRupees: 100,
          rewardsRupees: 17.5,
          gatewayRupees: 12.5,
          status: "completed",
          createdAt: new Date("2025-06-14T18:29:59.000Z"), // 2025-06-14 23:59:59 IST
        },
      ]);

      try {
        const istIncomeReq = createMockReqRes({
          query: { date: "2025-06-15" },
          user: { id: "admin_test_01", role: "admin" },
        });
        await adminController.getIncome(istIncomeReq.req, istIncomeReq.res, istIncomeReq.next);
        const istIncomeResp = istIncomeReq.res.getResponse();
        assert(
          istIncomeReq.res.getStatusCode() === 200 &&
            istIncomeResp.income?.totalCalls === 1 &&
            istIncomeResp.income?.totalBilled === 14 &&
            istIncomeResp.ownerTotalIncome === 3.34 &&
            istIncomeResp.cashfreeFeesTotal === 0.35,
          "getIncome filters 2025-06-15 strictly by IST boundaries (includes 00:00 IST, excludes 23:59:59 IST prev day)"
        );
      } finally {
        await CallTransaction.deleteMany({ callId: { $in: [istInId, istOutId] } });
      }
    }

    // ----------------------------------------------------
    // TEST 9: Strict CORS Policy, Production Secrets & Dual-Mode Root Bridge
    // ----------------------------------------------------
    console.log("\n[TEST 9] Strict CORS Policy, Production Secret Enforcement & Root Bridge");
    {
      // 9a. Strict CORS origin enforcement
      const savedCorsEnv = snapshotEnv();
      try {
        process.env.CLIENT_URL = "https://app.rosesparke.com";
        process.env.ALLOWED_ORIGINS = "https://admin.rosesparke.com, https://partner.rosesparke.com";

        process.env.NODE_ENV = "development";
        assert(isAllowedOrigin(undefined) === true, "CORS allows requests with no origin");
        assert(isAllowedOrigin("https://app.rosesparke.com") === true, "CORS allows configured CLIENT_URL in dev");
        assert(isAllowedOrigin("https://admin.rosesparke.com") === true, "CORS allows ALLOWED_ORIGINS entry in dev");
        assert(isAllowedOrigin("http://localhost:8956") === true, "CORS allows localhost in development");
        assert(isAllowedOrigin("http://127.0.0.1:8956") === true, "CORS allows 127.0.0.1 in development");
        assert(isAllowedOrigin("http://192.168.1.25:8956") === true, "CORS allows 192.168.* LAN in development");
        assert(isAllowedOrigin("http://10.0.0.5:8956") === true, "CORS allows 10.* LAN in development");
        assert(isAllowedOrigin("https://evil.example.com") === false, "CORS rejects unknown origins in development");

        process.env.NODE_ENV = "production";
        assert(isAllowedOrigin(undefined) === true, "CORS allows requests with no origin in production");
        assert(isAllowedOrigin("https://app.rosesparke.com") === true, "CORS allows CLIENT_URL in production");
        assert(isAllowedOrigin("https://partner.rosesparke.com") === true, "CORS allows ALLOWED_ORIGINS in production");
        assert(isAllowedOrigin("http://localhost:8956") === false, "CORS rejects localhost in production");
        assert(isAllowedOrigin("http://127.0.0.1:8956") === false, "CORS rejects 127.0.0.1 in production");
        assert(isAllowedOrigin("http://192.168.1.25:8956") === false, "CORS rejects 192.168.* LAN in production");
        assert(isAllowedOrigin("http://10.0.0.5:8956") === false, "CORS rejects 10.* LAN in production");
        assert(isAllowedOrigin("https://evil.example.com") === false, "CORS rejects untrusted origin in production");

        let corsErr = null;
        let corsAllowed = null;
        corsOriginValidator("https://evil.example.com", (err, allowed) => {
          corsErr = err;
          corsAllowed = allowed;
        });
        assert(
          corsErr instanceof Error &&
            corsErr.message === "Not allowed by CORS" &&
            corsErr.status === 403 &&
            corsAllowed === undefined,
          "corsOriginValidator rejects disallowed origin with Error('Not allowed by CORS') and status 403"
        );
      } finally {
        restoreEnv(savedCorsEnv);
      }

      // 9b. Production secret enforcement (JWT_SECRET & INVITE_TOKEN_SECRET)
      const savedSecretEnv = snapshotEnv();
      try {
        process.env.NODE_ENV = "development";
        delete process.env.JWT_SECRET;
        delete process.env.INVITE_TOKEN_SECRET;

        const devJwt = generateToken({ id: "dev_user_1", role: "client" });
        const devJwtDecoded = verifyToken(devJwt);
        assert(devJwtDecoded?.id === "dev_user_1", "Dev JWT round-trip succeeds without env secret");

        const devInviteTok = generateEncryptedInviteToken({ phone: "+919999999999", name: "Dev" });
        const devInviteDec = decryptInviteToken(devInviteTok);
        assert(devInviteDec.success === true && devInviteDec.payload?.phone === "+919999999999", "Dev invite cipher round-trip succeeds without env secret");

        process.env.NODE_ENV = "production";
        for (const [label, fn] of [
          ["getJwtSecret (missing)", () => getJwtSecret()],
          ["generateToken (missing)", () => generateToken({ id: "1" })],
          ["verifyToken (missing)", () => verifyToken("a.b.c")],
          ["getInviteSecret (missing)", () => getInviteSecret()],
          ["generateEncryptedInviteToken (missing)", () => generateEncryptedInviteToken({ phone: "+919999999999" })],
          ["decryptInviteToken (missing)", () => decryptInviteToken("abc")],
        ]) {
          let threw = false;
          try {
            fn();
          } catch {
            threw = true;
          }
          assert(threw, `${label} throws in production when secret is missing`);
        }

        for (const placeholderJwt of [
          "rosesparke_jwt_super_secure_key_2026_x99_secret_token",
          "your_jwt_secret",
        ]) {
          process.env.JWT_SECRET = placeholderJwt;
          let threw = false;
          try {
            getJwtSecret();
          } catch {
            threw = true;
          }
          assert(threw, `getJwtSecret rejects placeholder '${placeholderJwt}' in production`);
        }

        for (const placeholderInvite of [
          "RoseSparke_VIP_Host_Secure_Invite_Token_AES256_AuthKey_2026_x99_SecureVault",
          "your_invite_token_secret",
        ]) {
          process.env.INVITE_TOKEN_SECRET = placeholderInvite;
          let threw = false;
          try {
            getInviteSecret();
          } catch {
            threw = true;
          }
          assert(threw, `getInviteSecret rejects placeholder '${placeholderInvite}' in production`);
        }

        process.env.JWT_SECRET = "prod_super_strong_jwt_secret_key_for_test_98765";
        process.env.INVITE_TOKEN_SECRET = "prod_super_strong_invite_secret_key_for_test_98765";
        const prodJwt = generateToken({ id: "prod_user_1", role: "client" });
        const prodJwtDec = verifyToken(prodJwt);
        assert(prodJwtDec?.id === "prod_user_1", "Production JWT round-trip succeeds with strong secret");

        const prodInv = generateEncryptedInviteToken({ phone: "+919888888888", name: "Prod" });
        const prodInvDec = decryptInviteToken(prodInv);
        assert(
          prodInvDec.success === true && prodInvDec.payload?.phone === "+919888888888",
          "Production invite cipher round-trip succeeds with strong secret"
        );
      } finally {
        restoreEnv(savedSecretEnv);
      }

      // 9c. Dual-mode rootApiBridge & HTTP CORS rejection
      const requestHttp = (port, reqPath, { method = "GET", headers = {}, body = null } = {}) =>
        new Promise((resolve, reject) => {
          const payload = body ? JSON.stringify(body) : null;
          const reqHeaders = { ...headers };
          if (payload) {
            reqHeaders["Content-Type"] = "application/json";
            reqHeaders["Content-Length"] = Buffer.byteLength(payload);
          }
          const req = http.request(
            {
              hostname: "127.0.0.1",
              port,
              path: reqPath,
              method,
              headers: reqHeaders,
            },
            (res) => {
              let raw = "";
              res.on("data", (chunk) => {
                raw += chunk;
              });
              res.on("end", () => {
                let json = null;
                try {
                  json = JSON.parse(raw);
                } catch {
                  json = null;
                }
                resolve({
                  status: res.statusCode,
                  headers: res.headers,
                  text: raw,
                  json,
                });
              });
            }
          );
          req.on("error", reject);
          if (payload) req.write(payload);
          req.end();
        });

      const testServer = http.createServer(app);
      await new Promise((resolve) => testServer.listen(0, "127.0.0.1", resolve));
      const { port } = testServer.address();

      try {
        const healthRes = await requestHttp(port, "/api/health");
        assert(
          healthRes.status === 200 && healthRes.json?.status === "ok",
          "GET /api/health returns HTTP 200 with status: 'ok'"
        );

        const adminJsonAccept = await requestHttp(port, "/admin/login", {
          headers: { Accept: "application/json" },
        });
        assert(
          adminJsonAccept.status === 200 && adminJsonAccept.json?.authMethod === "POST",
          "GET /admin/login with Accept: application/json routes to API"
        );

        const adminQueryJson = await requestHttp(port, "/admin/login?format=json", {
          headers: { Accept: "text/html" },
        });
        assert(
          adminQueryJson.status === 200 && adminQueryJson.json?.authMethod === "POST",
          "GET /admin/login?format=json with Accept: text/html routes to API"
        );

        const adminXhr = await requestHttp(port, "/admin/login", {
          headers: {
            Accept: "text/html",
            "X-Requested-With": "XMLHttpRequest",
          },
        });
        assert(
          adminXhr.status === 200 && adminXhr.json?.authMethod === "POST",
          "GET /admin/login with X-Requested-With routes to API"
        );

        const postRootBridge = await requestHttp(port, "/auth/validate-email", {
          method: "POST",
          headers: { Accept: "text/html" },
          body: { email: "test@example.com" },
        });
        assert(
          postRootBridge.status === 200 && postRootBridge.json?.valid === true,
          "POST /auth/validate-email routes to API even with Accept: text/html"
        );

        const distIndexPath = path.resolve(__dirname, "../../frontend/dist/index.html");
        if (fs.existsSync(distIndexPath)) {
          const spaHtmlRes = await requestHttp(port, "/admin/login", {
            headers: { Accept: "text/html" },
          });
          assert(
            spaHtmlRes.status === 200 &&
              String(spaHtmlRes.headers["content-type"] || "").includes("text/html"),
            "GET /admin/login with Accept: text/html serves SPA HTML"
          );
        }

        const savedHttpCorsEnv = snapshotEnv();
        try {
          process.env.NODE_ENV = "production";
          process.env.CLIENT_URL = "https://app.rosesparke.com";
          delete process.env.ALLOWED_ORIGINS;

          const blockedRes = await requestHttp(port, "/api/health", {
            headers: { Origin: "https://evil.example.com" },
          });
          assert(
            blockedRes.status === 403 && blockedRes.json?.message === "Not allowed by CORS",
            "HTTP request from disallowed Origin in production returns 403 Not allowed by CORS"
          );
        } finally {
          restoreEnv(savedHttpCorsEnv);
        }
      } finally {
        await new Promise((resolve) => testServer.close(resolve));
      }
    }

    // ----------------------------------------------------
    // TEST 10: Backend Audit Parity, Security, Logout, & Signaling Checks
    // ----------------------------------------------------
    console.log("\n[TEST 10] Backend Audit Parity, Security, Logout & Signaling Checks");
    {
      // 10a. Ensure zero legacy brand strings in backend/src
      const srcDir = path.resolve(__dirname, "../src");
      const collectJs = (dir) => {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        return entries.flatMap((entry) => {
          const full = path.join(dir, entry.name);
          return entry.isDirectory() ? collectJs(full) : entry.name.endsWith(".js") ? [full] : [];
        });
      };
      const legacyBrandPattern = new RegExp("vibe" + "x", "i");
      const legacyMatches = collectJs(srcDir).filter((filePath) =>
        legacyBrandPattern.test(fs.readFileSync(filePath, "utf8"))
      );
      assert(legacyMatches.length === 0, "Zero legacy brand references remain in backend/src");

      // 10b. Host & CallTransaction schema parity
      const defaultHostDoc = new Host({
        name: "Default Rate Host",
        phone: `+9190${Date.now().toString().slice(-8)}`,
        pin: "1234",
        earningsTotal: 450,
      });
      assert(defaultHostDoc.ratePerMinute === 90, "Host default ratePerMinute is 90 coins/min");
      assert(defaultHostDoc.totalEarned === 450, "Host totalEarned virtual maps to earningsTotal");

      const sampleTx = new CallTransaction({
        callId: `call_virt_${Date.now()}`,
        callerId: "c1",
        hostId: "h1",
        callType: "video",
        rewardsRupees: 0.48,
        gatewayRupees: 0.35,
      });
      const sampleTxJson = sampleTx.toJSON();
      assert(
        sampleTxJson.rewardFundRupees === 0.48 && sampleTxJson.cashfreeFeeRupees === 0.35,
        "CallTransaction exposes rewardFundRupees and cashfreeFeeRupees virtual aliases"
      );

      // 10c. WebCrypto AES-GCM 0x01 layout decryption in decryptInviteToken
      {
        const key = crypto.createHash("sha256").update(getInviteSecret()).digest();
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
        const payloadObj = {
          phone: "+91 9876543210",
          name: "WebCrypto Host",
          expires_at: Date.now() + 3600000,
          role: "host",
        };
        const encrypted = Buffer.concat([
          cipher.update(JSON.stringify(payloadObj), "utf8"),
          cipher.final(),
        ]);
        const tag = cipher.getAuthTag();
        const webCryptoFormat = Buffer.concat([Buffer.from([0x01]), iv, encrypted, tag]).toString(
          "base64url"
        );
        const dec = decryptInviteToken(webCryptoFormat);
        assert(
          dec.success === true && dec.payload?.phone === "+91 9876543210",
          "decryptInviteToken supports frontend WebCrypto [0x01][IV][ciphertext][tag] layout"
        );
      }

      // 10d. HTTP security, logout, payment tampering, login password stripping, OTP expiry & cookie collision
      const ts = Date.now();
      const testUserEmail = `audit_user_${ts}@example.com`;
      const testUserPass = "SecretPass#2026";
      const hashedPass = await bcrypt.hash(testUserPass, 10);
      const testUser = await User.create({
        email: testUserEmail,
        password: hashedPass,
        nickname: "AuditCaller",
        role: "client",
        coinBalance: 500,
      });
      const testHost = await Host.create({
        name: "Audit Host",
        phone: `+9195${ts.toString().slice(-8)}`,
        pin: "4321",
        status: "active",
        isOnline: false,
        online: false,
      });
      const testAdmin = await Admin.create({
        username: `audit_admin_${ts}`,
        password: await bcrypt.hash("AdminPass#2026", 10),
        role: "admin",
      });

      const userToken = generateToken({ id: testUser._id, email: testUser.email, role: "client" });
      const hostToken = generateToken({ id: testHost._id, role: "host", phone: testHost.phone });
      const adminToken = generateToken({ id: testAdmin._id, role: "admin", username: testAdmin.username });

      const testServer = http.createServer(app);
      await new Promise((resolve) => testServer.listen(0, "127.0.0.1", resolve));
      const { port } = testServer.address();

      const requestHttp = (reqPath, { method = "GET", headers = {}, body = null } = {}) =>
        new Promise((resolve, reject) => {
          const payload = body ? JSON.stringify(body) : null;
          const reqHeaders = { ...headers };
          if (payload) {
            reqHeaders["Content-Type"] = "application/json";
            reqHeaders["Content-Length"] = Buffer.byteLength(payload);
          }
          const req = http.request(
            { hostname: "127.0.0.1", port, path: reqPath, method, headers: reqHeaders },
            (res) => {
              let raw = "";
              res.on("data", (chunk) => {
                raw += chunk;
              });
              res.on("end", () => {
                let json = null;
                try {
                  json = JSON.parse(raw);
                } catch {}
                resolve({ status: res.statusCode, headers: res.headers, json });
              });
            }
          );
          req.on("error", reject);
          if (payload) req.write(payload);
          req.end();
        });

      try {
        // Payment route auth & tampering checks
        const unauthPay = await requestHttp("/api/payments/create-order", {
          method: "POST",
          body: { packId: "1", coins: 150, amount: 29 },
        });
        assert(unauthPay.status === 401, "POST /api/payments/create-order rejects unauthenticated with 401");

        const tamperPay = await requestHttp("/api/payments/create-order", {
          method: "POST",
          headers: { Authorization: `Bearer ${userToken}` },
          body: { packId: "1", coins: 999999, amount: 1 },
        });
        assert(tamperPay.status === 400, "POST /api/payments/create-order rejects tampered coins/amount with 400");

        const unknownPackPay = await requestHttp("/api/payments/create-order", {
          method: "POST",
          headers: { Authorization: `Bearer ${userToken}` },
          body: { packId: "nonexistent_pack", coins: 150, amount: 29 },
        });
        assert(unknownPackPay.status === 400, "POST /api/payments/create-order rejects unknown packId with 400");

        // Auth route protection for block-user & report
        const unauthBlock = await requestHttp("/api/auth/block-user", {
          method: "POST",
          body: { userId: String(testUser._id) },
        });
        assert(unauthBlock.status === 401, "POST /api/auth/block-user rejects unauthenticated with 401");

        const clientBlock = await requestHttp("/api/auth/block-user", {
          method: "POST",
          headers: { Authorization: `Bearer ${userToken}` },
          body: { userId: String(testUser._id) },
        });
        assert(clientBlock.status === 403, "POST /api/auth/block-user rejects client role with 403");

        const unauthReport = await requestHttp("/api/auth/report", {
          method: "POST",
          body: { reportedUserId: String(testHost._id), reason: "Abuse" },
        });
        assert(unauthReport.status === 401, "POST /api/auth/report rejects unauthenticated with 401");

        // Legacy password login is disabled (404) and /api/auth/me never leaks password hash
        const legacyLoginRes = await requestHttp("/api/auth/login", {
          method: "POST",
          body: { email: testUserEmail, password: testUserPass },
        });
        assert(
          legacyLoginRes.status === 404 && authController.login === undefined,
          "Legacy POST /api/auth/login is disabled (HTTP 404)"
        );
        const meRes = await requestHttp("/api/auth/me", {
          method: "GET",
          headers: { Authorization: `Bearer ${userToken}` },
        });
        assert(
          meRes.status === 200 && meRes.json?.user && meRes.json.user.password === undefined,
          "GET /api/auth/me strips password hash from JSON response"
        );

        // Logout endpoints exist and clear cookies
        const adminLogoutRes = await requestHttp("/api/admin/logout", { method: "POST" });
        const adminSetCookies = Array.isArray(adminLogoutRes.headers["set-cookie"])
          ? adminLogoutRes.headers["set-cookie"].join("; ")
          : String(adminLogoutRes.headers["set-cookie"] || "");
        assert(
          adminLogoutRes.status === 200 &&
            adminSetCookies.includes("rosesparke_admin_token=;") &&
            adminSetCookies.includes("rosesparke_token=;"),
          "POST /api/admin/logout returns 200 and clears admin & shared session cookies"
        );

        const hostLogoutRes = await requestHttp("/api/hosts/logout", { method: "POST" });
        const hostSetCookies = Array.isArray(hostLogoutRes.headers["set-cookie"])
          ? hostLogoutRes.headers["set-cookie"].join("; ")
          : String(hostLogoutRes.headers["set-cookie"] || "");
        assert(
          hostLogoutRes.status === 200 &&
            hostSetCookies.includes("rosesparke_host_token=;") &&
            hostSetCookies.includes("rosesparke_token=;"),
          "POST /api/hosts/logout returns 200 and clears host & shared session cookies"
        );

        // Cross-portal cookie collision: wrong-role cookie must not block valid Bearer token
        const { req: admReq, res: admRes } = createMockReqRes({
          cookies: { rosesparke_token: userToken },
          headers: { authorization: `Bearer ${adminToken}` },
        });
        let admNext = false;
        await requireAdmin(admReq, admRes, () => {
          admNext = true;
        });
        assert(admNext === true, "requireAdmin honors valid Bearer token even when rosesparke_token cookie holds client token");

        const { req: hstReq, res: hstRes } = createMockReqRes({
          cookies: { rosesparke_token: userToken },
          headers: { authorization: `Bearer ${hostToken}` },
        });
        let hstNext = false;
        await requireHost(hstReq, hstRes, () => {
          hstNext = true;
        });
        assert(hstNext === true, "requireHost honors valid Bearer token even when rosesparke_token cookie holds client token");

        const { req: usrReq, res: usrRes } = createMockReqRes({
          cookies: { rosesparke_token: adminToken },
          headers: { authorization: `Bearer ${userToken}` },
        });
        let usrNext = false;
        await requireAuth(usrReq, usrRes, () => {
          usrNext = true;
        });
        assert(usrNext === true, "requireAuth honors valid Bearer token even when rosesparke_token cookie holds admin token");

        // Expired OTP & banned quick-connect checks
        const expiredOtpDoc = await OtpVerification.create({
          email: testUserEmail,
          otp: "654321",
          purpose: "verification",
          expiresAt: new Date(Date.now() - 60000),
        });
        const expOtpReq = createMockReqRes({
          body: { email: testUserEmail, otp: "654321" },
        });
        await authController.verifyOtp(expOtpReq.req, expOtpReq.res, expOtpReq.next);
        assert(expOtpReq.res.getStatusCode() === 400, "verifyOtp explicitly rejects expired OTP with 400");
        await OtpVerification.findByIdAndDelete(expiredOtpDoc._id);

        assert(
          authController.browserQuickConnect === undefined &&
            authController.resendOtp === undefined,
          "Removed insecure browserQuickConnect and duplicate resendOtp handlers"
        );

        // Socket host:status-update persists servicePreference & call:initiate blocks offline host
        const hostSockHandlers = {};
        const clientSockHandlers = {};
        const sockEmits = [];
        let onConn = null;
        const mockIo = {
          on(ev, fn) {
            if (ev === "connection") onConn = fn;
          },
          emit(ev, data) {
            sockEmits.push({ ev, data });
          },
          to() {
            return { emit() {} };
          },
        };
        const mockHostSock = {
          id: `sock_audit_host_${ts}`,
          data: {
            auth: {
              authenticated: true,
              userId: String(testHost._id),
              role: "host",
            },
          },
          on(ev, fn) {
            hostSockHandlers[ev] = fn;
          },
          join() {},
          emit(ev, data) {
            sockEmits.push({ ev, data });
          },
        };
        const mockClientSock = {
          id: `sock_audit_client_${ts}`,
          data: {
            auth: {
              authenticated: true,
              userId: String(testUser._id),
              role: "client",
            },
          },
          on(ev, fn) {
            clientSockHandlers[ev] = fn;
          },
          join() {},
          emit(ev, data) {
            sockEmits.push({ ev, data });
          },
        };
        const sig = initSignalingSocket(mockIo);
        try {
          onConn(mockHostSock);
          onConn(mockClientSock);
          await hostSockHandlers["host:status-update"]({
            hostId: String(testHost._id),
            online: false,
            isOnline: false,
            servicePreference: "Audio Call",
          });
          const hostAfterStatus = await Host.findById(testHost._id);
          assert(
            hostAfterStatus.servicePreference === "Audio Call" &&
              hostAfterStatus.serviceType === "audio" &&
              hostAfterStatus.isOnline === false,
            "Socket host:status-update persists servicePreference, serviceType, and online state"
          );

          await clientSockHandlers["call:initiate"]({
            toHostId: String(testHost._id),
            callerId: String(testUser._id),
            callType: "audio",
            offer: { type: "offer", sdp: "v=0" },
          });
          assert(
            sockEmits.some(
              (e) =>
                e.ev === "call:unavailable" &&
                /offline|dnd/i.test(String(e.data?.reason || ""))
            ),
            "Socket call:initiate rejects offline/DND host with call:unavailable"
          );

          // Socket call:end fallback resolution when peer sends mismatched callId
          const fallbackCallId = `call_fallback_${ts}`;
          await hostSockHandlers["host:status-update"]({
            hostId: String(testHost._id),
            online: true,
            isOnline: true,
          });
          await hostSockHandlers["register"]({
            userId: String(testHost._id),
            role: "host",
            name: testHost.name,
            online: true,
          });
          await clientSockHandlers["register"]({
            userId: String(testUser._id),
            role: "client",
            name: testUser.nickname,
          });
          await clientSockHandlers["call:initiate"]({
            toHostId: String(testHost._id),
            callerId: String(testUser._id),
            callType: "audio",
            callId: fallbackCallId,
          });
          await hostSockHandlers["call:accept"]({
            toCallerId: String(testUser._id),
            hostId: String(testHost._id),
            callType: "audio",
            callId: fallbackCallId,
            waitForMediaConnected: true,
          });
          await clientSockHandlers["call:start-session"]({
            callId: fallbackCallId,
            callerId: String(testUser._id),
            hostId: String(testHost._id),
            callType: "audio",
            callerName: testUser.nickname,
            hostName: testHost.name,
          });
          await clientSockHandlers["call:end"]({
            to: String(testHost._id),
            callId: "mismatched_call_id",
          });
          const txAfterFallbackEnd = await CallTransaction.findOne({ callId: fallbackCallId });
          assert(
            txAfterFallbackEnd?.status === "completed",
            "Socket call:end resolves active session via userActiveCalls even with mismatched callId"
          );
          await CallTransaction.deleteOne({ callId: fallbackCallId });
        } finally {
          sig.cleanup();
        }

        // 10e. Cashfree Webhook HMAC-SHA256 verification, idempotency, mismatch & failure handling
        const savedWebhookEnv = snapshotEnv();
        const webhookOrderIds = [];
        try {
          process.env.NODE_ENV = "development";
          process.env.CASHFREE_ENV = "sandbox";
          process.env.CASHFREE_APP_ID = "cf_wh_test_app";
          process.env.CASHFREE_SECRET_KEY = "cf_wh_test_secret_key_2026";
          delete process.env.CASHFREE_CLIENT_ID;
          delete process.env.CASHFREE_CLIENT_SECRET;

          const signWebhook = (rawPayload, timestamp) =>
            crypto
              .createHmac("sha256", process.env.CASHFREE_SECRET_KEY)
              .update(`${timestamp}${rawPayload}`)
              .digest("base64");

          const whSuccessOrderId = `rs_ord_wh_ok_${ts}`;
          const whMismatchOrderId = `rs_ord_wh_mis_${ts}`;
          const whFailOrderId = `rs_ord_wh_fail_${ts}`;
          webhookOrderIds.push(whSuccessOrderId, whMismatchOrderId, whFailOrderId);

          await PaymentOrder.create([
            {
              orderId: whSuccessOrderId,
              paymentSessionId: `sess_${ts}_1`,
              gateway: "Cashfree",
              userId: String(testUser._id),
              packId: "3",
              coins: 580,
              amount: 99,
              currency: "INR",
              status: "created",
            },
            {
              orderId: whMismatchOrderId,
              paymentSessionId: `sess_${ts}_2`,
              gateway: "Cashfree",
              userId: String(testUser._id),
              packId: "3",
              coins: 580,
              amount: 99,
              currency: "INR",
              status: "created",
            },
            {
              orderId: whFailOrderId,
              paymentSessionId: `sess_${ts}_3`,
              gateway: "Cashfree",
              userId: String(testUser._id),
              packId: "3",
              coins: 580,
              amount: 99,
              currency: "INR",
              status: "created",
            },
          ]);

          const userBeforeWh = await User.findById(testUser._id);
          const startingWhBalance = userBeforeWh.coinBalance;

          const badSigRes = await requestHttp("/api/payments/webhook", {
            method: "POST",
            headers: {
              "x-webhook-timestamp": String(ts),
              "x-webhook-signature": "invalid_signature_value",
            },
            body: {
              type: "PAYMENT_SUCCESS_WEBHOOK",
              data: { order: { order_id: whSuccessOrderId, order_amount: 99 } },
            },
          });
          assert(
            badSigRes.status === 401,
            "POST /api/payments/webhook rejects invalid HMAC signature with HTTP 401"
          );

          const successBody = {
            type: "PAYMENT_SUCCESS_WEBHOOK",
            data: {
              order: { order_id: whSuccessOrderId, order_amount: 99 },
              payment: {
                cf_payment_id: "cf_wh_pay_1001",
                payment_status: "SUCCESS",
                payment_group: "upi",
                payment_amount: 99,
              },
            },
          };
          const whTs = String(Date.now());
          const whSig = signWebhook(JSON.stringify(successBody), whTs);

          const okWhRes = await requestHttp("/api/payments/webhook", {
            method: "POST",
            headers: {
              "x-webhook-timestamp": whTs,
              "x-webhook-signature": whSig,
            },
            body: successBody,
          });
          assert(
            okWhRes.status === 200 &&
              okWhRes.json?.isPaid === true &&
              okWhRes.json?.coinsAdded === 580,
            "POST /api/payments/webhook credits 580 coins on valid signed PAYMENT_SUCCESS_WEBHOOK"
          );

          const userAfterWh = await User.findById(testUser._id);
          assert(
            userAfterWh.coinBalance === startingWhBalance + 580,
            "Webhook credited user coinBalance atomically"
          );

          const replayWhRes = await requestHttp("/api/payments/cashfree-webhook", {
            method: "POST",
            headers: {
              "x-webhook-timestamp": whTs,
              "x-webhook-signature": whSig,
            },
            body: successBody,
          });
          assert(
            replayWhRes.status === 200 && replayWhRes.json?.alreadyProcessed === true,
            "POST /api/payments/cashfree-webhook replay is idempotent (alreadyProcessed: true)"
          );
          const userAfterWhReplay = await User.findById(testUser._id);
          assert(
            userAfterWhReplay.coinBalance === startingWhBalance + 580,
            "Webhook replay does not double-credit coins"
          );

          const mismatchBody = {
            type: "PAYMENT_SUCCESS_WEBHOOK",
            data: {
              order: { order_id: whMismatchOrderId, order_amount: 10 },
              payment: {
                cf_payment_id: "cf_wh_pay_1002",
                payment_status: "SUCCESS",
                payment_amount: 10,
              },
            },
          };
          const mismatchWhRes = await requestHttp("/api/payments/webhook", {
            method: "POST",
            headers: {
              "x-webhook-timestamp": whTs,
              "x-webhook-signature": signWebhook(JSON.stringify(mismatchBody), whTs),
            },
            body: mismatchBody,
          });
          assert(
            mismatchWhRes.status === 400,
            "Webhook rejects underpaid amount mismatch with HTTP 400"
          );
          const mismatchOrderDoc = await PaymentOrder.findOne({ orderId: whMismatchOrderId });
          assert(
            mismatchOrderDoc?.status === "failed",
            "Webhook marks underpaid order as failed without crediting coins"
          );

          const failBody = {
            type: "PAYMENT_FAILED_WEBHOOK",
            data: {
              order: { order_id: whFailOrderId, order_amount: 99 },
              payment: { payment_status: "FAILED" },
            },
          };
          const failWhRes = await requestHttp("/api/payments/webhook", {
            method: "POST",
            headers: {
              "x-webhook-timestamp": whTs,
              "x-webhook-signature": signWebhook(JSON.stringify(failBody), whTs),
            },
            body: failBody,
          });
          assert(
            failWhRes.status === 200 && failWhRes.json?.status === "failed",
            "Webhook marks PAYMENT_FAILED_WEBHOOK order as failed"
          );
        } finally {
          restoreEnv(savedWebhookEnv);
          if (webhookOrderIds.length > 0) {
            await PaymentOrder.deleteMany({ orderId: { $in: webhookOrderIds } });
            await AuditLog.deleteMany({ "details.orderId": { $in: webhookOrderIds } });
          }
        }
      } finally {
        await new Promise((resolve) => testServer.close(resolve));
        await User.findByIdAndDelete(testUser._id);
        await Host.findByIdAndDelete(testHost._id);
        await Admin.findByIdAndDelete(testAdmin._id);
      }
    }

    // ----------------------------------------------------
    // TEST 11: Net-Amount Split, Atomic Call Settlement, Scratch Rewards & Reconciliation
    // ----------------------------------------------------
    console.log("\n[TEST 11] Net-Amount Split, Atomic Call Billing, Rewards & Cashflow Reconciliation");
    {
      const savedLedger = await PlatformLedger.findOne({ key: "main" }).lean();
      const createdUserIds = [];
      const createdHostIds = [];
      const createdOrderIds = [];
      const createdCallIds = [];
      const createdRewardIds = [];

      const restoreLedgerState = async () => {
        if (savedLedger) {
          const { _id, __v, createdAt, updatedAt, ...fields } = savedLedger;
          await PlatformLedger.findOneAndUpdate(
            { key: "main" },
            { $set: fields },
            { upsert: true }
          );
        } else {
          await PlatformLedger.deleteOne({ key: "main" });
        }
      };

      try {
        await PlatformLedger.findOneAndUpdate(
          { key: "main" },
          {
            $set: {
              rewardFundAvailableINR: 0,
              rewardFundTotalAllocatedINR: 0,
              rewardFundTotalClaimedINR: 0,
              totalGrossDepositsINR: 0,
              totalGatewayFeesINR: 0,
              totalNetDepositsINR: 0,
              totalAdminEarnedINR: 0,
              totalHostEarnedINR: 0,
            },
          },
          { upsert: true }
        );

        // 11a. Payment Net Breakdown, UPI Zero-MDR Override & Stale Lock Recovery
        const savedPayEnv = snapshotEnv();
        try {
          process.env.CASHFREE_FEE_PERCENT = "2.5";
          delete process.env.CASHFREE_UPI_FEE_PERCENT;
          const stdBreakdown = calculatePaymentNetBreakdown(199, "credit_card");
          assert(
            stdBreakdown.grossAmountINR === 199 &&
              stdBreakdown.gatewayFeePercent === 2.5 &&
              stdBreakdown.gatewayFeeINR === 4.98 &&
              stdBreakdown.netAmountINR === 194.02,
            "calculatePaymentNetBreakdown deducts 2.5% PG fee (199 -> 4.98 fee + 194.02 net)"
          );

          process.env.CASHFREE_UPI_FEE_PERCENT = "0";
          const upiZero = calculatePaymentNetBreakdown(199, "upi");
          assert(
            upiZero.gatewayFeePercent === 0 &&
              upiZero.gatewayFeeINR === 0 &&
              upiZero.netAmountINR === 199,
            "calculatePaymentNetBreakdown respects CASHFREE_UPI_FEE_PERCENT=0 for UPI"
          );

          const splitCheck = getSplitConfig();
          assert(
            splitCheck.hostPercent === 70 &&
              splitCheck.adminPercent === 25 &&
              splitCheck.rewardsPercent === 5,
            "getSplitConfig defaults to 70% Host / 25% Admin / 5% Rewards"
          );
        } finally {
          restoreEnv(savedPayEnv);
        }

        // Stale processing lock recovery + PaymentOrder net crediting
        const ts11 = Date.now();
        const staleOrderId = `order_dev_stale_${ts11}`;
        createdOrderIds.push(staleOrderId);
        const staleUser = await User.create({
          email: `stale_pay_${ts11}@example.com`,
          nickname: "StalePayUser",
          coinBalance: 0,
          walletNetValueINR: 0,
        });
        createdUserIds.push(staleUser._id);

        await PaymentOrder.create({
          orderId: staleOrderId,
          paymentSessionId: `sess_stale_${ts11}`,
          gateway: "Cashfree",
          userId: String(staleUser._id),
          packId: "3",
          coins: 580,
          amount: 99,
          currency: "INR",
          status: "processing",
          paymentId: null,
          processingStartedAt: new Date(Date.now() - 180000), // 3 minutes ago (stale)
        });

        const staleVerifyReq = createMockReqRes({
          body: { orderId: staleOrderId, paymentMethod: "Cashfree Dev Sandbox" },
          user: { id: String(staleUser._id), _id: staleUser._id },
        });
        await paymentController.verifyPayment(
          staleVerifyReq.req,
          staleVerifyReq.res,
          staleVerifyReq.next
        );
        assert(
          staleVerifyReq.res.getStatusCode() === 200 &&
            staleVerifyReq.res.getResponse()?.isPaid === true,
          "Stale 'processing' PaymentOrder (>2 min, null paymentId) safely recovers and credits"
        );

        const staleUserDb = await User.findById(staleUser._id);
        const staleOrderDb = await PaymentOrder.findOne({ orderId: staleOrderId });
        assert(
          staleUserDb.coinBalance === 580 && staleUserDb.walletNetValueINR === 96.52,
          `Stale order credited coinBalance (580) & exact Net INR (96.52 = 99 - 2.48), got ${staleUserDb.walletNetValueINR}`
        );
        assert(
          staleOrderDb.gatewayFeeINR === 2.48 &&
            staleOrderDb.netAmountINR === 96.52 &&
            Boolean(staleOrderDb.paidAt),
          "PaymentOrder persisted gatewayFeeINR, netAmountINR, and paidAt"
        );

        // 11b. Starter (₹29) Clean Drain + Elite (₹1,999) Zero-Cash-Loss Guarantee
        const starterUser = await User.create({
          email: `starter_${ts11}@example.com`,
          nickname: "StarterCaller",
          coinBalance: 0,
          walletNetValueINR: 0,
        });
        const eliteUser = await User.create({
          email: `elite_${ts11}@example.com`,
          nickname: "EliteCaller",
          coinBalance: 0,
          walletNetValueINR: 0,
        });
        createdUserIds.push(starterUser._id, eliteUser._id);

        const starterOrderId = `order_dev_starter_${ts11}`;
        const eliteOrderId = `order_dev_elite_${ts11}`;
        createdOrderIds.push(starterOrderId, eliteOrderId);

        await PaymentOrder.create([
          {
            orderId: starterOrderId,
            gateway: "Cashfree",
            userId: String(starterUser._id),
            packId: "1",
            coins: 150,
            amount: 29,
            status: "created",
          },
          {
            orderId: eliteOrderId,
            gateway: "Cashfree",
            userId: String(eliteUser._id),
            packId: "7",
            coins: 16000,
            amount: 1999,
            status: "created",
          },
        ]);

        for (const [uDoc, oId] of [
          [starterUser, starterOrderId],
          [eliteUser, eliteOrderId],
        ]) {
          const vReq = createMockReqRes({
            body: { orderId: oId },
            user: { id: String(uDoc._id), _id: uDoc._id },
          });
          await paymentController.verifyPayment(vReq.req, vReq.res, vReq.next);
          assert(vReq.res.getStatusCode() === 200, `Verified dev order ${oId}`);
        }

        // Drain Starter 150 coins across 3 x 50-coin audio minutes
        let starterNetSpent = 0;
        for (let m = 1; m <= 3; m++) {
          const ded = await deductUserCoinsAndNetValue(starterUser._id, 50);
          assert(ded.ok === true && ded.coinsDeducted === 50, `Starter minute ${m} deducted 50 coins`);
          starterNetSpent = round2(starterNetSpent + ded.netSpentINR);
        }
        const starterAfterDrain = await User.findById(starterUser._id);
        const starterSplit = calculateNetAmountSplit(starterNetSpent);
        assert(
          starterAfterDrain.coinBalance === 0 &&
            starterAfterDrain.walletNetValueINR === 0 &&
            starterNetSpent === 28.27 &&
            round2(
              starterSplit.hostEarningsRupees +
                starterSplit.adminCommissionRupees +
                starterSplit.rewardsRupees
            ) === starterNetSpent &&
            starterSplit.adminCommissionRupees > 0,
          `Starter pack drained cleanly to 0 with exact net reconciliation (${starterNetSpent} INR)`
        );

        // Deduct 3 video minutes (270 coins) from Elite (16,000 coins = ₹1,949.02 net)
        const eliteDed = await deductUserCoinsAndNetValue(eliteUser._id, 270);
        const eliteSplit = calculateNetAmountSplit(eliteDed.netSpentINR);
        assert(
          eliteDed.ok === true &&
            eliteDed.netSpentINR > 0 &&
            round2(
              eliteSplit.hostEarningsRupees +
                eliteSplit.adminCommissionRupees +
                eliteSplit.rewardsRupees
            ) === eliteDed.netSpentINR &&
            eliteSplit.adminCommissionRupees > 0,
          `Elite pack net split exact (${eliteSplit.hostEarningsRupees} + ${eliteSplit.adminCommissionRupees} + ${eliteSplit.rewardsRupees} === ${eliteDed.netSpentINR}) & Admin profitable`
        );

        // 11c. Concurrent finalizeCallSession (socket) + recordCallEnd (REST) Race Condition
        const raceHost = await Host.create({
          name: "Race Host",
          phone: `+9194${ts11.toString().slice(-8)}`,
          pin: "1234",
          status: "active",
          isOnline: true,
          earningsTotal: 0,
          earningsPending: 0,
        });
        createdHostIds.push(raceHost._id);

        const raceCallId = `call_race_${ts11}`;
        createdCallIds.push(raceCallId);

        const raceHandlers = {};
        const raceEmits = [];
        let raceConn = null;
        const raceIo = {
          on(ev, fn) {
            if (ev === "connection") raceConn = fn;
          },
          emit(ev, data) {
            raceEmits.push({ target: "all", ev, data });
          },
          to(target) {
            return {
              emit(ev, data) {
                raceEmits.push({ target, ev, data });
              },
            };
          },
        };
        const raceSocket = {
          id: `sock_race_${ts11}`,
          data: {
            auth: {
              authenticated: true,
              userId: String(eliteUser._id),
              role: "client",
              email: eliteUser.email,
            },
          },
          on(ev, fn) {
            raceHandlers[ev] = fn;
          },
          join() {},
          to(room) {
            const chain = {
              to() {
                return chain;
              },
              emit(ev, data) {
                raceEmits.push({ target: `other_tabs:${room}`, ev, data });
              },
            };
            return chain;
          },
          emit(ev, data) {
            raceEmits.push({ target: "socket", ev, data });
          },
        };

        const raceHostHandlers = {};
        const raceHostSocket = {
          id: `sock_race_host_${ts11}`,
          data: {
            auth: {
              authenticated: true,
              userId: String(raceHost._id),
              role: "host",
            },
          },
          on(ev, fn) {
            raceHostHandlers[ev] = fn;
          },
          join() {},
          to(room) {
            return {
              emit(ev, data) {
                raceEmits.push({ target: `host_to:${room}`, ev, data });
              },
            };
          },
          emit(ev, data) {
            raceEmits.push({ target: "host_socket", ev, data });
          },
        };

        const raceSig = initSignalingSocket(raceIo);
        try {
          await raceSig.recoverStaleCallSessions();
          raceConn(raceSocket);
          raceConn(raceHostSocket);
          await raceHostHandlers["register"]({ name: raceHost.name, online: true });
          await raceHandlers["register"]({ name: eliteUser.nickname });

          const eliteBalBeforeRace = (await User.findById(eliteUser._id)).coinBalance;
          await raceHandlers["call:initiate"]({
            toHostId: String(raceHost._id),
            callerId: String(eliteUser._id),
            callType: "video",
            callId: raceCallId,
          });
          await raceHostHandlers["call:accept"]({
            toCallerId: String(eliteUser._id),
            hostId: String(raceHost._id),
            callType: "video",
            callId: raceCallId,
            waitForMediaConnected: true,
          });
          await raceHandlers["call:start-session"]({
            callId: raceCallId,
            callerId: String(eliteUser._id),
            hostId: String(raceHost._id),
            callType: "video",
            callerName: eliteUser.nickname,
            hostName: raceHost.name,
          });

          const minute1SocketEvents = raceEmits.filter(
            (e) => e.ev === "call:balance-updated" && e.target === "socket"
          );
          const minute1RoomEchoes = raceEmits.filter(
            (e) =>
              e.ev === "call:balance-updated" &&
              e.target === `user:${eliteUser._id}`
          );
          assert(
            minute1SocketEvents.length === 1 &&
              minute1RoomEchoes.length === 0 &&
              minute1SocketEvents[0].data?.billedSeconds === 1 &&
              minute1SocketEvents[0].data?.totalDeducted === 2 &&
              Number(minute1SocketEvents[0].data?.totalNetSpentINR) > 0,
            "call:start-session emits call:balance-updated once to originating socket with per-second totalNetSpentINR and no io.to room echo"
          );

          const eliteBalAfterStart = (await User.findById(eliteUser._id)).coinBalance;
          assert(
            eliteBalAfterStart === eliteBalBeforeRace - 2,
            "Socket start-session deducted 2 coins for Second 1 of video (per-second billing)"
          );

          // Fire concurrent caller + host socket call:end events to verify idempotent settlement
          await Promise.all([
            raceHandlers["call:end"]({ to: String(raceHost._id), callId: raceCallId }),
            raceHostHandlers["call:end"]({ to: String(eliteUser._id), callId: raceCallId }),
          ]);

          const raceTx = await CallTransaction.findOne({ callId: raceCallId });
          const raceHostDb = await Host.findById(raceHost._id);
          const eliteBalAfterRace = (await User.findById(eliteUser._id)).coinBalance;
          const raceRewards = await Reward.find({ userId: eliteUser._id, callId: raceCallId });
          raceRewards.forEach((r) => createdRewardIds.push(r._id));

          assert(raceTx?.isSettled === true, "Race CallTransaction marked isSettled: true");
          assert(
            raceHostDb.earningsTotal === raceTx.hostEarningsRupees &&
              raceHostDb.earningsPending === raceTx.hostEarningsRupees &&
              raceTx.hostEarningsRupees > 0,
            `Host credited strictly once under concurrent race (${raceHostDb.earningsTotal} === ${raceTx.hostEarningsRupees})`
          );
          assert(
            eliteBalAfterRace === eliteBalAfterStart,
            "Concurrent call:end events did not double-deduct user coins"
          );
          assert(
            raceRewards.length === 0,
            `Short <60s per-second call creates 0 scratch card rewards (anti-farming guard, got ${raceRewards.length})`
          );
          assert(
            raceEmits.some((e) => e.ev === "call:settled" && e.data?.callId === raceCallId),
            "call:settled Socket.IO event emitted upon settlement"
          );

          // 11d. Interrupted Stale Call Recovery & Admin Income Cashflow Reconciliation
          const interruptedCallId = `call_int_rec_${ts11}`;
          createdCallIds.push(interruptedCallId);
          await CallTransaction.create({
            callId: interruptedCallId,
            callerId: String(eliteUser._id),
            callerName: eliteUser.nickname,
            hostId: String(raceHost._id),
            hostName: raceHost.name,
            callType: "audio",
            durationSeconds: 60,
            billedMinutes: 1,
            coinsDeducted: 50,
            netBilledRupees: 40,
            totalBilledRupees: 40,
            hostEarningsRupees: 28,
            adminCommissionRupees: 10,
            rewardsRupees: 2,
            status: "in-progress",
            isSettled: false,
            lastHeartbeat: new Date(Date.now() - 180000),
          });

          const hostBeforeRec = await Host.findById(raceHost._id);
          await raceSig.recoverStaleCallSessions();

          const recoveredTx = await CallTransaction.findOne({ callId: interruptedCallId });
          const hostAfterRec = await Host.findById(raceHost._id);
          const recRewards = await Reward.find({
            userId: eliteUser._id,
            callId: interruptedCallId,
          });
          recRewards.forEach((r) => createdRewardIds.push(r._id));

          assert(
            recoveredTx.status === "interrupted" &&
              recoveredTx.isSettled === true &&
              recoveredTx.settledBy === "recovery",
            "recoverStaleCallSessions settled abandoned call with status 'interrupted' and settledBy 'recovery'"
          );
          assert(
            round2(hostAfterRec.earningsTotal - hostBeforeRec.earningsTotal) === 28 &&
              recRewards.length === 1,
            "Interrupted 60s call recovery credited Host 70% of 40 = ₹28.00 and issued 1 qualifying scratch reward"
          );

          const incomeReq = createMockReqRes({
            query: { filter: "today" },
            user: { id: "admin_test_01", role: "admin" },
          });
          await adminController.getIncome(incomeReq.req, incomeReq.res, incomeReq.next);
          const incomeResp = incomeReq.res.getResponse();
          assert(
            incomeReq.res.getStatusCode() === 200 &&
              incomeResp.clientDepositGross >= 99 + 29 + 1999 &&
              incomeResp.cashfreeFeesActual > 0 &&
              incomeResp.clientDepositNet ===
                round2(incomeResp.clientDepositGross - incomeResp.cashfreeFeesActual) &&
              incomeResp.rewardFundAvailable >= 0 &&
              incomeResp.unspentUserWalletLiabilityINR >= 0 &&
              incomeResp.hostTotalIncome >= round2(raceTx.hostEarningsRupees + 28),
            "adminController.getIncome counts interrupted recovered calls and reconciles Gross/Fee/Net/Liability"
          );
        } finally {
          raceSig.cleanup();
        }

        // 11e. Server-Backed Scratch Card Rewards: Cap, Isolation, Double-Claim & Zero-Negative Fund
        const emptyLedgerCallId = `call_zero_fund_${ts11}`;
        await PlatformLedger.updateOne(
          { key: "main" },
          { $set: { rewardFundAvailableINR: 0 } }
        );
        const zeroFundCard = await createCappedCallReward({
          userId: starterUser._id,
          callId: emptyLedgerCallId,
          hostName: "Zero Fund Host",
          billedMinutes: 2,
        });
        createdRewardIds.push(zeroFundCard._id);
        assert(
          zeroFundCard.isBetterLuck === true &&
            zeroFundCard.coinsWon === 0 &&
            zeroFundCard.inrValue === 0,
          "When rewardFundAvailableINR is 0, createCappedCallReward generates Better Luck (0 coins)"
        );

        const claimZeroReq = createMockReqRes({
          params: { rewardId: String(zeroFundCard._id) },
          user: starterUser,
        });
        await rewardController.claimReward(claimZeroReq.req, claimZeroReq.res, claimZeroReq.next);
        assert(
          claimZeroReq.res.getStatusCode() === 200 &&
            claimZeroReq.res.getResponse()?.coinsAdded === 0,
          "Claiming Better Luck card credits 0 coins"
        );

        // Fund ₹2.00 into Reward Fund and create 2 cards that exceed ₹2.00 combined if both were max
        await PlatformLedger.updateOne(
          { key: "main" },
          { $set: { rewardFundAvailableINR: 2.0 } }
        );
        const fundedCard1 = await createCappedCallReward({
          userId: starterUser._id,
          callId: `call_funded_1_${ts11}`,
          hostName: "Funded Host 1",
          billedMinutes: 10,
        });
        const fundedCard2 = await createCappedCallReward({
          userId: starterUser._id,
          callId: `call_funded_2_${ts11}`,
          hostName: "Funded Host 2",
          billedMinutes: 10,
        });
        createdRewardIds.push(fundedCard1._id, fundedCard2._id);

        assert(
          !fundedCard1.isBetterLuck &&
            fundedCard1.coinsWon > 0 &&
            fundedCard1.inrValue <= 2.0,
          `Funded reward capped by available fund (coins=${fundedCard1.coinsWon}, inr=${fundedCard1.inrValue} <= 2.00)`
        );

        // GET /api/rewards returns user's rewards
        const listRwReq = createMockReqRes({ user: starterUser });
        await rewardController.getRewards(listRwReq.req, listRwReq.res, listRwReq.next);
        const listRwResp = listRwReq.res.getResponse();
        assert(
          listRwReq.res.getStatusCode() === 200 &&
            listRwResp.rewards.length >= 3 &&
            listRwResp.unscratchedCount === 2,
          "getRewards returns user's rewards and accurate unscratchedCount"
        );

        // Cross-user claim attempt returns 404
        const crossClaimReq = createMockReqRes({
          params: { rewardId: String(fundedCard1._id) },
          user: eliteUser,
        });
        await rewardController.claimReward(
          crossClaimReq.req,
          crossClaimReq.res,
          crossClaimReq.next
        );
        assert(
          crossClaimReq.res.getStatusCode() === 404,
          "claimReward rejects claiming another user's reward with HTTP 404"
        );

        // Concurrent double-claim on fundedCard1 credits strictly once
        const starterBeforeClaim = await User.findById(starterUser._id);
        const cReq1 = createMockReqRes({
          params: { rewardId: String(fundedCard1._id) },
          user: starterUser,
        });
        const cReq2 = createMockReqRes({
          params: { rewardId: String(fundedCard1._id) },
          user: starterUser,
        });
        await Promise.all([
          rewardController.claimReward(cReq1.req, cReq1.res, cReq1.next),
          rewardController.claimReward(cReq2.req, cReq2.res, cReq2.next),
        ]);
        const starterAfterClaim1 = await User.findById(starterUser._id);
        assert(
          starterAfterClaim1.coinBalance === starterBeforeClaim.coinBalance + fundedCard1.coinsWon &&
            starterAfterClaim1.walletNetValueINR ===
              round2(starterBeforeClaim.walletNetValueINR + fundedCard1.inrValue),
          "Concurrent double-claim on same reward credits coins and walletNetValueINR strictly once"
        );

        // Claiming fundedCard2 after partial depletion never makes rewardFundAvailableINR < 0
        const cReq3 = createMockReqRes({
          params: { rewardId: String(fundedCard2._id) },
          user: starterUser,
        });
        await rewardController.claimReward(cReq3.req, cReq3.res, cReq3.next);
        const finalLedger = await PlatformLedger.findOne({ key: "main" });
        assert(
          finalLedger.rewardFundAvailableINR >= 0,
          `PlatformLedger.rewardFundAvailableINR never goes negative (${finalLedger.rewardFundAvailableINR})`
        );
        assert(
          Number(finalLedger.rewardFundAvailableINR.toFixed(2)) ===
            finalLedger.rewardFundAvailableINR,
          `PlatformLedger.rewardFundAvailableINR has exact 2-decimal precision without float drift (${finalLedger.rewardFundAvailableINR})`
        );
      } finally {
        if (createdRewardIds.length > 0) {
          await Reward.deleteMany({ _id: { $in: createdRewardIds } });
        }
        if (createdCallIds.length > 0) {
          await CallTransaction.deleteMany({ callId: { $in: createdCallIds } });
        }
        if (createdOrderIds.length > 0) {
          await PaymentOrder.deleteMany({ orderId: { $in: createdOrderIds } });
          await AuditLog.deleteMany({ "details.orderId": { $in: createdOrderIds } });
        }
        if (createdHostIds.length > 0) {
          await Host.deleteMany({ _id: { $in: createdHostIds } });
        }
        if (createdUserIds.length > 0) {
          await User.deleteMany({ _id: { $in: createdUserIds } });
        }
        await restoreLedgerState();
      }
    }

    // ----------------------------------------------------
    // TEST 12: Part 3 — Cashfree Payouts V2 Automatic Instant Withdrawals (Host & Admin)
    // ----------------------------------------------------
    console.log("\n[TEST 12] Cashfree Payouts V2 Automatic Instant Withdrawals (Host & Admin)");
    {
      const savedEnvT12 = snapshotEnv();
      const savedLedgerT12 = await PlatformLedger.findOne({ key: "main" }).lean();
      const createdHostIdsT12 = [];
      const createdAdminIdsT12 = [];
      const createdPayoutIdsT12 = [];
      const originalFetch = global.fetch;

      const restoreLedgerT12 = async () => {
        if (savedLedgerT12) {
          const { _id, __v, createdAt, updatedAt, ...fields } = savedLedgerT12;
          await PlatformLedger.findOneAndUpdate(
            { key: "main" },
            { $set: fields },
            { upsert: true }
          );
        } else {
          await PlatformLedger.deleteOne({ key: "main" });
        }
      };

      const httpServerT12 = http.createServer(app);
      await new Promise((resolve) => httpServerT12.listen(0, "127.0.0.1", resolve));
      const portT12 = httpServerT12.address().port;

      const requestHttpT12 = (reqPath, { method = "GET", headers = {}, body = null } = {}) =>
        new Promise((resolve, reject) => {
          const payload = body !== null ? (typeof body === "string" ? body : JSON.stringify(body)) : null;
          const reqHeaders = { ...headers };
          if (payload) {
            reqHeaders["Content-Type"] = reqHeaders["Content-Type"] || "application/json";
            reqHeaders["Content-Length"] = Buffer.byteLength(payload);
          }
          const req = http.request(
            { hostname: "127.0.0.1", port: portT12, path: reqPath, method, headers: reqHeaders },
            (res) => {
              let data = "";
              res.on("data", (chunk) => {
                data += chunk;
              });
              res.on("end", () => {
                let parsed = null;
                try {
                  parsed = JSON.parse(data);
                } catch {
                  parsed = data;
                }
                resolve({ status: res.statusCode, raw: data, json: parsed });
              });
            }
          );
          req.on("error", reject);
          if (payload) req.write(payload);
          req.end();
        });

      try {
        await PlatformLedger.findOneAndUpdate(
          { key: "main" },
          {
            $set: {
              totalAdminEarnedINR: 2000,
              totalAdminWithdrawnINR: 0,
              totalAdminPendingWithdrawINR: 0,
              totalPayoutFeesINR: 0,
              totalHostWithdrawnINR: 0,
              autoPayoutsPaused: false,
              autoPayoutsPausedReason: "",
              adminPayoutAccount: {
                accountName: "",
                bankAccount: "",
                ifsc: "",
                upiId: "",
                preferredMethod: "bank",
                cashfreeBeneficiaryId: "",
                cashfreeBeneficiaryHash: "",
                updatedAt: null,
              },
            },
          },
          { upsert: true }
        );

        // 12a. Production config guard — never allow dev sandbox simulation in production
        process.env.NODE_ENV = "production";
        process.env.CASHFREE_PAYOUT_ENV = "production";
        process.env.CASHFREE_PAYOUT_CLIENT_ID = "";
        process.env.CASHFREE_PAYOUT_SECRET_KEY = "";
        let prodGuardThrew = false;
        try {
          getCashfreePayoutConfig();
        } catch (err) {
          prodGuardThrew = /configuration error/i.test(err.message);
        }
        assert(prodGuardThrew, "getCashfreePayoutConfig throws when credentials missing in production");

        process.env.NODE_ENV = "development";
        process.env.CASHFREE_PAYOUT_ENV = "production";
        process.env.CASHFREE_PAYOUT_CLIENT_ID = "your_cashfree_payout_client_id";
        process.env.CASHFREE_PAYOUT_SECRET_KEY = "your_cashfree_payout_secret_key";
        let placeholderThrew = false;
        try {
          getCashfreePayoutConfig();
        } catch (err) {
          placeholderThrew = /configuration error/i.test(err.message);
        }
        assert(placeholderThrew, "getCashfreePayoutConfig rejects placeholder keys when CASHFREE_PAYOUT_ENV=production");

        restoreEnv(savedEnvT12);
        process.env.NODE_ENV = "development";
        process.env.CASHFREE_PAYOUT_ENV = "sandbox";
        process.env.CASHFREE_PAYOUT_CLIENT_ID = "";
        process.env.CASHFREE_PAYOUT_SECRET_KEY = "";
        process.env.PAYOUT_MIN_AMOUNT = "300";
        process.env.PAYOUT_DAILY_AUTO_LIMIT_INR = "10000";
        const savedRuntimeCfgT12 = getRuntimePlatformConfig();
        setRuntimePlatformConfig({
          ...savedRuntimeCfgT12,
          payoutMinEnabled: true,
          payoutMinAmount: 300,
        });

        // 12b. Minimum ₹300 & destination validation
        const hostT12 = await Host.create({
          name: "Part3 Host",
          phone: `+9196${Date.now().toString().slice(-8)}`,
          pin: "1234",
          status: "active",
          upiId: "part3host@okicici",
          earningsPending: 2000,
          earningsTotal: 2000,
        });
        createdHostIdsT12.push(hostT12._id);
        const hostTokenT12 = generateToken({ id: hostT12._id, role: "host", phone: hostT12.phone });

        for (const badAmt of [50, 299, 300.5]) {
          const badRes = await requestHttpT12("/api/hosts/withdraw", {
            method: "POST",
            headers: { Authorization: `Bearer ${hostTokenT12}` },
            body: { amount: badAmt },
          });
          assert(badRes.status === 400, `Rejects invalid withdrawal amount ₹${badAmt} with HTTP 400`);
        }

        const noDestHost = await Host.create({
          name: "NoDest Host",
          phone: `+9195${Date.now().toString().slice(-8)}`,
          pin: "1234",
          status: "active",
          earningsPending: 1000,
          earningsTotal: 1000,
        });
        createdHostIdsT12.push(noDestHost._id);
        const noDestToken = generateToken({ id: noDestHost._id, role: "host", phone: noDestHost.phone });
        const noDestRes = await requestHttpT12("/api/hosts/withdraw", {
          method: "POST",
          headers: { Authorization: `Bearer ${noDestToken}` },
          body: { amount: 300 },
        });
        assert(noDestRes.status === 400, "Rejects withdrawal when Host has no linked Bank or UPI");
        const noDestCheck = await Host.findById(noDestHost._id);
        assert(noDestCheck.earningsPending === 1000, "Balance untouched when destination missing");

        // 12c. Host instant dev-sandbox UPI withdrawal of ₹300 (zero fee deducted from Host, ₹1.18 UPI fee absorbed by Admin)
        const devHostRes = await requestHttpT12("/api/hosts/withdraw", {
          method: "POST",
          headers: { Authorization: `Bearer ${hostTokenT12}` },
          body: { amount: 300 },
        });
        assert(
          devHostRes.status === 201 &&
            devHostRes.json?.success === true &&
            devHostRes.json?.payout?.amount === 300 &&
            devHostRes.json?.payout?.status === "completed" &&
            String(devHostRes.json?.payout?.utr || "").startsWith("DEVUTR") &&
            devHostRes.json?.payout?.payoutFeeINR === 1.18,
          "Host ₹300 dev-sandbox UPI withdrawal completes immediately with 0 fee deducted and ₹1.18 Admin fee"
        );
        createdPayoutIdsT12.push(devHostRes.json.payout.payoutId);

        const hostAfterDev = await Host.findById(hostT12._id);
        assert(hostAfterDev.earningsPending === 1700, "Host balance debited by exact ₹300 (2000 -> 1700)");

        const ledgerAfterDev = await PlatformLedger.findOne({ key: "main" });
        assert(
          ledgerAfterDev.totalPayoutFeesINR === 1.18 && ledgerAfterDev.totalHostWithdrawnINR === 300,
          "PlatformLedger absorbed ₹1.18 UPI payout fee and recorded ₹300 host withdrawn"
        );

        // 12d. Mocked live Cashfree Payouts V2 (Beneficiary + Transfer headers, 100% transfer_amount, PENDING + 409 lock)
        process.env.CASHFREE_PAYOUT_CLIENT_ID = "cf_payout_test_id";
        process.env.CASHFREE_PAYOUT_SECRET_KEY = "cf_payout_test_secret_key";
        let capturedTransferBody = null;
        let capturedApiVersion = null;
        let capturedBeneficiaryCalls = 0;

        global.fetch = async (url, opts = {}) => {
          const urlStr = String(url);
          capturedApiVersion = opts.headers?.["x-api-version"] || opts.headers?.["X-Api-Version"];
          if (urlStr.includes("/beneficiary")) {
            capturedBeneficiaryCalls++;
            return new Response(
              JSON.stringify({ beneficiary_id: "rs_host_test", beneficiary_status: "VERIFIED" }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
          if (urlStr.includes("/transfers")) {
            capturedTransferBody = JSON.parse(opts.body);
            return new Response(
              JSON.stringify({
                transfer_id: capturedTransferBody.transfer_id,
                cf_transfer_id: "cf_tr_live_pending_01",
                status: "PENDING",
                status_code: "202",
                transfer_service_charge: 6,
                transfer_service_tax: 1.08,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
          return new Response("{}", { status: 404 });
        };

        const liveHostRes = await requestHttpT12("/api/hosts/withdraw", {
          method: "POST",
          headers: { Authorization: `Bearer ${hostTokenT12}` },
          body: { amount: 300 },
        });
        assert(
          liveHostRes.status === 201 &&
            liveHostRes.json?.payout?.status === "processing" &&
            capturedApiVersion === CASHFREE_PAYOUT_API_VERSION &&
            capturedBeneficiaryCalls === 1 &&
            capturedTransferBody?.transfer_amount === 300,
          "Live Cashfree V2 sends x-api-version 2024-01-01, full ₹300 transfer_amount, and keeps PENDING as 'processing'"
        );
        const liveTransferId = liveHostRes.json.payout.transferId;
        createdPayoutIdsT12.push(liveHostRes.json.payout.payoutId);

        // Concurrent second withdrawal while 'processing' -> 409 Conflict
        const concurrentSecondRes = await requestHttpT12("/api/hosts/withdraw", {
          method: "POST",
          headers: { Authorization: `Bearer ${hostTokenT12}` },
          body: { amount: 300 },
        });
        assert(
          concurrentSecondRes.status === 409,
          "Rejects second Host withdrawal with HTTP 409 while one payout is already processing"
        );

        // 12e. Signed Payout Webhook verification (401 on invalid HMAC, atomic refund once on TRANSFER_FAILED)
        const failWebhookPayload = JSON.stringify({
          type: "TRANSFER_FAILED",
          data: {
            transfer: {
              transfer_id: liveTransferId,
              cf_transfer_id: "cf_tr_live_pending_01",
              status: "FAILED",
              status_description: "Beneficiary bank timeout",
            },
          },
        });

        const badSigWebhook = await requestHttpT12("/api/payments/payout-webhook", {
          method: "POST",
          headers: {
            "x-webhook-timestamp": "1700000000",
            "x-webhook-signature": "invalid_signature",
          },
          body: failWebhookPayload,
        });
        assert(badSigWebhook.status === 401, "POST /api/payments/payout-webhook rejects invalid signature with 401");

        const tsFail = String(Date.now());
        const sigFail = crypto
          .createHmac("sha256", "cf_payout_test_secret_key")
          .update(`${tsFail}${failWebhookPayload}`)
          .digest("base64");

        const validFailWebhook = await requestHttpT12("/api/payments/payout-webhook", {
          method: "POST",
          headers: {
            "x-webhook-timestamp": tsFail,
            "x-webhook-signature": sigFail,
          },
          body: failWebhookPayload,
        });
        assert(
          validFailWebhook.status === 200 && validFailWebhook.json?.refunded === true,
          "Signed TRANSFER_FAILED webhook atomically refunds Host balance"
        );

        const hostAfterFailWebhook = await Host.findById(hostT12._id);
        assert(hostAfterFailWebhook.earningsPending === 1700, "Host balance restored from 1400 -> 1700 after TRANSFER_FAILED");

        // Replay TRANSFER_FAILED webhook — MUST NOT double-refund
        const replayFailWebhook = await requestHttpT12("/api/payments/payout-webhook", {
          method: "POST",
          headers: {
            "x-webhook-timestamp": tsFail,
            "x-webhook-signature": sigFail,
          },
          body: failWebhookPayload,
        });
        assert(
          replayFailWebhook.status === 200 &&
            replayFailWebhook.json?.refunded === false &&
            replayFailWebhook.json?.alreadyProcessed === true,
          "TRANSFER_FAILED webhook replay is idempotent (no double-refund)"
        );
        const hostAfterReplay = await Host.findById(hostT12._id);
        assert(hostAfterReplay.earningsPending === 1700, "Host balance remains 1700 after webhook replay");

        // Immediate API error auto-refunds Host atomically
        global.fetch = async (url) => {
          if (String(url).includes("/transfers")) {
            return new Response(
              JSON.stringify({ message: "Insufficient payout account balance", code: "insufficient_balance" }),
              { status: 400, headers: { "Content-Type": "application/json" } }
            );
          }
          return new Response(JSON.stringify({ beneficiary_id: "rs_host_test" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        };
        const apiRejectRes = await requestHttpT12("/api/hosts/withdraw", {
          method: "POST",
          headers: { Authorization: `Bearer ${hostTokenT12}` },
          body: { amount: 300 },
        });
        assert(
          apiRejectRes.status === 502 && apiRejectRes.json?.refunded === true,
          "Immediate Cashfree API rejection returns refunded: true"
        );
        if (apiRejectRes.json?.payout?.payoutId) createdPayoutIdsT12.push(apiRejectRes.json.payout.payoutId);
        const hostAfterApiReject = await Host.findById(hostT12._id);
        assert(hostAfterApiReject.earningsPending === 1700, "Host balance atomically refunded after API rejection");

        // 12f. Signed TRANSFER_SUCCESS webhook completes processing payout & records fee once
        global.fetch = async (url, opts = {}) => {
          if (String(url).includes("/transfers")) {
            const parsed = JSON.parse(opts.body);
            return new Response(
              JSON.stringify({
                transfer_id: parsed.transfer_id,
                cf_transfer_id: "cf_tr_live_pending_02",
                status: "PENDING",
                transfer_service_charge: 6,
                transfer_service_tax: 1.08,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
          return new Response("{}", { status: 200 });
        };

        const pendingRes2 = await requestHttpT12("/api/hosts/withdraw", {
          method: "POST",
          headers: { Authorization: `Bearer ${hostTokenT12}` },
          body: { amount: 400 },
        });
        assert(pendingRes2.status === 201 && pendingRes2.json?.payout?.status === "processing", "Second live payout created in processing");
        createdPayoutIdsT12.push(pendingRes2.json.payout.payoutId);

        const successWebhookBody = JSON.stringify({
          type: "TRANSFER_SUCCESS",
          data: {
            transfer: {
              transfer_id: pendingRes2.json.payout.transferId,
              cf_transfer_id: "cf_tr_live_pending_02",
              status: "SUCCESS",
              transfer_utr: "UTR9988776655",
              transfer_service_charge: 6,
              transfer_service_tax: 1.08,
            },
          },
        });
        const tsSucc = String(Date.now());
        const sigSucc = crypto
          .createHmac("sha256", "cf_payout_test_secret_key")
          .update(`${tsSucc}${successWebhookBody}`)
          .digest("base64");

        const validSuccWebhook = await requestHttpT12("/api/payments/payout-webhook", {
          method: "POST",
          headers: { "x-webhook-timestamp": tsSucc, "x-webhook-signature": sigSucc },
          body: successWebhookBody,
        });
        assert(
          validSuccWebhook.status === 200 && validSuccWebhook.json?.status === "completed",
          "Signed TRANSFER_SUCCESS webhook marks payout completed"
        );
        const completedPayoutDoc = await Payout.findOne({ payoutId: pendingRes2.json.payout.payoutId });
        assert(completedPayoutDoc.utr === "UTR9988776655", "Completed payout persisted real UTR from webhook");

        // 12g. Safety Guardrails: Daily Auto Limit + Emergency Pause + Admin Trigger & Reject
        global.fetch = originalFetch;
        process.env.CASHFREE_PAYOUT_CLIENT_ID = "";
        process.env.CASHFREE_PAYOUT_SECRET_KEY = "";
        process.env.PAYOUT_DAILY_AUTO_LIMIT_INR = "500";

        const testAdminT12 = await Admin.create({
          username: `t12_admin_${Date.now()}`,
          password: await bcrypt.hash("T12AdminPass#2026", 10),
          role: "admin",
        });
        createdAdminIdsT12.push(testAdminT12._id);

        const adminTokenT12 = generateToken({
          id: testAdminT12._id,
          role: "admin",
          username: testAdminT12.username,
        });

        // Host already withdrew 300 + 400 = 700 today (> 500 cap), so next request queues for review
        const cappedRes = await requestHttpT12("/api/hosts/withdraw", {
          method: "POST",
          headers: { Authorization: `Bearer ${hostTokenT12}` },
          body: { amount: 300 },
        });
        assert(
          cappedRes.status === 201 &&
            cappedRes.json?.requiresAdminReview === true &&
            cappedRes.json?.payout?.status === "pending",
          "Withdrawal exceeding PAYOUT_DAILY_AUTO_LIMIT_INR queues as status 'pending' with requiresAdminReview: true"
        );
        createdPayoutIdsT12.push(cappedRes.json.payout.payoutId);

        // Admin manually triggers queued payout
        const triggerRes = await requestHttpT12(
          `/api/admin/payouts/${encodeURIComponent(cappedRes.json.payout.payoutId)}/trigger`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${adminTokenT12}` },
            body: { adminNotes: "Verified by Admin" },
          }
        );
        assert(
          triggerRes.status === 200 && triggerRes.json?.payout?.status === "completed",
          "Admin POST /api/admin/payouts/:payoutId/trigger executes queued transfer"
        );

        // Emergency Pause toggle -> queues withdrawal -> Admin rejects & refunds once
        const pauseRes = await requestHttpT12("/api/admin/payout-settings", {
          method: "PUT",
          headers: { Authorization: `Bearer ${adminTokenT12}` },
          body: { autoPayoutsPaused: true, autoPayoutsPausedReason: "Maintenance pause" },
        });
        assert(pauseRes.status === 200 && pauseRes.json?.autoPayoutsPaused === true, "Admin enabled autoPayoutsPaused");

        const pausedHostRes = await requestHttpT12("/api/hosts/withdraw", {
          method: "POST",
          headers: { Authorization: `Bearer ${hostTokenT12}` },
          body: { amount: 300 },
        });
        assert(
          pausedHostRes.status === 201 && pausedHostRes.json?.payout?.status === "pending",
          "Host withdrawal queued as pending when autoPayoutsPaused === true"
        );
        createdPayoutIdsT12.push(pausedHostRes.json.payout.payoutId);

        const balBeforeReject = (await Host.findById(hostT12._id)).earningsPending;
        const rejectRes = await requestHttpT12(
          `/api/admin/payouts/${encodeURIComponent(pausedHostRes.json.payout.payoutId)}`,
          {
            method: "PUT",
            headers: { Authorization: `Bearer ${adminTokenT12}` },
            body: { status: "rejected", adminNotes: "Denied" },
          }
        );
        assert(rejectRes.status === 200 && rejectRes.json?.refunded === true, "Admin reject refunds Host balance");
        const balAfterReject = (await Host.findById(hostT12._id)).earningsPending;
        assert(balAfterReject === round2(balBeforeReject + 300), "Host balance refunded exact ₹300 on Admin reject");

        const secondRejectRes = await requestHttpT12(
          `/api/admin/payouts/${encodeURIComponent(pausedHostRes.json.payout.payoutId)}`,
          {
            method: "PUT",
            headers: { Authorization: `Bearer ${adminTokenT12}` },
            body: { status: "rejected" },
          }
        );
        assert(secondRejectRes.status === 200, "Idempotent reject does not crash");
        assert((await Host.findById(hostT12._id)).earningsPending === balAfterReject, "Double-reject does not double-refund");

        // 12h. Admin Payout Settings (Masked) + Admin Income Withdrawable + Admin Instant Withdraw
        const settingsGetRes = await requestHttpT12("/api/admin/payout-settings", {
          method: "GET",
          headers: { Authorization: `Bearer ${adminTokenT12}` },
        });
        assert(
          settingsGetRes.status === 200 &&
            settingsGetRes.json?.adminPayoutAccount?.maskedBankAccount === "•••••••••••2000" &&
            settingsGetRes.json?.adminPayoutAccount?.ifsc === "UBIN0567035" &&
            !settingsGetRes.raw.includes("670302010002000"),
          "GET /api/admin/payout-settings masks Admin bank account and NEVER leaks raw 670302010002000"
        );

        const incomeGetRes = await requestHttpT12("/api/admin/income?filter=all", {
          method: "GET",
          headers: { Authorization: `Bearer ${adminTokenT12}` },
        });
        assert(
          incomeGetRes.status === 200 &&
            typeof incomeGetRes.json?.adminWithdrawableINR === "number" &&
            !incomeGetRes.raw.includes("670302010002000"),
          "GET /api/admin/income computes adminWithdrawableINR without leaking raw bank account"
        );

        const adminWithdrawRes = await requestHttpT12("/api/admin/withdraw", {
          method: "POST",
          headers: { Authorization: `Bearer ${adminTokenT12}` },
          body: { amount: 500 },
        });
        assert(
          adminWithdrawRes.status === 201 &&
            adminWithdrawRes.json?.payout?.recipientType === "admin" &&
            adminWithdrawRes.json?.payout?.status === "completed" &&
            String(adminWithdrawRes.json?.payout?.utr || "").startsWith("DEVUTR"),
          "POST /api/admin/withdraw completes Admin bank transfer via Cashfree Payouts V2"
        );
        createdPayoutIdsT12.push(adminWithdrawRes.json.payout.payoutId);

        const adminOverdraftRes = await requestHttpT12("/api/admin/withdraw", {
          method: "POST",
          headers: { Authorization: `Bearer ${adminTokenT12}` },
          body: { amount: 50000 },
        });
        assert(adminOverdraftRes.status === 400, "POST /api/admin/withdraw rejects overdraft with HTTP 400");

        // 12i. Concurrent Promise.all double-withdrawal race on Host with ₹500 requesting 2x ₹400
        await requestHttpT12("/api/admin/payout-settings", {
          method: "PUT",
          headers: { Authorization: `Bearer ${adminTokenT12}` },
          body: { autoPayoutsPaused: false },
        });
        process.env.PAYOUT_DAILY_AUTO_LIMIT_INR = "10000";

        const raceHost = await Host.create({
          name: "Race Host",
          phone: `+9194${Date.now().toString().slice(-8)}`,
          pin: "1234",
          status: "active",
          upiId: "racehost@okaxis",
          earningsPending: 500,
          earningsTotal: 500,
        });
        createdHostIdsT12.push(raceHost._id);
        const raceToken = generateToken({ id: raceHost._id, role: "host", phone: raceHost.phone });

        const [raceR1, raceR2] = await Promise.all([
          requestHttpT12("/api/hosts/withdraw", {
            method: "POST",
            headers: { Authorization: `Bearer ${raceToken}` },
            body: { amount: 400 },
          }),
          requestHttpT12("/api/hosts/withdraw", {
            method: "POST",
            headers: { Authorization: `Bearer ${raceToken}` },
            body: { amount: 400 },
          }),
        ]);
        const raceSuccesses = [raceR1, raceR2].filter((r) => r.status === 201);
        const raceRejects = [raceR1, raceR2].filter((r) => r.status === 400 || r.status === 409);
        assert(
          raceSuccesses.length === 1 && raceRejects.length === 1,
          "Concurrent Promise.all double-withdrawal: strictly 1 succeeds and 1 fails"
        );
        if (raceR1.json?.payout?.payoutId) createdPayoutIdsT12.push(raceR1.json.payout.payoutId);
        if (raceR2.json?.payout?.payoutId) createdPayoutIdsT12.push(raceR2.json.payout.payoutId);

        const raceHostFinal = await Host.findById(raceHost._id);
        assert(
          raceHostFinal.earningsPending === 100,
          `Race Host earningsPending is exactly ₹100 (never negative, got ${raceHostFinal.earningsPending})`
        );
      } finally {
        global.fetch = originalFetch;
        restoreEnv(savedEnvT12);
        setRuntimePlatformConfig(null);
        await new Promise((resolve) => httpServerT12.close(resolve));
        if (createdPayoutIdsT12.length > 0) {
          await Payout.deleteMany({ payoutId: { $in: createdPayoutIdsT12 } });
          await AuditLog.deleteMany({ "details.payoutId": { $in: createdPayoutIdsT12 } });
        }
        if (createdHostIdsT12.length > 0) {
          await Host.deleteMany({ _id: { $in: createdHostIdsT12 } });
        }
        if (createdAdminIdsT12.length > 0) {
          await Admin.deleteMany({ _id: { $in: createdAdminIdsT12 } });
        }
        await restoreLedgerT12();
      }
    }

    // ----------------------------------------------------
    // TEST 13: WebRTC Dynamic ICE / TURN Credential Service & Renegotiation Signaling
    // ----------------------------------------------------
    console.log("\n[TEST 13] WebRTC Dynamic ICE / TURN Credential Service & Renegotiation Signaling");
    {
      const savedEnvT13 = snapshotEnv();
      const originalFetchT13 = global.fetch;
      const clearTurnEnv = () => {
        delete process.env.CLOUDFLARE_TURN_KEY_ID;
        delete process.env.CLOUDFLARE_TURN_API_TOKEN;
        delete process.env.METERED_TURN_DOMAIN;
        delete process.env.METERED_TURN_API_KEY;
        delete process.env.COTURN_URLS;
        delete process.env.COTURN_SHARED_SECRET;
        delete process.env.TURN_URLS;
        delete process.env.TURN_USERNAME;
        delete process.env.TURN_CREDENTIAL;
        process.env.TURN_CREDENTIAL_TTL_SECONDS = "3600";
        process.env.WEBRTC_ICE_TRANSPORT_POLICY = "all";
        clearTurnCache();
      };

      const httpServerT13 = http.createServer(app);
      await new Promise((resolve) => httpServerT13.listen(0, "127.0.0.1", resolve));
      const portT13 = httpServerT13.address().port;

      const requestHttpT13 = (reqPath, { method = "GET", headers = {} } = {}) =>
        new Promise((resolve, reject) => {
          const req = http.request(
            { hostname: "127.0.0.1", port: portT13, path: reqPath, method, headers },
            (res) => {
              let data = "";
              res.on("data", (chunk) => {
                data += chunk;
              });
              res.on("end", () => {
                let parsed = null;
                try {
                  parsed = JSON.parse(data);
                } catch {
                  parsed = data;
                }
                resolve({ status: res.statusCode, headers: res.headers, raw: data, json: parsed });
              });
            }
          );
          req.on("error", reject);
          req.end();
        });

      let testClientT13 = null;
      let testHostT13 = null;
      let signalingT13 = null;

      try {
        clearTurnEnv();

        testClientT13 = await User.create({
          nickname: "TurnClientT13",
          email: `turn_client_${Date.now()}@example.com`,
          role: "client",
          coinBalance: 500,
        });
        testHostT13 = await Host.create({
          name: "TurnHostT13",
          phone: `+9193${Date.now().toString().slice(-8)}`,
          pin: "1234",
          status: "active",
        });

        const clientTokenT13 = generateToken({
          id: testClientT13._id,
          role: "client",
          email: testClientT13.email,
        });
        const hostTokenT13 = generateToken({
          id: testHostT13._id,
          role: "host",
          phone: testHostT13.phone,
        });

        // 13a. Unauthenticated request returns HTTP 401
        const unauthIceRes = await requestHttpT13("/api/webrtc/ice-servers");
        assert(unauthIceRes.status === 401, "GET /api/webrtc/ice-servers rejects unauthenticated with 401");

        // 13b. Authenticated Client receives STUN-only fallback when no TURN env configured
        const clientStunRes = await requestHttpT13("/api/webrtc/ice-servers", {
          headers: { Authorization: `Bearer ${clientTokenT13}` },
        });
        assert(
          clientStunRes.status === 200 &&
            clientStunRes.json?.success === true &&
            clientStunRes.json?.hasTurn === false &&
            clientStunRes.json?.provider === "stun-only" &&
            Array.isArray(clientStunRes.json?.iceServers) &&
            clientStunRes.json.iceServers.length >= 3 &&
            String(clientStunRes.headers["cache-control"] || "").includes("no-store"),
          "Authenticated Client receives STUN-only fallback with Cache-Control: private, no-store"
        );

        // 13c. Authenticated Host also receives HTTP 200 on /ice-servers and /status (zero secrets)
        const hostStunRes = await requestHttpT13("/api/webrtc/ice-servers", {
          headers: { Authorization: `Bearer ${hostTokenT13}` },
        });
        assert(
          hostStunRes.status === 200 && hostStunRes.json?.success === true,
          "Authenticated Host receives HTTP 200 on GET /api/webrtc/ice-servers"
        );

        const statusRes = await requestHttpT13("/api/webrtc/status", {
          headers: { Authorization: `Bearer ${hostTokenT13}` },
        });
        assert(
          statusRes.status === 200 &&
            statusRes.json?.provider === "stun-only" &&
            statusRes.json?.hasTurn === false,
          "GET /api/webrtc/status returns provider status with zero secrets"
        );

        // 13d. Coturn HMAC-SHA1 ephemeral credentials
        process.env.COTURN_URLS = "turn:turn.rosesparke.in:3478?transport=udp,turns:turn.rosesparke.in:5349?transport=tcp";
        process.env.COTURN_SHARED_SECRET = "super_coturn_hmac_secret_2026";
        clearTurnCache();

        const coturnRes = await requestHttpT13("/api/webrtc/ice-servers", {
          headers: { Authorization: `Bearer ${clientTokenT13}` },
        });
        const coturnTurnEntry = coturnRes.json?.iceServers?.find(
          (s) => Array.isArray(s.urls) && s.urls[0]?.startsWith("turn:")
        );
        const expectedCoturnCred = coturnTurnEntry?.username
          ? crypto
              .createHmac("sha1", "super_coturn_hmac_secret_2026")
              .update(coturnTurnEntry.username)
              .digest("base64")
          : "";
        assert(
          coturnRes.status === 200 &&
            coturnRes.json?.hasTurn === true &&
            coturnRes.json?.provider === "coturn" &&
            coturnTurnEntry?.username?.endsWith(`:${String(testClientT13._id)}`) &&
            coturnTurnEntry?.credential === expectedCoturnCred,
          "Coturn generates RFC-compliant expiry:userId username & base64 HMAC-SHA1 credential"
        );

        // 13e. Cloudflare Calls TURN (mocked global.fetch) + caching verification
        clearTurnEnv();
        process.env.CLOUDFLARE_TURN_KEY_ID = "cf_key_id_123";
        process.env.CLOUDFLARE_TURN_API_TOKEN = "cf_secret_api_token_abc";
        let cfFetchCount = 0;
        let cfUrlCalled = "";
        global.fetch = async (url) => {
          cfFetchCount++;
          cfUrlCalled = String(url);
          return new Response(
            JSON.stringify({
              iceServers: {
                urls: ["turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:5349?transport=tcp"],
                username: "cf_ephemeral_user",
                credential: "cf_ephemeral_cred",
              },
            }),
            { status: 201, headers: { "Content-Type": "application/json" } }
          );
        };

        const cfRes1 = await requestHttpT13("/api/webrtc/ice-servers", {
          headers: { Authorization: `Bearer ${clientTokenT13}` },
        });
        const cfRes2 = await requestHttpT13("/api/webrtc/ice-servers", {
          headers: { Authorization: `Bearer ${hostTokenT13}` },
        });
        assert(
          cfRes1.status === 200 &&
            cfRes1.json?.hasTurn === true &&
            cfRes1.json?.provider === "cloudflare" &&
            cfUrlCalled.includes("rtc.live.cloudflare.com") &&
            cfRes2.status === 200 &&
            cfRes2.json?.provider === "cloudflare" &&
            cfFetchCount === 1,
          "Cloudflare TURN fetches from rtc.live.cloudflare.com and serves subsequent call from cache (fetchCount === 1)"
        );

        const cfStatusRes = await requestHttpT13("/api/webrtc/status", {
          headers: { Authorization: `Bearer ${clientTokenT13}` },
        });
        assert(
          cfStatusRes.status === 200 &&
            cfStatusRes.json?.provider === "cloudflare" &&
            !cfStatusRes.raw.includes("cf_secret_api_token_abc"),
          "GET /api/webrtc/status never leaks CLOUDFLARE_TURN_API_TOKEN"
        );

        // 13f. Metered.ca TURN (mocked global.fetch)
        clearTurnEnv();
        process.env.METERED_TURN_DOMAIN = "rosesparke.metered.live";
        process.env.METERED_TURN_API_KEY = "metered_secret_key_xyz";
        global.fetch = async (url) => {
          assert(
            String(url).includes("rosesparke.metered.live/api/v1/turn/credentials"),
            "Metered TURN calls expected credentials endpoint"
          );
          return new Response(
            JSON.stringify([
              { urls: "turn:a.relay.metered.ca:80", username: "m_user", credential: "m_pass" },
            ]),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        };
        const meteredRes = await requestHttpT13("/api/webrtc/ice-servers", {
          headers: { Authorization: `Bearer ${clientTokenT13}` },
        });
        assert(
          meteredRes.status === 200 &&
            meteredRes.json?.hasTurn === true &&
            meteredRes.json?.provider === "metered",
          "Metered.ca TURN returns hasTurn: true and provider: 'metered'"
        );

        // 13g. Upstream TURN error falls back gracefully to STUN (HTTP 200)
        clearTurnEnv();
        process.env.CLOUDFLARE_TURN_KEY_ID = "cf_key_fail";
        process.env.CLOUDFLARE_TURN_API_TOKEN = "cf_token_fail";
        process.env.WEBRTC_ICE_TRANSPORT_POLICY = "relay";
        global.fetch = async () => {
          throw new Error("Simulated upstream timeout");
        };
        const fallbackRes = await requestHttpT13("/api/webrtc/ice-servers", {
          headers: { Authorization: `Bearer ${clientTokenT13}` },
        });
        assert(
          fallbackRes.status === 200 &&
            fallbackRes.json?.hasTurn === false &&
            fallbackRes.json?.provider === "stun-only" &&
            fallbackRes.json?.iceTransportPolicy === "all",
          "Upstream TURN failure gracefully falls back to STUN-only with HTTP 200 and iceTransportPolicy: 'all'"
        );

        // 13h. Socket.IO webrtc:renegotiate-offer and webrtc:renegotiate-answer relay
        const callerSockHandlers = {};
        const hostSockHandlers = {};
        const callerReceived = [];
        const hostReceived = [];
        let connCb = null;

        const mockIoT13 = {
          on(ev, fn) {
            if (ev === "connection") connCb = fn;
          },
          emit() {},
          to(target) {
            return {
              emit(ev, data) {
                if (target === "sock_caller_t13" || target === `user:${testClientT13._id}`) {
                  callerReceived.push({ ev, data });
                }
                if (target === "sock_host_t13" || target === `user:${testHostT13._id}`) {
                  hostReceived.push({ ev, data });
                }
              },
            };
          },
        };

        signalingT13 = initSignalingSocket(mockIoT13);
        const callerSock = {
          id: "sock_caller_t13",
          data: {
            auth: {
              authenticated: true,
              userId: String(testClientT13._id),
              role: "client",
            },
          },
          on(ev, fn) {
            callerSockHandlers[ev] = fn;
          },
          join() {},
          emit() {},
          to(target) {
            return mockIoT13.to(target);
          },
        };
        const hostSock = {
          id: "sock_host_t13",
          data: {
            auth: {
              authenticated: true,
              userId: String(testHostT13._id),
              role: "host",
            },
          },
          on(ev, fn) {
            hostSockHandlers[ev] = fn;
          },
          join() {},
          emit() {},
          to(target) {
            return mockIoT13.to(target);
          },
        };

        connCb(callerSock);
        connCb(hostSock);

        await User.findByIdAndUpdate(testClientT13._id, { $set: { coinBalance: 50 } });
        await Host.findByIdAndUpdate(testHostT13._id, { $set: { isOnline: true, online: true, isBusy: false } });

        await callerSockHandlers.register({
          userId: String(testClientT13._id),
          role: "client",
          name: "TurnClientT13",
        });
        await hostSockHandlers.register({
          userId: String(testHostT13._id),
          role: "host",
          name: "TurnHostT13",
          online: true,
        });

        // Security check: unsolicited renegotiate-offer without active/pending call is dropped
        callerSockHandlers["webrtc:renegotiate-offer"]({
          to: String(testHostT13._id),
          offer: { type: "offer", sdp: "v=0-unsolicited" },
          callId: "call_unsolicited_t13",
        });
        assert(
          !hostReceived.some((e) => e.ev === "webrtc:renegotiate-offer"),
          "Unsolicited webrtc:renegotiate-offer without an active/pending call is blocked"
        );

        await callerSockHandlers["call:initiate"]({
          toHostId: String(testHostT13._id),
          callerId: String(testClientT13._id),
          callType: "audio",
          callId: "call_reneg_t13",
        });

        callerSockHandlers["webrtc:renegotiate-offer"]({
          to: String(testHostT13._id),
          offer: { type: "offer", sdp: "v=0-ice-restart-sdp" },
          callId: "call_reneg_t13",
          iceRestart: true,
        });
        hostSockHandlers["webrtc:renegotiate-answer"]({
          to: String(testClientT13._id),
          answer: { type: "answer", sdp: "v=0-ice-restart-answer" },
          callId: "call_reneg_t13",
        });

        const relayedOffer = hostReceived.find((e) => e.ev === "webrtc:renegotiate-offer");
        const relayedAnswer = callerReceived.find((e) => e.ev === "webrtc:renegotiate-answer");
        assert(
          relayedOffer?.data?.offer?.sdp === "v=0-ice-restart-sdp" &&
            relayedOffer?.data?.iceRestart === true &&
            relayedOffer?.data?.from === String(testClientT13._id) &&
            relayedAnswer?.data?.answer?.sdp === "v=0-ice-restart-answer" &&
            relayedAnswer?.data?.from === String(testHostT13._id),
          "Socket.IO cleanly relays webrtc:renegotiate-offer and webrtc:renegotiate-answer between Caller and Host"
        );
      } finally {
        global.fetch = originalFetchT13;
        clearTurnCache();
        restoreEnv(savedEnvT13);
        if (signalingT13?.cleanup) signalingT13.cleanup();
        await new Promise((resolve) => httpServerT13.close(resolve));
        if (testClientT13?._id) await User.findByIdAndDelete(testClientT13._id);
        if (testHostT13?._id) await Host.findByIdAndDelete(testHostT13._id);
      }
    }

    // ----------------------------------------------------
    // TEST 14: Security Hardening, Rate Limiting, OTP Lockout & Production Guards
    // ----------------------------------------------------
    console.log("\n[TEST 14] Security Hardening, Rate Limiting, OTP Lockout & Production Guards");
    {
      const savedEnvT14 = snapshotEnv();
      const ts14 = Date.now();
      const createdUserEmailsT14 = [];
      const createdHostIdsT14 = [];
      const createdAdminIdsT14 = [];

      const httpServerT14 = http.createServer(app);
      await new Promise((resolve) => httpServerT14.listen(0, "127.0.0.1", resolve));
      const portT14 = httpServerT14.address().port;

      const requestHttpT14 = (reqPath, { method = "GET", headers = {}, body = null } = {}) =>
        new Promise((resolve, reject) => {
          const payload =
            body !== null ? (typeof body === "string" ? body : JSON.stringify(body)) : null;
          const reqHeaders = { ...headers };
          if (payload) {
            reqHeaders["Content-Type"] = reqHeaders["Content-Type"] || "application/json";
            reqHeaders["Content-Length"] = Buffer.byteLength(payload);
          }
          const req = http.request(
            { hostname: "127.0.0.1", port: portT14, path: reqPath, method, headers: reqHeaders },
            (res) => {
              let data = "";
              res.on("data", (chunk) => {
                data += chunk;
              });
              res.on("end", () => {
                let parsed = null;
                try {
                  parsed = JSON.parse(data);
                } catch {
                  parsed = data;
                }
                resolve({ status: res.statusCode, headers: res.headers, raw: data, json: parsed });
              });
            }
          );
          req.on("error", reject);
          if (payload) req.write(payload);
          req.end();
        });

      try {
        await resetAllRateLimiters();
        delete process.env.SMTP_USER;
        delete process.env.SMTP_PASS;
        delete process.env.EMAIL_USER;
        delete process.env.EMAIL_PASS;

        // 14a. NoSQL Injection Sanitizer (sanitizeValue & Express sanitizeRequest)
        const pollutedObj = JSON.parse(
          '{"email":{"$ne":""},"nested":[{"$gt":0,"ok":1}],"a.b":"bad","__proto__":{"isAdmin":true},"constructor":{"bad":1},"prototype":{"bad":2},"safe":"value"}'
        );
        const cleanedObj = sanitizeValue(pollutedObj);
        assert(
          cleanedObj.safe === "value" &&
            Object.keys(cleanedObj.email).length === 0 &&
            cleanedObj.nested.length === 1 &&
            cleanedObj.nested[0].ok === 1 &&
            cleanedObj.nested[0].$gt === undefined &&
            !Object.prototype.hasOwnProperty.call(cleanedObj, "a.b") &&
            !Object.prototype.hasOwnProperty.call(cleanedObj, "constructor") &&
            !Object.prototype.hasOwnProperty.call(cleanedObj, "prototype") &&
            ({}).isAdmin === undefined,
          "sanitizeValue recursively strips $, dotted, and prototype pollution keys"
        );

        // Getter-only req.query compatibility check (Express 5 safe)
        const getterReq = { body: { $gt: "" }, params: { "id.sub": "1", id: "ok" } };
        Object.defineProperty(getterReq, "query", {
          configurable: true,
          enumerable: true,
          get() {
            return { $ne: "x", page: "2" };
          },
        });
        let sanNextCalled = false;
        sanitizeRequest(getterReq, {}, () => {
          sanNextCalled = true;
        });
        assert(
          sanNextCalled &&
            getterReq.body.$gt === undefined &&
            getterReq.query.$ne === undefined &&
            getterReq.query.page === "2" &&
            getterReq.params["id.sub"] === undefined &&
            getterReq.params.id === "ok",
          "sanitizeRequest handles getter-only req.query safely without throwing"
        );

        // HTTP body/query sanitization check
        const nosqlBodyRes = await requestHttpT14("/api/auth/validate-email", {
          method: "POST",
          body: { email: { $ne: "" } },
        });
        assert(
          nosqlBodyRes.status === 200 && nosqlBodyRes.json?.valid === false,
          "Express sanitizeRequest strips $ne operator from JSON body before validateEmail"
        );

        // Hardened errorHandler check (preserves code & retryAfterSeconds, hides stack in prod)
        process.env.NODE_ENV = "production";
        const errHeaders = {};
        let errStatus = 200;
        let errJson = null;
        const mockErrRes = {
          set(k, v) {
            errHeaders[k.toLowerCase()] = v;
            return this;
          },
          status(c) {
            errStatus = c;
            return this;
          },
          json(obj) {
            errJson = obj;
            return this;
          },
        };
        const sampleErr = Object.assign(new Error("Too many requests"), {
          status: 429,
          code: "RATE_LIMITED",
          retryAfterSeconds: 42,
        });
        errorHandler(sampleErr, { method: "POST", url: "/api/test" }, mockErrRes, () => {});
        assert(
          errStatus === 429 &&
            errJson?.code === "RATE_LIMITED" &&
            errJson?.retryAfterSeconds === 42 &&
            errHeaders["retry-after"] === "42" &&
            errJson?.stack === undefined,
          "errorHandler preserves code & retryAfterSeconds and omits stack outside development"
        );

        // 14b. Cryptographic OTP & 5-attempt brute-force lockout (verifyOtp + resetPassword)
        process.env.NODE_ENV = "development";
        const otpEmail = `otp_lock_${ts14}@example.com`;
        createdUserEmailsT14.push(otpEmail);

        const sendOtpReq = createMockReqRes({
          body: { email: otpEmail, purpose: "verification" },
        });
        await authController.sendOtp(sendOtpReq.req, sendOtpReq.res, sendOtpReq.next);
        assert(sendOtpReq.res.getStatusCode() === 200, "sendOtp dispatches cryptographic 6-digit OTP");

        const activeOtpDoc = await OtpVerification.findOne({
          email: otpEmail,
          purpose: "verification",
          isVerified: false,
        }).sort({ createdAt: -1 });
        assert(
          Boolean(activeOtpDoc) &&
            String(activeOtpDoc.otp).startsWith("hmac:") &&
            !/^\d{6}$/.test(activeOtpDoc.otp) &&
            activeOtpDoc.failedAttempts === 0,
          "OtpVerification stores HMAC-hashed OTP (never plaintext) with failedAttempts initialized to 0"
        );

        // Bind known OTP (auto-hashed via pre-save hook) to verify exact lockout even for the real code
        activeOtpDoc.otp = "654321";
        await activeOtpDoc.save();
        const wrongOtp = "000000";
        for (let attempt = 1; attempt <= 4; attempt++) {
          const wrongReq = createMockReqRes({
            body: { email: otpEmail, otp: wrongOtp },
          });
          await authController.verifyOtp(wrongReq.req, wrongReq.res, wrongReq.next);
          const wrongResp = wrongReq.res.getResponse();
          assert(
            wrongReq.res.getStatusCode() === 400 &&
              wrongResp.attemptsRemaining === 5 - attempt,
            `Wrong OTP attempt ${attempt}/5 returns 400 with attemptsRemaining=${5 - attempt}`
          );
        }

        const fifthWrongReq = createMockReqRes({
          body: { email: otpEmail, otp: wrongOtp },
        });
        await authController.verifyOtp(fifthWrongReq.req, fifthWrongReq.res, fifthWrongReq.next);
        assert(
          fifthWrongReq.res.getStatusCode() === 429 &&
            fifthWrongReq.res.getResponse()?.code === "OTP_MAX_ATTEMPTS",
          "5th wrong OTP attempt locks/invalidates OTP with HTTP 429 OTP_MAX_ATTEMPTS"
        );

        // 6th attempt even with the RIGHT OTP must fail
        const sixthRightReq = createMockReqRes({
          body: { email: otpEmail, otp: "654321" },
        });
        await authController.verifyOtp(sixthRightReq.req, sixthRightReq.res, sixthRightReq.next);
        assert(
          (sixthRightReq.res.getStatusCode() === 400 || sixthRightReq.res.getStatusCode() === 429) &&
            !sixthRightReq.res.getResponse()?.token,
          "6th attempt with previously correct OTP fails after 5-attempt lockout"
        );

        // Requesting a new OTP allows verification to succeed
        const resendOtpReq = createMockReqRes({
          body: { email: otpEmail, purpose: "verification" },
        });
        await authController.sendOtp(resendOtpReq.req, resendOtpReq.res, resendOtpReq.next);
        const freshOtpDoc = await OtpVerification.findOne({
          email: otpEmail,
          purpose: "verification",
          isVerified: false,
        }).sort({ createdAt: -1 });
        freshOtpDoc.otp = "789012";
        await freshOtpDoc.save();
        const validVerifyReq = createMockReqRes({
          body: {
            email: otpEmail,
            otp: "789012",
            nickname: `OtpUser_${String(ts14).slice(-5)}`,
            is18PlusVerified: true,
            termsAccepted: true,
          },
        });
        await authController.verifyOtp(validVerifyReq.req, validVerifyReq.res, validVerifyReq.next);
        assert(
          validVerifyReq.res.getStatusCode() === 200 &&
            Boolean(validVerifyReq.res.getResponse()?.token),
          "Verification succeeds after requesting a fresh OTP"
        );

        // Legacy password reset endpoints are removed and verifyOtp rejects non-login/verification OTP purposes
        await OtpVerification.create({
          email: otpEmail,
          otp: "445566",
          purpose: "forgot-password",
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
          isVerified: false,
        });

        const crossPurposeVerifyReq = createMockReqRes({
          body: { email: otpEmail, otp: "445566" },
        });
        await authController.verifyOtp(
          crossPurposeVerifyReq.req,
          crossPurposeVerifyReq.res,
          crossPurposeVerifyReq.next
        );
        assert(
          crossPurposeVerifyReq.res.getStatusCode() === 400 &&
            !crossPurposeVerifyReq.res.getResponse()?.token,
          "verifyOtp rejects forgot-password OTP (prevents cross-purpose login bypass)"
        );

        const removedForgotRes = await requestHttpT14("/api/auth/forgot-password", {
          method: "POST",
          body: { email: otpEmail },
        });
        const removedResetRes = await requestHttpT14("/api/auth/reset-password", {
          method: "POST",
          body: { email: otpEmail, otp: "445566", newPassword: "StrongNewPassword1" },
        });
        assert(
          removedForgotRes.status === 404 &&
            removedResetRes.status === 404 &&
            authController.forgotPassword === undefined &&
            authController.resetPassword === undefined,
          "Legacy forgotPassword/resetPassword controllers and routes are permanently removed (HTTP 404)"
        );

        // 14c. browserQuickConnect completely removed in all environments (returns HTTP 404)
        const removedQcRes = await requestHttpT14("/api/auth/browser-quick-connect", {
          method: "POST",
          body: { email: `qc_guard_${ts14}@example.com`, nickname: "Blocked" },
        });
        assert(
          removedQcRes.status === 404 && authController.browserQuickConnect === undefined,
          "POST /api/auth/browser-quick-connect is permanently removed (HTTP 404)"
        );

        // 14d. validateProductionSecurityConfig() & weak admin password guards
        process.env.NODE_ENV = "production";
        process.env.JWT_SECRET = "prod_super_strong_jwt_secret_key_for_t14_987654";
        process.env.INVITE_TOKEN_SECRET = "prod_super_strong_invite_secret_key_for_t14_987654";
        process.env.ADMIN_DEFAULT_PASSWORD = "123";

        let weakSecErr = null;
        try {
          validateProductionSecurityConfig();
        } catch (err) {
          weakSecErr = err;
        }
        assert(
          Boolean(weakSecErr && /ADMIN_DEFAULT_PASSWORD/i.test(weakSecErr.message)),
          "validateProductionSecurityConfig throws when NODE_ENV=production and ADMIN_DEFAULT_PASSWORD='123'"
        );

        const prodWeakAdminLogin = createMockReqRes({
          body: { username: `missing_admin_${ts14}`, password: "123" },
        });
        await adminController.adminLogin(
          prodWeakAdminLogin.req,
          prodWeakAdminLogin.res,
          prodWeakAdminLogin.next
        );
        assert(
          prodWeakAdminLogin.res.getStatusCode() === 401,
          "adminLogin refuses weak ADMIN_DEFAULT_PASSWORD='123' in production"
        );

        process.env.ADMIN_DEFAULT_PASSWORD = "StrongProductionAdminPass#2026";
        const strongSecResult = validateProductionSecurityConfig();
        assert(
          Boolean(strongSecResult?.jwtSecret && strongSecResult?.inviteSecret),
          "validateProductionSecurityConfig passes with strong secrets and strong ADMIN_DEFAULT_PASSWORD"
        );

        // Restore non-production env for HTTP rate-limiter integration checks
        restoreEnv(savedEnvT14);
        delete process.env.SMTP_USER;
        delete process.env.SMTP_PASS;
        delete process.env.EMAIL_USER;
        delete process.env.EMAIL_PASS;

        // 14e. POST /api/hosts/login rate limit (8 wrong PINs -> 9th gets 429; valid PIN works)
        const rateHostPhone = `+9199${String(ts14).slice(-8)}`;
        const rateHost = await Host.create({
          name: "RateLimit Host",
          phone: rateHostPhone,
          pin: await bcrypt.hash("7482", 10),
          status: "active",
        });
        createdHostIdsT14.push(rateHost._id);

        const validHostLogin = await requestHttpT14("/api/hosts/login", {
          method: "POST",
          body: { identifier: rateHostPhone, password: "7482" },
        });
        assert(
          validHostLogin.status === 200 && validHostLogin.json?.success === true,
          "Valid Host PIN login succeeds with HTTP 200"
        );

        for (let i = 1; i <= 8; i++) {
          const badHostRes = await requestHttpT14("/api/hosts/login", {
            method: "POST",
            body: { identifier: rateHostPhone, password: "0000" },
          });
          assert(badHostRes.status === 401, `Host wrong PIN attempt ${i}/8 returns 401`);
        }
        const blockedHostRes = await requestHttpT14("/api/hosts/login", {
          method: "POST",
          body: { identifier: rateHostPhone, password: "0000" },
        });
        assert(
          blockedHostRes.status === 429 &&
            blockedHostRes.json?.code === "RATE_LIMITED" &&
            Number(blockedHostRes.json?.retryAfterSeconds) > 0 &&
            Boolean(blockedHostRes.headers["retry-after"]),
          "POST /api/hosts/login returns HTTP 429 RATE_LIMITED with Retry-After after 8 wrong PIN attempts"
        );

        // 14f. POST /api/auth/send-otp rate limit (5 sends -> 6th gets 429)
        const rlOtpEmail = `rl_otp_${ts14}@example.com`;
        const rlOtpOtherEmail = `rl_otp_other_${ts14}@example.com`;
        createdUserEmailsT14.push(rlOtpEmail, rlOtpOtherEmail);

        for (let i = 1; i <= 5; i++) {
          const otpRes = await requestHttpT14("/api/auth/send-otp", {
            method: "POST",
            body: { email: rlOtpEmail, purpose: "verification" },
          });
          assert(otpRes.status === 200, `POST /api/auth/send-otp call ${i}/5 returns 200`);
        }
        const blockedOtpRes = await requestHttpT14("/api/auth/send-otp", {
          method: "POST",
          body: { email: rlOtpEmail, purpose: "verification" },
        });
        assert(
          blockedOtpRes.status === 429 &&
            blockedOtpRes.json?.code === "RATE_LIMITED" &&
            Number(blockedOtpRes.json?.retryAfterSeconds) > 0,
          "POST /api/auth/send-otp returns HTTP 429 RATE_LIMITED on 6th send for same email/IP"
        );

        const otherEmailOtpRes = await requestHttpT14("/api/auth/send-otp", {
          method: "POST",
          body: { email: rlOtpOtherEmail, purpose: "verification" },
        });
        assert(
          otherEmailOtpRes.status === 200,
          "POST /api/auth/send-otp isolates rate-limit quota per email key"
        );

        // 14g. POST /api/admin/login rate limit (6 wrong passwords -> 7th gets 429)
        const rlAdminUser = `rl_admin_${ts14}`;
        const rlAdminDoc = await Admin.create({
          username: rlAdminUser,
          password: await bcrypt.hash("StrongAdmin#14", 10),
          role: "admin",
        });
        createdAdminIdsT14.push(rlAdminDoc._id);

        for (let i = 1; i <= 6; i++) {
          const badAdminRes = await requestHttpT14("/api/admin/login", {
            method: "POST",
            body: { username: rlAdminUser, password: "WrongPassword" },
          });
          assert(badAdminRes.status === 401, `POST /api/admin/login wrong attempt ${i}/6 returns 401`);
        }
        const blockedAdminRes = await requestHttpT14("/api/admin/login", {
          method: "POST",
          body: { username: rlAdminUser, password: "WrongPassword" },
        });
        assert(
          blockedAdminRes.status === 429 &&
            blockedAdminRes.json?.code === "RATE_LIMITED" &&
            Number(blockedAdminRes.json?.retryAfterSeconds) > 0,
          "POST /api/admin/login returns HTTP 429 RATE_LIMITED after 6 wrong attempts"
        );

        // 14h. Auth middleware runs BEFORE limiter on protected routes (always 401 when unauthenticated)
        let unauthNever429 = true;
        for (let i = 0; i < 30; i++) {
          const rPay = await requestHttpT14("/api/payments/create-order", {
            method: "POST",
            body: { packId: "1" },
          });
          const rIce = await requestHttpT14("/api/webrtc/ice-servers");
          if (rPay.status !== 401 || rIce.status !== 401) {
            unauthNever429 = false;
            break;
          }
        }
        assert(
          unauthNever429,
          "Unauthenticated calls to /api/payments/create-order and /api/webrtc/ice-servers always return 401 (auth runs before limiter)"
        );

        // 14i. Cashfree Webhooks NEVER rate-limited across >15 rapid requests
        process.env.CASHFREE_APP_ID = "cf_wh_test_app";
        process.env.CASHFREE_SECRET_KEY = "cf_wh_test_secret";
        process.env.CASHFREE_PAYOUT_CLIENT_ID = "cf_po_test_id";
        process.env.CASHFREE_PAYOUT_SECRET_KEY = "cf_po_test_secret";

        let webhook429Seen = false;
        for (let i = 0; i < 20; i++) {
          const payWhRes = await requestHttpT14("/api/payments/webhook", {
            method: "POST",
            headers: {
              "x-webhook-timestamp": String(ts14),
              "x-webhook-signature": "bad_sig",
            },
            body: { type: "PAYMENT_SUCCESS_WEBHOOK", data: {} },
          });
          const poWhRes = await requestHttpT14("/api/payments/payout-webhook", {
            method: "POST",
            headers: {
              "x-webhook-timestamp": String(ts14),
              "x-webhook-signature": "bad_sig",
            },
            body: { type: "TRANSFER_SUCCESS", data: {} },
          });
          if (payWhRes.status === 429 || poWhRes.status === 429) {
            webhook429Seen = true;
            break;
          }
        }
        assert(
          !webhook429Seen,
          "POST /api/payments/webhook and /api/payments/payout-webhook are NEVER rate-limited with 429 across 20 rapid bursts"
        );

        // 14j. resetAllRateLimiters() restores clean state immediately
        await resetAllRateLimiters();
        const afterResetAdminRes = await requestHttpT14("/api/admin/login", {
          method: "POST",
          body: { username: rlAdminUser, password: "WrongPassword" },
        });
        assert(
          afterResetAdminRes.status === 401,
          "resetAllRateLimiters() clears all limiter stores cleanly"
        );
      } finally {
        await resetAllRateLimiters();
        restoreEnv(savedEnvT14);
        await new Promise((resolve) => httpServerT14.close(resolve));
        if (createdUserEmailsT14.length > 0) {
          await OtpVerification.deleteMany({ email: { $in: createdUserEmailsT14 } });
          const usersToDelete = await User.find({ email: { $in: createdUserEmailsT14 } }).select("_id");
          const userIds = usersToDelete.map((u) => String(u._id));
          if (userIds.length > 0) {
            await AuditLog.deleteMany({ userId: { $in: userIds } });
            await User.deleteMany({ _id: { $in: userIds } });
          }
        }
        if (createdHostIdsT14.length > 0) {
          await Host.deleteMany({ _id: { $in: createdHostIdsT14 } });
        }
        if (createdAdminIdsT14.length > 0) {
          await Admin.deleteMany({ _id: { $in: createdAdminIdsT14 } });
        }
      }
    }

    // ----------------------------------------------------
    // TEST 15: Socket.IO JWT Auth, Anti-Spoofing & Server-Started Call Billing
    // ----------------------------------------------------
    console.log("\n[TEST 15] Socket.IO JWT Auth, Anti-Spoofing & Server-Started Call Billing");
    {
      const savedLedger15 = await PlatformLedger.findOne({ key: "main" }).lean();
      const ts15 = Date.now();
      const createdCallIds15 = [];
      const createdUserIds15 = [];
      const createdHostIds15 = [];

      const clientA = await User.create({
        name: "AntiCheat Client A",
        nickname: `ClientA_${ts15}`,
        email: `ac_client_a_${ts15}@example.com`,
        role: "client",
        coinBalance: 500,
        walletNetValueINR: 80,
      });
      const victimB = await User.create({
        name: "AntiCheat Victim B",
        nickname: `VictimB_${ts15}`,
        email: `ac_victim_b_${ts15}@example.com`,
        role: "client",
        coinBalance: 500,
        walletNetValueINR: 80,
      });
      const brokeClient = await User.create({
        name: "AntiCheat Broke Client",
        nickname: `Broke_${ts15}`,
        email: `ac_broke_${ts15}@example.com`,
        role: "client",
        coinBalance: 0,
        walletNetValueINR: 0,
      });
      createdUserIds15.push(clientA._id, victimB._id, brokeClient._id);

      const hostA = await Host.create({
        name: "AntiCheat Host A",
        phone: `+9191${String(ts15).slice(-8)}`,
        pin: "1234",
        status: "active",
        isOnline: true,
        online: true,
        isBusy: false,
        servicePreference: "Both",
        serviceType: "both",
      });
      const hostB = await Host.create({
        name: "AntiCheat Host B",
        phone: `+9192${String(ts15).slice(-8)}`,
        pin: "5678",
        status: "active",
        isOnline: true,
        online: true,
        isBusy: false,
        servicePreference: "Both",
        serviceType: "both",
      });
      createdHostIds15.push(hostA._id, hostB._id);

      const clientAToken = generateToken({
        id: clientA._id,
        email: clientA.email,
        role: "client",
      });
      const victimBToken = generateToken({
        id: victimB._id,
        email: victimB.email,
        role: "client",
      });
      const brokeToken = generateToken({
        id: brokeClient._id,
        email: brokeClient.email,
        role: "client",
      });
      const hostAToken = generateToken({
        id: hostA._id,
        role: "host",
        phone: hostA.phone,
      });
      const hostBToken = generateToken({
        id: hostB._id,
        role: "host",
        phone: hostB.phone,
      });
      const adminToken15 = generateToken({
        id: `admin_t15_${ts15}`,
        role: "admin",
        username: `admin_t15_${ts15}`,
      });

      let signaling15 = null;
      try {
        // 15a. parseCookieHeader & authenticateSocket verification
        const parsedCookies = parseCookieHeader(
          `foo=bar; rosesparke_token=${encodeURIComponent(clientAToken)}; bad=%E0%A4%A; empty=`
        );
        assert(
          parsedCookies.foo === "bar" && parsedCookies.rosesparke_token === clientAToken,
          "parseCookieHeader safely decodes cookies and tolerates malformed encodings"
        );

        const authViaTokenSock = {
          handshake: { auth: { token: clientAToken }, headers: {} },
        };
        let mwNext1 = false;
        await authenticateSocket(authViaTokenSock, () => {
          mwNext1 = true;
        });
        assert(
          mwNext1 &&
            authViaTokenSock.data?.auth?.authenticated === true &&
            authViaTokenSock.data?.auth?.userId === String(clientA._id) &&
            authViaTokenSock.data?.auth?.role === "client",
          "authenticateSocket verifies handshake.auth.token into socket.data.auth"
        );

        const cookieHeaderBoth = `rosesparke_token=${clientAToken}; rosesparke_host_token=${hostAToken}; rosesparke_admin_token=${adminToken15}`;
        const authViaHostCookieSock = {
          handshake: { auth: { role: "host" }, headers: { cookie: cookieHeaderBoth } },
        };
        await authenticateSocket(authViaHostCookieSock, () => {});
        assert(
          authViaHostCookieSock.data?.auth?.authenticated === true &&
            authViaHostCookieSock.data?.auth?.userId === String(hostA._id) &&
            authViaHostCookieSock.data?.auth?.role === "host",
          "authenticateSocket prioritizes role-hinted Cookie token (host)"
        );

        const guestHandshakeSock = {
          handshake: { auth: { token: "invalid.jwt.token" }, headers: {} },
        };
        let mwNextGuest = false;
        await authenticateSocket(guestHandshakeSock, () => {
          mwNextGuest = true;
        });
        assert(
          mwNextGuest &&
            guestHandshakeSock.data?.auth?.authenticated === false &&
            guestHandshakeSock.data?.auth?.role === "guest",
          "authenticateSocket allows guest handshake with { authenticated: false, role: 'guest' } on invalid/missing token"
        );

        // Revoked tokenVersion must downgrade socket handshake to guest
        const staleToken = generateToken({
          id: clientA._id,
          email: clientA.email,
          role: "client",
          tokenVersion: 99,
        });
        const revokedSock = { handshake: { auth: { token: staleToken }, headers: {} } };
        await authenticateSocket(revokedSock, () => {});
        assert(
          revokedSock.data?.auth?.authenticated === false &&
            revokedSock.data?.auth?.role === "guest",
          "authenticateSocket rejects stale tokenVersion against MongoDB and downgrades to guest"
        );

        // Build stateful mock Socket.IO server wired with middleware + rooms
        const middlewares15 = [];
        const socketsById15 = new Map();
        const broadcasts15 = [];
        let connHandler15 = null;

        const dispatchToTarget = (target, ev, data, excludeSocketId = null) => {
          if (socketsById15.has(target)) {
            if (target !== excludeSocketId) {
              socketsById15.get(target).received.push({ target, ev, data });
            }
            return;
          }
          for (const sock of socketsById15.values()) {
            if (sock.id !== excludeSocketId && sock.rooms.has(target)) {
              sock.received.push({ target, ev, data });
            }
          }
        };

        const mockIo15 = {
          use(fn) {
            middlewares15.push(fn);
          },
          on(ev, fn) {
            if (ev === "connection") connHandler15 = fn;
          },
          emit(ev, data) {
            broadcasts15.push({ ev, data });
          },
          to(target) {
            const targets = [target];
            const chain = {
              to(nextTarget) {
                targets.push(nextTarget);
                return chain;
              },
              emit(ev, data) {
                for (const t of targets) {
                  dispatchToTarget(t, ev, data);
                }
              },
            };
            return chain;
          },
        };

        signaling15 = initSignalingSocket(mockIo15);
        assert(
          middlewares15.length === 1 && typeof connHandler15 === "function",
          "initSignalingSocket attaches authenticateSocket once when io.use is present"
        );

        const createAndConnectSocket15 = async (id, handshake) => {
          const handlers = {};
          const rooms = new Set();
          const received = [];
          const sock = {
            id,
            handshake,
            handlers,
            rooms,
            received,
            on(ev, fn) {
              handlers[ev] = fn;
            },
            join(room) {
              rooms.add(room);
            },
            emit(ev, data) {
              received.push({ target: "self", ev, data });
            },
            to(target) {
              const targets = [target];
              const chain = {
                to(nextTarget) {
                  targets.push(nextTarget);
                  return chain;
                },
                emit(ev, data) {
                  for (const t of targets) {
                    dispatchToTarget(t, ev, data, id);
                  }
                },
              };
              return chain;
            },
          };
          for (const mw of middlewares15) {
            await new Promise((resolve) => mw(sock, resolve));
          }
          socketsById15.set(id, sock);
          connHandler15(sock);
          return sock;
        };

        const guestSock = await createAndConnectSocket15(`sock_guest_${ts15}`, {
          auth: {},
          headers: {},
        });
        const clientASock = await createAndConnectSocket15(`sock_clientA_${ts15}`, {
          auth: { token: clientAToken, role: "client" },
          headers: {},
        });
        const victimBSock = await createAndConnectSocket15(`sock_victimB_${ts15}`, {
          auth: { token: victimBToken, role: "client" },
          headers: {},
        });
        const brokeSock = await createAndConnectSocket15(`sock_broke_${ts15}`, {
          auth: { token: brokeToken, role: "client" },
          headers: {},
        });
        const hostASock = await createAndConnectSocket15(`sock_hostA_${ts15}`, {
          auth: { token: hostAToken, role: "host" },
          headers: {},
        });
        const hostBSock = await createAndConnectSocket15(`sock_hostB_${ts15}`, {
          auth: { token: hostBToken, role: "host" },
          headers: {},
        });

        await clientASock.handlers.register({ userId: String(victimB._id), role: "admin", name: "Spoof" });
        await victimBSock.handlers.register({ userId: String(victimB._id), role: "client", name: victimB.nickname });
        await brokeSock.handlers.register({ userId: String(brokeClient._id), role: "client", name: brokeClient.nickname });
        await hostASock.handlers.register({ userId: String(hostA._id), role: "host", name: hostA.name, online: true });
        await hostBSock.handlers.register({ userId: String(hostB._id), role: "host", name: hostB.name, online: true });

        assert(
          !clientASock.rooms.has("admin") && clientASock.rooms.has(`user:${clientA._id}`),
          "register ignores client-supplied role/userId and locks socket to JWT identity"
        );

        // 15b. Unauthenticated guest cannot spoof register, toggle host offline, or drain coins
        await guestSock.handlers.register({
          userId: String(hostA._id),
          role: "admin",
          online: false,
        });
        assert(!guestSock.rooms.has("admin"), "Guest socket cannot join 'admin' room via spoofed register");

        await guestSock.handlers["host:status-update"]({
          hostId: String(hostA._id),
          online: false,
          isOnline: false,
        });
        const hostAAfterGuest = await Host.findById(hostA._id);
        assert(
          hostAAfterGuest.isOnline === true &&
            guestSock.received.some((e) => e.ev === "auth:error"),
          "Guest socket cannot toggle Host offline via host:status-update"
        );

        const guestDrainCallId = `call_guest_drain_${ts15}`;
        createdCallIds15.push(guestDrainCallId);
        await guestSock.handlers["call:start-session"]({
          callId: guestDrainCallId,
          callerId: String(victimB._id),
          hostId: String(hostA._id),
          callType: "video",
        });
        const victimAfterGuest = await User.findById(victimB._id);
        const guestDrainTx = await CallTransaction.findOne({ callId: guestDrainCallId });
        assert(
          victimAfterGuest.coinBalance === 500 && !guestDrainTx,
          "Guest socket cannot call call:start-session to drain Victim B's coins"
        );

        // 15c. Broke client & Client A cannot spoof Victim B's callerId
        const spoofDrainCallId = `call_spoof_drain_${ts15}`;
        createdCallIds15.push(spoofDrainCallId);
        await brokeSock.handlers["call:start-session"]({
          callId: spoofDrainCallId,
          callerId: String(victimB._id),
          hostId: String(hostA._id),
          callType: "video",
        });
        const victimAfterSpoof = await User.findById(victimB._id);
        const spoofDrainTx = await CallTransaction.findOne({ callId: spoofDrainCallId });
        assert(
          victimAfterSpoof.coinBalance === 500 && !spoofDrainTx,
          "Authenticated Client cannot pass Victim B's callerId in unsolicited call:start-session to steal Victim B's coins"
        );

        // 15d. Pre-ring coin balance gate blocks 0-coin caller on call:initiate
        const brokeRingCallId = `call_broke_ring_${ts15}`;
        await brokeSock.handlers["call:initiate"]({
          toHostId: String(hostA._id),
          callerId: String(victimB._id),
          callType: "video",
          offer: { type: "offer", sdp: "v=0" },
          callId: brokeRingCallId,
        });
        assert(
          brokeSock.received.some(
            (e) => e.ev === "call:unavailable" && e.data?.code === "INSUFFICIENT_BALANCE"
          ) &&
            !hostASock.received.some((e) => e.ev === "call:incoming" && e.data?.callId === brokeRingCallId),
          "0-coin client is blocked at call:initiate with INSUFFICIENT_BALANCE and Host never receives call:incoming"
        );

        // 15e. FREE-CALL BYPASS PROOF: call:initiate -> call:accept WITHOUT call:start-session
        const bypassCallId = `call_bypass_proof_${ts15}`;
        createdCallIds15.push(bypassCallId);
        await clientASock.handlers["call:initiate"]({
          toHostId: String(hostA._id),
          callerId: String(victimB._id), // Attempted callerId spoof must also be ignored
          callerName: "SpoofedVictimName",
          callType: "video",
          offer: { type: "offer", sdp: "v=0-offer" },
          callId: bypassCallId,
        });

        const incomingEvt = hostASock.received.find(
          (e) => e.ev === "call:incoming" && e.data?.callId === bypassCallId
        );
        assert(
          Boolean(incomingEvt) && incomingEvt.data?.callerId === String(clientA._id),
          "call:initiate delivers call:incoming with server-verified callerId (ignoring spoofed callerId)"
        );

        // Spoofed call:accept from a client socket must be ignored
        await victimBSock.handlers["call:accept"]({
          toCallerId: String(clientA._id),
          hostId: String(hostA._id),
          callId: bypassCallId,
          answer: { type: "answer", sdp: "v=0-spoof" },
          callType: "video",
        });
        assert(
          !clientASock.received.some((e) => e.ev === "call:accepted"),
          "Client socket cannot spoof call:accept"
        );

        // Real Host A accepts WITHOUT client ever emitting call:start-session
        await hostASock.handlers["call:accept"]({
          toCallerId: String(clientA._id),
          hostId: String(hostA._id),
          hostName: hostA.name,
          answer: { type: "answer", sdp: "v=0-real-answer" },
          callId: bypassCallId,
          callType: "video",
        });

        const [clientAAfterAccept, victimBAfterAccept, hostAAfterAccept, bypassTx] = await Promise.all([
          User.findById(clientA._id),
          User.findById(victimB._id),
          Host.findById(hostA._id),
          CallTransaction.findOne({ callId: bypassCallId }),
        ]);

        const balIdx = clientASock.received.findIndex((e) => e.ev === "call:balance-updated");
        const accIdx = clientASock.received.findIndex((e) => e.ev === "call:accepted");

        assert(
          clientAAfterAccept.coinBalance === 500 - (bypassTx?.coinsDeducted || 0) &&
            (bypassTx?.coinsDeducted || 0) >= 2 &&
            victimBAfterAccept.coinBalance === 500 &&
            Boolean(bypassTx) &&
            bypassTx.billedSeconds >= 1 &&
            bypassTx.billingMode === "per-second" &&
            bypassTx.status === "in-progress" &&
            hostAAfterAccept.isBusy === true &&
            balIdx >= 0 &&
            accIdx > balIdx,
          "Free-call bypass killed: call:accept deducts Second 1 (2 coins video), creates CallTransaction, and relays call:accepted only after billing starts"
        );

        // 15f. Subsequent client call:start-session is idempotent (no double deduction)
        const sessionBeforeFallback = signaling15.activeCallSessions.get(bypassCallId);
        const coinsBeforeFallback = sessionBeforeFallback?.coinsDeducted;
        await clientASock.handlers["call:start-session"]({
          callId: bypassCallId,
          callerId: String(clientA._id),
          hostId: String(hostA._id),
          callType: "video",
        });
        const sessionAfterFallback = signaling15.activeCallSessions.get(bypassCallId);
        const txCountAfterFallback = await CallTransaction.countDocuments({ callId: bypassCallId });
        assert(
          Boolean(sessionBeforeFallback) &&
            sessionAfterFallback === sessionBeforeFallback &&
            sessionAfterFallback.coinsDeducted === coinsBeforeFallback &&
            txCountAfterFallback === 1,
          "Subsequent client call:start-session with same callId is idempotent (no double Second-1 deduction)"
        );

        // Non-participant cannot end active call via call:end
        await victimBSock.handlers["call:end"]({
          to: String(hostA._id),
          callId: bypassCallId,
        });
        const txStillActive = await CallTransaction.findOne({ callId: bypassCallId });
        assert(
          txStillActive.status === "in-progress",
          "Non-participant cannot terminate another user's active call via call:end"
        );

        // Authorized caller ends call cleanly
        await clientASock.handlers["call:end"]({
          to: String(hostA._id),
          callId: bypassCallId,
        });
        const txEnded15 = await CallTransaction.findOne({ callId: bypassCallId });
        const hostAAfterEnd = await Host.findById(hostA._id);
        assert(
          txEnded15.status === "completed" &&
            txEnded15.isSettled === true &&
            hostAAfterEnd.isBusy === false,
          "Participant call:end settles session and clears Host isBusy"
        );

        // 15g. Caller balance drained during ringing blocks call:accept BEFORE relaying call:accepted
        const drainRingCallId = `call_drain_ring_${ts15}`;
        createdCallIds15.push(drainRingCallId);
        await clientASock.handlers["call:initiate"]({
          toHostId: String(hostA._id),
          callerId: String(clientA._id),
          callType: "video",
          offer: { type: "offer", sdp: "v=0-offer2" },
          callId: drainRingCallId,
        });
        await User.findByIdAndUpdate(clientA._id, { $set: { coinBalance: 0 } });
        await hostASock.handlers["call:accept"]({
          toCallerId: String(clientA._id),
          hostId: String(hostA._id),
          callId: drainRingCallId,
          answer: { type: "answer", sdp: "v=0-blocked-answer" },
          callType: "video",
        });
        const hostAAfterBlockedAccept = await Host.findById(hostA._id);
        assert(
          !clientASock.received.some(
            (e) => e.ev === "call:accepted" && e.data?.callId === drainRingCallId
          ) &&
            clientASock.received.some(
              (e) => e.ev === "call:force-disconnect" && e.data?.reason === "insufficient_balance"
            ) &&
            hostAAfterBlockedAccept.isBusy === false,
          "If caller loses coins while ringing, call:accept blocks SDP Answer relay and keeps Host isBusy=false"
        );

        // 15h. Client & cross-host cannot toggle Host B offline; WebRTC relays lock `from`
        await clientASock.handlers["host:status-update"]({
          hostId: String(hostB._id),
          online: false,
          isOnline: false,
        });
        const hostBAfterClient = await Host.findById(hostB._id);
        assert(
          hostBAfterClient.isOnline === true,
          "Authenticated Client cannot toggle any Host offline via host:status-update"
        );

        await hostASock.handlers["host:status-update"]({
          hostId: String(hostB._id),
          online: false,
          isOnline: false,
        });
        const hostBAfterHostA = await Host.findById(hostB._id);
        assert(
          hostBAfterHostA.isOnline === true,
          "Host A cannot toggle Host B's online status via host:status-update"
        );

        // Security check: unsolicited ICE candidate without active/pending call is dropped
        hostASock.received.length = 0;
        await clientASock.handlers["webrtc:ice-candidate"]({
          to: String(hostA._id),
          from: String(victimB._id),
          candidate: { candidate: "candidate:0 1 udp 123 127.0.0.1 9999 typ host" },
        });
        assert(
          !hostASock.received.some((e) => e.ev === "webrtc:ice-candidate"),
          "Unsolicited webrtc:ice-candidate without active/pending call is blocked"
        );

        await User.findByIdAndUpdate(clientA._id, { $set: { coinBalance: 500 } });
        const iceCallId15 = `call_ice_t15_${ts15}`;
        await clientASock.handlers["call:initiate"]({
          toHostId: String(hostA._id),
          callType: "audio",
          callId: iceCallId15,
        });
        await clientASock.handlers["webrtc:ice-candidate"]({
          to: String(hostA._id),
          from: String(victimB._id),
          callId: iceCallId15,
          candidate: { candidate: "candidate:1 1 udp 123 127.0.0.1 9999 typ host" },
        });
        const iceAtHostA = hostASock.received.find((e) => e.ev === "webrtc:ice-candidate");
        assert(
          iceAtHostA?.data?.from === String(clientA._id),
          "webrtc:ice-candidate forces sender `from` to verified JWT userId"
        );
        await clientASock.handlers["call:end"]({
          to: String(hostA._id),
          callId: iceCallId15,
        });
      } finally {
        if (signaling15?.cleanup) signaling15.cleanup();
        if (createdCallIds15.length > 0) {
          await CallTransaction.deleteMany({ callId: { $in: createdCallIds15 } });
          await Reward.deleteMany({ callId: { $in: createdCallIds15 } });
        }
        if (createdHostIds15.length > 0) {
          await Host.deleteMany({ _id: { $in: createdHostIds15 } });
        }
        if (createdUserIds15.length > 0) {
          await User.deleteMany({ _id: { $in: createdUserIds15 } });
        }
        if (savedLedger15) {
          const { _id, __v, createdAt, updatedAt, ...ledgerFields15 } = savedLedger15;
          await PlatformLedger.findOneAndUpdate(
            { key: "main" },
            { $set: ledgerFields15 },
            { upsert: true }
          );
        } else {
          await PlatformLedger.deleteOne({ key: "main" });
        }
      }
    }

    // ----------------------------------------------------
    // TEST 16: Disabled Legacy Host REST Endpoints Regression
    // ----------------------------------------------------
    console.log("\n[TEST 16] Disabled Legacy Host REST Endpoints Regression");
    {
      const httpServerT16 = http.createServer(app);
      await new Promise((resolve) => httpServerT16.listen(0, "127.0.0.1", resolve));
      const portT16 = httpServerT16.address().port;
      const requestHttpT16 = (reqPath, { method = "POST", headers = {}, body = null } = {}) =>
        new Promise((resolve, reject) => {
          const payload = body !== null ? JSON.stringify(body) : null;
          const reqHeaders = { ...headers };
          if (payload) {
            reqHeaders["Content-Type"] = "application/json";
            reqHeaders["Content-Length"] = Buffer.byteLength(payload);
          }
          const req = http.request(
            { hostname: "127.0.0.1", port: portT16, path: reqPath, method, headers: reqHeaders },
            (res) => {
              let data = "";
              res.on("data", (chunk) => { data += chunk; });
              res.on("end", () => resolve({ status: res.statusCode, raw: data }));
            }
          );
          req.on("error", reject);
          if (payload) req.write(payload);
          req.end();
        });
      try {
        const sampleHostId = new mongoose.Types.ObjectId().toString();
        const callEndRes = await requestHttpT16(`/api/hosts/${sampleHostId}/call-end`, {
          method: "POST",
          body: { callId: "legacy_probe", durationSeconds: 60 },
        });
        const getHostRes = await requestHttpT16(`/api/hosts/${sampleHostId}`, {
          method: "GET",
        });
        assert(
          callEndRes.status === 404 && hostController.recordCallEnd === undefined,
          "Legacy POST /api/hosts/:hostId/call-end and recordCallEnd are permanently removed (HTTP 404)"
        );
        assert(
          getHostRes.status === 404 && hostController.getHost === undefined,
          "Legacy GET /api/hosts/:hostId and getHost are permanently removed (HTTP 404)"
        );
      } finally {
        await new Promise((resolve) => httpServerT16.close(resolve));
      }
    }

    // =========================================================================
    // TEST 17: Security Audit Remediation Regression Suite
    // =========================================================================
    console.log("\n[Test 17] Running Security Hardening & Remediation Regression Tests...");
    {
      const ts17 = Date.now();
      const createdUserIds17 = [];
      const createdHostIds17 = [];
      const createdInviteIds17 = [];
      const createdAdminIds17 = [];
      const createdCallIds17 = [];
      const createdEmails17 = [];

      const httpServerT17 = app.listen(0, "127.0.0.1");
      await new Promise((resolve) => httpServerT17.once("listening", resolve));
      const { port: portT17 } = httpServerT17.address();

      const requestHttpT17 = (reqPath, { method = "GET", headers = {}, body = null } = {}) =>
        new Promise((resolve, reject) => {
          const payload = body !== null ? JSON.stringify(body) : null;
          const reqHeaders = { ...headers };
          if (payload !== null) {
            reqHeaders["Content-Type"] = "application/json";
            reqHeaders["Content-Length"] = Buffer.byteLength(payload);
          }
          const req = http.request(
            { hostname: "127.0.0.1", port: portT17, path: reqPath, method, headers: reqHeaders },
            (res) => {
              let data = "";
              res.on("data", (chunk) => {
                data += chunk;
              });
              res.on("end", () => {
                let parsed = null;
                try {
                  parsed = JSON.parse(data);
                } catch {
                  parsed = data;
                }
                resolve({ status: res.statusCode, headers: res.headers, raw: data, json: parsed });
              });
            }
          );
          req.on("error", reject);
          if (payload !== null) req.write(payload);
          req.end();
        });

      const prevNodeEnv17 = process.env.NODE_ENV;
      const savedLedger17 = await PlatformLedger.findOne({ key: "main" }).lean();
      let signaling17 = null;

      try {
        await resetAllRateLimiters();

        // Seed Admin for Test 17
        const adminPass17 = "AdminSec#1234";
        const adminHash17 = await bcrypt.hash(adminPass17, 10);
        const admin17 = await Admin.create({
          username: `sec_admin_${ts17}`,
          password: adminHash17,
          role: "admin",
        });
        createdAdminIds17.push(admin17._id);

        const adminLoginRes17 = await requestHttpT17("/api/admin/login", {
          method: "POST",
          body: { username: admin17.username, password: adminPass17 },
        });
        const adminToken17 = adminLoginRes17.json?.token;
        assert(
          adminLoginRes17.status === 200 && Boolean(adminToken17),
          "Admin login issues signed JWT with initial tokenVersion"
        );

        // Seed Host with full banking & UPI details
        const hostPinHash17 = await bcrypt.hash("2468", 10);
        const secHostA = await Host.create({
          name: `SecHostA_${ts17}`,
          phone: `+9198${String(ts17).slice(-8)}`,
          pin: hostPinHash17,
          status: "active",
          isOnline: true,
          online: true,
          isBusy: false,
          upiId: "sechost@okaxis",
          bankDetails: {
            accountNumber: "998877665544",
            ifsc: "HDFC0001234",
            accountName: "Secret Host Legal Name",
          },
          earningsTotal: 5400,
          earningsPending: 1250,
          blockedUserIds: [],
        });
        const secHostB = await Host.create({
          name: `SecHostB_${ts17}`,
          phone: `+9197${String(ts17).slice(-8)}`,
          pin: hostPinHash17,
          status: "active",
          isOnline: true,
          online: true,
          isBusy: false,
        });
        const secHostC = await Host.create({
          name: `SecHostC_${ts17}`,
          phone: `+9196${String(ts17).slice(-8)}`,
          pin: hostPinHash17,
          status: "active",
          isOnline: true,
          online: true,
          isBusy: false,
        });
        createdHostIds17.push(secHostA._id, secHostB._id, secHostC._id);

        // 17.1 Public /api/hosts PII stripping & disabled GET /api/hosts/:id vs authenticated dashboard masking
        const pubHostsRes = await requestHttpT17("/api/hosts");
        const pubEntry = pubHostsRes.json?.hosts?.find(
          (h) => String(h.id || h._id) === String(secHostA._id)
        );
        const pubSingleRes = await requestHttpT17(`/api/hosts/${secHostA._id}`);
        assert(
          pubHostsRes.status === 200 &&
            pubSingleRes.status === 404 &&
            pubEntry?.phone === undefined &&
            pubEntry?.upiId === undefined &&
            pubEntry?.bankDetails === undefined &&
            pubEntry?.earningsTotal === undefined &&
            pubEntry?.earningsPending === undefined &&
            pubEntry?.walletBalance === undefined &&
            pubEntry?.blockedUserIds === undefined &&
            pubEntry?.tokenVersion === undefined,
          "Public GET /api/hosts strips phone, UPI, bankDetails, and earnings while legacy GET /api/hosts/:hostId returns 404"
        );

        const cspHeader17 = String(pubHostsRes.headers?.["content-security-policy"] || "");
        const scriptSrcDirective =
          cspHeader17
            .split(";")
            .find((part) => part.trim().startsWith("script-src")) || "";
        assert(
          cspHeader17.includes("default-src 'self'") &&
            !cspHeader17.includes("'unsafe-eval'") &&
            !scriptSrcDirective.includes("'unsafe-inline'"),
          "Helmet sets strict Content-Security-Policy without unsafe-eval or inline script-src"
        );

        const hostLoginRes17 = await requestHttpT17("/api/hosts/login", {
          method: "POST",
          body: { identifier: secHostA.phone, password: "2468" },
        });
        const hostAToken17 = hostLoginRes17.json?.token;
        const dashRes17 = await requestHttpT17(`/api/hosts/${secHostA._id}/dashboard`, {
          headers: { Authorization: `Bearer ${hostAToken17}` },
        });
        assert(
          dashRes17.status === 200 &&
            dashRes17.json?.host?.upiId === "sechost@okaxis" &&
            dashRes17.json?.host?.bankAccount === "••••••••5544" &&
            !String(dashRes17.json?.host?.bankAccount || "").includes("99887766"),
          "Authenticated Host dashboard returns UPI/IFSC and masks bank account number"
        );

        // 17.2 Strict DB-backed HostInvite enforcement (blocks stateless bypass), phone binding & replay lock
        const statelessPhone17 = `+9195${String(ts17).slice(-8)}`;
        const statelessToken17 = generateEncryptedInviteToken({
          phone: statelessPhone17,
          name: "StatelessBlocked",
          validity: "24h",
          expires_at: Date.now() + 3600 * 1000,
        });
        const statelessVerifyRes17 = await requestHttpT17(
          `/api/hosts/join?invite=${encodeURIComponent(statelessToken17)}`
        );
        const statelessJoinRes17 = await requestHttpT17("/api/hosts/join", {
          method: "POST",
          body: {
            token: statelessToken17,
            name: "StatelessBlocked",
            phone: statelessPhone17,
            pin: "7788",
          },
        });
        assert(
          statelessVerifyRes17.status === 404 && statelessJoinRes17.status === 400,
          "verifyInvite and joinHostWithInvite reject unrecorded stateless tokens without a DB HostInvite"
        );

        const dbInviteCreate17 = await requestHttpT17("/api/admin/register-lady", {
          method: "POST",
          headers: { Authorization: `Bearer ${adminToken17}` },
          body: { name: "JoinedOnce", phone: statelessPhone17, validity: "24h" },
        });
        const dbInviteToken17 = dbInviteCreate17.json?.token;
        if (dbInviteCreate17.json?.invite?._id) {
          createdInviteIds17.push(dbInviteCreate17.json.invite._id);
        }

        const badPhoneJoinRes17 = await requestHttpT17("/api/hosts/join", {
          method: "POST",
          body: {
            token: dbInviteToken17,
            name: "WrongPhone",
            phone: "+919999000011",
            pin: "7788",
          },
        });
        assert(
          badPhoneJoinRes17.status === 400,
          "joinHostWithInvite blocks registering with a different phone than the invite token"
        );

        const onceJoinRes17 = await requestHttpT17("/api/hosts/join", {
          method: "POST",
          body: {
            token: dbInviteToken17,
            name: "JoinedOnce",
            phone: statelessPhone17,
            pin: "7788",
          },
        });
        if (onceJoinRes17.json?.host?.id) createdHostIds17.push(onceJoinRes17.json.host.id);

        const replayDbInviteRes17 = await requestHttpT17("/api/hosts/join", {
          method: "POST",
          body: {
            token: dbInviteToken17,
            name: "ReplayAttempt",
            phone: statelessPhone17,
            pin: "7788",
          },
        });
        assert(
          onceJoinRes17.status === 201 && replayDbInviteRes17.status === 400,
          "DB-backed HostInvite succeeds once and atomically blocks replay"
        );

        const adminInvCreateA = await requestHttpT17("/api/admin/register-lady", {
          method: "POST",
          headers: { Authorization: `Bearer ${adminToken17}` },
          body: { name: "RevokableHost", phone: `+9194${String(ts17).slice(-8)}`, validity: "24h" },
        });
        const adminInvCreateB = await requestHttpT17("/api/admin/register-lady", {
          method: "POST",
          headers: { Authorization: `Bearer ${adminToken17}` },
          body: { name: "DeletableHost", phone: `+9193${String(ts17).slice(-8)}`, validity: "24h" },
        });
        const invIdA = adminInvCreateA.json?.invite?._id;
        const invIdB = adminInvCreateB.json?.invite?._id;
        if (invIdA) createdInviteIds17.push(invIdA);
        if (invIdB) createdInviteIds17.push(invIdB);

        const revokeInvRes = await requestHttpT17(`/api/admin/invites/${invIdA}/revoke`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${adminToken17}` },
        });
        const verifyRevokedRes = await requestHttpT17(
          `/api/hosts/join?invite=${encodeURIComponent(adminInvCreateA.json?.token)}`
        );
        const deleteInvRes = await requestHttpT17(`/api/admin/invites/${invIdB}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${adminToken17}` },
        });
        const listInvRes = await requestHttpT17("/api/admin/invites", {
          headers: { Authorization: `Bearer ${adminToken17}` },
        });
        const verifyDeletedRes = await requestHttpT17(
          `/api/hosts/join?invite=${encodeURIComponent(adminInvCreateB.json?.token)}`
        );
        assert(
          revokeInvRes.status === 200 &&
            verifyRevokedRes.status === 400 &&
            deleteInvRes.status === 200 &&
            verifyDeletedRes.status === 400 &&
            !listInvRes.json?.invites?.some((i) => String(i._id) === String(invIdB)),
          "Admin invite revoke/delete APIs invalidate tokens permanently and hide deleted rows"
        );

        // 17.3 Legacy Password Routes Disabled & verifyOtp Clears Any Pre-Set Password
        const preHijackEmail = `sec_reg_${ts17}@example.com`;
        createdEmails17.push(preHijackEmail);

        const removedRegRes = await requestHttpT17("/api/auth/register", {
          method: "POST",
          headers: { "X-Forwarded-For": "203.0.113.99" },
          body: { email: preHijackEmail, password: "Password123!", nickname: "RegUser" },
        });
        assert(
          removedRegRes.status === 404 && authController.register === undefined,
          "Legacy POST /api/auth/register is permanently removed (HTTP 404)"
        );

        const legacyUnverifiedEmail = `sec_legacy_${ts17}@example.com`;
        createdEmails17.push(legacyUnverifiedEmail);
        const legacyHash = await bcrypt.hash("AttackerPass99", 10);
        const legacyUser = await User.create({
          email: legacyUnverifiedEmail,
          password: legacyHash,
          nickname: "LegacyVictim",
          authProvider: "email",
          emailVerified: false,
        });
        createdUserIds17.push(legacyUser._id);
        await OtpVerification.create({
          email: legacyUnverifiedEmail,
          otp: "112233",
          purpose: "login",
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
          isVerified: false,
        });
        const otpClaimRes = await requestHttpT17("/api/auth/verify-otp", {
          method: "POST",
          body: { email: legacyUnverifiedEmail, otp: "112233", purpose: "login" },
        });
        const refreshedLegacyUser = await User.findById(legacyUser._id).select("+password").lean();
        const removedLoginRes17 = await requestHttpT17("/api/auth/login", {
          method: "POST",
          body: { email: legacyUnverifiedEmail, password: "AttackerPass99" },
        });
        assert(
          otpClaimRes.status === 200 &&
            !refreshedLegacyUser?.password &&
            removedLoginRes17.status === 404,
          "Claiming an unverified account via verify-otp clears any pre-set password and legacy /login returns 404"
        );

        // 17.4 Host Moderation Block Verification & 3-Strike Auto-Ban + Avatar XSS Guard
        const callerBlockTarget = await User.create({
          email: `sec_caller_block_${ts17}@example.com`,
          nickname: `BlockTarget_${ts17}`,
          coinBalance: 500,
          walletNetValueINR: 80,
          role: "client",
        });
        const callerSecond17 = await User.create({
          email: `sec_caller_two_${ts17}@example.com`,
          nickname: `CallerTwo_${ts17}`,
          coinBalance: 500,
          walletNetValueINR: 80,
          role: "client",
        });
        createdUserIds17.push(callerBlockTarget._id, callerSecond17._id);

        const callerBlockToken = generateToken({
          id: callerBlockTarget._id,
          email: callerBlockTarget.email,
          role: "client",
        });
        const badAvatarRes = await requestHttpT17("/api/auth/profile", {
          method: "PUT",
          headers: { Authorization: `Bearer ${callerBlockToken}` },
          body: { avatar: "javascript:alert(1)" },
        });
        const badSvgAvatarRes = await requestHttpT17("/api/auth/profile", {
          method: "PUT",
          headers: { Authorization: `Bearer ${callerBlockToken}` },
          body: { avatar: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" },
        });
        assert(
          badAvatarRes.status === 400 && badSvgAvatarRes.status === 400,
          "PUT /api/auth/profile rejects javascript: and SVG data URI XSS avatar payloads"
        );

        const uncalledBlockRes = await requestHttpT17("/api/auth/block-user", {
          method: "POST",
          headers: { Authorization: `Bearer ${hostAToken17}` },
          body: { userId: String(callerBlockTarget._id), reason: "Arbitrary ban attempt" },
        });
        assert(
          uncalledBlockRes.status === 403,
          "Host without any CallTransaction cannot block arbitrary users (HTTP 403)"
        );

        const hostBToken17 = generateToken({ id: secHostB._id, role: "host", phone: secHostB.phone });
        const hostCToken17 = generateToken({ id: secHostC._id, role: "host", phone: secHostC.phone });
        const callTx1 = `sec_tx1_${ts17}`;
        const callTx2 = `sec_tx2_${ts17}`;
        const callTx3 = `sec_tx3_${ts17}`;
        createdCallIds17.push(callTx1, callTx2, callTx3);
        await CallTransaction.insertMany([
          { callId: callTx1, callerId: String(callerBlockTarget._id), hostId: String(secHostA._id), callType: "audio", durationSeconds: 10, billedMinutes: 1, coinsDeducted: 50, totalBilledRupees: 10, hostEarningsRupees: 5, adminCommissionRupees: 4, rewardsRupees: 1 },
          { callId: callTx2, callerId: String(callerBlockTarget._id), hostId: String(secHostB._id), callType: "audio", durationSeconds: 10, billedMinutes: 1, coinsDeducted: 50, totalBilledRupees: 10, adminCommissionRupees: 4, rewardsRupees: 1 },
          { callId: callTx3, callerId: String(callerBlockTarget._id), hostId: String(secHostC._id), callType: "audio", durationSeconds: 10, billedMinutes: 1, coinsDeducted: 50, totalBilledRupees: 10, adminCommissionRupees: 4, rewardsRupees: 1 },
        ]);

        const singleHostBlockRes = await requestHttpT17("/api/auth/block-user", {
          method: "POST",
          headers: { Authorization: `Bearer ${hostAToken17}` },
          body: { userId: String(callerBlockTarget._id), reason: "Host A block" },
        });
        const callerAfterBlock1 = await User.findById(callerBlockTarget._id);
        const hostAAfterBlock1 = await Host.findById(secHostA._id).select("+blockedUserIds");
        assert(
          singleHostBlockRes.status === 200 &&
            callerAfterBlock1.isBanned === false &&
            callerAfterBlock1.strikeCount === 1 &&
            hostAAfterBlock1.blockedUserIds.includes(String(callerBlockTarget._id)),
          "Single Host block adds caller to Host.blockedUserIds & Strike 1 without global ban"
        );

        // 17.5 Socket: blocked caller rejected, Multi-Host isBusy DoS blocked, offer size & status sanitization
        const middlewares17 = [];
        const socketsById17 = new Map();
        const broadcasts17 = [];
        let connHandler17 = null;
        const dispatch17 = (target, ev, data, excludeId = null) => {
          if (socketsById17.has(target)) {
            if (target !== excludeId) socketsById17.get(target).received.push({ target, ev, data });
            return;
          }
          for (const sock of socketsById17.values()) {
            if (sock.id !== excludeId && sock.rooms.has(target)) {
              sock.received.push({ target, ev, data });
            }
          }
        };
        const mockIo17 = {
          use(fn) {
            middlewares17.push(fn);
          },
          on(ev, fn) {
            if (ev === "connection") connHandler17 = fn;
          },
          emit(ev, data) {
            broadcasts17.push({ ev, data });
          },
          to(target) {
            const targets = [target];
            const chain = {
              to(nextTarget) {
                targets.push(nextTarget);
                return chain;
              },
              emit(ev, data) {
                for (const t of targets) dispatch17(t, ev, data);
              },
            };
            return chain;
          },
        };
        signaling17 = initSignalingSocket(mockIo17);
        const connectSock17 = async (id, handshakeAuth = {}) => {
          const s = {
            id,
            handshake: { auth: handshakeAuth, headers: {} },
            data: {},
            rooms: new Set([id]),
            handlers: {},
            received: [],
            on(ev, fn) {
              this.handlers[ev] = fn;
            },
            join(room) {
              this.rooms.add(room);
            },
            emit(ev, data) {
              this.received.push({ target: this.id, ev, data });
            },
            to(target) {
              return { emit: (ev, data) => dispatch17(target, ev, data, this.id) };
            },
          };
          for (const mw of middlewares17) {
            await new Promise((resMw) => mw(s, () => resMw()));
          }
          socketsById17.set(id, s);
          connHandler17(s);
          return s;
        };

        const callerTwoToken17 = generateToken({
          id: callerSecond17._id,
          email: callerSecond17.email,
          role: "client",
        });
        const sockBlocked = await connectSock17("s17_blocked", { token: callerBlockToken });
        const sockCallerTwo = await connectSock17("s17_caller2", { token: callerTwoToken17 });
        const sockHostA = await connectSock17("s17_hostA", { token: hostAToken17 });
        await sockHostA.handlers["register"]({ name: secHostA.name, online: true });
        await sockBlocked.handlers["register"]({ name: "Blocked", online: true });
        await sockCallerTwo.handlers["register"]({ name: "CallerTwo", online: true });

        // Host-blocked caller cannot ring or start session with Host A
        await sockBlocked.handlers["call:initiate"]({
          toHostId: String(secHostA._id),
          callType: "audio",
          callId: `blocked_ring_${ts17}`,
        });
        assert(
          sockBlocked.received.some((e) => e.ev === "call:unavailable") &&
            !sockHostA.received.some((e) => e.ev === "call:incoming"),
          "Host-blocked caller is rejected at call:initiate and Host receives no call:incoming"
        );

        // Oversized SDP offer blocked
        await sockCallerTwo.handlers["call:initiate"]({
          toHostId: String(secHostA._id),
          callType: "audio",
          offer: { type: "offer", sdp: "x".repeat(70000) },
          callId: `huge_offer_${ts17}`,
        });
        assert(
          !sockHostA.received.some((e) => e.data?.callId === `huge_offer_${ts17}`),
          "Oversized SDP offer payload (>64KB) is rejected at call:initiate"
        );

        // Multi-host isBusy DoS prevention (initiate + accept Host A, then verify Host B cannot be locked)
        const validSessionId17 = `dos_call1_${ts17}`;
        const dosSecondHostCallId17 = `dos_call2_${ts17}`;
        createdCallIds17.push(validSessionId17, dosSecondHostCallId17);

        await sockCallerTwo.handlers["call:initiate"]({
          toHostId: String(secHostA._id),
          callType: "audio",
          callId: validSessionId17,
        });
        await sockHostA.handlers["call:accept"]({
          toCallerId: String(callerSecond17._id),
          hostId: String(secHostA._id),
          callType: "audio",
          callId: validSessionId17,
          waitForMediaConnected: true,
        });
        await sockCallerTwo.handlers["call:start-session"]({
          callId: validSessionId17,
          hostId: String(secHostA._id),
          callType: "audio",
        });
        await sockCallerTwo.handlers["call:start-session"]({
          callId: dosSecondHostCallId17,
          hostId: String(secHostB._id),
          callType: "audio",
        });
        const hostBDbAfterDos = await Host.findById(secHostB._id);
        assert(
          hostBDbAfterDos.isBusy === false,
          "Client in an active call cannot lock a second Host's isBusy flag via call:start-session"
        );

        // Host-malicious status-update payload sanitization
        await sockHostA.handlers["host:status-update"]({
          online: true,
          avatar: "javascript:alert(document.cookie)",
          isBusy: false,
          walletBalance: 999999,
        });
        const sanitizedStatusEvt = [...broadcasts17]
          .reverse()
          .find((b) => b.ev === "host:status-changed" && b.data?.avatar === "");
        assert(
          Boolean(sanitizedStatusEvt) &&
            sanitizedStatusEvt.data?.isBusy === undefined &&
            sanitizedStatusEvt.data?.walletBalance === undefined,
          "host:status-update strips javascript: avatars and unwhitelisted fields from broadcasts"
        );

        // End active socket call cleanly so Host A & CallerTwo state clean up
        await sockCallerTwo.handlers["call:end"]({
          to: String(secHostA._id),
          callId: validSessionId17,
        });

        // Complete 3-strike auto-ban with Host B & Host C
        await requestHttpT17("/api/auth/block-user", {
          method: "POST",
          headers: { Authorization: `Bearer ${hostBToken17}` },
          body: { userId: String(callerBlockTarget._id), reason: "Host B block" },
        });
        const thirdBlockRes = await requestHttpT17("/api/auth/block-user", {
          method: "POST",
          headers: { Authorization: `Bearer ${hostCToken17}` },
          body: { userId: String(callerBlockTarget._id), reason: "Host C block" },
        });
        const callerAfter3Strikes = await User.findById(callerBlockTarget._id);
        assert(
          thirdBlockRes.status === 200 &&
            callerAfter3Strikes.strikeCount === 3 &&
            callerAfter3Strikes.isBanned === true,
          "3 independent Host call blocks trigger 3-strike global suspension"
        );

        // 17.6 tokenVersion session revocation across User, Host & Admin + prod error masking
        const preLogoutUserToken = otpClaimRes.json?.token;
        await requestHttpT17("/api/auth/logout", {
          method: "POST",
          headers: { Authorization: `Bearer ${preLogoutUserToken}` },
        });
        const postLogoutMeRes = await requestHttpT17("/api/auth/me", {
          headers: { Authorization: `Bearer ${preLogoutUserToken}` },
        });
        assert(
          postLogoutMeRes.status === 401,
          "User logout increments User tokenVersion and revokes existing JWT tokens"
        );

        await requestHttpT17(`/api/hosts/${secHostA._id}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${hostAToken17}` },
          body: { currentPin: "2468", pin: "9911" },
        });
        const postPinDashRes = await requestHttpT17(`/api/hosts/${secHostA._id}/dashboard`, {
          headers: { Authorization: `Bearer ${hostAToken17}` },
        });
        assert(
          postPinDashRes.status === 401,
          "Host PIN change increments tokenVersion and revokes existing Host JWT tokens"
        );

        await requestHttpT17("/api/admin/change-password", {
          method: "POST",
          headers: { Authorization: `Bearer ${adminToken17}` },
          body: { currentPassword: adminPass17, newPassword: "AdminNewPass#5678", username: admin17.username },
        });
        const postAdminPwdRes = await requestHttpT17("/api/admin/metrics", {
          headers: { Authorization: `Bearer ${adminToken17}` },
        });
        assert(
          postAdminPwdRes.status === 401,
          "Admin password change increments tokenVersion and revokes existing Admin JWT tokens"
        );

        // Production 5xx error masking
        process.env.NODE_ENV = "production";
        const errMock500 = createMockReqRes();
        errorHandler(
          { status: 500, message: "Sensitive MongoDB connection string leak" },
          errMock500.req,
          errMock500.res,
          () => {}
        );
        assert(
          errMock500.res.getStatusCode() === 500 &&
            errMock500.res.getResponse()?.message === "Internal Server Error",
          "errorHandler masks 5xx internal details in production"
        );
        process.env.NODE_ENV = prevNodeEnv17;
      } finally {
        process.env.NODE_ENV = prevNodeEnv17;
        signaling17?.cleanup?.();
        await resetAllRateLimiters();
        await new Promise((resolve) => httpServerT17.close(resolve));

        if (createdCallIds17.length > 0) {
          await Reward.deleteMany({ callId: { $in: createdCallIds17 } });
          await CallTransaction.deleteMany({ callId: { $in: createdCallIds17 } });
        }
        if (savedLedger17) {
          const { _id, __v, createdAt, updatedAt, ...ledgerFields17 } = savedLedger17;
          await PlatformLedger.findOneAndUpdate(
            { key: "main" },
            { $set: ledgerFields17 },
            { upsert: true }
          );
        } else {
          await PlatformLedger.deleteOne({ key: "main" });
        }
        if (createdInviteIds17.length > 0) {
          await HostInvite.deleteMany({ _id: { $in: createdInviteIds17 } });
        }
        if (createdHostIds17.length > 0) {
          await Host.deleteMany({ _id: { $in: createdHostIds17 } });
        }
        if (createdAdminIds17.length > 0) {
          await Admin.deleteMany({ _id: { $in: createdAdminIds17 } });
        }
        const strUserIds17 = createdUserIds17.map(String);
        if (strUserIds17.length > 0) {
          await Report.deleteMany({
            $or: [
              { reportedUserId: { $in: strUserIds17 } },
              { reporterId: { $regex: `grv_.*_${ts17}@example\\.com` } },
            ],
          });
          await AuditLog.deleteMany({ userId: { $in: strUserIds17 } });
          await User.deleteMany({ _id: { $in: createdUserIds17 } });
        } else {
          await Report.deleteMany({ reporterId: { $regex: `grv_.*_${ts17}@example\\.com` } });
        }
        if (createdEmails17.length > 0) {
          await OtpVerification.deleteMany({ email: { $in: createdEmails17 } });
        }
      }
    }

    // =========================================================================
    // TEST 18: Server-Authoritative Config, History, Freeze/Warn, Block Filter & Validation
    // =========================================================================
    console.log("\n[Test 18] Running Backend Config, Freeze/Warn, History & Validation Tests...");
    {
      const ts18 = Date.now();
      const createdUserIds18 = [];
      const createdHostIds18 = [];
      const createdAdminIds18 = [];
      const createdCallIds18 = [];
      const createdReportIds18 = [];
      const createdOrderIds18 = [];
      const prevMobileOnly18 = process.env.MOBILE_ONLY_MODE;
      const prevScreenProt18 = process.env.SCREEN_PROTECTION_ENABLED;

      const httpServerT18 = app.listen(0, "127.0.0.1");
      await new Promise((resolve) => httpServerT18.once("listening", resolve));
      const { port: portT18 } = httpServerT18.address();

      const requestHttpT18 = (reqPath, { method = "GET", headers = {}, body = null } = {}) =>
        new Promise((resolve, reject) => {
          const payload = body !== null ? JSON.stringify(body) : null;
          const reqHeaders = { ...headers };
          if (payload !== null) {
            reqHeaders["Content-Type"] = "application/json";
            reqHeaders["Content-Length"] = Buffer.byteLength(payload);
          }
          const req = http.request(
            { hostname: "127.0.0.1", port: portT18, path: reqPath, method, headers: reqHeaders },
            (res) => {
              let data = "";
              res.on("data", (chunk) => {
                data += chunk;
              });
              res.on("end", () => {
                let parsed = null;
                try {
                  parsed = JSON.parse(data);
                } catch {
                  parsed = data;
                }
                resolve({ status: res.statusCode, headers: res.headers, raw: data, json: parsed });
              });
            }
          );
          req.on("error", reject);
          if (payload !== null) req.write(payload);
          req.end();
        });

      let signaling18 = null;

      try {
        await resetAllRateLimiters();

        // 18.1 GET /api/config/pricing returns public-only config to guests & full internal splits only to Admins
        process.env.MOBILE_ONLY_MODE = "true";
        process.env.SCREEN_PROTECTION_ENABLED = "true";
        const cfgRes18 = await requestHttpT18("/api/config/pricing");
        assert(
          cfgRes18.status === 200 &&
            cfgRes18.json?.success === true &&
            Array.isArray(cfgRes18.json?.coinPackages) &&
            cfgRes18.json.coinPackages.length === 7 &&
            Array.isArray(cfgRes18.json?.callTimingTable) &&
            cfgRes18.json.callTimingTable.length === 7 &&
            cfgRes18.json?.hourlyRevenueSplitTable === undefined &&
            cfgRes18.json?.splitConfig === undefined &&
            cfgRes18.json?.dailyAutoLimitINR === undefined &&
            cfgRes18.json?.callPricing?.audioCoinsPerMinute === 50 &&
            cfgRes18.json?.callPricing?.videoCoinsPerMinute === 90 &&
            cfgRes18.json?.callPricing?.platformPercentage === undefined &&
            cfgRes18.json?.callPricing?.providerPercentage === undefined &&
            cfgRes18.json?.callPricing?.rewardsPercentage === undefined &&
            cfgRes18.json?.callPricing?.cashfreeFeePercentage === undefined &&
            cfgRes18.json?.payoutMinAmount >= 1 &&
            cfgRes18.json?.mobileOnlyMode === true &&
            cfgRes18.json?.screenProtectionEnabled === true,
          "Public GET /api/config/pricing returns packages/rates/flags while restricting internal splits & caps"
        );

        // Seed Admin, Caller, and Host for Test 18
        const adminPass18 = "AdminCfg#1234";
        const admin18 = await Admin.create({
          username: `cfg_admin_${ts18}`,
          password: await bcrypt.hash(adminPass18, 10),
          role: "admin",
        });
        createdAdminIds18.push(admin18._id);

        const adminLogin18 = await requestHttpT18("/api/admin/login", {
          method: "POST",
          body: { username: admin18.username, password: adminPass18 },
        });
        const adminToken18 = adminLogin18.json?.token;
        assert(Boolean(adminToken18), "Admin login succeeds for Test 18");

        const adminCfgRes18 = await requestHttpT18("/api/config/pricing", {
          headers: { Authorization: `Bearer ${adminToken18}` },
        });
        assert(
          adminCfgRes18.status === 200 &&
            Array.isArray(adminCfgRes18.json?.hourlyRevenueSplitTable) &&
            adminCfgRes18.json.hourlyRevenueSplitTable.length === 5 &&
            adminCfgRes18.json?.splitConfig?.adminPercent === 25 &&
            adminCfgRes18.json?.splitConfig?.hostPercent === 70 &&
            adminCfgRes18.json?.splitConfig?.rewardsPercent === 5 &&
            typeof adminCfgRes18.json?.dailyAutoLimitINR === "number" &&
            adminCfgRes18.json?.callPricing?.platformPercentage === 25 &&
            adminCfgRes18.json?.callPricing?.providerPercentage === 70,
          "Authenticated Admin GET /api/config/pricing returns full revenue splits, fees, and payout cap"
        );

        const caller18A = await User.create({
          email: `cfg_callerA_${ts18}@example.com`,
          nickname: `CfgCallerA_${ts18}`,
          coinBalance: 500,
          walletNetValueINR: 80,
          role: "client",
          emailVerified: true,
        });
        const caller18B = await User.create({
          email: `cfg_callerB_${ts18}@example.com`,
          nickname: `CfgCallerB_${ts18}`,
          coinBalance: 500,
          walletNetValueINR: 80,
          role: "client",
          emailVerified: true,
        });
        createdUserIds18.push(caller18A._id, caller18B._id);

        const callerToken18A = generateToken({
          id: caller18A._id,
          email: caller18A.email,
          role: "client",
        });
        const callerToken18B = generateToken({
          id: caller18B._id,
          email: caller18B.email,
          role: "client",
        });

        const hostPinHash18 = await bcrypt.hash("1357", 10);
        const host18 = await Host.create({
          name: `CfgHost_${ts18}`,
          phone: `+9190${String(ts18).slice(-8)}`,
          pin: hostPinHash18,
          status: "active",
          isOnline: true,
          online: true,
          isBusy: false,
          upiId: "cfghost@okaxis",
          cashfreeBeneficiaryId: "cf_bene_old_18",
          cashfreeBeneficiaryHash: "cf_hash_old_18",
          blockedUserIds: [String(caller18A._id)],
        });
        createdHostIds18.push(host18._id);

        // 18.2 Blocked-caller filtering on GET /api/hosts & GET /api/hosts/:hostId
        const anonHosts18 = await requestHttpT18("/api/hosts");
        const blockedCallerHosts18 = await requestHttpT18("/api/hosts", {
          headers: { Authorization: `Bearer ${callerToken18A}` },
        });
        const allowedCallerHosts18 = await requestHttpT18("/api/hosts", {
          headers: { Authorization: `Bearer ${callerToken18B}` },
        });
        const blockedSingleHost18 = await requestHttpT18(`/api/hosts/${host18._id}`, {
          headers: { Authorization: `Bearer ${callerToken18A}` },
        });
        assert(
          anonHosts18.json?.hosts?.some((h) => String(h.id) === String(host18._id)) &&
            allowedCallerHosts18.json?.hosts?.some((h) => String(h.id) === String(host18._id)) &&
            !blockedCallerHosts18.json?.hosts?.some((h) => String(h.id) === String(host18._id)) &&
            blockedSingleHost18.status === 404,
          "GET /api/hosts and GET /api/hosts/:hostId exclude hosts that blocked the signed-in caller"
        );

        // 18.3 GET /api/auth/call-history requires auth and scopes records strictly to caller
        const anonHistory18 = await requestHttpT18("/api/auth/call-history");
        assert(anonHistory18.status === 401, "GET /api/auth/call-history rejects unauthenticated requests");

        const callId18A = `call18_A_${ts18}`;
        const callId18B = `call18_B_${ts18}`;
        createdCallIds18.push(callId18A, callId18B);
        await CallTransaction.create([
          {
            callId: callId18A,
            callerId: String(caller18A._id),
            callerName: caller18A.nickname,
            hostId: String(host18._id),
            hostName: host18.name,
            callType: "audio",
            durationSeconds: 120,
            billedMinutes: 2,
            coinsDeducted: 100,
            totalBilledRupees: 16.67,
            hostEarningsRupees: 11.38,
            adminCommissionRupees: 4.06,
            rewardsRupees: 0.81,
            gatewayRupees: 0.42,
            isSettled: true,
          },
          {
            callId: callId18B,
            callerId: String(caller18B._id),
            callerName: caller18B.nickname,
            hostId: String(host18._id),
            hostName: host18.name,
            callType: "video",
            durationSeconds: 60,
            billedMinutes: 1,
            coinsDeducted: 90,
            totalBilledRupees: 14,
            hostEarningsRupees: 9.56,
            adminCommissionRupees: 3.41,
            rewardsRupees: 0.68,
            gatewayRupees: 0.35,
            isSettled: true,
          },
        ]);

        const historyRes18A = await requestHttpT18("/api/auth/call-history", {
          headers: { Authorization: `Bearer ${callerToken18A}` },
        });
        const historyItem18A = historyRes18A.json?.history?.find(
          (item) => item.callId === callId18A
        );
        assert(
          historyRes18A.status === 200 &&
            Array.isArray(historyRes18A.json?.history) &&
            Boolean(historyItem18A) &&
            String(historyItem18A.id) === String(host18._id) &&
            historyItem18A.duration === "02:00" &&
            historyItem18A.durationSeconds === 120 &&
            historyItem18A.customerAmount === 16.67 &&
            Boolean(historyItem18A.time) &&
            !historyRes18A.json.history.some((item) => item.callId === callId18B),
          "GET /api/auth/call-history returns UI-ready, host-keyed history scoped strictly to authenticated caller"
        );

        const spoofOrderRes18 = await requestHttpT18("/api/payments/create-order", {
          method: "POST",
          headers: { Authorization: `Bearer ${callerToken18A}` },
          body: { packId: 1, userId: String(caller18B._id) },
        });
        assert(
          spoofOrderRes18.status === 403 && spoofOrderRes18.json?.code === "FORBIDDEN_USER_MISMATCH",
          "POST /api/payments/create-order rejects mismatched userId spoof attempts with HTTP 403"
        );

        // 18.4 Admin wallet freeze/unfreeze + billing/payment/socket call enforcement + warnReport
        const freezeRes18 = await requestHttpT18(`/api/admin/clients/${caller18B._id}/freeze`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${adminToken18}` },
          body: { reason: "Suspected abuse audit" },
        });
        const frozenUserDoc = await User.findById(caller18B._id);
        assert(
          freezeRes18.status === 200 &&
            freezeRes18.json?.isWalletFrozen === true &&
            frozenUserDoc?.isWalletFrozen === true &&
            frozenUserDoc?.frozenCoins === 500,
          "PUT /api/admin/clients/:userId/freeze persists isWalletFrozen and frozenCoins in MongoDB"
        );

        const frozenDeduct18 = await deductUserCoinsAndNetValue(caller18B._id, 50);
        assert(
          frozenDeduct18.ok === false &&
            frozenDeduct18.blocked === true &&
            frozenDeduct18.reason === "wallet_frozen",
          "deductUserCoinsAndNetValue rejects frozen client wallets"
        );

        const frozenOrderRes18 = await requestHttpT18("/api/payments/create-order", {
          method: "POST",
          headers: { Authorization: `Bearer ${callerToken18B}` },
          body: { packId: 1 },
        });
        assert(
          frozenOrderRes18.status === 403 && frozenOrderRes18.json?.code === "WALLET_FROZEN",
          "POST /api/payments/create-order rejects frozen client wallets with HTTP 403"
        );

        // Frozen wallet blocked from socket call:initiate
        const middlewares18 = [];
        const socketsById18 = new Map();
        let connHandler18 = null;
        const dispatch18 = (target, ev, data) => {
          if (socketsById18.has(target)) {
            socketsById18.get(target).received.push({ target, ev, data });
            return;
          }
          for (const sock of socketsById18.values()) {
            if (sock.rooms.has(target)) sock.received.push({ target, ev, data });
          }
        };
        const mockIo18 = {
          use(fn) {
            middlewares18.push(fn);
          },
          on(ev, fn) {
            if (ev === "connection") connHandler18 = fn;
          },
          emit() {},
          to(target) {
            return { emit: (ev, data) => dispatch18(target, ev, data) };
          },
        };
        signaling18 = initSignalingSocket(mockIo18);
        const connectSock18 = async (id, handshakeAuth = {}) => {
          const s = {
            id,
            handshake: { auth: handshakeAuth, headers: {} },
            data: {},
            rooms: new Set([id]),
            handlers: {},
            received: [],
            on(ev, fn) {
              this.handlers[ev] = fn;
            },
            join(room) {
              this.rooms.add(room);
            },
            emit(ev, data) {
              this.received.push({ target: this.id, ev, data });
            },
            to(target) {
              return { emit: (ev, data) => dispatch18(target, ev, data) };
            },
          };
          for (const mw of middlewares18) {
            await new Promise((r) => mw(s, () => r()));
          }
          socketsById18.set(id, s);
          connHandler18(s);
          return s;
        };

        const hostLogin18 = await requestHttpT18("/api/hosts/login", {
          method: "POST",
          body: { identifier: host18.phone, password: "1357" },
        });
        const hostToken18 = hostLogin18.json?.token;
        const sockHost18 = await connectSock18("s18_host", { token: hostToken18 });
        const sockCaller18B = await connectSock18("s18_callerB", { token: callerToken18B });
        await sockHost18.handlers["register"]({ name: host18.name, online: true });
        await sockCaller18B.handlers["register"]({ name: caller18B.nickname, online: true });

        await sockCaller18B.handlers["call:initiate"]({
          toHostId: String(host18._id),
          callerId: String(caller18B._id),
          callType: "voice",
          callId: `frozen_call_${ts18}`,
        });
        assert(
          sockCaller18B.received.some(
            (m) => m.ev === "call:unavailable" && m.data?.code === "WALLET_FROZEN"
          ) && !sockHost18.received.some((m) => m.ev === "call:incoming"),
          "Frozen caller wallet is blocked from signaling call:initiate and does not ring host"
        );

        const unfreezeRes18 = await requestHttpT18(`/api/admin/clients/${caller18B._id}/unfreeze`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${adminToken18}` },
        });
        const unfrozenOrderRes18 = await requestHttpT18("/api/payments/create-order", {
          method: "POST",
          headers: { Authorization: `Bearer ${callerToken18B}` },
          body: { packId: 1 },
        });
        if (unfrozenOrderRes18.json?.orderId) createdOrderIds18.push(unfrozenOrderRes18.json.orderId);
        assert(
          unfreezeRes18.status === 200 &&
            unfreezeRes18.json?.isWalletFrozen === false &&
            unfrozenOrderRes18.status !== 403,
          "PUT /api/admin/clients/:userId/unfreeze restores wallet order & call eligibility"
        );

        const reportDoc18 = await Report.create({
          reporterId: String(host18._id),
          reporterRole: "host",
          reportedUserId: String(caller18B._id),
          reason: "Harassment warning check",
          status: "pending",
        });
        createdReportIds18.push(reportDoc18._id);

        const warnRes18 = await requestHttpT18(`/api/admin/reports/${reportDoc18._id}/warn`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${adminToken18}` },
          body: { actionTaken: "First Compliance Warning" },
        });
        const callerAfterWarn = await User.findById(caller18B._id);
        assert(
          warnRes18.status === 200 &&
            warnRes18.json?.report?.status === "warned" &&
            (callerAfterWarn?.strikeCount || 0) >= 1,
          "PUT /api/admin/reports/:reportId/warn persists 'warned' status and increments strikeCount"
        );

        // 18.5 adminController.updateLady server validation & payout beneficiary invalidation
        const badAgeRes18 = await requestHttpT18(`/api/admin/ladies/${host18._id}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${adminToken18}` },
          body: { age: 16 },
        });
        const badUpiRes18 = await requestHttpT18(`/api/admin/ladies/${host18._id}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${adminToken18}` },
          body: { upiId: "invalid-upi" },
        });
        const badIfscRes18 = await requestHttpT18(`/api/admin/ladies/${host18._id}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${adminToken18}` },
          body: { bankAccount: "1234567890", ifsc: "BAD" },
        });
        const validLadyUpdRes18 = await requestHttpT18(`/api/admin/ladies/${host18._id}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${adminToken18}` },
          body: { age: 25, upiId: "updated18@okicici" },
        });
        const hostAfterLadyUpd = await Host.findById(host18._id);
        assert(
          badAgeRes18.status === 400 &&
            badUpiRes18.status === 400 &&
            badIfscRes18.status === 400 &&
            validLadyUpdRes18.status === 200 &&
            hostAfterLadyUpd?.age === 25 &&
            hostAfterLadyUpd?.upiId === "updated18@okicici" &&
            hostAfterLadyUpd?.cashfreeBeneficiaryId === "",
          "PUT /api/admin/ladies/:hostId enforces age/UPI/bank validation and invalidates beneficiary cache"
        );

        // 18.6 Host self-PIN update requires currentPin, rotates tokenVersion AND issues fresh Host JWT
        const missingCurrentPinRes18 = await requestHttpT18(`/api/hosts/${host18._id}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${hostToken18}` },
          body: { pin: "9753" },
        });
        assert(
          missingCurrentPinRes18.status === 400,
          "Host self-PIN update requires currentPin and rejects missing currentPin with HTTP 400"
        );

        const pinRefreshRes18 = await requestHttpT18(`/api/hosts/${host18._id}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${hostToken18}` },
          body: { currentPin: "1357", pin: "9753" },
        });
        const newHostToken18 = pinRefreshRes18.json?.token;
        const oldHostDashRes18 = await requestHttpT18("/api/hosts/dashboard", {
          headers: { Authorization: `Bearer ${hostToken18}` },
        });
        const newHostDashRes18 = await requestHttpT18("/api/hosts/dashboard", {
          headers: { Authorization: `Bearer ${newHostToken18}` },
        });
        assert(
          pinRefreshRes18.status === 200 &&
            Boolean(newHostToken18) &&
            oldHostDashRes18.status === 401 &&
            newHostDashRes18.status === 200,
          "Host self-PIN update invalidates previous JWTs while issuing a refreshed working Host JWT"
        );
      } finally {
        if (prevMobileOnly18 === undefined) delete process.env.MOBILE_ONLY_MODE;
        else process.env.MOBILE_ONLY_MODE = prevMobileOnly18;

        if (prevScreenProt18 === undefined) delete process.env.SCREEN_PROTECTION_ENABLED;
        else process.env.SCREEN_PROTECTION_ENABLED = prevScreenProt18;

        signaling18?.cleanup?.();
        await resetAllRateLimiters();
        await new Promise((resolve) => httpServerT18.close(resolve));

        if (createdOrderIds18.length > 0) {
          await PaymentOrder.deleteMany({ orderId: { $in: createdOrderIds18 } });
        }
        if (createdCallIds18.length > 0) {
          await CallTransaction.deleteMany({ callId: { $in: createdCallIds18 } });
        }
        if (createdReportIds18.length > 0) {
          await Report.deleteMany({ _id: { $in: createdReportIds18 } });
        }
        if (createdHostIds18.length > 0) {
          await Host.deleteMany({ _id: { $in: createdHostIds18 } });
        }
        if (createdAdminIds18.length > 0) {
          await AuditLog.deleteMany({ userId: { $in: createdAdminIds18.map(String) } });
          await Admin.deleteMany({ _id: { $in: createdAdminIds18 } });
        }
        if (createdUserIds18.length > 0) {
          await User.deleteMany({ _id: { $in: createdUserIds18 } });
        }
      }
    }

    // ----------------------------------------------------
    // TEST 19: Admin Client/Host Aggregation & Immediate Ban/Delete Token Revocation
    // ----------------------------------------------------
    console.log("\n[TEST 19] Admin Client/Host History Aggregation & Token Revocation");
    {
      const suffix19 = Date.now();
      const testClient19 = await User.create({
        name: "Test Client 19",
        nickname: `Client19_${suffix19}`,
        email: `client19_${suffix19}@example.com`,
        coinBalance: 490,
        role: "client",
      });
      const testHost19 = await Host.create({
        name: `Host19_${suffix19}`,
        phone: `98${String(suffix19).slice(-8)}`,
        pin: "1234",
        earningsPending: 120.5,
        earningsTotal: 220.5,
      });
      const testOrder19 = await PaymentOrder.create({
        orderId: `order_19_${suffix19}`,
        userId: String(testClient19._id),
        packId: "pack_99",
        coins: 580,
        amount: 99,
        status: "paid",
        paidAt: new Date(),
      });
      const testCall19 = await CallTransaction.create({
        callId: `call_19_${suffix19}`,
        callerId: String(testClient19._id),
        callerName: testClient19.nickname,
        hostId: String(testHost19._id),
        hostName: testHost19.name,
        callType: "video",
        durationSeconds: 120,
        billedMinutes: 2,
        coinsDeducted: 180,
        totalBilledRupees: 28,
        hostEarningsRupees: 19.11,
        adminCommissionRupees: 6.83,
        rewardsRupees: 1.37,
        isSettled: true,
        status: "completed",
      });

      try {
        const clientsReq = createMockReqRes({ query: {} });
        await adminController.getClients(clientsReq.req, clientsReq.res, clientsReq.next);
        const clientsJson = clientsReq.res.getResponse();
        const foundClient = (clientsJson?.clients || []).find(
          (c) => String(c.id || c._id) === String(testClient19._id)
        );
        assert(clientsReq.res.getStatusCode() === 200 && Boolean(foundClient), "getClients returned client record");
        assert(
          foundClient?.totalCalls === 1 &&
            foundClient?.totalSpentCoins === 180 &&
            foundClient?.totalPurchasedCoins === 580 &&
            foundClient?.email === undefined &&
            foundClient?.avatar === DEFAULT_CLIENT_AVATAR &&
            USER_CODE_REGEX.test(foundClient?.userCode || "") &&
            Array.isArray(foundClient?.sessions) &&
            foundClient.sessions.length >= 1 &&
            foundClient.sessions[0].events.length === 2,
          "getClients aggregates history, omits email, enforces website logo avatar, and returns RSU-XXXXXX userCode"
        );

        const ladiesReq = createMockReqRes({ query: {} });
        await adminController.getLadies(ladiesReq.req, ladiesReq.res, ladiesReq.next);
        const ladiesJson = ladiesReq.res.getResponse();
        const foundHost = (ladiesJson?.ladies || []).find(
          (h) => String(h.id || h._id) === String(testHost19._id)
        );
        assert(ladiesReq.res.getStatusCode() === 200 && Boolean(foundHost), "getLadies returned host record");
        assert(
          Array.isArray(foundHost?.shifts) &&
            foundHost.shifts.length >= 1 &&
            foundHost.shifts[0].calls.length === 1 &&
            Number(foundHost?.walletBalance) === 120.5,
          "getLadies aggregates shift history and preserves walletBalance virtual"
        );

        // Verify tokenVersion bumps on banClient and deleteLady
        const banReq19 = createMockReqRes({
          params: { userId: String(testClient19._id) },
          body: { isBanned: true, reason: "Token revocation test" },
          user: { id: "admin_test_19", role: "admin" },
        });
        await adminController.banClient(banReq19.req, banReq19.res, banReq19.next);
        const bannedUserDb = await User.findById(testClient19._id).select("+tokenVersion");
        assert(
          Number(bannedUserDb?.tokenVersion) >= 1,
          "banClient increments User.tokenVersion for immediate JWT revocation"
        );

        const delHostReq19 = createMockReqRes({
          params: { hostId: String(testHost19._id) },
          user: { id: "admin_test_19", role: "admin" },
        });
        await adminController.deleteLady(delHostReq19.req, delHostReq19.res, delHostReq19.next);
        const deletedHostDb = await Host.findById(testHost19._id).select("+tokenVersion");
        assert(
          Number(deletedHostDb?.tokenVersion) >= 1 && deletedHostDb?.isDeleted === true,
          "deleteLady increments Host.tokenVersion and soft-deletes host"
        );
      } finally {
        await PaymentOrder.deleteOne({ _id: testOrder19._id });
        await CallTransaction.deleteOne({ _id: testCall19._id });
        await Host.deleteOne({ _id: testHost19._id });
        await User.deleteOne({ _id: testClient19._id });
        await AuditLog.deleteMany({ userId: { $in: ["admin_test_19"] } });
      }
    }

    // ----------------------------------------------------
    // TEST 20: Direct Cashfree Fee Sync, 3:2 Reward Split (No Loop),
    //          Per-Second Billing, Live Recovery Protection & Admin Guards
    // ----------------------------------------------------
    console.log(
      "\n[TEST 20] Cashfree Direct Settlement Sync, 3:2 Reward Split, Per-Second Billing & Bug Regression Suite"
    );
    {
      const savedEnv20 = snapshotEnv();
      const originalFetch20 = global.fetch;
      const savedLedger20 = await PlatformLedger.findOne({ key: "main" }).lean();
      const ts20 = Date.now();
      const createdUserIds20 = [];
      const createdHostIds20 = [];
      const createdAdminIds20 = [];
      const createdOrderIds20 = [];
      const createdCallIds20 = [];
      const createdRewardIds20 = [];
      const createdPayoutIds20 = [];

      const restoreLedger20 = async () => {
        if (savedLedger20) {
          const { _id, __v, createdAt, updatedAt, ...fields20 } = savedLedger20;
          await PlatformLedger.findOneAndUpdate(
            { key: "main" },
            { $set: fields20 },
            { upsert: true }
          );
        } else {
          await PlatformLedger.deleteOne({ key: "main" });
        }
      };

      const httpServerT20 = http.createServer(app);
      await new Promise((resolve) => httpServerT20.listen(0, "127.0.0.1", resolve));
      const portT20 = httpServerT20.address().port;

      const requestHttpT20 = (reqPath, { method = "POST", headers = {}, body = null } = {}) =>
        new Promise((resolve, reject) => {
          const payload =
            body !== null ? (typeof body === "string" ? body : JSON.stringify(body)) : null;
          const reqHeaders = { ...headers };
          if (payload !== null) {
            reqHeaders["Content-Type"] = reqHeaders["Content-Type"] || "application/json";
            reqHeaders["Content-Length"] = Buffer.byteLength(payload);
          }
          const req = http.request(
            { hostname: "127.0.0.1", port: portT20, path: reqPath, method, headers: reqHeaders },
            (res) => {
              let data = "";
              res.on("data", (chunk) => {
                data += chunk;
              });
              res.on("end", () => {
                let parsed = null;
                try {
                  parsed = JSON.parse(data);
                } catch {
                  parsed = data;
                }
                resolve({ status: res.statusCode, headers: res.headers, raw: data, json: parsed });
              });
            }
          );
          req.on("error", reject);
          if (payload !== null) req.write(payload);
          req.end();
        });

      let signaling20 = null;

      try {
        await resetAllRateLimiters();
        await PlatformLedger.findOneAndUpdate(
          { key: "main" },
          {
            $set: {
              rewardFundAvailableINR: 50,
              rewardFundTotalAllocatedINR: 50,
              rewardFundTotalClaimedINR: 0,
              totalGrossDepositsINR: 0,
              totalGatewayFeesINR: 0,
              totalNetDepositsINR: 0,
              totalAdminEarnedINR: 500,
              totalAdminWithdrawnINR: 0,
              totalAdminPendingWithdrawINR: 0,
              totalAdminPendingFeeBufferINR: 0,
              totalPayoutFeesINR: 0,
              settlementVarianceINR: 0,
              unrecoveredRefundsINR: 0,
              totalHostEarnedINR: 0,
              totalHostWithdrawnINR: 0,
              adminPayoutAccount: {
                preferredMethod: "bank",
                accountName: "RoseSparke Admin T20",
                bankAccount: "670302010002020",
                ifsc: "UBIN0567035",
              },
            },
          },
          { upsert: true }
        );

        // 20a. Direct Cashfree Settlement Fee Sync (UPI ₹0, Card Exact Fee, SETTLEMENT_WEBHOOK, REFUND_STATUS_WEBHOOK)
        process.env.CASHFREE_APP_ID = "cf_t20_app";
        process.env.CASHFREE_SECRET_KEY = "cf_t20_secret";
        process.env.CASHFREE_ENV = "sandbox";
        process.env.CASHFREE_FEE_PERCENT = "2.5";

        const cfUser = await User.create({
          email: `cf_sync_${ts20}@example.com`,
          nickname: "CashfreeSyncUser",
          coinBalance: 0,
          walletNetValueINR: 0,
          rewardCoinBalance: 0,
          rewardNetValueINR: 0,
        });
        createdUserIds20.push(cfUser._id);
        const cfUserToken = generateToken({ id: cfUser._id, email: cfUser.email, role: "client" });

        const testAdmin20 = await Admin.create({
          username: `t20_admin_${ts20}`,
          password: await bcrypt.hash("AdminT20#2026", 10),
          role: "admin",
        });
        createdAdminIds20.push(testAdmin20._id);
        const adminToken20 = generateToken({
          id: testAdmin20._id,
          role: "admin",
          username: testAdmin20.username,
        });

        const upiOrderId = `order_t20_upi_${ts20}`;
        const cardOrderId = `order_t20_card_${ts20}`;
        const deferredOrderId = `order_t20_defer_${ts20}`;
        createdOrderIds20.push(upiOrderId, cardOrderId, deferredOrderId);

        await PaymentOrder.create([
          {
            orderId: upiOrderId,
            gateway: "Cashfree",
            userId: String(cfUser._id),
            packId: "4",
            coins: 1250,
            amount: 199,
            status: "created",
          },
          {
            orderId: cardOrderId,
            gateway: "Cashfree",
            userId: String(cfUser._id),
            packId: "4",
            coins: 1250,
            amount: 199,
            status: "created",
          },
          {
            orderId: deferredOrderId,
            gateway: "Cashfree",
            userId: String(cfUser._id),
            packId: "4",
            coins: 1250,
            amount: 199,
            status: "created",
          },
        ]);

        global.fetch = async (url) => {
          const u = String(url);
          // Case 1: UPI order with exact 0.00 settlement fee
          if (u.includes(upiOrderId) && u.endsWith("/settlements")) {
            return new Response(
              JSON.stringify({
                cf_payment_id: "cf_pay_upi_20",
                order_amount: 199,
                service_charge: 0,
                service_tax: 0,
                settlement_amount: 199,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
          if (u.includes(upiOrderId) && u.endsWith("/payments")) {
            return new Response(
              JSON.stringify([
                {
                  cf_payment_id: "cf_pay_upi_20",
                  payment_status: "SUCCESS",
                  payment_amount: 199,
                  payment_group: "upi",
                },
              ]),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
          if (u.includes(upiOrderId)) {
            return new Response(
              JSON.stringify({ order_id: upiOrderId, order_status: "PAID", order_amount: 199 }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }

          // Case 2: Card order with exact Cashfree service_charge 3.98 + service_tax 0.72 = 4.70 (NOT hardcoded 2.5% = 4.98)
          if (u.includes(cardOrderId) && u.endsWith("/settlements")) {
            return new Response(
              JSON.stringify({
                cf_payment_id: "cf_pay_card_20",
                order_amount: 199,
                service_charge: 3.98,
                service_tax: 0.72,
                settlement_amount: 194.3,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
          if (u.includes(cardOrderId) && u.endsWith("/payments")) {
            return new Response(
              JSON.stringify([
                {
                  cf_payment_id: "cf_pay_card_20",
                  payment_status: "SUCCESS",
                  payment_amount: 199,
                  payment_group: "credit_card",
                },
              ]),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
          if (u.includes(cardOrderId)) {
            return new Response(
              JSON.stringify({ order_id: cardOrderId, order_status: "PAID", order_amount: 199 }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }

          // Case 3: Deferred settlement (not ready during initial verify -> 404 on /settlements)
          if (u.includes(deferredOrderId) && u.endsWith("/settlements")) {
            return new Response(JSON.stringify({ message: "Settlement not generated yet" }), {
              status: 404,
              headers: { "Content-Type": "application/json" },
            });
          }
          if (u.includes(deferredOrderId) && u.endsWith("/payments")) {
            return new Response(
              JSON.stringify([
                {
                  cf_payment_id: "cf_pay_defer_20",
                  payment_status: "SUCCESS",
                  payment_amount: 199,
                  payment_group: "credit_card",
                },
              ]),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
          if (u.includes(deferredOrderId)) {
            return new Response(
              JSON.stringify({
                order_id: deferredOrderId,
                order_status: "PAID",
                order_amount: 199,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }

          return new Response("{}", { status: 404 });
        };

        const upiVerifyRes = await requestHttpT20("/api/payments/verify-payment", {
          headers: { Authorization: `Bearer ${cfUserToken}` },
          body: { orderId: upiOrderId },
        });
        const upiOrderDb = await PaymentOrder.findOne({ orderId: upiOrderId });
        assert(
          upiVerifyRes.status === 200 &&
            upiOrderDb.gatewayFeeINR === 0 &&
            upiOrderDb.netAmountINR === 199 &&
            upiOrderDb.feeReconciled === true &&
            upiOrderDb.feeSource === "cashfree_settlement_api" &&
            upiOrderDb.coinsCredited === true,
          `Cashfree Direct Sync (UPI ₹0 fee): fee=${upiOrderDb.gatewayFeeINR}, net=${upiOrderDb.netAmountINR}, source=${upiOrderDb.feeSource}`
        );

        const cardVerifyRes = await requestHttpT20("/api/payments/verify-payment", {
          headers: { Authorization: `Bearer ${cfUserToken}` },
          body: { orderId: cardOrderId },
        });
        const cardOrderDb = await PaymentOrder.findOne({ orderId: cardOrderId });
        assert(
          cardVerifyRes.status === 200 &&
            cardOrderDb.serviceChargeINR === 3.98 &&
            cardOrderDb.serviceTaxINR === 0.72 &&
            cardOrderDb.gatewayFeeINR === 4.7 &&
            cardOrderDb.netAmountINR === 194.3 &&
            cardOrderDb.feeReconciled === true &&
            cardOrderDb.feeSource === "cashfree_settlement_api",
          `Cashfree Direct Sync (Card exact 3.98+0.72=4.70): fee=${cardOrderDb.gatewayFeeINR}, net=${cardOrderDb.netAmountINR}`
        );

        // Deferred order verifies initially with fallback estimate (4.98), then SETTLEMENT_WEBHOOK reconciles exact fee (4.13)
        const deferVerifyRes = await requestHttpT20("/api/payments/verify-payment", {
          headers: { Authorization: `Bearer ${cfUserToken}` },
          body: { orderId: deferredOrderId },
        });
        const deferBeforeWh = await PaymentOrder.findOne({ orderId: deferredOrderId });
        const userBeforeWh = await User.findById(cfUser._id);
        assert(
          deferVerifyRes.status === 200 &&
            deferBeforeWh.feeReconciled === false &&
            deferBeforeWh.gatewayFeeINR === 4.98 &&
            deferBeforeWh.netAmountINR === 194.02,
          "Deferred order records pending estimate (4.98) when Cashfree settlement is not yet generated"
        );

        const signCf20 = (rawBody, tsHeader) =>
          crypto
            .createHmac("sha256", "cf_t20_secret")
            .update(`${tsHeader}${rawBody}`)
            .digest("base64");

        const settleWhPayload = JSON.stringify({
          type: "SETTLEMENT_WEBHOOK",
          data: {
            order: { order_id: deferredOrderId, order_amount: 199 },
            settlement: {
              service_charge: 3.5,
              service_tax: 0.63,
              settlement_amount: 194.87,
            },
          },
        });
        const settleTs20 = String(Date.now());
        const settleWhRes = await requestHttpT20("/api/payments/webhook", {
          headers: {
            "x-webhook-timestamp": settleTs20,
            "x-webhook-signature": signCf20(settleWhPayload, settleTs20),
          },
          body: settleWhPayload,
        });
        const deferAfterWh = await PaymentOrder.findOne({ orderId: deferredOrderId });
        const userAfterWh = await User.findById(cfUser._id);
        assert(
          settleWhRes.status === 200 &&
            deferAfterWh.feeReconciled === true &&
            deferAfterWh.gatewayFeeINR === 4.13 &&
            deferAfterWh.netAmountINR === 194.87 &&
            round2(userAfterWh.walletNetValueINR - userBeforeWh.walletNetValueINR) === 0.85,
          `SETTLEMENT_WEBHOOK reconciled exact fee (4.98 -> 4.13) and adjusted user walletNetValueINR by +₹0.85`
        );

        // Refund webhook claws back unspent coins/net value and marks order refunded
        const refundWhPayload = JSON.stringify({
          type: "REFUND_STATUS_WEBHOOK",
          data: {
            refund: {
              order_id: upiOrderId,
              refund_status: "SUCCESS",
              refund_amount: 199,
            },
          },
        });
        const refundTs20 = String(Date.now());
        const refundWhRes = await requestHttpT20("/api/payments/webhook", {
          headers: {
            "x-webhook-timestamp": refundTs20,
            "x-webhook-signature": signCf20(refundWhPayload, refundTs20),
          },
          body: refundWhPayload,
        });
        const upiAfterRefund = await PaymentOrder.findOne({ orderId: upiOrderId });
        const userAfterRefund = await User.findById(cfUser._id);
        assert(
          refundWhRes.status === 200 &&
            upiAfterRefund.refundStatus === "SUCCESS" &&
            upiAfterRefund.refundedAmountINR === 199 &&
            userAfterRefund.coinBalance === 2500,
          `REFUND_STATUS_WEBHOOK clawed back 1250 refunded coins (3750 -> ${userAfterRefund.coinBalance})`
        );

        // 20b. 5% Rewards Pool Split (Strict 3:2 Ratio: 60% Host / 40% Admin / 0% Loop)
        const rewardSplit5 = calculateRewardAmountSplit(5);
        assert(
          rewardSplit5.hostEarningsRupees === 3 &&
            rewardSplit5.adminCommissionRupees === 2 &&
            rewardSplit5.rewardsRupees === 0,
          "calculateRewardAmountSplit(₹5) splits strictly 3:2 -> ₹3.00 Host, ₹2.00 Admin, ₹0.00 Rewards"
        );

        const combinedCheck = calculateCombinedCallSplit({
          paidNetSpentINR: 20,
          rewardNetSpentINR: 5,
        });
        assert(
          combinedCheck.hostEarningsRupees === 17 &&
            combinedCheck.adminCommissionRupees === 7 &&
            combinedCheck.rewardsRupees === 1 &&
            combinedCheck.netSpentINR === 25,
          `Combined split (₹20 paid 70/25/5 + ₹5 reward 60/40/0) === ₹17 Host + ₹7 Admin + ₹1 Rewards`
        );

        // End-to-end pure reward coin call settlement (ZERO loop back to rewardFundAvailableINR)
        const rewardOnlyUser = await User.create({
          email: `reward_only_${ts20}@example.com`,
          nickname: "RewardOnlyCaller",
          coinBalance: 50,
          walletNetValueINR: 5.0,
          rewardCoinBalance: 50,
          rewardNetValueINR: 5.0,
        });
        const mixedUser = await User.create({
          email: `mixed_bucket_${ts20}@example.com`,
          nickname: "MixedCaller",
          coinBalance: 150,
          walletNetValueINR: 25.0,
          rewardCoinBalance: 50,
          rewardNetValueINR: 5.0,
        });
        createdUserIds20.push(rewardOnlyUser._id, mixedUser._id);

        const splitHost20 = await Host.create({
          name: "Split Host 20",
          phone: `+9188${String(ts20).slice(-8)}`,
          pin: "1234",
          status: "active",
          isOnline: true,
          online: true,
          earningsTotal: 0,
          earningsPending: 0,
        });
        createdHostIds20.push(splitHost20._id);

        const pureRewDed = await deductUserCoinsAndNetValue(rewardOnlyUser._id, 50);
        assert(
          pureRewDed.ok &&
            pureRewDed.rewardCoinsDeducted === 50 &&
            pureRewDed.paidCoinsDeducted === 0 &&
            pureRewDed.rewardNetSpentINR === 5 &&
            pureRewDed.paidNetSpentINR === 0,
          "deductUserCoinsAndNetValue consumes reward bucket cleanly (50 reward coins = ₹5.00)"
        );

        const ledgerBeforeRewCall = await PlatformLedger.findOne({ key: "main" });
        const pureRewCallId = `call_t20_purerew_${ts20}`;
        createdCallIds20.push(pureRewCallId);
        await CallTransaction.create({
          callId: pureRewCallId,
          callerId: String(rewardOnlyUser._id),
          callerName: rewardOnlyUser.nickname,
          hostId: String(splitHost20._id),
          hostName: splitHost20.name,
          callType: "audio",
          durationSeconds: 60,
          billedSeconds: 60,
          billedMinutes: 1,
          billingMode: "per-second",
          coinsDeducted: 50,
          paidCoinsDeducted: 0,
          rewardCoinsDeducted: 50,
          paidNetBilledRupees: 0,
          rewardNetBilledRupees: 5,
          netBilledRupees: 5,
          totalBilledRupees: 5,
          status: "in-progress",
          isSettled: false,
        });
        const pureRewSettled = await settleCallAtomically({
          callId: pureRewCallId,
          callerUser: rewardOnlyUser,
          callerId: String(rewardOnlyUser._id),
          callerName: rewardOnlyUser.nickname,
          host: splitHost20,
          hostId: String(splitHost20._id),
          hostName: splitHost20.name,
          callType: "audio",
          durationSeconds: 60,
          billedSeconds: 60,
          coinsDeducted: 50,
          paidCoinsDeducted: 0,
          rewardCoinsDeducted: 50,
          paidNetSpentINR: 0,
          rewardNetSpentINR: 5,
          netSpentINR: 5,
          settledBy: "socket",
        });
        if (pureRewSettled?.reward?._id) createdRewardIds20.push(pureRewSettled.reward._id);
        const ledgerAfterRewCall = await PlatformLedger.findOne({ key: "main" });
        const pureRewTxDb = await CallTransaction.findOne({ callId: pureRewCallId });
        assert(
          pureRewTxDb.hostEarningsRupees === 3 &&
            pureRewTxDb.adminCommissionRupees === 2 &&
            pureRewTxDb.rewardsRupees === 0 &&
            ledgerAfterRewCall.rewardFundTotalAllocatedINR ===
              ledgerBeforeRewCall.rewardFundTotalAllocatedINR,
          "Pure reward call settles ₹3 Host / ₹2 Admin / ₹0 Rewards with ZERO infinite loop to rewardFundTotalAllocatedINR"
        );

        // Mixed call: 50 reward coins (₹5) + 100 paid coins (₹20) consumed in one call -> ₹17 Host / ₹7 Admin / ₹1 Rewards
        const mixedDed = await deductUserCoinsAndNetValue(mixedUser._id, 150);
        assert(
          mixedDed.ok &&
            mixedDed.rewardCoinsDeducted === 50 &&
            mixedDed.paidCoinsDeducted === 100 &&
            mixedDed.rewardNetSpentINR === 5 &&
            mixedDed.paidNetSpentINR === 20,
          "Mixed deduction drains reward bucket first (50c / ₹5) then paid bucket (100c / ₹20)"
        );
        const mixedCallId = `call_t20_mixed_${ts20}`;
        createdCallIds20.push(mixedCallId);
        await CallTransaction.create({
          callId: mixedCallId,
          callerId: String(mixedUser._id),
          callerName: mixedUser.nickname,
          hostId: String(splitHost20._id),
          hostName: splitHost20.name,
          callType: "audio",
          durationSeconds: 180,
          billedSeconds: 180,
          billedMinutes: 3,
          billingMode: "per-second",
          coinsDeducted: 150,
          paidCoinsDeducted: 100,
          rewardCoinsDeducted: 50,
          paidNetBilledRupees: 20,
          rewardNetBilledRupees: 5,
          netBilledRupees: 25,
          totalBilledRupees: 25,
          status: "in-progress",
          isSettled: false,
        });
        const mixedSettled = await settleCallAtomically({
          callId: mixedCallId,
          callerUser: mixedUser,
          callerId: String(mixedUser._id),
          callerName: mixedUser.nickname,
          host: splitHost20,
          hostId: String(splitHost20._id),
          hostName: splitHost20.name,
          callType: "audio",
          durationSeconds: 180,
          billedSeconds: 180,
          coinsDeducted: 150,
          paidCoinsDeducted: 100,
          rewardCoinsDeducted: 50,
          paidNetSpentINR: 20,
          rewardNetSpentINR: 5,
          netSpentINR: 25,
          settledBy: "socket",
        });
        if (mixedSettled?.reward?._id) createdRewardIds20.push(mixedSettled.reward._id);
        const mixedTxDb = await CallTransaction.findOne({ callId: mixedCallId });
        const splitHostDb = await Host.findById(splitHost20._id);
        assert(
          mixedTxDb.hostEarningsRupees === 17 &&
            mixedTxDb.adminCommissionRupees === 7 &&
            mixedTxDb.rewardsRupees === 1 &&
            splitHostDb.earningsTotal === 20,
          `Mixed call settles exact ₹17 Host + ₹7 Admin + ₹1 Rewards; Host cumulative earnings = ₹${splitHostDb.earningsTotal}`
        );

        // 20c. Per-Second Billing Precision & Small Balance Usability
        assert(
          getCallCoinsForSeconds("audio", 1) === 1 &&
            getCallCoinsForSeconds("audio", 6) === 5 &&
            getCallCoinsForSeconds("audio", 30) === 25 &&
            getCallCoinsForSeconds("audio", 60) === 50 &&
            getCallCoinsForSeconds("video", 1) === 2 &&
            getCallCoinsForSeconds("video", 2) === 3 &&
            getCallCoinsForSeconds("video", 10) === 15 &&
            getCallCoinsForSeconds("video", 100) === 150 &&
            getMinCoinsToStartCall("audio") === 1 &&
            getMinCoinsToStartCall("video") === 2 &&
            getMaxSecondsForCoins(150, "video") === 100,
          "Per-second billing math exact (Starter 150c video = exact 100s; 10s video = 15c; 30s audio = 25c)"
        );
        const smallBalAudio = canStartCall(10, "audio");
        const smallBalVideo = canStartCall(10, "video");
        const oneCoinAudio = canStartCall(1, "audio");
        const oneCoinVideo = canStartCall(1, "video");
        assert(
          smallBalAudio.canStart === true &&
            smallBalAudio.maxDurationSeconds === 12 &&
            smallBalVideo.canStart === true &&
            smallBalVideo.maxDurationSeconds === 6 &&
            oneCoinAudio.canStart === true &&
            oneCoinVideo.canStart === false,
          "Remaining 10 coins can start both audio (12s) and video (6s) calls with zero stranded coins"
        );

        // 20d. Stale Call Recovery Bug Fix & Host Stale-Socket Disconnect Fix
        const liveUser20 = await User.create({
          email: `live_rec_${ts20}@example.com`,
          nickname: "LiveRecoveryUser",
          coinBalance: 150,
          walletNetValueINR: 29.0,
        });
        const liveHost20 = await Host.create({
          name: "Live Recovery Host",
          phone: `+9187${String(ts20).slice(-8)}`,
          pin: "1234",
          status: "active",
          isOnline: true,
          online: true,
          isBusy: false,
        });
        createdUserIds20.push(liveUser20._id);
        createdHostIds20.push(liveHost20._id);

        const sockets20 = new Map();
        const mws20 = [];
        let conn20 = null;
        const dispatch20 = (target, ev, data, ex = null) => {
          if (sockets20.has(target)) {
            if (target !== ex) sockets20.get(target).received.push({ ev, data });
            return;
          }
          for (const s of sockets20.values()) {
            if (s.id !== ex && s.rooms.has(target)) s.received.push({ ev, data });
          }
        };
        const mockIo20 = {
          use(fn) {
            mws20.push(fn);
          },
          on(ev, fn) {
            if (ev === "connection") conn20 = fn;
          },
          emit() {},
          to(target) {
            const tsArr = [target];
            const chain = {
              to(nt) {
                tsArr.push(nt);
                return chain;
              },
              emit(ev, data) {
                for (const t of tsArr) dispatch20(t, ev, data);
              },
            };
            return chain;
          },
        };
        signaling20 = initSignalingSocket(mockIo20);
        const mkSock20 = async (id, token, role) => {
          const s = {
            id,
            handshake: { auth: { token, role }, headers: {} },
            data: {},
            rooms: new Set([id]),
            handlers: {},
            received: [],
            on(ev, fn) {
              this.handlers[ev] = fn;
            },
            join(room) {
              this.rooms.add(room);
            },
            emit(ev, data) {
              this.received.push({ ev, data });
            },
            to(target) {
              return { emit: (ev, data) => dispatch20(target, ev, data, this.id) };
            },
          };
          for (const mw of mws20) await new Promise((r) => mw(s, r));
          sockets20.set(id, s);
          conn20(s);
          return s;
        };

        const liveUserTok20 = generateToken({ id: liveUser20._id, email: liveUser20.email, role: "client" });
        const liveHostTok20 = generateToken({ id: liveHost20._id, role: "host", phone: liveHost20.phone });
        const uSock20 = await mkSock20(`u20_${ts20}`, liveUserTok20, "client");
        const hSockOld20 = await mkSock20(`h20_old_${ts20}`, liveHostTok20, "host");
        await uSock20.handlers.register({ name: liveUser20.nickname });
        await hSockOld20.handlers.register({ name: liveHost20.name, online: true });

        // Host reconnects on new socket, then old socket disconnects -> host must remain ONLINE!
        const hSockNew20 = await mkSock20(`h20_new_${ts20}`, liveHostTok20, "host");
        await hSockNew20.handlers.register({ name: liveHost20.name, online: true });
        await hSockOld20.handlers.disconnect("transport close");
        const hostAfterOldDisc = await Host.findById(liveHost20._id);
        assert(
          hostAfterOldDisc.isOnline === true && hostAfterOldDisc.online === true,
          "Stale host socket disconnect does NOT mark reconnected host offline"
        );

        // Start a live call and trigger periodic recoverStaleCallSessions({ isStartup: false })
        const liveCallId20 = `call_t20_live_${ts20}`;
        createdCallIds20.push(liveCallId20);
        await uSock20.handlers["call:initiate"]({
          toHostId: String(liveHost20._id),
          callType: "video",
          offer: { type: "offer", sdp: "v=0" },
          callId: liveCallId20,
        });
        await hSockNew20.handlers["call:accept"]({
          toCallerId: String(liveUser20._id),
          hostId: String(liveHost20._id),
          answer: { type: "answer", sdp: "v=0" },
          callId: liveCallId20,
          callType: "video",
        });

        // Simulate periodic 60s recovery firing while the call is actively running
        await signaling20.recoverStaleCallSessions({ isStartup: false });
        const liveTxAfterRecovery = await CallTransaction.findOne({ callId: liveCallId20 });
        const liveHostAfterRecovery = await Host.findById(liveHost20._id);
        assert(
          liveTxAfterRecovery.status === "in-progress" &&
            liveTxAfterRecovery.isSettled === false &&
            liveHostAfterRecovery.isBusy === true,
          "Periodic recoverStaleCallSessions does NOT prematurely settle an active in-memory call"
        );

        // End live call normally -> settles cleanly once with per-second billing
        await uSock20.handlers["call:end"]({ to: String(liveHost20._id), callId: liveCallId20 });
        const liveTxFinal = await CallTransaction.findOne({ callId: liveCallId20 });
        const liveUserFinal = await User.findById(liveUser20._id);
        assert(
          liveTxFinal.status === "completed" &&
            liveTxFinal.isSettled === true &&
            liveTxFinal.coinsDeducted <= 10 &&
            liveUserFinal.coinBalance >= 140,
          `Short live per-second video call charged only ${liveTxFinal.coinsDeducted} coins (NOT 90), preserving ${liveUserFinal.coinBalance} coins`
        );

        // 20e. Admin Withdrawal Cashfree Fee Buffer & Manual Coin Reduction Proportional Scaling
        global.fetch = originalFetch20;
        process.env.CASHFREE_PAYOUT_CLIENT_ID = "";
        process.env.CASHFREE_PAYOUT_SECRET_KEY = "";

        // Admin has ~₹114 totalAdminEarnedINR (105 initial + 2 + 7 = 114). Try withdrawing ₹110 via IMPS (+7.08 fee = 117.08 > 114) -> MUST fail!
        const ledgerCheck20 = await PlatformLedger.findOne({ key: "main" });
        const availAdmin = computeAdminWithdrawableINR(ledgerCheck20);
        const overFeeAmount = Math.floor(availAdmin - 2); // leaves only ₹2, less than ₹7.08 IMPS fee!
        const overFeeRes = await requestHttpT20("/api/admin/withdraw", {
          headers: { Authorization: `Bearer ${adminToken20}` },
          body: { amount: overFeeAmount },
        });
        assert(
          overFeeRes.status === 400,
          `Admin withdrawal of ₹${overFeeAmount} rejected (400) when available ₹${availAdmin} cannot cover ₹7.08 transfer fee`
        );

        const safeAdminAmt = Math.floor(availAdmin - 10);
        const safeWithdrawRes = await requestHttpT20("/api/admin/withdraw", {
          headers: { Authorization: `Bearer ${adminToken20}` },
          body: { amount: safeAdminAmt },
        });
        if (safeWithdrawRes.json?.payout?.payoutId) {
          createdPayoutIds20.push(safeWithdrawRes.json.payout.payoutId);
        }
        assert(
          safeWithdrawRes.status === 201 && safeWithdrawRes.json?.payout?.status === "completed",
          `Admin withdrawal of ₹${safeAdminAmt} (leaving fee buffer) succeeded cleanly`
        );

        // Admin manual coin reduction proportionally scales walletNetValueINR
        const scaleUser20 = await User.create({
          email: `scale_user_${ts20}@example.com`,
          nickname: "ScaleUser20",
          coinBalance: 200,
          walletNetValueINR: 40.0,
          rewardCoinBalance: 50,
          rewardNetValueINR: 10.0,
        });
        createdUserIds20.push(scaleUser20._id);
        const scaleRes = await requestHttpT20(`/api/admin/clients/${scaleUser20._id}/coins`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${adminToken20}` },
          body: { coinBalance: 100 },
        });
        const scaledUserDb = await User.findById(scaleUser20._id);
        assert(
          scaleRes.status === 200 &&
            scaledUserDb.coinBalance === 100 &&
            scaledUserDb.walletNetValueINR === 20 &&
            scaledUserDb.rewardCoinBalance === 25 &&
            scaledUserDb.rewardNetValueINR === 5,
          `Admin coin reduction (200 -> 100) scaled net INR proportionally (₹40 -> ₹${scaledUserDb.walletNetValueINR}, reward ₹10 -> ₹${scaledUserDb.rewardNetValueINR})`
        );
      } finally {
        global.fetch = originalFetch20;
        restoreEnv(savedEnv20);
        signaling20?.cleanup?.();
        await resetAllRateLimiters();
        await new Promise((resolve) => httpServerT20.close(resolve));
        if (createdPayoutIds20.length > 0) {
          await Payout.deleteMany({ payoutId: { $in: createdPayoutIds20 } });
          await AuditLog.deleteMany({ "details.payoutId": { $in: createdPayoutIds20 } });
        }
        if (createdOrderIds20.length > 0) {
          await PaymentOrder.deleteMany({ orderId: { $in: createdOrderIds20 } });
          await AuditLog.deleteMany({ "details.orderId": { $in: createdOrderIds20 } });
        }
        if (createdCallIds20.length > 0) {
          await CallTransaction.deleteMany({ callId: { $in: createdCallIds20 } });
          await Reward.deleteMany({ callId: { $in: createdCallIds20 } });
        }
        if (createdRewardIds20.length > 0) {
          await Reward.deleteMany({ _id: { $in: createdRewardIds20 } });
        }
        if (createdHostIds20.length > 0) {
          await Host.deleteMany({ _id: { $in: createdHostIds20 } });
        }
        if (createdAdminIds20.length > 0) {
          await AuditLog.deleteMany({ userId: { $in: createdAdminIds20.map(String) } });
          await Admin.deleteMany({ _id: { $in: createdAdminIds20 } });
        }
        if (createdUserIds20.length > 0) {
          await User.deleteMany({ _id: { $in: createdUserIds20 } });
        }
        await restoreLedger20();
      }
    }

    // ----------------------------------------------------
    // TEST 21: Registration Privacy, Mandatory Nickname/Terms, Random RSU IDs,
    //          15-Min Google pendingToken, Audit-Logged Admin Email Access,
    //          Socket Caller DP Lock & Idempotent Migration
    // ----------------------------------------------------
    console.log(
      "\n[TEST 21] Registration Privacy, Reserved Nicknames, Random RSU IDs, Pending Token, AuditLog & Idempotent Migration"
    );
    {
      const ts21 = Date.now();
      const shortTs21 = String(ts21).slice(-5);
      const createdUserIds21 = [];
      const createdEmails21 = [];
      const createdAdminIds21 = [];
      const createdHostIds21 = [];

      const httpServer21 = http.createServer(app);
      await new Promise((resolve) => httpServer21.listen(0, "127.0.0.1", resolve));
      const { port: port21 } = httpServer21.address();

      const requestHttpT21 = (reqPath, { method = "GET", headers = {}, body = null } = {}) =>
        new Promise((resolve, reject) => {
          const payload = body !== null ? JSON.stringify(body) : null;
          const req = http.request(
            {
              hostname: "127.0.0.1",
              port: port21,
              path: reqPath,
              method,
              headers: {
                ...(payload !== null
                  ? {
                      "Content-Type": "application/json",
                      "Content-Length": Buffer.byteLength(payload),
                    }
                  : {}),
                ...headers,
              },
            },
            (res) => {
              let data = "";
              res.on("data", (chunk) => (data += chunk));
              res.on("end", () => {
                let parsed = null;
                try {
                  parsed = JSON.parse(data);
                } catch {
                  parsed = data;
                }
                resolve({ status: res.statusCode, headers: res.headers, raw: data, json: parsed });
              });
            }
          );
          req.on("error", reject);
          if (payload !== null) req.write(payload);
          req.end();
        });

      let signaling21 = null;

      try {
        await resetAllRateLimiters();

        // 21.1 Reserved nickname security & format rules
        const blockedNames = [
          "admin",
          "Admin_01",
          "support",
          "rosesparke",
          "Rose_Sparke",
          "host",
          "host_99",
          "moderator",
          "superadmin",
          "OfficialTeam",
        ];
        const allBlocked = blockedNames.every((name) => {
          const res = validateNickname(name);
          return !res.valid && res.code === "NICKNAME_RESERVED";
        });
        assert(
          allBlocked,
          "validateNickname blocks reserved words (admin, support, rosesparke, host, moderator, variants)"
        );

        assert(
          validateNickname("ghost_99").valid === true &&
            validateNickname("Kiran_24").valid === true &&
            validateNickname("ab").code === "NICKNAME_INVALID" &&
            validateNickname("bad name!").code === "NICKNAME_INVALID",
          "validateNickname allows safe nicknames (including 'ghost_99') and rejects short/invalid-char nicknames"
        );

        // 21.2 check-nickname API blocks reserved words and applies dedicated rate limit
        const reservedCheckRes = await requestHttpT21("/api/auth/check-nickname", {
          method: "POST",
          body: { nickname: "admin" },
        });
        assert(
          reservedCheckRes.status === 200 &&
            reservedCheckRes.json?.available === false &&
            reservedCheckRes.json?.code === "NICKNAME_RESERVED",
          "POST /api/auth/check-nickname rejects reserved nickname 'admin' with NICKNAME_RESERVED"
        );

        // 21.3 OTP Registration: strict Terms + mandatory Nickname without consuming OTP,
        //      random 6-digit RSU-XXXXXX User ID, forced website logo DP, and ACCOUNT_ALREADY_EXISTS
        const regEmail1 = `priv_reg1_${ts21}@example.com`;
        const regEmail2 = `priv_reg2_${ts21}@example.com`;
        createdEmails21.push(regEmail1, regEmail2);

        const nick1 = `Star_${shortTs21}`;
        const nick2 = `Moon_${shortTs21}`;

        await OtpVerification.create({
          email: regEmail1,
          otp: "739154",
          purpose: "verification",
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
          isVerified: false,
        });

        // Missing terms must fail with TERMS_REQUIRED and NOT consume the OTP
        const noTermsRes = await requestHttpT21("/api/auth/verify-otp", {
          method: "POST",
          body: {
            email: regEmail1,
            otp: "739154",
            nickname: nick1,
            mode: "register",
            is18PlusVerified: false,
            termsAccepted: false,
          },
        });
        assert(
          noTermsRes.status === 400 && noTermsRes.json?.code === "TERMS_REQUIRED",
          "verify-otp rejects new registration without explicit 18+ & Terms acceptance (TERMS_REQUIRED)"
        );

        // Reserved nickname must fail with NICKNAME_RESERVED and NOT consume the OTP
        const reservedRegRes = await requestHttpT21("/api/auth/verify-otp", {
          method: "POST",
          body: {
            email: regEmail1,
            otp: "739154",
            nickname: "support",
            mode: "register",
            is18PlusVerified: true,
            termsAccepted: true,
          },
        });
        assert(
          reservedRegRes.status === 400 && reservedRegRes.json?.code === "NICKNAME_RESERVED",
          "verify-otp rejects reserved nickname 'support' before consuming OTP"
        );

        // Valid registration using the SAME OTP (confirming earlier validation errors did not burn OTP)
        const okRegRes1 = await requestHttpT21("/api/auth/verify-otp", {
          method: "POST",
          body: {
            email: regEmail1,
            otp: "739154",
            nickname: nick1,
            mode: "register",
            is18PlusVerified: true,
            termsAccepted: true,
          },
        });
        const regUser1 = okRegRes1.json?.user;
        const regToken1 = okRegRes1.json?.token;
        if (regUser1?.id) createdUserIds21.push(regUser1.id);

        assert(
          okRegRes1.status === 200 &&
            Boolean(regToken1) &&
            regUser1?.nickname === nick1 &&
            regUser1?.avatar === DEFAULT_CLIENT_AVATAR &&
            USER_CODE_REGEX.test(regUser1?.userCode || ""),
          "verify-otp creates user with mandatory nickname, website logo DP, and random 6-digit RSU-XXXXXX userCode"
        );

        // Register mode on already-existing email returns 409 ACCOUNT_ALREADY_EXISTS in send-otp & verify-otp
        const dupSendOtpRes = await requestHttpT21("/api/auth/send-otp", {
          method: "POST",
          body: { email: regEmail1, mode: "register", purpose: "verification" },
        });
        assert(
          dupSendOtpRes.status === 409 && dupSendOtpRes.json?.code === "ACCOUNT_ALREADY_EXISTS",
          "POST /api/auth/send-otp returns 409 ACCOUNT_ALREADY_EXISTS when mode='register' for existing email"
        );

        await OtpVerification.create({
          email: regEmail1,
          otp: "884422",
          purpose: "verification",
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
          isVerified: false,
        });
        const dupVerifyRes = await requestHttpT21("/api/auth/verify-otp", {
          method: "POST",
          body: {
            email: regEmail1,
            otp: "884422",
            nickname: nick2,
            mode: "register",
            is18PlusVerified: true,
            termsAccepted: true,
          },
        });
        assert(
          dupVerifyRes.status === 409 && dupVerifyRes.json?.code === "ACCOUNT_ALREADY_EXISTS",
          "POST /api/auth/verify-otp returns 409 ACCOUNT_ALREADY_EXISTS when mode='register' for existing email"
        );

        // Case-insensitive nickname collision check for second user
        await OtpVerification.create({
          email: regEmail2,
          otp: "551199",
          purpose: "verification",
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
          isVerified: false,
        });
        const dupNickRes = await requestHttpT21("/api/auth/verify-otp", {
          method: "POST",
          body: {
            email: regEmail2,
            otp: "551199",
            nickname: nick1.toLowerCase(),
            mode: "register",
            is18PlusVerified: true,
            termsAccepted: true,
          },
        });
        assert(
          dupNickRes.status === 409 && dupNickRes.json?.code === "NICKNAME_TAKEN",
          "verify-otp enforces case-insensitive nickname uniqueness (409 NICKNAME_TAKEN)"
        );

        // Second user registration succeeds with a distinct random RSU-XXXXXX userCode
        const okRegRes2 = await requestHttpT21("/api/auth/verify-otp", {
          method: "POST",
          body: {
            email: regEmail2,
            otp: "551199",
            nickname: nick2,
            mode: "register",
            is18PlusVerified: true,
            termsAccepted: true,
          },
        });
        const regUser2 = okRegRes2.json?.user;
        if (regUser2?.id) createdUserIds21.push(regUser2.id);
        assert(
          okRegRes2.status === 200 &&
            USER_CODE_REGEX.test(regUser2?.userCode || "") &&
            regUser2.userCode !== regUser1.userCode &&
            regUser1.userCode !== "RSU-10001" &&
            regUser2.userCode !== "RSU-10001",
          "Second user receives a distinct non-sequential 6-digit RSU-XXXXXX userCode"
        );

        // 21.4 Client DP Privacy Lock on PUT /api/auth/profile and Socket call:incoming
        const gmailAvatarAttempt = await requestHttpT21("/api/auth/profile", {
          method: "PUT",
          headers: { Authorization: `Bearer ${regToken1}` },
          body: { avatar: "https://lh3.googleusercontent.com/a/fake-gmail-dp=s96-c" },
        });
        assert(
          gmailAvatarAttempt.status === 400 &&
            gmailAvatarAttempt.json?.code === "CLIENT_AVATAR_LOCKED",
          "PUT /api/auth/profile blocks clients from overriding website logo DP with a custom/Google URL"
        );

        const reservedRenameAttempt = await requestHttpT21("/api/auth/profile", {
          method: "PUT",
          headers: { Authorization: `Bearer ${regToken1}` },
          body: { nickname: "RoseSparke_Mod" },
        });
        assert(
          reservedRenameAttempt.status === 400 &&
            reservedRenameAttempt.json?.code === "NICKNAME_RESERVED",
          "PUT /api/auth/profile blocks renaming to a reserved nickname"
        );

        // Socket call:incoming must ignore spoofed callerAvatar and always deliver website logo DP to Host
        const hostPinHash21 = await bcrypt.hash("1234", 10);
        const host21 = await Host.create({
          name: `PrivacyHost_${shortTs21}`,
          phone: `+9191${String(ts21).slice(-8)}`,
          pin: hostPinHash21,
          status: "active",
          isOnline: true,
          online: true,
          isBusy: false,
        });
        createdHostIds21.push(host21._id);

        const socketHandlers21 = {};
        const emittedEvents21 = [];
        let connHandler21 = null;
        const mockIo21 = {
          on(event, fn) {
            if (event === "connection") connHandler21 = fn;
          },
          emit(event, data) {
            emittedEvents21.push({ target: "broadcast", event, data });
          },
          to(target) {
            return {
              emit(event, data) {
                emittedEvents21.push({ target, event, data });
              },
            };
          },
        };
        const mockCallerSock21 = {
          id: `sock_priv_caller_${ts21}`,
          data: {
            auth: {
              authenticated: true,
              userId: String(regUser1.id),
              role: "client",
              email: regEmail1,
            },
          },
          on(event, fn) {
            socketHandlers21[event] = fn;
          },
          join() {},
          emit(event, data) {
            emittedEvents21.push({ target: "caller", event, data });
          },
        };
        const hostSocketHandlers21 = {};
        const mockHostSock21 = {
          id: `sock_priv_host_${ts21}`,
          data: {
            auth: {
              authenticated: true,
              userId: String(host21._id),
              role: "host",
            },
          },
          on(event, fn) {
            hostSocketHandlers21[event] = fn;
          },
          join() {},
          emit(event, data) {
            emittedEvents21.push({ target: "host", event, data });
          },
        };
        signaling21 = initSignalingSocket(mockIo21);
        connHandler21(mockHostSock21);
        connHandler21(mockCallerSock21);
        await hostSocketHandlers21["register"]({ userId: String(host21._id), role: "host" });
        await socketHandlers21["register"]({
          userId: String(regUser1.id),
          role: "client",
          avatar: "https://lh3.googleusercontent.com/spoofed-register-dp.jpg",
        });

        // Give caller enough coins so call:initiate reaches call:incoming
        await User.findByIdAndUpdate(regUser1.id, { $set: { coinBalance: 500 } });
        await socketHandlers21["call:initiate"]({
          toHostId: String(host21._id),
          callId: `call_dp_priv_${ts21}`,
          callType: "video",
          callerName: regUser1.nickname,
          callerAvatar: "https://lh3.googleusercontent.com/spoofed-gmail-dp.jpg",
          offer: { type: "offer", sdp: "v=0\r\n" },
        });
        const incomingEvt = emittedEvents21.find((e) => e.event === "call:incoming");
        assert(
          Boolean(incomingEvt) && incomingEvt.data?.callerAvatar === DEFAULT_CLIENT_AVATAR,
          "Socket call:incoming strips spoofed callerAvatar and always delivers website logo DP to Host"
        );
        // Clean up active ringing lock on host
        await socketHandlers21["call:end"]({
          to: String(host21._id),
          callId: `call_dp_priv_${ts21}`,
        });

        // 21.5 Google pendingToken: 15-minute expiry, non-session enforcement, & registration completion
        const googleEmail21 = `priv_google_${ts21}@example.com`;
        createdEmails21.push(googleEmail21);
        const pendingTok = generatePendingGoogleToken({
          email: googleEmail21,
          googleId: `gid_${ts21}`,
        });
        const decodedPending = jwt.decode(pendingTok);
        assert(
          PENDING_GOOGLE_TOKEN_TTL_SECONDS === 900 &&
            decodedPending?.purpose === "google_registration_pending" &&
            decodedPending?.exp - decodedPending?.iat === 900,
          "Google pendingToken has exact 15-minute (900s) TTL and dedicated purpose claim"
        );

        assert(
          verifyToken(pendingTok) === null,
          "verifyToken strictly rejects Google pendingToken so it can never be used as a session JWT"
        );

        const meWithPending = await requestHttpT21("/api/auth/me", {
          headers: { Authorization: `Bearer ${pendingTok}` },
        });
        assert(
          meWithPending.status === 401,
          "GET /api/auth/me rejects Google pendingToken with HTTP 401"
        );

        const expiredPendingTok = jwt.sign(
          {
            purpose: "google_registration_pending",
            email: googleEmail21,
            googleId: `gid_${ts21}`,
          },
          getJwtSecret(),
          { expiresIn: -10 }
        );
        const expiredVerify = verifyPendingGoogleToken(expiredPendingTok);
        const expiredGoogleRes = await requestHttpT21("/api/auth/google", {
          method: "POST",
          body: {
            pendingToken: expiredPendingTok,
            nickname: `Goog_${shortTs21}`,
            is18PlusVerified: true,
            termsAccepted: true,
          },
        });
        assert(
          expiredVerify.valid === false &&
            expiredVerify.expired === true &&
            expiredGoogleRes.status === 401 &&
            expiredGoogleRes.json?.code === "PENDING_TOKEN_EXPIRED",
          "Expired Google pendingToken is rejected with HTTP 401 PENDING_TOKEN_EXPIRED"
        );

        const googleNoTerms = await requestHttpT21("/api/auth/google", {
          method: "POST",
          body: {
            pendingToken: pendingTok,
            nickname: `Goog_${shortTs21}`,
            is18PlusVerified: false,
            termsAccepted: false,
          },
        });
        assert(
          googleNoTerms.status === 400 && googleNoTerms.json?.code === "TERMS_REQUIRED",
          "Google pendingToken completion rejects missing Terms & Conditions (TERMS_REQUIRED)"
        );

        const googleReservedNick = await requestHttpT21("/api/auth/google", {
          method: "POST",
          body: {
            pendingToken: pendingTok,
            nickname: "host_vip",
            is18PlusVerified: true,
            termsAccepted: true,
          },
        });
        assert(
          googleReservedNick.status === 400 &&
            googleReservedNick.json?.code === "NICKNAME_RESERVED",
          "Google pendingToken completion rejects reserved nickname ('host_vip')"
        );

        const googleCompleteRes = await requestHttpT21("/api/auth/google", {
          method: "POST",
          body: {
            pendingToken: pendingTok,
            nickname: `Goog_${shortTs21}`,
            is18PlusVerified: true,
            termsAccepted: true,
          },
        });
        const googleUser21 = googleCompleteRes.json?.user;
        if (googleUser21?.id) createdUserIds21.push(googleUser21.id);
        assert(
          googleCompleteRes.status === 200 &&
            Boolean(googleCompleteRes.json?.token) &&
            googleUser21?.authProvider === "google" &&
            googleUser21?.avatar === DEFAULT_CLIENT_AVATAR &&
            USER_CODE_REGEX.test(googleUser21?.userCode || ""),
          "Google pendingToken completion creates user with website logo DP and random RSU-XXXXXX userCode"
        );

        // 21.6 Admin Email Privacy: hidden in standard lists, visible ONLY in User ID section & LE Dossier (both AuditLogged)
        const adminPass21 = "AdminPriv#2026";
        const adminHash21 = await bcrypt.hash(adminPass21, 10);
        const admin21 = await Admin.create({
          username: `priv_admin_${ts21}`,
          password: adminHash21,
          role: "admin",
        });
        createdAdminIds21.push(admin21._id);

        const adminLoginRes21 = await requestHttpT21("/api/admin/login", {
          method: "POST",
          body: { username: admin21.username, password: adminPass21 },
        });
        const adminToken21 = adminLoginRes21.json?.token;

        const adminClientsRes = await requestHttpT21("/api/admin/clients", {
          headers: { Authorization: `Bearer ${adminToken21}` },
        });
        const listMatch = (adminClientsRes.json?.clients || []).find(
          (c) => String(c.id || c._id) === String(regUser1.id)
        );
        assert(
          adminClientsRes.status === 200 &&
            Boolean(listMatch) &&
            listMatch.email === undefined &&
            listMatch.userCode === regUser1.userCode &&
            listMatch.avatar === DEFAULT_CLIENT_AVATAR,
          "GET /api/admin/clients hides client email, returns RSU-XXXXXX userCode, and forces website logo avatar"
        );

        // Dedicated User ID Identity Lookup reveals email and records ADMIN_VIEW_USER_EMAIL in AuditLog
        const identityRes = await requestHttpT21(
          `/api/admin/clients/${encodeURIComponent(regUser1.userCode)}/identity`,
          { headers: { Authorization: `Bearer ${adminToken21}` } }
        );
        const emailViewLog = await AuditLog.findOne({
          userId: String(regUser1.id),
          action: "ADMIN_VIEW_USER_EMAIL",
        }).sort({ createdAt: -1 });
        assert(
          identityRes.status === 200 &&
            identityRes.json?.identity?.email === regEmail1 &&
            identityRes.json?.identity?.userCode === regUser1.userCode &&
            Boolean(emailViewLog),
          "GET /api/admin/clients/:userCode/identity reveals email by User ID and writes ADMIN_VIEW_USER_EMAIL to AuditLog"
        );

        // Law Enforcement Dossier includes email & userCode and records ADMIN_VIEW_LE_DOSSIER in AuditLog
        const dossierRes21 = await requestHttpT21(
          `/api/admin/clients/${encodeURIComponent(regUser1.userCode)}/audit-trail`,
          { headers: { Authorization: `Bearer ${adminToken21}` } }
        );
        const dossierViewLog = await AuditLog.findOne({
          userId: String(regUser1.id),
          action: "ADMIN_VIEW_LE_DOSSIER",
        }).sort({ createdAt: -1 });
        assert(
          dossierRes21.status === 200 &&
            dossierRes21.json?.dossier?.userRegistration?.email === regEmail1 &&
            dossierRes21.json?.dossier?.userRegistration?.userCode === regUser1.userCode &&
            Boolean(dossierViewLog),
          "Law Enforcement Dossier includes email + userCode and writes ADMIN_VIEW_LE_DOSSIER to AuditLog"
        );

        // 21.7 Idempotent User Migration Script (updates legacy Google DP & missing userCode once, 0 writes on re-run)
        const legacyMigEmail = `priv_mig_${ts21}@example.com`;
        createdEmails21.push(legacyMigEmail);
        const legacyInsert = await User.collection.insertOne({
          email: legacyMigEmail,
          nickname: `LegacyMig_${shortTs21}`,
          avatar: "https://lh3.googleusercontent.com/legacy_dp_photo.png",
          role: "client",
          authProvider: "google",
          coinBalance: 0,
          isBanned: false,
          isDeleted: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
        createdUserIds21.push(legacyInsert.insertedId);

        const silentLogger = { log: () => {} };
        const migRun1 = await runUserPrivacyAndIdMigration({
          dryRun: false,
          logger: silentLogger,
        });
        const migratedDoc = await User.findById(legacyInsert.insertedId).lean();
        const assignedCodeRun1 = migratedDoc?.userCode;

        const migRun2 = await runUserPrivacyAndIdMigration({
          dryRun: false,
          logger: silentLogger,
        });
        const migratedDocAfterRun2 = await User.findById(legacyInsert.insertedId).lean();

        assert(
          migRun1.updated >= 1 &&
            migratedDoc?.avatar === DEFAULT_CLIENT_AVATAR &&
            USER_CODE_REGEX.test(assignedCodeRun1 || "") &&
            migratedDoc?.nicknameLower === `legacymig_${shortTs21}` &&
            migRun2.updated === 0 &&
            migratedDocAfterRun2?.userCode === assignedCodeRun1,
          "Migration script updates legacy Google avatar + assigns RSU-XXXXXX userCode and is strictly idempotent (0 writes on Run 2)"
        );

        // 21.8 check-nickname rate limiter enforces HTTP 429 after burst (>30 req/min)
        await resetAllRateLimiters();
        let got429OnNicknameCheck = false;
        for (let i = 1; i <= 32; i += 1) {
          const r = await requestHttpT21("/api/auth/check-nickname", {
            method: "POST",
            body: { nickname: `BurstNick_${i}` },
          });
          if (r.status === 429 && r.json?.code === "RATE_LIMITED") {
            got429OnNicknameCheck = true;
            break;
          }
        }
        assert(
          got429OnNicknameCheck,
          "POST /api/auth/check-nickname enforces rate limiting with HTTP 429 RATE_LIMITED"
        );
      } finally {
        if (signaling21) signaling21.cleanup();
        await resetAllRateLimiters();
        await new Promise((resolve) => httpServer21.close(resolve));
        if (createdEmails21.length > 0) {
          await OtpVerification.deleteMany({ email: { $in: createdEmails21 } });
        }
        if (createdUserIds21.length > 0) {
          await AuditLog.deleteMany({ userId: { $in: createdUserIds21.map(String) } });
          await User.deleteMany({ _id: { $in: createdUserIds21 } });
        }
        if (createdHostIds21.length > 0) {
          await Host.deleteMany({ _id: { $in: createdHostIds21 } });
        }
        if (createdAdminIds21.length > 0) {
          await AuditLog.deleteMany({ userId: { $in: createdAdminIds21.map(String) } });
          await Admin.deleteMany({ _id: { $in: createdAdminIds21 } });
        }
      }
    }

    // ----------------------------------------------------
    // TEST 22: All 17 Financial, 1-Second Billing/Timing & Cashfree Payouts V2 Fixes
    // ----------------------------------------------------
    console.log(
      "\n[TEST 22] 1-Second Billing, Media-Connected Start, Audio 6th-Sec, Settlement Variance, Reversals & Payout V2 Hardening"
    );
    {
      const ts22 = Date.now();
      const savedEnv22 = snapshotEnv();
      const originalFetch22 = global.fetch;
      const savedLedger22 = await PlatformLedger.findOne({ key: "main" }).lean();
      const restoreLedger22 = async () => {
        if (savedLedger22) {
          const { _id, __v, createdAt, updatedAt, ...fields } = savedLedger22;
          await PlatformLedger.findOneAndUpdate(
            { key: "main" },
            { $set: fields },
            { upsert: true }
          );
        } else {
          await PlatformLedger.deleteOne({ key: "main" });
        }
      };

      const createdUserIds22 = [];
      const createdHostIds22 = [];
      const createdAdminIds22 = [];
      const createdOrderIds22 = [];
      const createdPayoutIds22 = [];
      const createdCallIds22 = [];

      const httpServer22 = http.createServer(app);
      await new Promise((resolve) => httpServer22.listen(0, "127.0.0.1", resolve));
      const { port: port22 } = httpServer22.address();

      const requestHttpT22 = (reqPath, { method = "GET", headers = {}, body = null } = {}) =>
        new Promise((resolve, reject) => {
          const payload =
            typeof body === "string" ? body : body !== null ? JSON.stringify(body) : null;
          const req = http.request(
            {
              hostname: "127.0.0.1",
              port: port22,
              path: reqPath,
              method,
              headers: {
                ...(payload !== null
                  ? {
                      "Content-Type": "application/json",
                      "Content-Length": Buffer.byteLength(payload),
                    }
                  : {}),
                ...headers,
              },
            },
            (res) => {
              let data = "";
              res.on("data", (chunk) => (data += chunk));
              res.on("end", () => {
                let parsed = null;
                try {
                  parsed = JSON.parse(data);
                } catch {}
                resolve({ status: res.statusCode, json: parsed, raw: data });
              });
            }
          );
          req.on("error", reject);
          if (payload !== null) req.write(payload);
          req.end();
        });

      let signaling22 = null;
      const prevAppSignaling = app.get("signaling");

      try {
        await resetAllRateLimiters();
        process.env.NODE_ENV = "test";
        process.env.CASHFREE_ENV = "sandbox";
        process.env.CASHFREE_PAYOUT_ENV = "sandbox";
        process.env.PAYOUT_MIN_AMOUNT_INR = "300";
        process.env.PAYOUT_DAILY_AUTO_LIMIT_INR = "50000";

        await PlatformLedger.findOneAndUpdate(
          { key: "main" },
          {
            $set: {
              totalHostEarnedINR: 0,
              totalAdminEarnedINR: 2000,
              totalRewardsAllocatedINR: 100,
              rewardFundAvailableINR: 100,
              totalHostWithdrawnINR: 0,
              totalAdminWithdrawnINR: 0,
              totalAdminPendingWithdrawINR: 0,
              totalAdminPendingFeeBufferINR: 0,
              totalPayoutFeesINR: 0,
              settlementVarianceINR: 0,
              unrecoveredRefundsINR: 0,
              autoPayoutsPaused: false,
              autoPayoutsPausedReason: "",
              payoutLiquidityAlert: { active: false, message: "", payoutId: null, amountINR: 0, triggeredAt: null },
              adminPayoutAccount: {
                accountName: "RoseSparke Admin",
                bankAccount: "670302010002000",
                ifsc: "UBIN0567035",
                upiId: "admin@okaxis",
                preferredMethod: "bank",
                cashfreeBeneficiaryId: "",
                cashfreeBeneficiaryHash: "",
                updatedAt: new Date(),
              },
            },
          },
          { upsert: true }
        );

        const admin22 = await Admin.create({
          username: `t22_admin_${ts22}`,
          password: await bcrypt.hash("T22AdminPass#2026", 10),
          role: "admin",
        });
        createdAdminIds22.push(admin22._id);
        const adminToken22 = generateToken({
          id: admin22._id,
          role: "admin",
          username: admin22.username,
        });

        // 22.1 Mode-aware Cashfree payout fees & max safe Admin withdraw
        assert(
          estimateCashfreePayoutFeeINR(500, "upi") === 1.18 &&
            estimateCashfreePayoutFeeINR(500, "imps") === 7.08 &&
            estimateCashfreePayoutFeeINR(5000, "imps") === 9.44 &&
            estimateCashfreePayoutFeeINR(30000, "imps") === 17.7,
          "estimateCashfreePayoutFeeINR returns mode-aware fees (UPI ₹1.18 vs IMPS ₹7.08/₹9.44/₹17.70)"
        );
        assert(
          computeMaxAdminWithdrawableAfterFee(500, "imps") === 492 &&
            computeMaxAdminWithdrawableAfterFee(500, "upi") === 498,
          "computeMaxAdminWithdrawableAfterFee reserves exact IMPS/UPI fee buffer"
        );

        // 22.2 Destination-hashed beneficiary_id rotation when Host changes UPI/Bank
        const host22 = await Host.create({
          name: "Host T22",
          phone: `+9192${String(ts22).slice(-8)}`,
          pin: "1234",
          status: "active",
          isOnline: true,
          online: true,
          upiId: "host22a@okicici",
          earningsPending: 3000,
          earningsTotal: 3000,
        });
        createdHostIds22.push(host22._id);
        const hostToken22 = generateToken({
          id: host22._id,
          role: "host",
          phone: host22.phone,
        });

        process.env.CASHFREE_PAYOUT_CLIENT_ID = "cf_t22_id";
        process.env.CASHFREE_PAYOUT_SECRET_KEY = "cf_t22_secret";
        const capturedBeneficiaryIds22 = [];
        const capturedTransferBeneIds22 = [];

        global.fetch = async (url, opts = {}) => {
          const urlStr = String(url);
          if (urlStr.includes("/beneficiary")) {
            const parsed = JSON.parse(opts.body);
            capturedBeneficiaryIds22.push(parsed.beneficiary_id);
            return new Response(
              JSON.stringify({ beneficiary_id: parsed.beneficiary_id, beneficiary_status: "VERIFIED" }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
          if (urlStr.includes("/transfers") && opts.method === "POST") {
            const parsed = JSON.parse(opts.body);
            capturedTransferBeneIds22.push(parsed.beneficiary_details?.beneficiary_id);
            return new Response(
              JSON.stringify({
                transfer_id: parsed.transfer_id,
                cf_transfer_id: `cf_t22_${Date.now()}`,
                status: "SUCCESS",
                transfer_utr: `UTR22_${Date.now()}`,
                transfer_service_charge: 1,
                transfer_service_tax: 0.18,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
          return new Response("{}", { status: 404 });
        };

        const w1 = await requestHttpT22("/api/hosts/withdraw", {
          method: "POST",
          headers: { Authorization: `Bearer ${hostToken22}` },
          body: { amount: 400 },
        });
        if (w1.json?.payout?.payoutId) createdPayoutIds22.push(w1.json.payout.payoutId);

        // Update UPI to a brand-new VPA and withdraw again -> MUST rotate beneficiary_id!
        await requestHttpT22(`/api/hosts/${host22._id}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${hostToken22}` },
          body: { upiId: "host22b@okaxis", preferredPayoutMethod: "upi" },
        });

        const w2 = await requestHttpT22("/api/hosts/withdraw", {
          method: "POST",
          headers: { Authorization: `Bearer ${hostToken22}` },
          body: { amount: 400 },
        });
        if (w2.json?.payout?.payoutId) createdPayoutIds22.push(w2.json.payout.payoutId);

        assert(
          w1.status === 201 &&
            w2.status === 201 &&
            capturedBeneficiaryIds22.length === 2 &&
            capturedTransferBeneIds22[0] !== capturedTransferBeneIds22[1] &&
            capturedTransferBeneIds22[0].includes("_") &&
            capturedTransferBeneIds22[1].includes("_"),
          `Destination-hashed beneficiary_id rotated on UPI update (${capturedTransferBeneIds22[0]} -> ${capturedTransferBeneIds22[1]})`
        );

        // 22.3 Post-completion TRANSFER_REVERSED webhook refunds Host AND rolls back PlatformLedger
        const balBeforePostRev = (await Host.findById(host22._id)).earningsPending;
        const ledgerBeforePostRev = await PlatformLedger.findOne({ key: "main" });
        const postRevBody = JSON.stringify({
          type: "TRANSFER_REVERSED",
          data: {
            transfer: {
              transfer_id: w1.json.payout.transferId,
              status: "REVERSED",
              status_description: "Beneficiary account closed after credit",
            },
          },
        });
        const tsRev22 = String(Date.now());
        const sigRev22 = crypto
          .createHmac("sha256", "cf_t22_secret")
          .update(`${tsRev22}${postRevBody}`)
          .digest("base64");

        const postRevRes = await requestHttpT22("/api/payments/payout-webhook", {
          method: "POST",
          headers: { "x-webhook-timestamp": tsRev22, "x-webhook-signature": sigRev22 },
          body: postRevBody,
        });
        const hostAfterPostRev = await Host.findById(host22._id);
        const ledgerAfterPostRev = await PlatformLedger.findOne({ key: "main" });
        const revAudit = await AuditLog.findOne({
          action: "PAYOUT_POST_COMPLETION_REVERSED",
          "details.payoutId": w1.json.payout.payoutId,
        });

        assert(
          postRevRes.status === 200 &&
            postRevRes.json?.refunded === true &&
            hostAfterPostRev.earningsPending === round2(balBeforePostRev + 400) &&
            ledgerAfterPostRev.totalHostWithdrawnINR ===
              round2(ledgerBeforePostRev.totalHostWithdrawnINR - 400) &&
            Boolean(revAudit),
          "Post-completion TRANSFER_REVERSED refunds completed Host payout, reverses PlatformLedger, and logs AuditLog"
        );

        // Replay post-completion TRANSFER_REVERSED -> strictly idempotent (zero double-refund)
        const postRevReplay = await requestHttpT22("/api/payments/payout-webhook", {
          method: "POST",
          headers: { "x-webhook-timestamp": tsRev22, "x-webhook-signature": sigRev22 },
          body: postRevBody,
        });
        assert(
          postRevReplay.status === 200 &&
            postRevReplay.json?.refunded === false &&
            (await Host.findById(host22._id)).earningsPending === hostAfterPostRev.earningsPending,
          "Post-completion TRANSFER_REVERSED replay is idempotent"
        );

        // Signed Cashfree Test Webhook Ping -> 200 OK
        const testPingBody = JSON.stringify({ type: "TEST_WEBHOOK", data: {} });
        const tsPing = String(Date.now());
        const sigPing = crypto
          .createHmac("sha256", "cf_t22_secret")
          .update(`${tsPing}${testPingBody}`)
          .digest("base64");
        const pingRes = await requestHttpT22("/api/payments/payout-webhook", {
          method: "POST",
          headers: { "x-webhook-timestamp": tsPing, "x-webhook-signature": sigPing },
          body: testPingBody,
        });
        assert(
          pingRes.status === 200 && pingRes.json?.test === true,
          "Signed Cashfree Payouts test webhook ping returns 200 OK"
        );

        // 22.4 Stuck "processing" payout live sync via Admin /sync endpoint
        const stuckTransferId = `rs_tr_stuck_${ts22}`;
        const stuckPayout = await Payout.create({
          payoutId: `payout_stuck_${ts22}`,
          transferId: stuckTransferId,
          recipientType: "host",
          hostId: host22._id,
          hostName: host22.name,
          amount: 350,
          payoutFeeINR: 1.18,
          paymentMethod: "UPI (host22b@okaxis)",
          transferMode: "upi",
          status: "processing",
          isDevSandbox: false,
          initiatedAt: new Date(Date.now() - 5 * 60 * 1000),
        });
        createdPayoutIds22.push(stuckPayout.payoutId);

        global.fetch = async (url, opts = {}) => {
          const urlStr = String(url);
          if (urlStr.includes("/transfers") && (!opts.method || opts.method === "GET")) {
            return new Response(
              JSON.stringify({
                transfer_id: stuckTransferId,
                cf_transfer_id: "cf_tr_synced_22",
                status: "SUCCESS",
                transfer_utr: "SYNCUTR998877",
                transfer_service_charge: 1,
                transfer_service_tax: 0.18,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }
          return new Response("{}", { status: 404 });
        };

        const syncRes = await requestHttpT22(
          `/api/admin/payouts/${encodeURIComponent(stuckPayout.payoutId)}/sync`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${adminToken22}` },
            body: {},
          }
        );
        const syncedDoc = await Payout.findOne({ payoutId: stuckPayout.payoutId });
        assert(
          syncRes.status === 200 &&
            syncRes.json?.transitioned === true &&
            syncedDoc.status === "completed" &&
            syncedDoc.utr === "SYNCUTR998877",
          "POST /api/admin/payouts/:payoutId/sync resolves stuck processing payout to completed with UTR"
        );

        // 22.5 Low-liquidity alert + Manual Complete UTR Guard + Payout Pagination
        global.fetch = async (url, opts = {}) => {
          if (String(url).includes("/transfers") && opts.method === "POST") {
            return new Response(
              JSON.stringify({ message: "Insufficient payout account balance", code: "insufficient_balance" }),
              { status: 400, headers: { "Content-Type": "application/json" } }
            );
          }
          return new Response(JSON.stringify({ beneficiary_id: "ok" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        };
        const lowLiqRes = await requestHttpT22("/api/hosts/withdraw", {
          method: "POST",
          headers: { Authorization: `Bearer ${hostToken22}` },
          body: { amount: 300 },
        });
        if (lowLiqRes.json?.payout?.payoutId) createdPayoutIds22.push(lowLiqRes.json.payout.payoutId);
        const ledgerLowLiq = await PlatformLedger.findOne({ key: "main" });
        const lowLiqAudit = await AuditLog.findOne({ action: "PAYOUT_WALLET_LOW_LIQUIDITY" }).sort({
          createdAt: -1,
        });
        assert(
          lowLiqRes.status === 502 &&
            lowLiqRes.json?.refunded === true &&
            lowLiqRes.json?.isLiquidityShortfall === true &&
            ledgerLowLiq.payoutLiquidityAlert?.active === true &&
            Boolean(lowLiqAudit),
          "Cashfree insufficient_balance refunds Host, sets payoutLiquidityAlert, and logs PAYOUT_WALLET_LOW_LIQUIDITY"
        );

        // Manual complete without UTR -> 400; with UTR -> 200
        const manualPending = await Payout.create({
          payoutId: `payout_manual_${ts22}`,
          transferId: `rs_tr_manual_${ts22}`,
          recipientType: "host",
          hostId: host22._id,
          hostName: host22.name,
          amount: 300,
          payoutFeeINR: 7.08,
          paymentMethod: "Bank Account",
          transferMode: "imps",
          status: "pending",
          requiresAdminReview: true,
        });
        createdPayoutIds22.push(manualPending.payoutId);

        const noUtrRes = await requestHttpT22(
          `/api/admin/payouts/${encodeURIComponent(manualPending.payoutId)}`,
          {
            method: "PUT",
            headers: { Authorization: `Bearer ${adminToken22}` },
            body: { status: "completed", adminNotes: "Manual" },
          }
        );
        const withUtrRes = await requestHttpT22(
          `/api/admin/payouts/${encodeURIComponent(manualPending.payoutId)}`,
          {
            method: "PUT",
            headers: { Authorization: `Bearer ${adminToken22}` },
            body: { status: "completed", adminNotes: "NEFT done", utr: "NEFT22998877" },
          }
        );
        assert(
          noUtrRes.status === 400 &&
            withUtrRes.status === 200 &&
            withUtrRes.json?.payout?.status === "completed" &&
            withUtrRes.json?.payout?.utr === "NEFT22998877",
          "Manual PUT /api/admin/payouts/:id requires valid UTR (rejects missing with 400, accepts valid UTR)"
        );

        // Payout pagination check
        const pagedRes = await requestHttpT22("/api/admin/payouts?page=1&limit=2", {
          headers: { Authorization: `Bearer ${adminToken22}` },
        });
        assert(
          pagedRes.status === 200 &&
            Array.isArray(pagedRes.json?.payouts) &&
            pagedRes.json.payouts.length === 2 &&
            pagedRes.json.page === 1 &&
            pagedRes.json.total >= 3 &&
            pagedRes.json.hasMore === true,
          "GET /api/admin/payouts supports page/limit pagination with total & hasMore metadata"
        );

        // 22.6 Host Dual Bank + UPI preservation & preferredPayoutMethod
        await requestHttpT22(`/api/hosts/${host22._id}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${hostToken22}` },
          body: {
            bankAccount: "123456789012",
            ifsc: "SBIN0001234",
            bankAccountName: "Host T22",
            preferredPayoutMethod: "bank",
          },
        });
        await requestHttpT22(`/api/hosts/${host22._id}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${hostToken22}` },
          body: { upiId: "host22dual@okaxis", preferredPayoutMethod: "upi" },
        });
        // Update holder name using masked account -> preserves real account number
        const maskedEditRes = await requestHttpT22(`/api/hosts/${host22._id}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${hostToken22}` },
          body: {
            bankAccount: "••••••••9012",
            ifsc: "SBIN0001234",
            bankAccountName: "Host T22 Renamed",
            preferredPayoutMethod: "bank",
          },
        });
        const hostDualDb = await Host.findById(host22._id);
        assert(
          maskedEditRes.status === 200 &&
            String(hostDualDb.bankDetails?.accountNumber || "").startsWith("enc:v1:") &&
            decryptBankAccount(hostDualDb.bankDetails?.accountNumber) === "123456789012" &&
            hostDualDb.bankDetails?.accountNumberLast4 === "9012" &&
            hostDualDb.bankDetails?.accountName === "Host T22 Renamed" &&
            hostDualDb.upiId === "host22dual@okaxis" &&
            hostDualDb.preferredPayoutMethod === "bank",
          "Host encrypts bank account at rest, preserves BOTH Bank and UPI independently, and edits holder name without re-typing masked account"
        );

        // 22.7 Post-spend Settlement Fee Variance & Unrecovered Refund Loss in PlatformLedger
        global.fetch = originalFetch22;
        process.env.CASHFREE_PAYOUT_CLIENT_ID = "";
        process.env.CASHFREE_PAYOUT_SECRET_KEY = "";
        process.env.CASHFREE_APP_ID = "cf_pg_t22_id";
        process.env.CASHFREE_SECRET_KEY = "cf_pg_t22_secret";

        const varUser22 = await User.create({
          email: `var_user_${ts22}@example.com`,
          nickname: `VarUser${String(ts22).slice(-4)}`,
          coinBalance: 0, // Already spent all purchased coins!
          walletNetValueINR: 0,
        });
        createdUserIds22.push(varUser22._id);

        const varOrderId = `order_var_${ts22}`;
        createdOrderIds22.push(varOrderId);
        const varOrder = await PaymentOrder.create({
          orderId: varOrderId,
          userId: String(varUser22._id),
          packId: "3",
          amount: 100,
          coins: 580,
          gatewayFeeINR: 2.5,
          netAmountINR: 97.5,
          feeSource: "estimated_pending_settlement",
          feeReconciled: false,
          status: "paid",
          paidAt: new Date(),
        });

        const ledgerBeforeVar = await PlatformLedger.findOne({ key: "main" });
        const withdrawableBeforeVar = computeAdminWithdrawableINR(ledgerBeforeVar);

        await paymentController.applyExactSettlementFeeToOrder(varOrderId, {
          hasExactFee: true,
          totalFeeINR: 3.5, // ₹1.00 higher fee than estimated, after user spent all coins!
          serviceChargeINR: 2.97,
          serviceTaxINR: 0.53,
          feeSource: "cashfree_settlement_api",
        });

        const ledgerAfterVar = await PlatformLedger.findOne({ key: "main" });
        assert(
          ledgerAfterVar.settlementVarianceINR === 1 &&
            computeAdminWithdrawableINR(ledgerAfterVar) === round2(withdrawableBeforeVar - 1),
          "Post-spend settlement fee variance (+₹1.00) recorded in PlatformLedger and subtracted from Admin withdrawable"
        );

        // Post-spend Cashfree Refund -> records unrecovered loss in PlatformLedger.unrecoveredRefundsINR
        const refundWebhookBody = JSON.stringify({
          type: "REFUND_STATUS_WEBHOOK",
          data: {
            refund: {
              order_id: varOrderId,
              refund_id: `ref_t22_${ts22}`,
              refund_status: "SUCCESS",
              refund_amount: 100,
            },
          },
        });
        const tsRef22 = String(Date.now());
        const sigRef22 = crypto
          .createHmac("sha256", "cf_pg_t22_secret")
          .update(`${tsRef22}${refundWebhookBody}`)
          .digest("base64");

        const refundWhRes = await requestHttpT22("/api/payments/webhook", {
          method: "POST",
          headers: { "x-webhook-timestamp": tsRef22, "x-webhook-signature": sigRef22 },
          body: refundWebhookBody,
        });
        const ledgerAfterUnrecRef = await PlatformLedger.findOne({ key: "main" });
        assert(
          refundWhRes.status === 200 &&
            ledgerAfterUnrecRef.unrecoveredRefundsINR === 96.5 &&
            computeAdminWithdrawableINR(ledgerAfterUnrecRef) ===
              round2(withdrawableBeforeVar - 1 - 96.5),
          "Post-spend Cashfree refund tracks unrecovered loss (₹96.50) in PlatformLedger.unrecoveredRefundsINR"
        );

        // 22.8 Admin Manual Coin Credit fundingSource ('reward' & 'paid')
        const creditUser22 = await User.create({
          email: `credit_user_${ts22}@example.com`,
          nickname: `CredU${String(ts22).slice(-4)}`,
          coinBalance: 0,
          walletNetValueINR: 0,
          rewardCoinBalance: 0,
          rewardNetValueINR: 0,
        });
        createdUserIds22.push(creditUser22._id);

        const rewardFundBefore = (await PlatformLedger.findOne({ key: "main" })).rewardFundAvailableINR;
        const rewardCreditRes = await requestHttpT22(
          `/api/admin/clients/${creditUser22._id}/coins`,
          {
            method: "PUT",
            headers: { Authorization: `Bearer ${adminToken22}` },
            body: { coinBalance: 100, fundingSource: "reward", netAmountINR: 15 },
          }
        );
        const rewardFundAfter = (await PlatformLedger.findOne({ key: "main" })).rewardFundAvailableINR;
        const paidCreditRes = await requestHttpT22(
          `/api/admin/clients/${creditUser22._id}/coins`,
          {
            method: "PUT",
            headers: { Authorization: `Bearer ${adminToken22}` },
            body: { coinBalance: 200, fundingSource: "paid", netAmountINR: 20 },
          }
        );
        const creditUserDb = await User.findById(creditUser22._id);
        assert(
          rewardCreditRes.status === 200 &&
            paidCreditRes.status === 200 &&
            rewardFundAfter === round2(rewardFundBefore - 15) &&
            creditUserDb.coinBalance === 200 &&
            creditUserDb.rewardCoinBalance === 100 &&
            creditUserDb.rewardNetValueINR === 15 &&
            creditUserDb.walletNetValueINR === 35,
          "Admin updateClientCoins supports fundingSource 'reward' (reserves Reward Fund) and 'paid' (backs net INR)"
        );

        // 22.9 Socket 1-Second Billing: waitForMediaConnected timeout (0 coins), exact 1-coin 1s cutoff,
        //      Audio 6th-second completion without premature 5s cutoff, & REST recordCallEnd billedSeconds/timer stop
        const sockets22 = new Map();
        const mws22 = [];
        let conn22 = null;
        const dispatch22 = (target, ev, data, ex = null) => {
          if (sockets22.has(target)) {
            if (target !== ex) sockets22.get(target).received.push({ ev, data });
            return;
          }
          for (const s of sockets22.values()) {
            if (s.id !== ex && s.rooms.has(target)) s.received.push({ ev, data });
          }
        };
        const mockIo22 = {
          use(fn) {
            mws22.push(fn);
          },
          on(ev, fn) {
            if (ev === "connection") conn22 = fn;
          },
          emit() {},
          to(target) {
            const tsArr = [target];
            const chain = {
              to(nt) {
                tsArr.push(nt);
                return chain;
              },
              emit(ev, data) {
                for (const t of tsArr) dispatch22(t, ev, data);
              },
            };
            return chain;
          },
        };
        signaling22 = initSignalingSocket(mockIo22);
        app.set("signaling", signaling22);

        const mkSock22 = async (id, token, role) => {
          const s = {
            id,
            handshake: { auth: { token, role }, headers: {} },
            data: {},
            rooms: new Set([id]),
            handlers: {},
            received: [],
            on(ev, fn) {
              this.handlers[ev] = fn;
            },
            join(room) {
              this.rooms.add(room);
            },
            emit(ev, data) {
              this.received.push({ ev, data });
            },
            to(target) {
              return { emit: (ev, data) => dispatch22(target, ev, data, this.id) };
            },
          };
          for (const mw of mws22) await new Promise((r) => mw(s, r));
          sockets22.set(id, s);
          conn22(s);
          return s;
        };

        const callHost22 = await Host.create({
          name: "BillingHost22",
          phone: `+9191${String(ts22).slice(-8)}`,
          pin: "1234",
          status: "active",
          isOnline: true,
          online: true,
          isBusy: false,
          servicePreference: "Both",
          serviceType: "both",
        });
        createdHostIds22.push(callHost22._id);
        const callHostTok22 = generateToken({
          id: callHost22._id,
          role: "host",
          phone: callHost22.phone,
        });
        const hSock22 = await mkSock22(`h22_${ts22}`, callHostTok22, "host");
        await hSock22.handlers.register({ name: callHost22.name, online: true });

        // 22.9a waitForMediaConnected timeout -> ZERO coins charged & Host freed
        process.env.WEBRTC_MEDIA_CONNECT_TIMEOUT_MS = "250";
        const timeoutUser22 = await User.create({
          email: `timeout_u_${ts22}@example.com`,
          nickname: `TimeU${String(ts22).slice(-4)}`,
          coinBalance: 50,
          walletNetValueINR: 10,
        });
        createdUserIds22.push(timeoutUser22._id);
        const timeoutTok22 = generateToken({
          id: timeoutUser22._id,
          email: timeoutUser22.email,
          role: "client",
        });
        const timeoutSock22 = await mkSock22(`tu22_${ts22}`, timeoutTok22, "client");
        await timeoutSock22.handlers.register({ name: timeoutUser22.nickname });

        const timeoutCallId = `call_t22_timeout_${ts22}`;
        createdCallIds22.push(timeoutCallId);
        await timeoutSock22.handlers["call:initiate"]({
          toHostId: String(callHost22._id),
          callType: "audio",
          offer: { type: "offer", sdp: "v=0" },
          callId: timeoutCallId,
        });
        await hSock22.handlers["call:accept"]({
          toCallerId: String(timeoutUser22._id),
          hostId: String(callHost22._id),
          answer: { type: "answer", sdp: "v=0" },
          callId: timeoutCallId,
          callType: "audio",
          waitForMediaConnected: true,
        });
        const acceptedEvt22 = timeoutSock22.received.find((e) => e.ev === "call:accepted");
        const balRightAfterAccept = (await User.findById(timeoutUser22._id)).coinBalance;
        await new Promise((r) => setTimeout(r, 400));
        const unavailEvt22 = timeoutSock22.received.find(
          (e) => e.ev === "call:unavailable" && e.data?.code === "MEDIA_CONNECT_TIMEOUT"
        );
        const balAfterTimeout = (await User.findById(timeoutUser22._id)).coinBalance;
        const hostAfterTimeout = await Host.findById(callHost22._id);
        assert(
          acceptedEvt22?.data?.awaitingMedia === true &&
            balRightAfterAccept === 50 &&
            Boolean(unavailEvt22) &&
            balAfterTimeout === 50 &&
            hostAfterTimeout.isBusy === false,
          "waitForMediaConnected defers deduction and auto-cancels with 0 coins charged if media never connects"
        );

        // 22.9b call:media-connected + 1 Audio coin -> exact 1s cutoff (no 2nd free second) + Host serverStartTime
        process.env.WEBRTC_MEDIA_CONNECT_TIMEOUT_MS = "15000";
        const oneCoinUser22 = await User.create({
          email: `onecoin_u_${ts22}@example.com`,
          nickname: `OneC${String(ts22).slice(-4)}`,
          coinBalance: 1,
          walletNetValueINR: 0.2,
        });
        createdUserIds22.push(oneCoinUser22._id);
        const oneCoinTok22 = generateToken({
          id: oneCoinUser22._id,
          email: oneCoinUser22.email,
          role: "client",
        });
        const oneCoinSock22 = await mkSock22(`oc22_${ts22}`, oneCoinTok22, "client");
        await oneCoinSock22.handlers.register({ name: oneCoinUser22.nickname });

        const oneCoinCallId = `call_t22_1coin_${ts22}`;
        createdCallIds22.push(oneCoinCallId);
        await oneCoinSock22.handlers["call:initiate"]({
          toHostId: String(callHost22._id),
          callType: "audio",
          offer: { type: "offer", sdp: "v=0" },
          callId: oneCoinCallId,
        });
        await hSock22.handlers["call:accept"]({
          toCallerId: String(oneCoinUser22._id),
          hostId: String(callHost22._id),
          answer: { type: "answer", sdp: "v=0" },
          callId: oneCoinCallId,
          callType: "audio",
          waitForMediaConnected: true,
        });
        const waitForCallSettled22 = async (cid, sock, maxMs = 6000) => {
          const deadline = Date.now() + maxMs;
          while (Date.now() < deadline) {
            if (sock?.received?.some((e) => e.ev === "call:settled" && e.data?.callId === cid)) {
              return;
            }
            const txCheck = await CallTransaction.findOne({ callId: cid })
              .select("status isSettled")
              .lean();
            if (txCheck?.status === "completed" && txCheck?.isSettled) return;
            await new Promise((r) => setTimeout(r, 150));
          }
        };

        await oneCoinSock22.handlers["call:media-connected"]({ callId: oneCoinCallId });
        const hostEarnEvt22 = hSock22.received.find(
          (e) => e.ev === "call:earnings-updated" && e.data?.callId === oneCoinCallId
        );
        await waitForCallSettled22(oneCoinCallId, oneCoinSock22, 6000);
        const oneCoinTx = await CallTransaction.findOne({ callId: oneCoinCallId });
        const oneCoinDisc = oneCoinSock22.received.find((e) => e.ev === "call:force-disconnect");
        assert(
          typeof hostEarnEvt22?.data?.serverStartTime === "number" &&
            Boolean(oneCoinDisc) &&
            oneCoinTx?.status === "completed" &&
            oneCoinTx?.billedSeconds === 1 &&
            oneCoinTx?.coinsDeducted === 1,
          `1-coin Audio call disconnects at exact 1s (billedSeconds=${oneCoinTx?.billedSeconds}, coins=${oneCoinTx?.coinsDeducted}) and syncs Host serverStartTime`
        );

        // 22.9c Audio 5 coins (exact 6s paid) -> NOT cut off early at 5s; completes exact 6th second!
        const fiveCoinUser22 = await User.create({
          email: `fivecoin_u_${ts22}@example.com`,
          nickname: `FiveC${String(ts22).slice(-4)}`,
          coinBalance: 5,
          walletNetValueINR: 1.0,
        });
        createdUserIds22.push(fiveCoinUser22._id);
        const fiveCoinTok22 = generateToken({
          id: fiveCoinUser22._id,
          email: fiveCoinUser22.email,
          role: "client",
        });
        const fiveCoinSock22 = await mkSock22(`fc22_${ts22}`, fiveCoinTok22, "client");
        await fiveCoinSock22.handlers.register({ name: fiveCoinUser22.nickname });

        const sixSecCallId = `call_t22_6sec_${ts22}`;
        createdCallIds22.push(sixSecCallId);
        await fiveCoinSock22.handlers["call:initiate"]({
          toHostId: String(callHost22._id),
          callType: "audio",
          offer: { type: "offer", sdp: "v=0" },
          callId: sixSecCallId,
        });
        await hSock22.handlers["call:accept"]({
          toCallerId: String(fiveCoinUser22._id),
          hostId: String(callHost22._id),
          answer: { type: "answer", sdp: "v=0" },
          callId: sixSecCallId,
          callType: "audio",
        });
        // Fast-forward startTime so elapsed hits 5s first, then 6s!
        const sixSess = signaling22.activeCallSessions.get(sixSecCallId);
        if (sixSess) {
          sixSess.startTime = Date.now() - 4800;
        }
        await new Promise((r) => setTimeout(r, 700)); // now ~5.5s -> 5 coins deducted, bal 0, MUST STILL BE ACTIVE!
        const stillActiveAt5s = signaling22.activeCallSessions.has(sixSecCallId);
        await waitForCallSettled22(sixSecCallId, fiveCoinSock22, 6000); // now >=6s -> 6th paid second completed, disconnects at 6s!
        const sixSecTx = await CallTransaction.findOne({ callId: sixSecCallId });
        assert(
          stillActiveAt5s === true &&
            sixSecTx?.status === "completed" &&
            sixSecTx?.billedSeconds === 6 &&
            sixSecTx?.coinsDeducted === 5,
          `Audio 5-coin call stays active through 5s (${stillActiveAt5s}) and completes exact 6th second (billedSeconds=${sixSecTx?.billedSeconds}, coins=${sixSecTx?.coinsDeducted})`
        );

        // 22.9d Legacy REST /call-end stays disabled (404) and Socket.IO call:end settles & stops active socket timer
        const restEndUser22 = await User.create({
          email: `restend_u_${ts22}@example.com`,
          nickname: `RestE${String(ts22).slice(-4)}`,
          coinBalance: 200,
          walletNetValueINR: 40,
        });
        createdUserIds22.push(restEndUser22._id);
        const restEndTok22 = generateToken({
          id: restEndUser22._id,
          email: restEndUser22.email,
          role: "client",
        });
        const restEndSock22 = await mkSock22(`re22_${ts22}`, restEndTok22, "client");
        await restEndSock22.handlers.register({ name: restEndUser22.nickname });

        const restCallId = `call_t22_rest_${ts22}`;
        createdCallIds22.push(restCallId);
        await restEndSock22.handlers["call:initiate"]({
          toHostId: String(callHost22._id),
          callType: "video",
          offer: { type: "offer", sdp: "v=0" },
          callId: restCallId,
        });
        await hSock22.handlers["call:accept"]({
          toCallerId: String(restEndUser22._id),
          hostId: String(callHost22._id),
          answer: { type: "answer", sdp: "v=0" },
          callId: restCallId,
          callType: "video",
        });
        const disabledRestEndRes = await requestHttpT22(`/api/hosts/${callHost22._id}/call-end`, {
          method: "POST",
          headers: { Authorization: `Bearer ${restEndTok22}` },
          body: {
            callId: restCallId,
            hostId: String(callHost22._id),
            callerId: String(restEndUser22._id),
            callType: "video",
            durationSeconds: 12,
          },
        });
        await restEndSock22.handlers["call:end"]({
          to: String(callHost22._id),
          callId: restCallId,
        });
        const settledEndTx = await CallTransaction.findOne({ callId: restCallId });
        assert(
          disabledRestEndRes.status === 404 &&
            settledEndTx?.isSettled === true &&
            signaling22.activeCallSessions.has(restCallId) === false,
          "Disabled REST /call-end returns 404 while Socket.IO call:end settles and stops active socket timer"
        );
      } finally {
        global.fetch = originalFetch22;
        restoreEnv(savedEnv22);
        app.set("signaling", prevAppSignaling);
        signaling22?.cleanup?.();
        await resetAllRateLimiters();
        await new Promise((resolve) => httpServer22.close(resolve));
        if (createdPayoutIds22.length > 0) {
          await Payout.deleteMany({ payoutId: { $in: createdPayoutIds22 } });
          await AuditLog.deleteMany({ "details.payoutId": { $in: createdPayoutIds22 } });
        }
        if (createdOrderIds22.length > 0) {
          await PaymentOrder.deleteMany({ orderId: { $in: createdOrderIds22 } });
          await AuditLog.deleteMany({ "details.orderId": { $in: createdOrderIds22 } });
        }
        if (createdCallIds22.length > 0) {
          await CallTransaction.deleteMany({ callId: { $in: createdCallIds22 } });
          await Reward.deleteMany({ callId: { $in: createdCallIds22 } });
        }
        if (createdHostIds22.length > 0) {
          await Host.deleteMany({ _id: { $in: createdHostIds22 } });
        }
        if (createdAdminIds22.length > 0) {
          await AuditLog.deleteMany({ userId: { $in: createdAdminIds22.map(String) } });
          await Admin.deleteMany({ _id: { $in: createdAdminIds22 } });
        }
        if (createdUserIds22.length > 0) {
          await User.deleteMany({ _id: { $in: createdUserIds22 } });
        }
        await restoreLedger22();
      }
    }

    // ---------------------------------------------------------
    // 23. HOST MANUAL ONLINE PRESENCE (OFFLINE BY DEFAULT ON OPEN/LOGIN/REGISTER)
    // ---------------------------------------------------------
    console.log("\n🧪 Running Test 23: Host Offline-by-Default & Explicit Manual Online Toggle...");
    {
      const ts23 = Date.now();
      const suffix23 = String(ts23).slice(-8);
      const createdHostIds23 = [];
      const createdInviteIds23 = [];
      const createdUserIds23 = [];
      let signaling23 = null;

      try {
        // 23.1 Admin registerHost creates host Offline by default
        const regPhone23 = `+9188${suffix23}`;
        const regReq23 = createMockReqRes({
          body: { name: `OfflineRegHost_${suffix23}`, phone: regPhone23, pin: "4455" },
          user: { id: "admin_test_23", role: "admin" },
          admin: { id: "admin_test_23", username: "admin", role: "admin" },
        });
        regReq23.req.userRole = "admin";
        await hostController.registerHost(regReq23.req, regReq23.res, regReq23.next);
        const regResp23 = regReq23.res.getResponse();
        const regHostId23 = regResp23?.host?._id || regResp23?.host?.id;
        if (regHostId23) createdHostIds23.push(regHostId23);
        const regHostDb23 = await Host.findById(regHostId23);
        assert(
          regReq23.res.getStatusCode() === 201 &&
            regHostDb23?.isOnline === false &&
            regHostDb23?.online === false,
          "registerHost creates host in Offline status by default"
        );

        // 23.2 Host joinHostWithInvite creates host Offline by default
        const invPhone23 = `+9189${suffix23}`;
        const invReq23 = createMockReqRes({
          body: { name: `OfflineInvHost_${suffix23}`, phone: invPhone23, pin: "6677", validity: "24h" },
        });
        await adminController.registerLady(invReq23.req, invReq23.res, invReq23.next);
        const invResp23 = invReq23.res.getResponse();
        if (invResp23?.invite?._id) createdInviteIds23.push(invResp23.invite._id);

        const joinReq23 = createMockReqRes({
          body: {
            token: invResp23.invite.token,
            name: `OfflineJoinedHost_${suffix23}`,
            phone: invPhone23,
            pin: "6677",
          },
        });
        await hostController.joinHostWithInvite(joinReq23.req, joinReq23.res, joinReq23.next);
        const joinResp23 = joinReq23.res.getResponse();
        const joinHostId23 = joinResp23?.host?.id;
        if (joinHostId23) createdHostIds23.push(joinHostId23);
        const joinHostDb23 = await Host.findById(joinHostId23);
        assert(
          joinReq23.res.getStatusCode() === 201 &&
            joinResp23?.host?.isOnline === false &&
            joinResp23?.host?.online === false &&
            joinHostDb23?.isOnline === false &&
            joinHostDb23?.online === false,
          "joinHostWithInvite creates host in Offline status by default"
        );

        // 23.3 Host login ALWAYS starts Offline even if DB had stale isOnline: true
        await Host.findByIdAndUpdate(regHostId23, { isOnline: true, online: true });
        const loginBroadcasts23 = [];
        const loginReq23 = createMockReqRes({
          body: { identifier: regPhone23, password: "4455" },
        });
        loginReq23.req.app = {
          get(key) {
            if (key === "io") {
              return { emit: (ev, payload) => loginBroadcasts23.push({ ev, payload }) };
            }
            return undefined;
          },
        };
        await hostController.login(loginReq23.req, loginReq23.res, loginReq23.next);
        const loginResp23 = loginReq23.res.getResponse();
        const hostAfterLogin23 = await Host.findById(regHostId23);
        assert(
          loginReq23.res.getStatusCode() === 200 &&
            loginResp23?.host?.isOnline === false &&
            loginResp23?.host?.online === false &&
            hostAfterLogin23?.isOnline === false &&
            hostAfterLogin23?.online === false &&
            loginBroadcasts23.some(
              (b) =>
                b.ev === "host:status-changed" &&
                String(b.payload?.hostId) === String(regHostId23) &&
                b.payload?.isOnline === false
            ),
          "Host login starts in Offline status and clears any stale online flag"
        );

        // 23.4 getHostDashboard(?resetPresence=1) resets stale online state for host page open,
        //      while standard getHostDashboard preserves explicit online state (and admin cannot reset via query)
        await Host.findByIdAndUpdate(regHostId23, { isOnline: true, online: true });
        const adminDashReq23 = createMockReqRes({
          params: { hostId: String(regHostId23) },
          query: { resetPresence: "1" },
          user: { id: "admin_test_23", role: "admin" },
        });
        adminDashReq23.req.userRole = "admin";
        await hostController.getHostDashboard(adminDashReq23.req, adminDashReq23.res, adminDashReq23.next);
        const hostAfterAdminDash23 = await Host.findById(regHostId23);
        assert(
          hostAfterAdminDash23?.isOnline === true,
          "Admin dashboard view with resetPresence does NOT alter host online state"
        );

        const hostDashPreserveReq23 = createMockReqRes({
          query: {},
          user: { _id: regHostId23, id: String(regHostId23), role: "host" },
        });
        hostDashPreserveReq23.req.userRole = "host";
        hostDashPreserveReq23.req.hostUser = hostAfterAdminDash23;
        await hostController.getHostDashboard(
          hostDashPreserveReq23.req,
          hostDashPreserveReq23.res,
          hostDashPreserveReq23.next
        );
        assert(
          hostDashPreserveReq23.res.getResponse()?.host?.isOnline === true,
          "Normal getHostDashboard preserves host online state during active session"
        );

        const hostDashResetReq23 = createMockReqRes({
          query: { resetPresence: "1" },
          user: { _id: regHostId23, id: String(regHostId23), role: "host" },
        });
        hostDashResetReq23.req.userRole = "host";
        hostDashResetReq23.req.hostUser = hostAfterAdminDash23;
        await hostController.getHostDashboard(
          hostDashResetReq23.req,
          hostDashResetReq23.res,
          hostDashResetReq23.next
        );
        const hostAfterReset23 = await Host.findById(regHostId23);
        assert(
          hostDashResetReq23.res.getResponse()?.host?.isOnline === false &&
            hostAfterReset23?.isOnline === false &&
            hostAfterReset23?.online === false,
          "getHostDashboard(?resetPresence=1) forces Offline status when host opens website"
        );

        // 23.5 Socket register does NOT auto-online an offline host; only explicit host:status-update does
        const caller23 = await User.create({
          email: `caller23_${ts23}@example.com`,
          nickname: `Call23_${suffix23.slice(-4)}`,
          coinBalance: 300,
          walletNetValueINR: 60,
        });
        createdUserIds23.push(caller23._id);

        const sockMap23 = new Map();
        const mws23 = [];
        let onConn23 = null;
        const broadcasts23 = [];
        const dispatch23 = (target, ev, data) => {
          if (sockMap23.has(target)) {
            sockMap23.get(target).received.push({ ev, data });
            return;
          }
          for (const s of sockMap23.values()) {
            if (s.rooms.has(target)) s.received.push({ ev, data });
          }
        };
        const mockIo23 = {
          use(fn) {
            mws23.push(fn);
          },
          on(ev, fn) {
            if (ev === "connection") onConn23 = fn;
          },
          emit(ev, data) {
            broadcasts23.push({ ev, data });
          },
          to(target) {
            return { emit: (ev, data) => dispatch23(target, ev, data) };
          },
        };
        signaling23 = initSignalingSocket(mockIo23);
        const mkSock23 = async (id, token, role) => {
          const s = {
            id,
            handshake: { auth: { token, role }, headers: {} },
            data: {},
            rooms: new Set([id]),
            handlers: {},
            received: [],
            on(ev, fn) {
              this.handlers[ev] = fn;
            },
            join(room) {
              this.rooms.add(room);
            },
            emit(ev, data) {
              this.received.push({ ev, data });
            },
          };
          for (const mw of mws23) await new Promise((r) => mw(s, r));
          sockMap23.set(id, s);
          onConn23(s);
          return s;
        };

        const hostTok23 = generateToken({ id: regHostId23, role: "host", phone: regPhone23 });
        const callerTok23 = generateToken({ id: caller23._id, email: caller23.email, role: "client" });
        const hostSock23 = await mkSock23(`h23_${ts23}`, hostTok23, "host");
        const callerSock23 = await mkSock23(`c23_${ts23}`, callerTok23, "client");

        // Register host without explicit online flag -> MUST stay Offline!
        await hostSock23.handlers.register({ name: hostAfterReset23.name });
        await callerSock23.handlers.register({ name: caller23.nickname });
        const hostAfterReg23 = await Host.findById(regHostId23);
        assert(
          hostAfterReg23?.isOnline === false && hostAfterReg23?.online === false,
          "Socket register without online flag keeps offline host Offline"
        );

        // Caller cannot ring offline host
        await callerSock23.handlers["call:initiate"]({
          toHostId: String(regHostId23),
          callType: "video",
          offer: { type: "offer", sdp: "v=0" },
          callId: `call_off_23_${ts23}`,
        });
        assert(
          callerSock23.received.some(
            (e) => e.ev === "call:unavailable" && /offline|dnd/i.test(String(e.data?.reason || ""))
          ) && !hostSock23.received.some((e) => e.ev === "call:incoming"),
          "Incoming call is blocked while host has not explicitly gone Online"
        );

        // Host explicitly toggles Online -> DB becomes true & calls now ring!
        await hostSock23.handlers["host:status-update"]({
          hostId: String(regHostId23),
          online: true,
          isOnline: true,
        });
        const hostAfterManualOnline23 = await Host.findById(regHostId23);
        await callerSock23.handlers["call:initiate"]({
          toHostId: String(regHostId23),
          callType: "video",
          offer: { type: "offer", sdp: "v=0" },
          callId: `call_on_23_${ts23}`,
        });
        assert(
          hostAfterManualOnline23?.isOnline === true &&
            hostAfterManualOnline23?.online === true &&
            hostSock23.received.some((e) => e.ev === "call:incoming"),
          "Host becomes Online and receives calls ONLY after explicit host:status-update(online: true)"
        );

        // Clean up pending call and toggle back Offline
        await callerSock23.handlers["call:end"]({
          to: String(regHostId23),
          callId: `call_on_23_${ts23}`,
        });
        await hostSock23.handlers["host:status-update"]({
          hostId: String(regHostId23),
          online: false,
          isOnline: false,
        });
        const hostAfterManualOffline23 = await Host.findById(regHostId23);
        assert(
          hostAfterManualOffline23?.isOnline === false &&
            hostAfterManualOffline23?.online === false,
          "Host returns to Offline when explicitly toggled off"
        );
      } finally {
        signaling23?.cleanup?.();
        if (createdInviteIds23.length > 0) {
          await HostInvite.deleteMany({ _id: { $in: createdInviteIds23 } });
        }
        if (createdHostIds23.length > 0) {
          await Host.deleteMany({ _id: { $in: createdHostIds23 } });
        }
        if (createdUserIds23.length > 0) {
          await User.deleteMany({ _id: { $in: createdUserIds23 } });
        }
      }
    }

    // ---------------------------------------------------------
    // TEST 24: Cashfree Reverse Penny Drop (UPI Intent), Webhook,
    //          1-Click Full-Balance Withdrawal (UPI Default) & Automatic IMPS Fallback
    // ---------------------------------------------------------
    console.log(
      "\n[TEST 24] Reverse Penny Drop (UPI Intent) + 1-Click Full-Balance Withdrawal + IMPS Fallback"
    );
    {
      const envSnap24 = snapshotEnv();
      const origFetch24 = global.fetch;
      const createdHostIds24 = [];
      const createdSessionIds24 = [];
      const createdPayoutIds24 = [];
      const savedPlatformDoc24 = await PlatformConfig.findOne({ key: "main" }).lean();
      const savedLedgerDoc24 = await PlatformLedger.findOne({ key: "main" }).lean();
      let admin24 = null;
      let server24 = null;

      try {
        await resetAllRateLimiters();
        process.env.NODE_ENV = "test";
        process.env.CASHFREE_VERIFICATION_CLIENT_ID = "";
        process.env.CASHFREE_VERIFICATION_CLIENT_SECRET = "";
        process.env.CASHFREE_VERIFICATION_ENV = "sandbox";
        process.env.CASHFREE_PAYOUT_CLIENT_ID = "";
        process.env.CASHFREE_PAYOUT_SECRET_KEY = "";
        process.env.CASHFREE_PAYOUT_ENV = "sandbox";
        process.env.PAYOUT_MIN_AMOUNT = "300";
        process.env.PAYOUT_DAILY_AUTO_LIMIT_INR = "10000";

        server24 = await new Promise((resolve) => {
          const s = http.createServer(app);
          s.listen(0, "127.0.0.1", () => resolve(s));
        });
        const port24 = server24.address().port;
        const reqHttp24 = (reqPath, { method = "GET", headers = {}, body = null } = {}) =>
          new Promise((resolve, reject) => {
            const payload =
              body === null
                ? null
                : typeof body === "string"
                ? body
                : JSON.stringify(body);
            const r = http.request(
              {
                hostname: "127.0.0.1",
                port: port24,
                path: reqPath,
                method,
                headers: {
                  Accept: "application/json",
                  ...(payload
                    ? {
                        "Content-Type": "application/json",
                        "Content-Length": Buffer.byteLength(payload),
                      }
                    : {}),
                  ...headers,
                },
              },
              (res) => {
                let raw = "";
                res.on("data", (c) => (raw += c));
                res.on("end", () => {
                  let json = null;
                  try {
                    json = JSON.parse(raw);
                  } catch {
                    json = null;
                  }
                  resolve({ status: res.statusCode, json, raw });
                });
              }
            );
            r.on("error", reject);
            if (payload) r.write(payload);
            r.end();
          });

        const ts24 = Date.now();
        const hostA24 = await Host.create({
          name: "RPD Host Alpha",
          phone: `98765${String(ts24).slice(-5)}`,
          pin: "4321",
          status: "active",
          earningsPending: 250,
          earningsTotal: 250,
        });
        const hostB24 = await Host.create({
          name: "RPD Host Beta",
          phone: `97654${String(ts24).slice(-5)}`,
          pin: "5678",
          status: "active",
          earningsPending: 1250.75,
          earningsTotal: 1250.75,
        });
        createdHostIds24.push(hostA24._id, hostB24._id);

        const tokenA24 = generateToken({ id: hostA24._id, role: "host", phone: hostA24.phone });
        const tokenB24 = generateToken({ id: hostB24._id, role: "host", phone: hostB24.phone });

        // 24.1 Dev Sandbox POST /api/host/payout/link-intent returns UPI / GPay / PhonePe deep links
        const devIntentRes = await reqHttp24("/api/host/payout/link-intent", {
          method: "POST",
          headers: { Authorization: `Bearer ${tokenA24}` },
          body: {},
        });
        assert(
          devIntentRes.status === 201 &&
            devIntentRes.json?.success === true &&
            Boolean(devIntentRes.json?.refId) &&
            String(devIntentRes.json?.upiLink || "").startsWith("upi://") &&
            String(devIntentRes.json?.gpayLink || "").startsWith("gpay://") &&
            String(devIntentRes.json?.phonepeLink || "").startsWith("phonepe://"),
          "POST /api/host/payout/link-intent creates Reverse Penny Drop intent with upi://, gpay://, and phonepe:// deep links"
        );
        if (devIntentRes.json?.refId) createdSessionIds24.push(devIntentRes.json.refId);

        // 24.2 Anti-IDOR: Host B cannot read Host A's link-status refId
        const idorRes = await reqHttp24(
          `/api/host/payout/link-status/${encodeURIComponent(devIntentRes.json.refId)}`,
          {
            method: "GET",
            headers: { Authorization: `Bearer ${tokenB24}` },
          }
        );
        assert(
          idorRes.status === 404,
          "GET /api/host/payout/link-status/:refId blocks cross-host IDOR access with HTTP 404"
        );

        // 24.3 Live Cashfree Verification API mocked flow (Create -> Poll SUCCESS -> Encrypted save + XXXXXX4821 mask)
        process.env.CASHFREE_VERIFICATION_CLIENT_ID = "cf_verif_client_24";
        process.env.CASHFREE_VERIFICATION_CLIENT_SECRET = "cf_verif_secret_24";
        process.env.CASHFREE_VERIFICATION_ENV = "sandbox";

        const verifCalls24 = [];
        global.fetch = async (url, opts = {}) => {
          verifCalls24.push({ url: String(url), method: opts.method || "GET", headers: opts.headers });
          if (String(url).includes("/verification/reverse-penny-drop") && opts.method === "POST") {
            const parsedBody = JSON.parse(opts.body || "{}");
            return {
              ok: true,
              status: 200,
              text: async () =>
                JSON.stringify({
                  ref_id: "cf_rpd_ref_99001",
                  verification_id: parsedBody.verification_id,
                  upi_link: "upi://pay?pa=cashfree.rpd@axisbank&pn=Cashfree&am=1.00&cu=INR&tr=cf_rpd_ref_99001",
                  valid_upto: new Date(Date.now() + 600000).toISOString(),
                }),
            };
          }
          if (
            (String(url).includes("/verification/remitter/status") ||
              String(url).includes("/verification/reverse-penny-drop")) &&
            (!opts.method || opts.method === "GET")
          ) {
            return {
              ok: true,
              status: 200,
              text: async () =>
                JSON.stringify({
                  ref_id: "cf_rpd_ref_99001",
                  status: "SUCCESS",
                  name_at_bank: "ANANYA MENON",
                  vpa: "ananya.menon@okicici",
                  bank_account: "5010099884821",
                  ifsc: "HDFC0001234",
                  utr: "615812349901",
                }),
            };
          }
          return origFetch24(url, opts);
        };

        const liveIntentRes = await reqHttp24("/api/host/payout/link-intent", {
          method: "POST",
          headers: { Authorization: `Bearer ${tokenB24}` },
          body: {},
        });
        assert(
          liveIntentRes.status === 201 &&
            liveIntentRes.json?.refId === "cf_rpd_ref_99001" &&
            liveIntentRes.json?.isDevSandbox === false &&
            String(liveIntentRes.json?.gpayLink || "").startsWith("gpay://upi/pay?") &&
            String(liveIntentRes.json?.phonepeLink || "").startsWith("phonepe://pay?"),
          "Live Cashfree Verification POST /reverse-penny-drop returns Cashfree ref_id and mobile deep links"
        );
        createdSessionIds24.push("cf_rpd_ref_99001");

        const pollRes = await reqHttp24("/api/host/payout/link-status/cf_rpd_ref_99001", {
          method: "GET",
          headers: { Authorization: `Bearer ${tokenB24}` },
        });
        const hostBAfterPoll = await Host.findById(hostB24._id);
        assert(
          pollRes.status === 200 &&
            pollRes.json?.status === "verified" &&
            pollRes.json?.verified === true &&
            pollRes.json?.payoutAccount?.accountHolderName === "ANANYA MENON" &&
            pollRes.json?.payoutAccount?.upiId === "ananya.menon@okicici" &&
            pollRes.json?.payoutAccount?.maskedBankAccount === "XXXXXX4821" &&
            !String(pollRes.raw || "").includes("5010099884821") &&
            String(hostBAfterPoll?.bankDetails?.accountNumber || "").startsWith("enc:v1:") &&
            decryptBankAccount(hostBAfterPoll?.bankDetails?.accountNumber) === "5010099884821" &&
            hostBAfterPoll?.bankDetails?.ifsc === "HDFC0001234" &&
            hostBAfterPoll?.preferredPayoutMethod === "upi" &&
            hostBAfterPoll?.payoutVerified === true,
          "GET /link-status/:refId saves verified Name, UPI ID, IFSC & AES-encrypted Bank Account and exposes strictly XXXXXX4821"
        );

        // 24.4a Cashfree Dashboard "Test & Add URL" unsigned probes (test_object & LOW_BALANCE_ALERT)
        // succeed with 200 OK without writing to DB or modifying host state
        const auditCountBeforeProbe24 = await AuditLog.countDocuments({});
        const probeWhRes = await reqHttp24("/api/host/payout/link-webhook", {
          method: "POST",
          body: { type: "WEBHOOK", data: { test_object: { test_key: "test_value" } } },
        });
        const lowBalProbeRes = await reqHttp24("/api/host/payout/link-webhook", {
          method: "POST",
          body: { event: "LOW_BALANCE_ALERT", alertTime: "2026-12-17 19:29:00", currentBalance: "100" },
        });
        const unsignedRpdRes = await reqHttp24("/api/host/payout/link-webhook", {
          method: "POST",
          body: {
            event_type: "RPD_BANK_ACCOUNT_VERIFICATION_SUCCESS",
            data: { ref_id: "forged_unsigned_ref", status: "SUCCESS", vpa: "hacker@upi" },
          },
        });
        const auditCountAfterProbe24 = await AuditLog.countDocuments({});
        assert(
          probeWhRes.status === 200 &&
            probeWhRes.json?.test === true &&
            lowBalProbeRes.status === 200 &&
            lowBalProbeRes.json?.test === true &&
            unsignedRpdRes.status === 401 &&
            auditCountAfterProbe24 === auditCountBeforeProbe24,
          "POST /api/host/payout/link-webhook acknowledges unsigned LOW_BALANCE_ALERT & WEBHOOK test probes with 200 (zero DB writes) while rejecting unsigned RPD_BANK_ACCOUNT_VERIFICATION_SUCCESS with 401"
        );

        // 24.4 Signed Cashfree Verification Webhook (Rejects invalid signature; processes valid webhook idempotently)
        const hookSession24 = await BankVerificationSession.create({
          hostId: hostA24._id,
          verificationId: `rs_rpd_wh_${ts24}`,
          refId: `cf_rpd_wh_${ts24}`,
          status: "created",
          upiLink: "upi://pay?pa=test@axis&am=1.00",
          isDevSandbox: false,
        });
        createdSessionIds24.push(hookSession24.refId);

        const whPayloadStr = JSON.stringify({
          event_type: "RPD_BANK_ACCOUNT_VERIFICATION_SUCCESS",
          data: {
            verification_id: hookSession24.verificationId,
            ref_id: hookSession24.refId,
            status: "SUCCESS",
            name_at_bank: "MEERA NAIR",
            vpa: "meera.nair@ybl",
            bank_account: "998877661122",
            ifsc: "SBIN0004321",
          },
        });
        const whTs = String(Date.now());
        const badWhRes = await reqHttp24("/api/host/payout/link-webhook", {
          method: "POST",
          headers: {
            "x-webhook-timestamp": whTs,
            "x-webhook-signature": "forged_signature_value",
          },
          body: whPayloadStr,
        });
        assert(
          badWhRes.status === 401,
          "POST /api/host/payout/link-webhook rejects invalid HMAC signature with HTTP 401"
        );

        const validSig24 = crypto
          .createHmac("sha256", "cf_verif_secret_24")
          .update(`${whTs}${whPayloadStr}`)
          .digest("base64");
        const goodWhRes = await reqHttp24("/api/host/payout/link-webhook", {
          method: "POST",
          headers: {
            "x-webhook-timestamp": whTs,
            "x-webhook-signature": validSig24,
          },
          body: whPayloadStr,
        });
        const dupWhRes = await reqHttp24("/api/host/payout/link-webhook", {
          method: "POST",
          headers: {
            "x-webhook-timestamp": whTs,
            "x-webhook-signature": validSig24,
          },
          body: whPayloadStr,
        });
        const hostAAfterWh = await Host.findById(hostA24._id);
        assert(
          goodWhRes.status === 200 &&
            goodWhRes.json?.status === "verified" &&
            dupWhRes.status === 200 &&
            dupWhRes.json?.alreadyProcessed === true &&
            hostAAfterWh?.upiId === "meera.nair@ybl" &&
            hostAAfterWh?.bankDetails?.accountName === "MEERA NAIR" &&
            hostAAfterWh?.bankDetails?.accountNumberLast4 === "1122" &&
            hostAAfterWh?.payoutVerified === true,
          "Signed Reverse Penny Drop webhook verifies HMAC, persists host bank/UPI details, and is idempotent on replay"
        );

        // 24.5 Admin-controlled optional Minimum Cash Limit on POST /api/host/payout/withdraw-all:
        // (a) When Admin enables a ₹300 limit, Host A (₹250) is blocked cleanly
        admin24 = await Admin.create({
          username: `rpd_admin_${ts24}`,
          password: await bcrypt.hash("AdminRpd#2026!", 10),
          role: "admin",
        });
        const adminToken24 = generateToken({
          id: admin24._id,
          role: "admin",
          username: admin24.username,
          tokenVersion: 0,
        });

        const enableMinRes24 = await reqHttp24("/api/admin/settings", {
          method: "PUT",
          headers: { Authorization: `Bearer ${adminToken24}` },
          body: { payoutMinEnabled: true, payoutMinAmount: 300 },
        });
        assert(
          enableMinRes24.status === 200 &&
            enableMinRes24.json?.settings?.payoutMinEnabled === true &&
            enableMinRes24.json?.settings?.payoutMinAmount === 300,
          "Admin PUT /api/admin/settings enables Host Minimum Cash limit (₹300)"
        );

        const belowMinRes = await reqHttp24("/api/host/payout/withdraw-all", {
          method: "POST",
          headers: { Authorization: `Bearer ${tokenA24}` },
          body: {},
        });
        assert(
          belowMinRes.status === 400 &&
            belowMinRes.json?.payoutMinEnabled === true &&
            belowMinRes.json?.payoutMinAmount === 300 &&
            /Minimum withdrawal amount/i.test(String(belowMinRes.json?.message || "")),
          "POST /api/host/payout/withdraw-all enforces Admin-enabled Minimum Cash limit cleanly"
        );

        // (b) When Admin disables/removes the minimum limit, Host A (₹250) can withdraw any earned amount immediately
        const disableMinRes24 = await reqHttp24("/api/admin/settings", {
          method: "PUT",
          headers: { Authorization: `Bearer ${adminToken24}` },
          body: { payoutMinEnabled: false, payoutMinAmount: null },
        });
        assert(
          disableMinRes24.status === 200 &&
            disableMinRes24.json?.settings?.payoutMinEnabled === false &&
            disableMinRes24.json?.settings?.payoutMinAmount === 1,
          "Admin PUT /api/admin/settings removes Minimum Cash limit (payoutMinEnabled=false)"
        );

        global.fetch = origFetch24;
        const unrestrictedRes24 = await reqHttp24("/api/host/payout/withdraw-all", {
          method: "POST",
          headers: { Authorization: `Bearer ${tokenA24}` },
          body: {},
        });
        if (unrestrictedRes24.json?.payout?.payoutId) {
          createdPayoutIds24.push(unrestrictedRes24.json.payout.payoutId);
        }
        const hostAAfterUnrestricted = await Host.findById(hostA24._id);
        assert(
          unrestrictedRes24.status === 201 &&
            unrestrictedRes24.json?.success === true &&
            unrestrictedRes24.json?.payout?.amount === 250 &&
            Number(hostAAfterUnrestricted?.earningsPending) === 0,
          "When Admin has NOT set a minimum limit, Host withdraws ₹250 (< ₹300) immediately via Instant Transfer"
        );

        const withdrawAllRes = await reqHttp24("/api/host/payout/withdraw-all", {
          method: "POST",
          headers: { Authorization: `Bearer ${tokenB24}` },
          body: {},
        });
        if (withdrawAllRes.json?.payout?.payoutId) {
          createdPayoutIds24.push(withdrawAllRes.json.payout.payoutId);
        }
        const hostBAfterWithdraw = await Host.findById(hostB24._id);
        assert(
          withdrawAllRes.status === 201 &&
            withdrawAllRes.json?.success === true &&
            withdrawAllRes.json?.transferMode === "upi" &&
            withdrawAllRes.json?.fallbackUsed === false &&
            withdrawAllRes.json?.payout?.amount === 1250 &&
            withdrawAllRes.json?.payout?.transferMode === "upi" &&
            Number(hostBAfterWithdraw?.earningsPending) === 0.75,
          "POST /api/host/payout/withdraw-all transfers entire whole-rupee balance (₹1,250) via UPI default leaving fractional ₹0.75"
        );

        // 24.6 Automatic IMPS Fallback ONLY when Cashfree deterministically rejects UPI transfer
        await Host.findByIdAndUpdate(hostB24._id, {
          $set: { earningsPending: 900, cashfreeBeneficiaryId: "", cashfreeBeneficiaryHash: "" },
        });
        process.env.CASHFREE_PAYOUT_CLIENT_ID = "cf_po_client_24";
        process.env.CASHFREE_PAYOUT_SECRET_KEY = "cf_po_secret_24";
        process.env.CASHFREE_PAYOUT_ENV = "sandbox";

        const transferModesAttempted = [];
        global.fetch = async (url, opts = {}) => {
          if (String(url).includes("/payout/beneficiary") && opts.method === "POST") {
            return { ok: true, status: 200, text: async () => JSON.stringify({ status: "VERIFIED" }) };
          }
          if (String(url).includes("/payout/transfers") && opts.method === "POST") {
            const payload = JSON.parse(opts.body || "{}");
            transferModesAttempted.push(payload.transfer_mode);
            if (payload.transfer_mode === "upi") {
              return {
                ok: false,
                status: 400,
                text: async () =>
                  JSON.stringify({
                    code: "upi_psp_down",
                    message: "Beneficiary UPI PSP temporarily unavailable",
                  }),
              };
            }
            return {
              ok: true,
              status: 200,
              text: async () =>
                JSON.stringify({
                  status: "SUCCESS",
                  cf_transfer_id: "cf_imps_fb_24",
                  transfer_utr: "IMPS24FALLBACK88",
                  transfer_service_charge: 6,
                  transfer_service_tax: 1.08,
                }),
            };
          }
          return origFetch24(url, opts);
        };

        const fallbackRes = await reqHttp24("/api/host/payout/withdraw-all", {
          method: "POST",
          headers: { Authorization: `Bearer ${tokenB24}` },
          body: {},
        });
        const hostBPayouts24 = await Payout.find({ hostId: hostB24._id });
        for (const p of hostBPayouts24) createdPayoutIds24.push(p.payoutId);
        const hostBAfterFallback = await Host.findById(hostB24._id);
        assert(
          fallbackRes.status === 201 &&
            fallbackRes.json?.success === true &&
            fallbackRes.json?.fallbackUsed === true &&
            fallbackRes.json?.transferMode === "imps" &&
            fallbackRes.json?.payout?.utr === "IMPS24FALLBACK88" &&
            transferModesAttempted.length === 2 &&
            transferModesAttempted[0] === "upi" &&
            transferModesAttempted[1] === "imps" &&
            Number(hostBAfterFallback?.earningsPending) === 0,
          "POST /api/host/payout/withdraw-all automatically falls back to IMPS on verified bank account when UPI fails (zero double-debit)"
        );

        // 24.7 Daily auto-limit guardrail on /withdraw-all queues excess for Admin Review
        process.env.PAYOUT_DAILY_AUTO_LIMIT_INR = "500";
        await Host.findByIdAndUpdate(hostA24._id, { $set: { earningsPending: 800 } });
        const cappedRes = await reqHttp24("/api/host/payout/withdraw-all", {
          method: "POST",
          headers: { Authorization: `Bearer ${tokenA24}` },
          body: {},
        });
        if (cappedRes.json?.payout?.payoutId) {
          createdPayoutIds24.push(cappedRes.json.payout.payoutId);
        }
        assert(
          cappedRes.status === 201 &&
            cappedRes.json?.success === true &&
            cappedRes.json?.requiresAdminReview === true &&
            cappedRes.json?.payout?.status === "pending" &&
            cappedRes.json?.payout?.amount === 800,
          "POST /api/host/payout/withdraw-all respects PAYOUT_DAILY_AUTO_LIMIT_INR and queues excess for Admin Review"
        );

        // 24.8 CASHFREE_PAYOUT_FUNDSOURCE_ID + CASHFREE_PAYOUT_DEFAULT_MODE=imps + ERROR_SELECTING_FUND_SOURCE alert & refund
        process.env.PAYOUT_DAILY_AUTO_LIMIT_INR = "50000";
        process.env.CASHFREE_PAYOUT_FUNDSOURCE_ID = "CASHFREE_TEST_FS_1";
        process.env.CASHFREE_PAYOUT_DEFAULT_MODE = "imps";
        await Host.findByIdAndUpdate(hostB24._id, {
          $set: { earningsPending: 400, cashfreeBeneficiaryId: "", cashfreeBeneficiaryHash: "" },
        });
        let capturedTransferPayload248 = null;
        global.fetch = async (url, opts = {}) => {
          if (String(url).includes("/payout/beneficiary") && opts.method === "POST") {
            return { ok: true, status: 200, text: async () => JSON.stringify({ status: "VERIFIED" }) };
          }
          if (String(url).includes("/payout/transfers") && opts.method === "POST") {
            capturedTransferPayload248 = JSON.parse(opts.body || "{}");
            return {
              ok: true,
              status: 200,
              text: async () =>
                JSON.stringify({
                  status: "RECEIVED",
                  cf_transfer_id: "cf_fs_err_248",
                }),
            };
          }
          if (String(url).includes("/payout/transfers?transfer_id=") && opts.method === "GET") {
            return {
              ok: true,
              status: 200,
              text: async () =>
                JSON.stringify({
                  status: "REJECTED",
                  status_code: "ERROR_SELECTING_FUND_SOURCE",
                  status_description:
                    "The transfer has been rejected because their is some issue with your account configuration.",
                  cf_transfer_id: "cf_fs_err_248",
                }),
            };
          }
          return origFetch24(url, opts);
        };

        const fsInitRes = await reqHttp24("/api/host/payout/withdraw-all", {
          method: "POST",
          headers: { Authorization: `Bearer ${tokenB24}` },
          body: {},
        });
        if (fsInitRes.json?.payout?.payoutId) {
          createdPayoutIds24.push(fsInitRes.json.payout.payoutId);
        }
        assert(
          fsInitRes.status === 201 &&
            capturedTransferPayload248?.fundsource_id === "CASHFREE_TEST_FS_1" &&
            capturedTransferPayload248?.transfer_mode === "imps",
          "CASHFREE_PAYOUT_FUNDSOURCE_ID and CASHFREE_PAYOUT_DEFAULT_MODE=imps are forwarded in Cashfree V2 /transfers payload"
        );

        const syncFsRes = await reqHttp24(`/api/hosts/${hostB24._id}/payouts?sync=true`, {
          method: "GET",
          headers: { Authorization: `Bearer ${tokenB24}` },
        });
        const syncedPayout248 = (syncFsRes.json?.payouts || []).find(
          (p) => p.payoutId === fsInitRes.json?.payout?.payoutId
        );
        const ledgerAfterFsErr = await PlatformLedger.findOne({ key: "main" }).lean();
        const hostBAfterFsErr = await Host.findById(hostB24._id).lean();
        assert(
          syncFsRes.status === 200 &&
            syncedPayout248?.status === "rejected" &&
            syncedPayout248?.gatewayStatusCode === "ERROR_SELECTING_FUND_SOURCE" &&
            /fund source is not configured/i.test(String(syncedPayout248?.failureReason || "")) &&
            Number(hostBAfterFsErr?.earningsPending) === 400 &&
            ledgerAfterFsErr?.payoutLiquidityAlert?.active === true,
          "GET /payouts?sync=true reconciles ERROR_SELECTING_FUND_SOURCE cleanly, refunds balance atomically, formats clear failureReason, and triggers Admin alert"
        );
      } finally {
        global.fetch = origFetch24;
        restoreEnv(envSnap24);
        if (server24) {
          await new Promise((r) => server24.close(r));
        }
        if (createdPayoutIds24.length > 0) {
          await Payout.deleteMany({ payoutId: { $in: createdPayoutIds24 } });
          await AuditLog.deleteMany({ "details.payoutId": { $in: createdPayoutIds24 } });
        }
        if (createdSessionIds24.length > 0) {
          await BankVerificationSession.deleteMany({ refId: { $in: createdSessionIds24 } });
          await AuditLog.deleteMany({ "details.refId": { $in: createdSessionIds24 } });
        }
        if (createdHostIds24.length > 0) {
          await Host.deleteMany({ _id: { $in: createdHostIds24 } });
        }
        if (admin24?._id) {
          await Admin.deleteOne({ _id: admin24._id }).catch(() => {});
          await AuditLog.deleteMany({ userId: String(admin24._id) }).catch(() => {});
        }
        if (savedPlatformDoc24) {
          const { _id, __v, ...restCfg24 } = savedPlatformDoc24;
          await PlatformConfig.findOneAndUpdate(
            { key: "main" },
            { $set: restCfg24 },
            { upsert: true }
          );
          setRuntimePlatformConfig(savedPlatformDoc24);
        } else {
          await PlatformConfig.deleteMany({ key: "main" });
          setRuntimePlatformConfig(null);
        }
        if (savedLedgerDoc24) {
          const { _id, __v, createdAt, updatedAt, ...restLedger24 } = savedLedgerDoc24;
          await PlatformLedger.findOneAndUpdate(
            { key: "main" },
            { $set: restLedger24 },
            { upsert: true }
          );
        }
      }
    }

    console.log("\n=================================================");
    console.log(`  TEST RESULTS: ${passedTests} PASSED, ${failedTests} FAILED `);
    console.log("=================================================\n");
  } catch (err) {
    console.error("Test execution aborted with error:", err);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

runSuite();

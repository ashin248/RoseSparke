import crypto from "crypto";
import {
  getRechargePackages,
  buildCallPricing,
  getSplitConfig,
  getMaxSecondsForCoins,
  calculatePaymentNetBreakdown,
  calculateNetAmountSplit,
  round2,
} from "../config/pricing.js";
import { getRuntimePlatformConfig } from "../config/runtimePlatformConfig.js";
import {
  getHostPayoutMinConfig,
  getPayoutMinAmount,
  getPayoutDailyAutoLimit,
} from "../config/cashfreePayout.js";
import { verifyToken } from "../utils/tokenGenerator.js";
import { verifyAdminTokenAgainstDb } from "../middlewares/adminMiddleware.js";

const PACK_ICON_META = {
  1: { iconType: "single" },
  2: { iconType: "stack" },
  3: { iconType: "bag" },
  4: { iconType: "chest" },
  5: { iconType: "vault" },
  6: { iconType: "crown" },
  7: { iconType: "diamond" },
};

const formatDurationLong = (totalSeconds) => {
  const secs = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hrs = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const remSecs = secs % 60;

  if (hrs > 0) {
    const totalMins = Math.floor(secs / 60);
    const hrPart = `${hrs} hr${hrs > 1 ? "s" : ""}${mins > 0 ? ` ${mins} min` : ""}`;
    return `${totalMins} min (${hrPart})`;
  }
  if (mins > 0 && remSecs > 0) {
    return `${mins} min ${remSecs} sec`;
  }
  if (mins > 0) {
    return `${mins} Minute${mins > 1 ? "s" : ""}`;
  }
  return `${remSecs} sec`;
};

const formatDurationShort = (totalSeconds) => {
  const secs = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(secs / 60);
  const remSecs = secs % 60;
  if (mins >= 60 || remSecs === 0) {
    return `${mins}m`;
  }
  return `${mins}m ${remSecs}s`;
};

const parseEnvBoolean = (rawValue, defaultValue = false) => {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === "") {
    return defaultValue;
  }
  const normalized = String(rawValue).trim().toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "yes") return true;
  if (normalized === "false" || normalized === "0" || normalized === "no") return false;
  return defaultValue;
};

const formatRupeeValue = (amount) => {
  const n = round2(amount);
  return Number.isInteger(n) ? `₹${n}` : `₹${n.toFixed(2)}`;
};

const timingSafeStringEqual = (provided, expected) => {
  if (
    typeof provided !== "string" ||
    typeof expected !== "string" ||
    !provided ||
    !expected
  ) {
    return false;
  }
  const hashA = crypto.createHash("sha256").update(provided).digest();
  const hashB = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
};

const extractBearerToken = (req) => {
  const authHeader = req?.headers?.authorization;
  if (typeof authHeader === "string" && /^Bearer\s+/i.test(authHeader.trim())) {
    return authHeader.trim().slice(7).trim();
  }
  return null;
};

/**
 * Optional fail-closed Admin verifier for GET /api/config/pricing.
 * Returns true ONLY when the requester presents a valid ADMIN_API_KEY or a DB-verified Admin JWT.
 * Never throws or blocks unauthenticated callers.
 */
async function isAuthenticatedAdminRequest(req) {
  try {
    const providedAdminKey = req?.headers?.["x-admin-key"];
    const configuredAdminKey = String(process.env.ADMIN_API_KEY || "").trim();
    if (
      providedAdminKey &&
      configuredAdminKey &&
      timingSafeStringEqual(String(providedAdminKey), configuredAdminKey)
    ) {
      return true;
    }

    const candidates = [
      extractBearerToken(req),
      req?.cookies?.rosesparke_admin_token,
      req?.cookies?.rosesparke_token,
    ].filter((t, idx, arr) => Boolean(t) && arr.indexOf(t) === idx);

    for (const token of candidates) {
      const decoded = verifyToken(token);
      if (decoded?.role === "admin") {
        const verified = await verifyAdminTokenAgainstDb(decoded);
        if (verified?.ok) {
          return true;
        }
      }
    }
  } catch {
    // Fail closed to public-only config on any verification error
  }
  return false;
}

/**
 * Public-safe subset of callPricing (excludes internal Admin commission %, Host share %,
 * Rewards pool %, Cashfree gateway fee %, and per-minute split breakdown).
 */
const buildPublicCallPricing = (fullCallPricing) => ({
  billingMode: fullCallPricing.billingMode,
  audioCoinsPerMinute: fullCallPricing.audioCoinsPerMinute,
  videoCoinsPerMinute: fullCallPricing.videoCoinsPerMinute,
  audioCoinsPerSecond: fullCallPricing.audioCoinsPerSecond,
  videoCoinsPerSecond: fullCallPricing.videoCoinsPerSecond,
  audioMinCoinsToStart: fullCallPricing.audioMinCoinsToStart,
  videoMinCoinsToStart: fullCallPricing.videoMinCoinsToStart,
  audioMinStartCoins: fullCallPricing.audioMinStartCoins,
  videoMinStartCoins: fullCallPricing.videoMinStartCoins,
  audio3MinCoins: fullCallPricing.audio3MinCoins,
  video3MinCoins: fullCallPricing.video3MinCoins,
  standardPackPriceINR: fullCallPricing.standardPackPriceINR,
  standardPackCoins: fullCallPricing.standardPackCoins,
  coinToRupeeRatio: fullCallPricing.coinToRupeeRatio,
  rupeeToCoinRatio: fullCallPricing.rupeeToCoinRatio,
  audioCustomerPerMinute: fullCallPricing.audioCustomerPerMinute,
  videoCustomerPerMinute: fullCallPricing.videoCustomerPerMinute,
});

export const buildPublicPricingConfig = ({ includeAdminInternal = false } = {}) => {
  const fullCallPricing = buildCallPricing();
  const runtimeOverrides = getRuntimePlatformConfig();
  const activePackages = getRechargePackages();

  // Compute exact per-second durations dynamically from coin count so displayed times match billing 100%
  const coinPackages = activePackages.map((pkg) => {
    const meta = PACK_ICON_META[pkg.id] || {};
    const audioSeconds = getMaxSecondsForCoins(pkg.coins, "audio");
    const videoSeconds = getMaxSecondsForCoins(pkg.coins, "video");
    const audioTime = formatDurationLong(audioSeconds);
    const audioTimeShort = formatDurationShort(audioSeconds);
    const videoTime = formatDurationLong(videoSeconds);
    const videoTimeShort = formatDurationShort(videoSeconds);

    return {
      id: pkg.id,
      coins: pkg.coins,
      price: pkg.priceINR,
      priceINR: pkg.priceINR,
      label: pkg.label,
      highlight: Boolean(pkg.highlight),
      iconType: meta.iconType || "single",
      ...(pkg.highlight ? { badge: `${audioTimeShort} Audio • ${videoTimeShort} Video` } : {}),
      audioSeconds,
      videoSeconds,
      audioMinutes: Number((audioSeconds / 60).toFixed(2)),
      videoMinutes: Number((videoSeconds / 60).toFixed(2)),
      audioTime,
      audioTimeShort,
      videoTime,
      videoTimeShort,
    };
  });

  const callTimingTable = coinPackages.map((pkg) => ({
    price: `₹${pkg.price.toLocaleString("en-IN")}`,
    coins: `${pkg.coins.toLocaleString("en-IN")} Coins`,
    audio: pkg.audioTime,
    video: pkg.videoTime,
  }));

  const basePayload = {
    billingMode: "per-second",
    coinPackages,
    callTimingTable,
    callPricing: includeAdminInternal
      ? fullCallPricing
      : buildPublicCallPricing(fullCallPricing),
    payoutMinEnabled: getHostPayoutMinConfig().enabled,
    payoutMinAmount: getPayoutMinAmount(),
    mobileOnlyMode:
      typeof runtimeOverrides.mobileOnlyMode === "boolean"
        ? runtimeOverrides.mobileOnlyMode
        : parseEnvBoolean(process.env.MOBILE_ONLY_MODE, false),
    screenProtectionEnabled:
      typeof runtimeOverrides.screenProtectionEnabled === "boolean"
        ? runtimeOverrides.screenProtectionEnabled
        : parseEnvBoolean(process.env.SCREEN_PROTECTION_ENABLED, false),
  };

  if (!includeAdminInternal) {
    return basePayload;
  }

  const splitConfig = getSplitConfig();
  const audioRefBreakdown = calculatePaymentNetBreakdown(500);
  const audioRefSplit = calculateNetAmountSplit(audioRefBreakdown.netAmountINR, {
    gatewayFeeShareINR: audioRefBreakdown.gatewayFeeINR,
  });
  const videoRefBreakdown = calculatePaymentNetBreakdown(840);
  const videoRefSplit = calculateNetAmountSplit(videoRefBreakdown.netAmountINR, {
    gatewayFeeShareINR: videoRefBreakdown.gatewayFeeINR,
  });

  const hourlyRevenueSplitTable = [
    {
      beneficiary: `👩‍💼 Host Share (${splitConfig.hostPercent}% Paid Net • ${splitConfig.rewardSpendHostPercent}% Reward Net)`,
      audioAmount: formatRupeeValue(audioRefSplit.hostEarningsRupees),
      videoAmount: formatRupeeValue(videoRefSplit.hostEarningsRupees),
    },
    {
      beneficiary: `👑 Admin Commission (${splitConfig.adminPercent}% Paid Net • ${splitConfig.rewardSpendAdminPercent}% Reward Net)`,
      audioAmount: formatRupeeValue(audioRefSplit.adminCommissionRupees),
      videoAmount: formatRupeeValue(videoRefSplit.adminCommissionRupees),
    },
    {
      beneficiary: `🎁 Rewards Pool (${splitConfig.rewardsPercent}% Paid Net Only — 0% on Reward Spend)`,
      audioAmount: formatRupeeValue(audioRefSplit.rewardsRupees),
      videoAmount: formatRupeeValue(videoRefSplit.rewardsRupees),
    },
    {
      beneficiary: `💳 Cashfree PG Commission (Synced Directly from Cashfree)`,
      audioAmount: formatRupeeValue(audioRefBreakdown.gatewayFeeINR),
      videoAmount: formatRupeeValue(videoRefBreakdown.gatewayFeeINR),
    },
    {
      beneficiary: "Total Reference Gross Value",
      audioAmount: "₹500",
      videoAmount: "₹840",
      isTotal: true,
    },
  ];

  return {
    ...basePayload,
    hourlyRevenueSplitTable,
    splitConfig,
    dailyAutoLimitINR: getPayoutDailyAutoLimit(),
  };
};

export const getPublicPricingConfig = async (req, res, next) => {
  try {
    const isAdmin = await isAuthenticatedAdminRequest(req);
    res.set("Cache-Control", "private, no-store");
    res.vary("Authorization, Cookie, x-admin-key");
    return res.json({
      success: true,
      ...buildPublicPricingConfig({ includeAdminInternal: isAdmin }),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    if (typeof next === "function") return next(error);
    throw error;
  }
};

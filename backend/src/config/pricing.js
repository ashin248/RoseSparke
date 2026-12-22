/**
 * Central pricing and monetization configuration for RoseSparke Backend.
 *
 * 100% Backend-Authoritative Net-Amount Split & Per-Second Billing:
 * - Payment deposits sync Cashfree's exact transaction fee/commission directly from Cashfree
 *   Settlements/Payments API (or webhook) to compute exact Net INR credited to User.walletNetValueINR.
 * - Paid call spend splits exact Net INR across 3 parts:
 *   * Host Share: SPLIT_HOST_PERCENT (default 70%)
 *   * Admin Share: SPLIT_ADMIN_PERCENT (default 25%, assigned exact rounding remainder)
 *   * Rewards Fund: SPLIT_REWARDS_PERCENT (default 5%)
 * - Reward-coin call spend splits directly in a 3:2 ratio with ZERO feedback loop back to Rewards:
 *   * Host Share: 60% (3/5) — ₹3 out of every ₹5
 *   * Admin Share: 40% (2/5) — ₹2 out of every ₹5
 *   * Rewards Fund: 0%
 * - Per-second billing charges users strictly for exact seconds talked so zero coins or time are wasted.
 */

import {
  getRuntimePlatformConfig,
  subscribeRuntimePlatformConfig,
} from "./runtimePlatformConfig.js";

export function round2(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const rounded = Number(n.toFixed(2));
  return rounded === 0 ? 0 : rounded;
}

function parseEnvPercent(envKey, defaultValue) {
  const raw = process.env[envKey];
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return defaultValue;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    throw new Error(`Invalid ${envKey} value: "${raw}". Must be a number between 0 and 100.`);
  }
  return parsed;
}

export const REWARD_SPLIT_HOST_PERCENT = 60; // 3/5 of reward spend -> ₹3 per ₹5
export const REWARD_SPLIT_ADMIN_PERCENT = 40; // 2/5 of reward spend -> ₹2 per ₹5

export function getSplitConfig() {
  const hostPercent = parseEnvPercent("SPLIT_HOST_PERCENT", 70);
  const adminPercent = parseEnvPercent("SPLIT_ADMIN_PERCENT", 25);
  const rewardsPercent = parseEnvPercent("SPLIT_REWARDS_PERCENT", 5);
  const cashfreeFeePercent = parseEnvPercent("CASHFREE_FEE_PERCENT", 2.5);

  const totalSplit = hostPercent + adminPercent + rewardsPercent;
  if (Math.abs(totalSplit - 100) >= 0.001) {
    throw new Error(
      `Invalid revenue split configuration: SPLIT_HOST_PERCENT (${hostPercent}) + SPLIT_ADMIN_PERCENT (${adminPercent}) + SPLIT_REWARDS_PERCENT (${rewardsPercent}) must equal 100 (got ${totalSplit}).`
    );
  }

  return {
    hostPercent,
    adminPercent,
    rewardsPercent,
    rewardSpendHostPercent: REWARD_SPLIT_HOST_PERCENT,
    rewardSpendAdminPercent: REWARD_SPLIT_ADMIN_PERCENT,
    cashfreeFeePercent,
  };
}

// Validate on module load so misconfigured split env vars fail fast
const initialSplitConfig = getSplitConfig();

export const CASHFREE_FEE_PERCENT = initialSplitConfig.cashfreeFeePercent;
export const SPLIT_HOST_PERCENT = initialSplitConfig.hostPercent;
export const SPLIT_ADMIN_PERCENT = initialSplitConfig.adminPercent;
export const SPLIT_REWARDS_PERCENT = initialSplitConfig.rewardsPercent;

// Configurable decimal revenue-split rate constants (verified sum === 1.00)
export const HOST_SHARE_RATE = Number((SPLIT_HOST_PERCENT / 100).toFixed(4));
export const ADMIN_SHARE_RATE = Number((SPLIT_ADMIN_PERCENT / 100).toFixed(4));
export const REWARD_SHARE_RATE = Number((SPLIT_REWARDS_PERCENT / 100).toFixed(4));

if (Math.abs(HOST_SHARE_RATE + ADMIN_SHARE_RATE + REWARD_SHARE_RATE - 1) >= 0.0001) {
  throw new Error(
    `Invalid revenue share rates: HOST_SHARE_RATE (${HOST_SHARE_RATE}) + ADMIN_SHARE_RATE (${ADMIN_SHARE_RATE}) + REWARD_SHARE_RATE (${REWARD_SHARE_RATE}) must equal 1.00.`
  );
}

export const COIN_TO_INR_RATIO = 840 / 5400; // ~0.15555555555555556 INR per coin
export const INR_TO_COIN_RATIO = 5400 / 840; // ~6.428571428571429 coins per INR

export const AUDIO_COINS_PER_MINUTE = 50;
export const VIDEO_COINS_PER_MINUTE = 90;

export const DEFAULT_RECHARGE_PACKAGES = [
  { id: 1, priceINR: 29, coins: 150, audioMinutes: 3, videoMinutes: 1.67, label: "Starter", highlight: false },
  { id: 2, priceINR: 59, coins: 320, audioMinutes: 6.4, videoMinutes: 3.56, label: "Basic", highlight: false },
  { id: 3, priceINR: 99, coins: 580, audioMinutes: 11.6, videoMinutes: 6.44, label: "Popular", highlight: true },
  { id: 4, priceINR: 199, coins: 1250, audioMinutes: 25, videoMinutes: 13.89, label: "Value", highlight: false },
  { id: 5, priceINR: 499, coins: 3300, audioMinutes: 66, videoMinutes: 36.67, label: "Pro", highlight: false },
  { id: 6, priceINR: 999, coins: 7200, audioMinutes: 144, videoMinutes: 80, label: "VIP", highlight: false },
  { id: 7, priceINR: 1999, coins: 16000, audioMinutes: 320, videoMinutes: 177.78, label: "Elite", highlight: false },
];

export function getAudioCoinsPerMinute() {
  const override = getRuntimePlatformConfig().audioCoinsPerMinute;
  return Number.isFinite(Number(override)) && Number(override) >= 1
    ? Math.floor(Number(override))
    : AUDIO_COINS_PER_MINUTE;
}

export function getVideoCoinsPerMinute() {
  const override = getRuntimePlatformConfig().videoCoinsPerMinute;
  return Number.isFinite(Number(override)) && Number(override) >= 1
    ? Math.floor(Number(override))
    : VIDEO_COINS_PER_MINUTE;
}

function hydrateRechargePackages(rawList) {
  const audioRate = getAudioCoinsPerMinute();
  const videoRate = getVideoCoinsPerMinute();
  return rawList.map((pkg, idx) => {
    const coins = Math.max(1, Math.round(Number(pkg.coins) || 0));
    const priceINR = Math.max(1, Math.round(Number(pkg.priceINR) || 0));
    return {
      id: Number(pkg.id) || idx + 1,
      priceINR,
      coins,
      audioMinutes: Number((coins / audioRate).toFixed(2)),
      videoMinutes: Number((coins / videoRate).toFixed(2)),
      label: String(pkg.label || `Pack ${idx + 1}`).trim(),
      highlight: Boolean(pkg.highlight),
    };
  });
}

export const rechargePackages = hydrateRechargePackages(DEFAULT_RECHARGE_PACKAGES);

export function getRechargePackages() {
  const overridePacks = getRuntimePlatformConfig().coinPackages;
  const source =
    Array.isArray(overridePacks) && overridePacks.length > 0
      ? overridePacks
      : DEFAULT_RECHARGE_PACKAGES;
  return hydrateRechargePackages(source);
}

subscribeRuntimePlatformConfig(() => {
  const latest = getRechargePackages();
  rechargePackages.splice(0, rechargePackages.length, ...latest);
});

export function findRechargePackage(packId) {
  if (packId === undefined || packId === null) return null;
  const clean = String(packId).trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();
  return (
    getRechargePackages().find(
      (pkg) => String(pkg.id) === clean || pkg.label.toLowerCase() === lower
    ) || null
  );
}

/**
 * Computes Cashfree PG fee & exact Net INR received for a verified gross deposit.
 * Prefers exactFeeINR fetched directly from Cashfree Settlement/Payment API.
 * Falls back to UPI 0% (or configured CASHFREE_UPI_FEE_PERCENT) / CASHFREE_FEE_PERCENT
 * only while settlement is pending.
 */
export function calculatePaymentNetBreakdown(
  grossAmountINR,
  paymentGroup = null,
  {
    exactFeeINR = null,
    serviceChargeINR = null,
    serviceTaxINR = null,
    feeSource = null,
    defaultUpiZero = false,
  } = {}
) {
  const gross = round2(Math.max(0, Number(grossAmountINR) || 0));
  let feePct = parseEnvPercent("CASHFREE_FEE_PERCENT", 2.5);

  const isUpi = Boolean(paymentGroup && /upi/i.test(String(paymentGroup)));
  const rawUpiFee = process.env.CASHFREE_UPI_FEE_PERCENT;
  if (isUpi) {
    if (rawUpiFee !== undefined && rawUpiFee !== null && String(rawUpiFee).trim() !== "") {
      const parsedUpiFee = Number(rawUpiFee);
      if (Number.isFinite(parsedUpiFee) && parsedUpiFee >= 0 && parsedUpiFee < 100) {
        feePct = parsedUpiFee;
      }
    } else if (defaultUpiZero) {
      feePct = 0;
    }
  }

  let gatewayFeePercent = feePct;
  let gatewayFeeINR;
  let resolvedServiceCharge = 0;
  let resolvedServiceTax = 0;
  let resolvedFeeSource = feeSource || "estimated_pending_settlement";
  let feeReconciled = false;

  if (
    exactFeeINR !== null &&
    exactFeeINR !== undefined &&
    Number.isFinite(Number(exactFeeINR)) &&
    Number(exactFeeINR) >= 0
  ) {
    gatewayFeeINR = round2(Math.min(gross, Number(exactFeeINR)));
    gatewayFeePercent = gross > 0 ? round2((gatewayFeeINR / gross) * 100) : 0;
    resolvedServiceCharge =
      serviceChargeINR !== null &&
      serviceChargeINR !== undefined &&
      Number.isFinite(Number(serviceChargeINR))
        ? round2(Math.max(0, Number(serviceChargeINR)))
        : gatewayFeeINR;
    resolvedServiceTax =
      serviceTaxINR !== null &&
      serviceTaxINR !== undefined &&
      Number.isFinite(Number(serviceTaxINR))
        ? round2(Math.max(0, Number(serviceTaxINR)))
        : 0;
    resolvedFeeSource = feeSource || "cashfree_settlement_api";
    feeReconciled = true;
  } else {
    gatewayFeeINR = round2(gross * (gatewayFeePercent / 100));
    resolvedServiceCharge = gatewayFeeINR;
    resolvedServiceTax = 0;
  }

  const netAmountINR = round2(Math.max(0, gross - gatewayFeeINR));

  return {
    grossAmountINR: gross,
    gatewayFeePercent,
    serviceChargeINR: resolvedServiceCharge,
    serviceTaxINR: resolvedServiceTax,
    gatewayFeeINR,
    netAmountINR,
    feeSource: resolvedFeeSource,
    feeReconciled,
  };
}

/**
 * Splits PAID net INR spent during a call strictly according to configured Host/Admin/Rewards rates
 * (default 70% Host / 25% Admin / 5% Rewards) using exact integer paise math to eliminate float drift.
 * Assigns any 1-paisa rounding remainder cleanly so host + admin + rewards === netSpentINR strictly.
 */
export function calculateNetAmountSplit(netSpentINR, { gatewayFeeShareINR = 0 } = {}) {
  const netPaise = Math.round(Math.max(0, Number(netSpentINR) || 0) * 100);
  const net = round2(netPaise / 100);
  const gatewayRupees = round2(Math.max(0, Number(gatewayFeeShareINR) || 0));
  const { hostPercent, rewardsPercent } = getSplitConfig();

  const hostPaise = Math.min(netPaise, Math.round((netPaise * hostPercent) / 100));
  const remainingAfterHost = Math.max(0, netPaise - hostPaise);
  const rewardPaise =
    rewardsPercent <= 0
      ? 0
      : Math.min(remainingAfterHost, Math.round((netPaise * rewardsPercent) / 100));
  const adminPaise = Math.max(0, netPaise - hostPaise - rewardPaise);

  return {
    netSpentINR: net,
    hostEarningsRupees: round2(hostPaise / 100),
    adminCommissionRupees: round2(adminPaise / 100),
    rewardsRupees: round2(rewardPaise / 100),
    gatewayRupees,
  };
}

/**
 * Splits REWARD-COIN net INR spent during a call directly in a 3:2 ratio
 * (60% Host / 40% Admin / 0% Rewards) using exact integer paise math —
 * preventing any infinite loop back into the Rewards pool.
 * For every ₹5 spent from rewards: ₹3 goes to Host and ₹2 goes to Admin.
 */
export function calculateRewardAmountSplit(rewardNetSpentINR) {
  const netPaise = Math.round(Math.max(0, Number(rewardNetSpentINR) || 0) * 100);
  const net = round2(netPaise / 100);
  const hostPaise = Math.min(netPaise, Math.round((netPaise * REWARD_SPLIT_HOST_PERCENT) / 100));
  const adminPaise = Math.max(0, netPaise - hostPaise);

  return {
    rewardNetSpentINR: net,
    hostEarningsRupees: round2(hostPaise / 100),
    adminCommissionRupees: round2(adminPaise / 100),
    rewardsRupees: 0,
  };
}

/**
 * Combines PAID net spend (70% Host / 25% Admin / 5% Rewards) and
 * REWARD net spend (60% Host / 40% Admin / 0% Rewards) with exact paisa reconciliation.
 */
export function calculateCombinedCallSplit({
  paidNetSpentINR = 0,
  rewardNetSpentINR = 0,
  gatewayFeeShareINR = 0,
} = {}) {
  const paidSplit = calculateNetAmountSplit(paidNetSpentINR, { gatewayFeeShareINR });
  const rewardSplit = calculateRewardAmountSplit(rewardNetSpentINR);

  const netSpentINR = round2(paidSplit.netSpentINR + rewardSplit.rewardNetSpentINR);
  const hostEarningsRupees = round2(
    paidSplit.hostEarningsRupees + rewardSplit.hostEarningsRupees
  );
  const adminCommissionRupees = round2(
    paidSplit.adminCommissionRupees + rewardSplit.adminCommissionRupees
  );
  const rewardsRupees = paidSplit.rewardsRupees;

  return {
    paidNetSpentINR: paidSplit.netSpentINR,
    rewardNetSpentINR: rewardSplit.rewardNetSpentINR,
    netSpentINR,
    hostEarningsRupees,
    adminCommissionRupees,
    rewardsRupees,
    gatewayRupees: paidSplit.gatewayRupees,
  };
}

function isVideoCallType(callType) {
  return ["video", "videocall"].includes(String(callType || "").trim().toLowerCase());
}

export function getCallCoinsForMinute(callType = "voice", _minuteIndex = 1) {
  const isVideo = isVideoCallType(callType);
  return isVideo ? getVideoCoinsPerMinute() : getAudioCoinsPerMinute();
}

export function getCallCoinsPerSecond(callType = "voice", customRate = null) {
  const ratePerMin = customRate ?? getCallCoinsForMinute(callType, 1);
  return Number((ratePerMin / 60).toFixed(6));
}

/**
 * Cumulative coins charged for `durationSeconds` under per-second billing.
 * Uses exact cumulative Math.ceil((seconds * ratePerMin) / 60) so there is zero drift:
 * - Video (90/min = 1.5/s): 1s=2, 2s=3, 10s=15, 60s=90, 100s=150
 * - Audio (50/min = 5/6/s): 1s=1, 6s=5, 30s=25, 60s=50, 180s=150
 */
export function getCallCoinsForSeconds(callType = "voice", durationSeconds = 0, customRate = null) {
  const secs = Math.max(0, Math.floor(Number(durationSeconds) || 0));
  if (secs <= 0) return 0;
  const ratePerMin = customRate ?? getCallCoinsForMinute(callType, 1);
  if (ratePerMin <= 0) return 0;
  return Math.max(1, Math.ceil((secs * ratePerMin) / 60));
}

/**
 * Minimum coins required to start a call (at least 1 second of talktime).
 * Audio: 1 coin, Video: 2 coins.
 */
export function getMinCoinsToStartCall(callType = "voice", customRate = null) {
  return getCallCoinsForSeconds(callType, 1, customRate);
}

/**
 * Exact maximum whole seconds affordable for a given coinBalance under per-second billing.
 */
export function getMaxSecondsForCoins(coinBalance, callType = "voice", customRate = null) {
  const balance = Math.max(0, Number(coinBalance) || 0);
  const ratePerMin = customRate ?? getCallCoinsForMinute(callType, 1);
  if (balance <= 0 || ratePerMin <= 0) return 0;
  return Math.floor((balance * 60) / ratePerMin);
}

export function buildCallPricing() {
  const liveSplit = getSplitConfig();
  const audioRefBreakdown = calculatePaymentNetBreakdown(500);
  const audioRefSplit = calculateNetAmountSplit(audioRefBreakdown.netAmountINR, {
    gatewayFeeShareINR: audioRefBreakdown.gatewayFeeINR,
  });
  const videoRefBreakdown = calculatePaymentNetBreakdown(840);
  const videoRefSplit = calculateNetAmountSplit(videoRefBreakdown.netAmountINR, {
    gatewayFeeShareINR: videoRefBreakdown.gatewayFeeINR,
  });

  const audioCoinsPerMinute = getAudioCoinsPerMinute();
  const videoCoinsPerMinute = getVideoCoinsPerMinute();
  const audioMinStart = getMinCoinsToStartCall("audio");
  const videoMinStart = getMinCoinsToStartCall("video");
  const livePacks = getRechargePackages();
  const standardPack = livePacks.find((p) => p.highlight) || livePacks[2] || livePacks[0];

  return {
    billingMode: "per-second",
    audioCoinsPerMinute,
    videoCoinsPerMinute,
    audioCoinsPerSecond: getCallCoinsPerSecond("audio"),
    videoCoinsPerSecond: getCallCoinsPerSecond("video"),
    audioMinCoinsToStart: audioMinStart,
    videoMinCoinsToStart: videoMinStart,
    audioMinStartCoins: audioMinStart,
    videoMinStartCoins: videoMinStart,

    audio3MinCoins: audioCoinsPerMinute * 3,
    video3MinCoins: videoCoinsPerMinute * 3,

    standardPackPriceINR: standardPack?.priceINR ?? 99,
    standardPackCoins: standardPack?.coins ?? 580,

    coinToRupeeRatio: COIN_TO_INR_RATIO,
    rupeeToCoinRatio: INR_TO_COIN_RATIO,

    audioCustomerPerMinute: 500 / 60,
    videoCustomerPerMinute: 840 / 60,

    audioHostPerMinute: audioRefSplit.hostEarningsRupees / 60,
    videoHostPerMinute: videoRefSplit.hostEarningsRupees / 60,

    audioAdminPerMinute: audioRefSplit.adminCommissionRupees / 60,
    videoAdminPerMinute: videoRefSplit.adminCommissionRupees / 60,

    audioRewardsPerMinute: audioRefSplit.rewardsRupees / 60,
    videoRewardsPerMinute: videoRefSplit.rewardsRupees / 60,
    audioRewardFundPerMinute: audioRefSplit.rewardsRupees / 60,
    videoRewardFundPerMinute: videoRefSplit.rewardsRupees / 60,

    audioCashfreePerMinute: audioRefBreakdown.gatewayFeeINR / 60,
    videoCashfreePerMinute: videoRefBreakdown.gatewayFeeINR / 60,
    audioCashfreeFeePerMinute: audioRefBreakdown.gatewayFeeINR / 60,
    videoCashfreeFeePerMinute: videoRefBreakdown.gatewayFeeINR / 60,

    providerPercentage: liveSplit.hostPercent,
    platformPercentage: liveSplit.adminPercent,
    rewardsPercentage: liveSplit.rewardsPercent,
    rewardHostPercentage: liveSplit.rewardSpendHostPercent,
    rewardAdminPercentage: liveSplit.rewardSpendAdminPercent,
    cashfreePercentage: liveSplit.cashfreeFeePercent,
    cashfreeFeePercentage: liveSplit.cashfreeFeePercent,
  };
}

export const callPricing = buildCallPricing();

export function getMinuteBilling(callType = "voice", _minuteIndex = 1, { netSpentINR = null } = {}) {
  const isVideo = isVideoCallType(callType);
  const coins = isVideo ? getVideoCoinsPerMinute() : getAudioCoinsPerMinute();

  let split;
  let inrValue;
  let cashfreeFee = 0;

  if (netSpentINR !== null && netSpentINR !== undefined && Number.isFinite(Number(netSpentINR))) {
    split = calculateNetAmountSplit(netSpentINR);
    inrValue = split.netSpentINR;
    cashfreeFee = 0;
  } else {
    const grossEstimate = round2(isVideo ? 840 / 60 : 500 / 60);
    const paymentBreakdown = calculatePaymentNetBreakdown(grossEstimate);
    split = calculateNetAmountSplit(paymentBreakdown.netAmountINR, {
      gatewayFeeShareINR: paymentBreakdown.gatewayFeeINR,
    });
    inrValue = grossEstimate;
    cashfreeFee = paymentBreakdown.gatewayFeeINR;
  }

  return {
    coins,
    inrValue,
    netValueINR: split.netSpentINR,
    hostEarnings: split.hostEarningsRupees,
    providerAmount: split.hostEarningsRupees,
    platformEarnings: split.adminCommissionRupees,
    adminCommission: split.adminCommissionRupees,
    rewardFund: split.rewardsRupees,
    rewardsEarnings: split.rewardsRupees,
    rewardsAmount: split.rewardsRupees,
    rewardFundAmount: split.rewardsRupees,
    cashfreeFee,
    cashfreeFeeAmount: cashfreeFee,
    cashfreeEarnings: cashfreeFee,
  };
}

export function calculateCallBilling({
  callType = "voice",
  durationSeconds = 0,
  isConnected = true,
  customRate = null,
  netSpentINR = null,
  paidNetSpentINR = null,
  rewardNetSpentINR = null,
}) {
  const billedSeconds = Math.max(0, Math.floor(Number(durationSeconds) || 0));

  if (!isConnected || billedSeconds <= 0) {
    return {
      billingMode: "per-second",
      ratePerMin: 0,
      coinsPerSecond: 0,
      billedSeconds: 0,
      billedMinutes: 0,
      durationSeconds: 0,
      coinsDeducted: 0,
      customerAmount: 0,
      netBilledRupees: 0,
      paidNetBilledRupees: 0,
      rewardNetBilledRupees: 0,
      providerAmount: 0,
      platformAmount: 0,
      rewardsAmount: 0,
      rewardFundAmount: 0,
      gatewayAmount: 0,
      cashfreeAmount: 0,
      cashfreeFeeAmount: 0,
      totalBilledRupees: 0,
      hostEarningsRupees: 0,
      adminCommissionRupees: 0,
      rewardsRupees: 0,
      rewardFundRupees: 0,
      gatewayRupees: 0,
      cashfreeFeeRupees: 0,
      isConnected: false,
    };
  }

  const isVideo = isVideoCallType(callType);
  const ratePerMin =
    customRate ?? (isVideo ? getVideoCoinsPerMinute() : getAudioCoinsPerMinute());
  const coinsPerSecond = getCallCoinsPerSecond(callType, ratePerMin);
  const billedMinutes = Number((billedSeconds / 60).toFixed(2));
  const coinsDeducted = getCallCoinsForSeconds(callType, billedSeconds, ratePerMin);

  let customerAmount;
  let gatewayAmount = 0;
  let split;
  let resolvedPaidNet = 0;
  let resolvedRewardNet = 0;

  if (
    (paidNetSpentINR !== null && paidNetSpentINR !== undefined && Number.isFinite(Number(paidNetSpentINR))) ||
    (rewardNetSpentINR !== null && rewardNetSpentINR !== undefined && Number.isFinite(Number(rewardNetSpentINR)))
  ) {
    split = calculateCombinedCallSplit({
      paidNetSpentINR: Number(paidNetSpentINR) || 0,
      rewardNetSpentINR: Number(rewardNetSpentINR) || 0,
    });
    customerAmount = split.netSpentINR;
    resolvedPaidNet = split.paidNetSpentINR;
    resolvedRewardNet = split.rewardNetSpentINR;
    gatewayAmount = 0;
  } else if (netSpentINR !== null && netSpentINR !== undefined && Number.isFinite(Number(netSpentINR))) {
    split = calculateNetAmountSplit(netSpentINR);
    customerAmount = split.netSpentINR;
    resolvedPaidNet = split.netSpentINR;
    gatewayAmount = 0;
  } else {
    const grossRatePerMin = isVideo ? 840 / 60 : 500 / 60;
    const grossEstimate = round2((billedSeconds / 60) * grossRatePerMin);
    const paymentBreakdown = calculatePaymentNetBreakdown(grossEstimate);
    split = calculateNetAmountSplit(paymentBreakdown.netAmountINR, {
      gatewayFeeShareINR: paymentBreakdown.gatewayFeeINR,
    });
    customerAmount = grossEstimate;
    resolvedPaidNet = split.netSpentINR;
    gatewayAmount = paymentBreakdown.gatewayFeeINR;
  }

  return {
    billingMode: "per-second",
    ratePerMin,
    coinsPerSecond,
    billedSeconds,
    billedMinutes,
    durationSeconds: billedSeconds,
    coinsDeducted,
    customerAmount,
    netBilledRupees: split.netSpentINR,
    paidNetBilledRupees: resolvedPaidNet,
    rewardNetBilledRupees: resolvedRewardNet,
    providerAmount: split.hostEarningsRupees,
    platformAmount: split.adminCommissionRupees,
    rewardsAmount: split.rewardsRupees,
    rewardFundAmount: split.rewardsRupees,
    gatewayAmount,
    cashfreeAmount: gatewayAmount,
    cashfreeFeeAmount: gatewayAmount,
    totalBilledRupees: customerAmount,
    hostEarningsRupees: split.hostEarningsRupees,
    adminCommissionRupees: split.adminCommissionRupees,
    rewardsRupees: split.rewardsRupees,
    rewardFundRupees: split.rewardsRupees,
    gatewayRupees: gatewayAmount,
    cashfreeFeeRupees: gatewayAmount,
    isConnected: true,
  };
}

export function canStartCall(coinBalance, callType = "voice", customRate = null) {
  const isVideo = isVideoCallType(callType);
  const ratePerMin =
    customRate ?? (isVideo ? getVideoCoinsPerMinute() : getAudioCoinsPerMinute());
  const minRequired = getMinCoinsToStartCall(callType, ratePerMin);
  const balance = Math.max(0, Number(coinBalance) || 0);
  const maxDurationSeconds = getMaxSecondsForCoins(balance, callType, ratePerMin);

  return {
    canStart: balance >= minRequired,
    minRequired,
    ratePerMin,
    coinsPerSecond: getCallCoinsPerSecond(callType, ratePerMin),
    currentBalance: balance,
    maxDurationSeconds,
    requiredFor3Min: ratePerMin * 3,
  };
}

export default {
  round2,
  getSplitConfig,
  CASHFREE_FEE_PERCENT,
  SPLIT_HOST_PERCENT,
  SPLIT_ADMIN_PERCENT,
  SPLIT_REWARDS_PERCENT,
  HOST_SHARE_RATE,
  ADMIN_SHARE_RATE,
  REWARD_SHARE_RATE,
  REWARD_SPLIT_HOST_PERCENT,
  REWARD_SPLIT_ADMIN_PERCENT,
  AUDIO_COINS_PER_MINUTE,
  VIDEO_COINS_PER_MINUTE,
  getAudioCoinsPerMinute,
  getVideoCoinsPerMinute,
  COIN_TO_INR_RATIO,
  INR_TO_COIN_RATIO,
  DEFAULT_RECHARGE_PACKAGES,
  rechargePackages,
  getRechargePackages,
  findRechargePackage,
  calculatePaymentNetBreakdown,
  calculateNetAmountSplit,
  calculateRewardAmountSplit,
  calculateCombinedCallSplit,
  buildCallPricing,
  callPricing,
  getCallCoinsForMinute,
  getCallCoinsPerSecond,
  getCallCoinsForSeconds,
  getMinCoinsToStartCall,
  getMaxSecondsForCoins,
  getMinuteBilling,
  calculateCallBilling,
  canStartCall,
};

/**
 * Central pricing and monetization configuration for RoseSparke Backend.
 *
 * 100% Backend-Authoritative Net-Amount Split:
 * - Payment deposits deduct Cashfree PG fee (default 2.5%, configurable via CASHFREE_FEE_PERCENT / CASHFREE_UPI_FEE_PERCENT)
 *   to compute exact Net INR credited to User.walletNetValueINR.
 * - Call billing splits exact Net INR spent across:
 *   * Host Share: SPLIT_HOST_PERCENT (default 70%)
 *   * Admin Share: SPLIT_ADMIN_PERCENT (default 25%, assigned exact rounding remainder)
 *   * Rewards Fund: SPLIT_REWARDS_PERCENT (default 5%)
 */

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
    cashfreeFeePercent,
  };
}

// Validate on module load so misconfigured split env vars fail fast
const initialSplitConfig = getSplitConfig();

export const CASHFREE_FEE_PERCENT = initialSplitConfig.cashfreeFeePercent;
export const SPLIT_HOST_PERCENT = initialSplitConfig.hostPercent;
export const SPLIT_ADMIN_PERCENT = initialSplitConfig.adminPercent;
export const SPLIT_REWARDS_PERCENT = initialSplitConfig.rewardsPercent;

export const COIN_TO_INR_RATIO = 840 / 5400; // ~0.15555555555555556 INR per coin
export const INR_TO_COIN_RATIO = 5400 / 840; // ~6.428571428571429 coins per INR

export const rechargePackages = [
  { id: 1, priceINR: 29, coins: 150, audioMinutes: 3, videoMinutes: 1.5, label: "Starter" },
  { id: 2, priceINR: 59, coins: 320, audioMinutes: 6.5, videoMinutes: 3.5, label: "Basic" },
  { id: 3, priceINR: 99, coins: 580, audioMinutes: 12, videoMinutes: 6.5, label: "Popular", highlight: true },
  { id: 4, priceINR: 199, coins: 1250, audioMinutes: 25, videoMinutes: 14, label: "Value" },
  { id: 5, priceINR: 499, coins: 3300, audioMinutes: 66, videoMinutes: 37, label: "Pro" },
  { id: 6, priceINR: 999, coins: 7200, audioMinutes: 144, videoMinutes: 80, label: "VIP" },
  { id: 7, priceINR: 1999, coins: 16000, audioMinutes: 320, videoMinutes: 177, label: "Elite" },
];

export function findRechargePackage(packId) {
  if (packId === undefined || packId === null) return null;
  const clean = String(packId).trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();
  return (
    rechargePackages.find(
      (pkg) => String(pkg.id) === clean || pkg.label.toLowerCase() === lower
    ) || null
  );
}

/**
 * Computes Cashfree PG fee & exact Net INR received for a verified gross deposit.
 */
export function calculatePaymentNetBreakdown(
  grossAmountINR,
  paymentGroup = null,
  { exactFeeINR = null } = {}
) {
  const gross = round2(Math.max(0, Number(grossAmountINR) || 0));
  let feePct = parseEnvPercent("CASHFREE_FEE_PERCENT", 2.5);

  const isUpi = Boolean(paymentGroup && /upi/i.test(String(paymentGroup)));
  const rawUpiFee = process.env.CASHFREE_UPI_FEE_PERCENT;
  if (isUpi && rawUpiFee !== undefined && rawUpiFee !== null && String(rawUpiFee).trim() !== "") {
    const parsedUpiFee = Number(rawUpiFee);
    if (Number.isFinite(parsedUpiFee) && parsedUpiFee >= 0 && parsedUpiFee < 100) {
      feePct = parsedUpiFee;
    }
  }

  let gatewayFeePercent = feePct;
  let gatewayFeeINR;

  if (exactFeeINR !== null && exactFeeINR !== undefined && Number.isFinite(Number(exactFeeINR)) && Number(exactFeeINR) >= 0) {
    gatewayFeeINR = round2(Math.min(gross, Number(exactFeeINR)));
    gatewayFeePercent = gross > 0 ? round2((gatewayFeeINR / gross) * 100) : 0;
  } else {
    gatewayFeeINR = round2(gross * (gatewayFeePercent / 100));
  }

  const netAmountINR = round2(Math.max(0, gross - gatewayFeeINR));

  return {
    grossAmountINR: gross,
    gatewayFeePercent,
    gatewayFeeINR,
    netAmountINR,
  };
}

/**
 * Splits net INR spent during a call strictly according to configured Host/Admin/Rewards percentages.
 * Assigns any rounding remainder to Admin share so host + admin + rewards === netSpentINR to the exact paisa.
 */
export function calculateNetAmountSplit(netSpentINR, { gatewayFeeShareINR = 0 } = {}) {
  const net = round2(Math.max(0, Number(netSpentINR) || 0));
  const gatewayRupees = round2(Math.max(0, Number(gatewayFeeShareINR) || 0));
  const { hostPercent, rewardsPercent } = getSplitConfig();

  const hostEarningsRupees = round2(net * (hostPercent / 100));
  const rewardsRupees = round2(net * (rewardsPercent / 100));
  const adminCommissionRupees = round2(net - hostEarningsRupees - rewardsRupees);

  return {
    netSpentINR: net,
    hostEarningsRupees,
    adminCommissionRupees,
    rewardsRupees,
    gatewayRupees,
  };
}

const audioRefBreakdown = calculatePaymentNetBreakdown(500);
const audioRefSplit = calculateNetAmountSplit(audioRefBreakdown.netAmountINR, {
  gatewayFeeShareINR: audioRefBreakdown.gatewayFeeINR,
});
const videoRefBreakdown = calculatePaymentNetBreakdown(840);
const videoRefSplit = calculateNetAmountSplit(videoRefBreakdown.netAmountINR, {
  gatewayFeeShareINR: videoRefBreakdown.gatewayFeeINR,
});

export const callPricing = {
  audioCoinsPerMinute: 50,
  videoCoinsPerMinute: 90,

  audio3MinCoins: 150,
  video3MinCoins: 270,

  standardPackPriceINR: 99,
  standardPackCoins: 580,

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

  providerPercentage: SPLIT_HOST_PERCENT,
  platformPercentage: SPLIT_ADMIN_PERCENT,
  rewardsPercentage: SPLIT_REWARDS_PERCENT,
  cashfreePercentage: CASHFREE_FEE_PERCENT,
};

export function convertCoinsToINR(coins) {
  const c = Number(coins) || 0;
  return round2(c * COIN_TO_INR_RATIO);
}

export function convertINRToCoins(inr) {
  const r = Number(inr) || 0;
  return Math.round(r * INR_TO_COIN_RATIO);
}

function isVideoCallType(callType) {
  return ["video", "videocall"].includes(String(callType || "").trim().toLowerCase());
}

export function getCallCoinsForMinute(callType = "voice", _minuteIndex = 1) {
  const isVideo = isVideoCallType(callType);
  return isVideo ? callPricing.videoCoinsPerMinute : callPricing.audioCoinsPerMinute;
}

export function getMinuteBilling(callType = "voice", _minuteIndex = 1, { netSpentINR = null } = {}) {
  const isVideo = isVideoCallType(callType);
  const coins = isVideo ? callPricing.videoCoinsPerMinute : callPricing.audioCoinsPerMinute;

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
}) {
  if (!isConnected || durationSeconds <= 0) {
    return {
      ratePerMin: 0,
      billedMinutes: 0,
      durationSeconds: 0,
      coinsDeducted: 0,
      customerAmount: 0,
      netBilledRupees: 0,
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
  const ratePerMin = customRate ?? (isVideo ? callPricing.videoCoinsPerMinute : callPricing.audioCoinsPerMinute);
  const billedMinutes = Math.max(1, Math.ceil(durationSeconds / 60));
  const coinsDeducted = billedMinutes * ratePerMin;

  let customerAmount;
  let gatewayAmount = 0;
  let split;

  if (netSpentINR !== null && netSpentINR !== undefined && Number.isFinite(Number(netSpentINR))) {
    split = calculateNetAmountSplit(netSpentINR);
    customerAmount = split.netSpentINR;
    gatewayAmount = 0;
  } else {
    const grossRatePerMin = isVideo ? 840 / 60 : 500 / 60;
    const grossEstimate = round2(billedMinutes * grossRatePerMin);
    const paymentBreakdown = calculatePaymentNetBreakdown(grossEstimate);
    split = calculateNetAmountSplit(paymentBreakdown.netAmountINR, {
      gatewayFeeShareINR: paymentBreakdown.gatewayFeeINR,
    });
    customerAmount = grossEstimate;
    gatewayAmount = paymentBreakdown.gatewayFeeINR;
  }

  return {
    ratePerMin,
    billedMinutes,
    durationSeconds,
    coinsDeducted,
    customerAmount,
    netBilledRupees: split.netSpentINR,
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
  const minRequired =
    customRate ?? (isVideo ? callPricing.videoCoinsPerMinute : callPricing.audioCoinsPerMinute);
  const balance = Number(coinBalance) || 0;

  return {
    canStart: balance >= minRequired,
    minRequired,
    ratePerMin: minRequired,
    currentBalance: balance,
    requiredFor3Min: minRequired * 3,
  };
}

export default {
  round2,
  getSplitConfig,
  CASHFREE_FEE_PERCENT,
  SPLIT_HOST_PERCENT,
  SPLIT_ADMIN_PERCENT,
  SPLIT_REWARDS_PERCENT,
  COIN_TO_INR_RATIO,
  INR_TO_COIN_RATIO,
  rechargePackages,
  findRechargePackage,
  calculatePaymentNetBreakdown,
  calculateNetAmountSplit,
  callPricing,
  convertCoinsToINR,
  convertINRToCoins,
  getCallCoinsForMinute,
  getMinuteBilling,
  calculateCallBilling,
  canStartCall,
};

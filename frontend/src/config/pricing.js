// Server-hydrated pricing preview utilities for RoseSparke UI components.
// All financial authority, package definitions, call rates, and splits originate from GET /api/config/pricing
// and backend settlement engines.

const round2 = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const rounded = Number(n.toFixed(2));
  return rounded === 0 ? 0 : rounded;
};

export const callPricing = {
  isHydrated: false,
  billingMode: "per-second",
  audioCoinsPerMinute: 0,
  videoCoinsPerMinute: 0,
  audioCoinsPerSecond: 0,
  videoCoinsPerSecond: 0,
  audioMinStartCoins: 1,
  videoMinStartCoins: 2,
  audioMinCoinsToStart: 1,
  videoMinCoinsToStart: 2,
  audio3MinCoins: 0,
  video3MinCoins: 0,
  standardPackPriceINR: 0,
  standardPackCoins: 0,
  coinToRupeeRatio: 0,
  rupeeToCoinRatio: 0,
  audioCustomerPerMinute: 0,
  videoCustomerPerMinute: 0,
  audioHostPerMinute: 0,
  videoHostPerMinute: 0,
  audioAdminPerMinute: 0,
  videoAdminPerMinute: 0,
  audioRewardFundPerMinute: 0,
  videoRewardFundPerMinute: 0,
  audioRewardsPerMinute: 0,
  videoRewardsPerMinute: 0,
  audioCashfreePerMinute: 0,
  videoCashfreePerMinute: 0,
  audioCashfreeFeePerMinute: 0,
  videoCashfreeFeePerMinute: 0,
  providerPercentage: 0,
  platformPercentage: 0,
  rewardsPercentage: 0,
  rewardHostPercentage: 60,
  rewardAdminPercentage: 40,
  cashfreePercentage: 0,
  cashfreeFeePercentage: 0,
};

export function applyServerPricingConfig(serverCallPricing) {
  if (!serverCallPricing || typeof serverCallPricing !== "object") return callPricing;
  const normalized = {
    // Reset admin-only internal split fields first so admin logout never leaves stale margins in memory
    audioHostPerMinute: 0,
    videoHostPerMinute: 0,
    audioAdminPerMinute: 0,
    videoAdminPerMinute: 0,
    audioRewardFundPerMinute: 0,
    videoRewardFundPerMinute: 0,
    audioRewardsPerMinute: 0,
    videoRewardsPerMinute: 0,
    audioCashfreePerMinute: 0,
    videoCashfreePerMinute: 0,
    audioCashfreeFeePerMinute: 0,
    videoCashfreeFeePerMinute: 0,
    providerPercentage: 0,
    platformPercentage: 0,
    rewardsPercentage: 0,
    rewardHostPercentage: 0,
    rewardAdminPercentage: 0,
    ...serverCallPricing,
    audioMinStartCoins:
      serverCallPricing.audioMinStartCoins ?? serverCallPricing.audioMinCoinsToStart ?? callPricing.audioMinStartCoins,
    videoMinStartCoins:
      serverCallPricing.videoMinStartCoins ?? serverCallPricing.videoMinCoinsToStart ?? callPricing.videoMinStartCoins,
    audioMinCoinsToStart:
      serverCallPricing.audioMinCoinsToStart ?? serverCallPricing.audioMinStartCoins ?? callPricing.audioMinCoinsToStart,
    videoMinCoinsToStart:
      serverCallPricing.videoMinCoinsToStart ?? serverCallPricing.videoMinStartCoins ?? callPricing.videoMinCoinsToStart,
    cashfreePercentage:
      serverCallPricing.cashfreePercentage ?? serverCallPricing.cashfreeFeePercentage ?? 0,
    cashfreeFeePercentage:
      serverCallPricing.cashfreeFeePercentage ?? serverCallPricing.cashfreePercentage ?? 0,
  };
  Object.assign(callPricing, normalized, { isHydrated: true });
  return callPricing;
}

export function convertCoinsToINR(coins, customPricing = callPricing) {
  const c = Number(coins) || 0;
  const ratio = Number(customPricing?.coinToRupeeRatio ?? callPricing.coinToRupeeRatio) || 0;
  return round2(c * ratio);
}

export function convertINRToCoins(inr, customPricing = callPricing) {
  const r = Number(inr) || 0;
  const ratio = Number(customPricing?.rupeeToCoinRatio ?? callPricing.rupeeToCoinRatio) || 0;
  return Math.round(r * ratio);
}

function isVideoCallType(callType) {
  const normalized = String(callType || "").trim().toLowerCase();
  return normalized === "video" || normalized === "videocall";
}

export function getCallCoinsForMinute(callType = "voice", _minuteIndex = 1, customPricing = callPricing) {
  const pricing = customPricing || callPricing;
  return isVideoCallType(callType)
    ? Number(pricing.videoCoinsPerMinute) || 0
    : Number(pricing.audioCoinsPerMinute) || 0;
}

export function getCallCoinsPerSecond(callType = "voice", customRate = null, customPricing = callPricing) {
  const ratePerMin = customRate ?? getCallCoinsForMinute(callType, 1, customPricing);
  return ratePerMin > 0 ? ratePerMin / 60 : 0;
}

export function getCallCoinsForSeconds(
  callType = "voice",
  durationSeconds = 0,
  customRate = null,
  customPricing = callPricing
) {
  const secs = Math.max(0, Math.floor(Number(durationSeconds) || 0));
  if (secs <= 0) return 0;
  const ratePerMin = customRate ?? getCallCoinsForMinute(callType, 1, customPricing);
  if (ratePerMin <= 0) return 0;
  return Math.max(1, Math.ceil((secs * ratePerMin) / 60));
}

export function getMinCoinsToStartCall(callType = "voice", customRate = null, customPricing = callPricing) {
  const pricing = customPricing || callPricing;
  const isVideo = isVideoCallType(callType);
  if (customRate == null) {
    const configuredMin = isVideo
      ? Number(pricing.videoMinStartCoins ?? pricing.videoMinCoinsToStart)
      : Number(pricing.audioMinStartCoins ?? pricing.audioMinCoinsToStart);
    if (Number.isFinite(configuredMin) && configuredMin > 0) {
      return Math.ceil(configuredMin);
    }
  }
  const ratePerMin = customRate ?? getCallCoinsForMinute(callType, 1, pricing);
  if (ratePerMin <= 0) return 0;
  return Math.max(1, Math.ceil(ratePerMin / 60));
}

export function getMaxSecondsForCoins(
  coinBalance = 0,
  callType = "voice",
  customRate = null,
  customPricing = callPricing
) {
  const coins = Math.max(0, Math.floor(Number(coinBalance) || 0));
  const ratePerMin = customRate ?? getCallCoinsForMinute(callType, 1, customPricing);
  if (coins <= 0 || ratePerMin <= 0) return 0;
  return Math.floor((coins * 60) / ratePerMin);
}

export function getMinuteBilling(callType = "voice", _minuteIndex = 1, customPricing = callPricing) {
  const pricing = customPricing || callPricing;
  const isVideo = isVideoCallType(callType);
  const coins = isVideo
    ? Number(pricing.videoCoinsPerMinute) || 0
    : Number(pricing.audioCoinsPerMinute) || 0;
  const inrValue = round2(
    isVideo ? Number(pricing.videoCustomerPerMinute) || 0 : Number(pricing.audioCustomerPerMinute) || 0
  );
  const cashfreeFee = round2(
    isVideo ? Number(pricing.videoCashfreePerMinute) || 0 : Number(pricing.audioCashfreePerMinute) || 0
  );
  const netValue = round2(Math.max(0, inrValue - cashfreeFee));
  const hostEarnings = round2(
    isVideo ? Number(pricing.videoHostPerMinute) || 0 : Number(pricing.audioHostPerMinute) || 0
  );
  const rewardFund = round2(
    isVideo ? Number(pricing.videoRewardFundPerMinute) || 0 : Number(pricing.audioRewardFundPerMinute) || 0
  );
  const platformEarnings = round2(Math.max(0, netValue - hostEarnings - rewardFund));

  return {
    coins,
    inrValue,
    netValue,
    hostEarnings,
    providerAmount: hostEarnings,
    platformEarnings,
    adminCommission: platformEarnings,
    rewardFund,
    rewardsEarnings: rewardFund,
    rewardsAmount: rewardFund,
    rewardFundAmount: rewardFund,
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
  customPricing = callPricing,
}) {
  const pricing = customPricing || callPricing;
  const secs = Math.max(0, Math.floor(Number(durationSeconds) || 0));
  if (!isConnected || secs <= 0) {
    return {
      billingMode: "per-second",
      ratePerMin: 0,
      billedSeconds: 0,
      billedMinutes: 0,
      durationSeconds: 0,
      coinsDeducted: 0,
      customerAmount: 0,
      providerAmount: 0,
      platformAmount: 0,
      rewardsAmount: 0,
      rewardFundAmount: 0,
      cashfreeAmount: 0,
      cashfreeFeeAmount: 0,
      totalBilledRupees: 0,
      hostEarningsRupees: 0,
      adminCommissionRupees: 0,
      rewardsRupees: 0,
      rewardFundRupees: 0,
      cashfreeFeeRupees: 0,
      gatewayRupees: 0,
      isConnected: false,
    };
  }

  const isVideo = isVideoCallType(callType);
  const ratePerMin =
    customRate ?? (isVideo ? Number(pricing.videoCoinsPerMinute) || 0 : Number(pricing.audioCoinsPerMinute) || 0);
  const billedSeconds = secs;
  const billedMinutes = round2(billedSeconds / 60);
  const coinsDeducted = getCallCoinsForSeconds(callType, billedSeconds, customRate, pricing);

  const grossRatePerMin = isVideo
    ? Number(pricing.videoCustomerPerMinute) || 0
    : Number(pricing.audioCustomerPerMinute) || 0;
  const coinRatio = Number(pricing.coinToRupeeRatio) || 0;
  const customerAmount =
    customRate != null && coinRatio > 0
      ? round2(coinsDeducted * coinRatio)
      : ratePerMin > 0
      ? round2((coinsDeducted / ratePerMin) * grossRatePerMin)
      : round2((billedSeconds / 60) * grossRatePerMin);
  const cashfreeAmount = round2(
    customerAmount * ((Number(pricing.cashfreePercentage ?? pricing.cashfreeFeePercentage) || 0) / 100)
  );
  const netAmount = round2(Math.max(0, customerAmount - cashfreeAmount));

  const providerAmount = round2(netAmount * ((Number(pricing.providerPercentage) || 0) / 100));
  const rewardsAmount = round2(netAmount * ((Number(pricing.rewardsPercentage) || 0) / 100));
  const platformAmount = round2(Math.max(0, netAmount - providerAmount - rewardsAmount));

  return {
    billingMode: "per-second",
    ratePerMin,
    billedSeconds,
    billedMinutes,
    durationSeconds: secs,
    coinsDeducted,
    customerAmount,
    providerAmount,
    platformAmount,
    rewardsAmount,
    rewardFundAmount: rewardsAmount,
    cashfreeAmount,
    cashfreeFeeAmount: cashfreeAmount,
    totalBilledRupees: customerAmount,
    hostEarningsRupees: providerAmount,
    adminCommissionRupees: platformAmount,
    rewardsRupees: rewardsAmount,
    rewardFundRupees: rewardsAmount,
    cashfreeFeeRupees: cashfreeAmount,
    gatewayRupees: cashfreeAmount,
    isConnected: true,
  };
}

export function canStartCall(coinBalance, callType = "voice", _customRate = null, customPricing = callPricing) {
  const pricing = customPricing || callPricing;
  const isVideo = isVideoCallType(callType);
  const ratePerMin =
    _customRate ??
    (isVideo ? Number(pricing.videoCoinsPerMinute) || 0 : Number(pricing.audioCoinsPerMinute) || 0);
  const minRequired = getMinCoinsToStartCall(callType, _customRate, pricing);
  const ready = ratePerMin > 0 && minRequired > 0;
  const balance = Math.max(0, Number(coinBalance) || 0);

  return {
    canStart: ready && balance >= minRequired,
    configReady: ready,
    minRequired,
    ratePerMin,
    currentBalance: balance,
    maxDurationSeconds: getMaxSecondsForCoins(balance, callType, _customRate, pricing),
    requiredFor3Min: ratePerMin * 3,
  };
}

export default {
  callPricing,
  applyServerPricingConfig,
  convertCoinsToINR,
  convertINRToCoins,
  getCallCoinsForMinute,
  getCallCoinsPerSecond,
  getCallCoinsForSeconds,
  getMinCoinsToStartCall,
  getMaxSecondsForCoins,
  getMinuteBilling,
  calculateCallBilling,
  canStartCall,
};

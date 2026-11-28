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
  audioCoinsPerMinute: 0,
  videoCoinsPerMinute: 0,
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
  cashfreePercentage: 0,
};

export function applyServerPricingConfig(serverCallPricing) {
  if (!serverCallPricing || typeof serverCallPricing !== "object") return callPricing;
  Object.assign(callPricing, serverCallPricing, { isHydrated: true });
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
  if (!isConnected || durationSeconds <= 0) {
    return {
      ratePerMin: 0,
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
  const billedMinutes = Math.max(1, Math.ceil(durationSeconds / 60));
  const coinsDeducted = billedMinutes * ratePerMin;

  const grossRatePerMin = isVideo
    ? Number(pricing.videoCustomerPerMinute) || 0
    : Number(pricing.audioCustomerPerMinute) || 0;
  const customerAmount = round2(billedMinutes * grossRatePerMin);
  const cashfreeAmount = round2(customerAmount * ((Number(pricing.cashfreePercentage) || 0) / 100));
  const netAmount = round2(Math.max(0, customerAmount - cashfreeAmount));

  const providerAmount = round2(netAmount * ((Number(pricing.providerPercentage) || 0) / 100));
  const rewardsAmount = round2(netAmount * ((Number(pricing.rewardsPercentage) || 0) / 100));
  const platformAmount = round2(Math.max(0, netAmount - providerAmount - rewardsAmount));

  return {
    ratePerMin,
    billedMinutes,
    durationSeconds,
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
  const minRequired =
    _customRate ??
    (isVideo ? Number(pricing.videoCoinsPerMinute) || 0 : Number(pricing.audioCoinsPerMinute) || 0);
  const ready = minRequired > 0;

  return {
    canStart: ready && (coinBalance || 0) >= minRequired,
    configReady: ready,
    minRequired,
    ratePerMin: minRequired,
    currentBalance: coinBalance || 0,
    requiredFor3Min: minRequired * 3,
  };
}

export default {
  callPricing,
  applyServerPricingConfig,
  convertCoinsToINR,
  convertINRToCoins,
  getCallCoinsForMinute,
  getMinuteBilling,
  calculateCallBilling,
  canStartCall,
};

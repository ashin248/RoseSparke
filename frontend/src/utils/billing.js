// Central Pricing and Billing Preview Utility for RoseSparke
// Populated dynamically from GET /api/config/pricing via RoseSparkeStore.

import {
  callPricing as centralCallPricing,
  calculateCallBilling as centralCalculateCallBilling,
  canStartCall as centralCanStartCall,
  getCallCoinsForMinute,
  getCallCoinsPerSecond,
  getCallCoinsForSeconds,
  getMinCoinsToStartCall,
  getMaxSecondsForCoins,
  getMinuteBilling,
  convertCoinsToINR,
  convertINRToCoins,
} from "../config/pricing";

export const callPricing = centralCallPricing;
export const calculateCallBilling = centralCalculateCallBilling;
export const canStartCall = centralCanStartCall;
export {
  getCallCoinsForMinute,
  getCallCoinsPerSecond,
  getCallCoinsForSeconds,
  getMinCoinsToStartCall,
  getMaxSecondsForCoins,
  getMinuteBilling,
  convertCoinsToINR,
  convertINRToCoins,
};

/**
 * Live billing preview for in-progress connected call
 */
export function getLiveCallBilling(
  durationSeconds,
  callType = "audio",
  customRate = null
) {
  const billing = calculateCallBilling({
    callType,
    durationSeconds,
    isConnected: true,
    customRate,
  });

  return {
    customerRate: billing.ratePerMin,
    billedSeconds: billing.billedSeconds,
    billedMinutes: billing.billedMinutes,
    spentAmount: billing.customerAmount,
    coinsDeducted: billing.coinsDeducted,
    providerAmount: billing.providerAmount,
    platformAmount: billing.platformAmount,
    rewardsAmount: billing.rewardsAmount,
    cashfreeAmount: billing.cashfreeAmount,
  };
}

/**
 * Checks customer balance and estimates exact per-second affordability using server-hydrated rates
 */
export function checkAffordability(
  walletBalance,
  callType = "audio",
  customRate = null
) {
  const normalized = String(callType || "").trim().toLowerCase();
  const isVideo = normalized === "video" || normalized === "videocall";
  const rawRate =
    customRate ?? (isVideo ? callPricing.videoCoinsPerMinute : callPricing.audioCoinsPerMinute);
  const parsedRate = Number(rawRate);
  const coinsPerMin = Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : 0;
  const minRequired = getMinCoinsToStartCall(callType, customRate);
  const parsedBalance = Number(walletBalance);
  const currentCoins = Number.isFinite(parsedBalance) ? parsedBalance : 0;
  const canStart = coinsPerMin > 0 && minRequired > 0 && currentCoins >= minRequired;
  const maxDurationSeconds = getMaxSecondsForCoins(currentCoins, callType, customRate);
  const approxMinutes = coinsPerMin > 0 ? Number((maxDurationSeconds / 60).toFixed(2)) : 0;

  return {
    canStart,
    minRequired,
    rate: coinsPerMin,
    currentBalance: currentCoins,
    maxDurationSeconds: Math.max(0, maxDurationSeconds),
    approxMinutes: Math.max(0, approxMinutes),
  };
}

// Central Pricing and Billing Preview Utility for RoseSparke
// Populated dynamically from GET /api/config/pricing via RoseSparkeStore.

import {
  callPricing as centralCallPricing,
  calculateCallBilling as centralCalculateCallBilling,
  canStartCall as centralCanStartCall,
  getCallCoinsForMinute,
  getMinuteBilling,
  convertCoinsToINR,
  convertINRToCoins,
} from "../config/pricing";

export const callPricing = centralCallPricing;
export const calculateCallBilling = centralCalculateCallBilling;
export const canStartCall = centralCanStartCall;
export {
  getCallCoinsForMinute,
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
 * Checks customer balance and estimates affordability in minutes using server-hydrated rates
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
  const parsedBalance = Number(walletBalance);
  const currentCoins = Number.isFinite(parsedBalance) ? parsedBalance : 0;
  const canStart = coinsPerMin > 0 && currentCoins >= coinsPerMin;
  const approxMinutes = coinsPerMin > 0 ? Math.floor(currentCoins / coinsPerMin) : 0;

  return {
    canStart,
    minRequired: coinsPerMin,
    rate: coinsPerMin,
    currentBalance: currentCoins,
    approxMinutes: Math.max(0, approxMinutes),
  };
}

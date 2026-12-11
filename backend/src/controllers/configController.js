import {
  rechargePackages,
  buildCallPricing,
  getSplitConfig,
  getMaxSecondsForCoins,
  calculatePaymentNetBreakdown,
  calculateNetAmountSplit,
  round2,
} from "../config/pricing.js";
import {
  getPayoutMinAmount,
  getPayoutDailyAutoLimit,
} from "../config/cashfreePayout.js";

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

export const buildPublicPricingConfig = () => {
  const splitConfig = getSplitConfig();
  const audioRefBreakdown = calculatePaymentNetBreakdown(500);
  const audioRefSplit = calculateNetAmountSplit(audioRefBreakdown.netAmountINR, {
    gatewayFeeShareINR: audioRefBreakdown.gatewayFeeINR,
  });
  const videoRefBreakdown = calculatePaymentNetBreakdown(840);
  const videoRefSplit = calculateNetAmountSplit(videoRefBreakdown.netAmountINR, {
    gatewayFeeShareINR: videoRefBreakdown.gatewayFeeINR,
  });

  // Compute exact per-second durations dynamically from coin count so displayed times match billing 100%
  const coinPackages = rechargePackages.map((pkg) => {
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
    billingMode: "per-second",
    coinPackages,
    callTimingTable,
    hourlyRevenueSplitTable,
    callPricing: buildCallPricing(),
    splitConfig,
    payoutMinAmount: getPayoutMinAmount(),
    dailyAutoLimitINR: getPayoutDailyAutoLimit(),
    mobileOnlyMode: parseEnvBoolean(process.env.MOBILE_ONLY_MODE, false),
    screenProtectionEnabled: parseEnvBoolean(process.env.SCREEN_PROTECTION_ENABLED, false),
  };
};

export const getPublicPricingConfig = (req, res) => {
  return res.json({
    success: true,
    ...buildPublicPricingConfig(),
    timestamp: new Date().toISOString(),
  });
};

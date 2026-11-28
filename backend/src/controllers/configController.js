import {
  rechargePackages,
  callPricing,
  getSplitConfig,
  calculatePaymentNetBreakdown,
  calculateNetAmountSplit,
  round2,
} from "../config/pricing.js";
import {
  getPayoutMinAmount,
  getPayoutDailyAutoLimit,
} from "../config/cashfreePayout.js";

const PACK_DISPLAY_META = {
  1: {
    iconType: "single",
    audioTime: "3 Minutes",
    audioTimeShort: "3 min",
    videoTime: "1 min 40 sec",
    videoTimeShort: "1m 40s",
  },
  2: {
    iconType: "stack",
    audioTime: "6.5 Minutes",
    audioTimeShort: "6.5 min",
    videoTime: "3.5 Minutes",
    videoTimeShort: "3.5 min",
  },
  3: {
    iconType: "bag",
    badge: "12m Audio • 6.5m Video",
    audioTime: "12 Minutes",
    audioTimeShort: "12 min",
    videoTime: "6.5 Minutes",
    videoTimeShort: "6.5 min",
  },
  4: {
    iconType: "chest",
    audioTime: "25 Minutes",
    audioTimeShort: "25 min",
    videoTime: "14 Minutes",
    videoTimeShort: "14 min",
  },
  5: {
    iconType: "vault",
    audioTime: "66 Minutes (1 hr 6 min)",
    audioTimeShort: "66 min",
    videoTime: "37 Minutes",
    videoTimeShort: "37 min",
  },
  6: {
    iconType: "crown",
    audioTime: "144 Minutes (2 hr 24 min)",
    audioTimeShort: "144 min",
    videoTime: "80 Minutes (1 hr 20 min)",
    videoTimeShort: "80 min",
  },
  7: {
    iconType: "diamond",
    audioTime: "320 Minutes (5 hr 20 min)",
    audioTimeShort: "320 min",
    videoTime: "177 Minutes (~3 Hours)",
    videoTimeShort: "177 min",
  },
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

  const coinPackages = rechargePackages.map((pkg) => {
    const meta = PACK_DISPLAY_META[pkg.id] || {};
    return {
      id: pkg.id,
      coins: pkg.coins,
      price: pkg.priceINR,
      priceINR: pkg.priceINR,
      label: pkg.label,
      highlight: Boolean(pkg.highlight),
      iconType: meta.iconType || "single",
      ...(meta.badge ? { badge: meta.badge } : {}),
      audioMinutes: pkg.audioMinutes,
      videoMinutes: pkg.videoMinutes,
      audioTime: meta.audioTime || `${pkg.audioMinutes} Minutes`,
      audioTimeShort: meta.audioTimeShort || `${pkg.audioMinutes} min`,
      videoTime: meta.videoTime || `${pkg.videoMinutes} Minutes`,
      videoTimeShort: meta.videoTimeShort || `${pkg.videoMinutes} min`,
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
      beneficiary: `👩‍💼 Host Share (${splitConfig.hostPercent}% of Net Settlement)`,
      audioAmount: formatRupeeValue(audioRefSplit.hostEarningsRupees),
      videoAmount: formatRupeeValue(videoRefSplit.hostEarningsRupees),
    },
    {
      beneficiary: `👑 Admin Commission (${splitConfig.adminPercent}% of Net Settlement)`,
      audioAmount: formatRupeeValue(audioRefSplit.adminCommissionRupees),
      videoAmount: formatRupeeValue(videoRefSplit.adminCommissionRupees),
    },
    {
      beneficiary: `🎁 Scratch Card Rewards Fund (${splitConfig.rewardsPercent}% of Net)`,
      audioAmount: formatRupeeValue(audioRefSplit.rewardsRupees),
      videoAmount: formatRupeeValue(videoRefSplit.rewardsRupees),
    },
    {
      beneficiary: `💳 Cashfree PG Reserve (~${splitConfig.cashfreeFeePercent}% Gross)`,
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
    coinPackages,
    callTimingTable,
    hourlyRevenueSplitTable,
    callPricing,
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

/**
 * Lightweight in-memory runtime cache for dynamic Admin-managed PlatformConfig overrides.
 * Kept dependency-free so pricing.js, cashfreePayout.js, and configController.js can read
 * live settings synchronously with zero circular imports or per-request DB latency.
 */

const state = {
  loaded: false,
  audioCoinsPerMinute: null,
  videoCoinsPerMinute: null,
  mobileOnlyMode: null,
  screenProtectionEnabled: null,
  payoutMinEnabled: null,
  payoutMinAmount: null,
  dailyAutoLimitINR: null,
  coinPackages: null,
  updatedAt: null,
  updatedBy: null,
};

const listeners = new Set();

export function getRuntimePlatformConfig() {
  return {
    loaded: state.loaded,
    audioCoinsPerMinute: state.audioCoinsPerMinute,
    videoCoinsPerMinute: state.videoCoinsPerMinute,
    mobileOnlyMode: state.mobileOnlyMode,
    screenProtectionEnabled: state.screenProtectionEnabled,
    payoutMinEnabled: state.payoutMinEnabled,
    payoutMinAmount: state.payoutMinAmount,
    dailyAutoLimitINR: state.dailyAutoLimitINR,
    coinPackages: Array.isArray(state.coinPackages)
      ? state.coinPackages.map((p) => ({ ...p }))
      : null,
    updatedAt: state.updatedAt,
    updatedBy: state.updatedBy,
  };
}

export function setRuntimePlatformConfig(doc = null) {
  if (!doc || typeof doc !== "object") {
    state.loaded = true;
    state.audioCoinsPerMinute = null;
    state.videoCoinsPerMinute = null;
    state.mobileOnlyMode = null;
    state.screenProtectionEnabled = null;
    state.payoutMinEnabled = null;
    state.payoutMinAmount = null;
    state.dailyAutoLimitINR = null;
    state.coinPackages = null;
    state.updatedAt = null;
    state.updatedBy = null;
  } else {
    state.loaded = true;
    state.audioCoinsPerMinute =
      Number.isFinite(Number(doc.audioCoinsPerMinute)) && Number(doc.audioCoinsPerMinute) >= 1
        ? Math.floor(Number(doc.audioCoinsPerMinute))
        : null;
    state.videoCoinsPerMinute =
      Number.isFinite(Number(doc.videoCoinsPerMinute)) && Number(doc.videoCoinsPerMinute) >= 1
        ? Math.floor(Number(doc.videoCoinsPerMinute))
        : null;
    state.mobileOnlyMode =
      typeof doc.mobileOnlyMode === "boolean" ? doc.mobileOnlyMode : null;
    state.screenProtectionEnabled =
      typeof doc.screenProtectionEnabled === "boolean"
        ? doc.screenProtectionEnabled
        : null;
    state.payoutMinEnabled =
      typeof doc.payoutMinEnabled === "boolean"
        ? doc.payoutMinEnabled
        : null;
    state.payoutMinAmount =
      doc.payoutMinAmount !== null &&
      doc.payoutMinAmount !== undefined &&
      Number.isFinite(Number(doc.payoutMinAmount)) &&
      Number(doc.payoutMinAmount) >= 1
        ? Math.floor(Number(doc.payoutMinAmount))
        : null;
    state.dailyAutoLimitINR =
      doc.dailyAutoLimitINR !== null &&
      doc.dailyAutoLimitINR !== undefined &&
      doc.dailyAutoLimitINR !== "" &&
      Number.isFinite(Number(doc.dailyAutoLimitINR)) &&
      Number(doc.dailyAutoLimitINR) >= 0
        ? Number(Number(doc.dailyAutoLimitINR).toFixed(2))
        : null;
    state.coinPackages =
      Array.isArray(doc.coinPackages) && doc.coinPackages.length > 0
        ? doc.coinPackages.map((pkg, idx) => ({
            id: Number(pkg.id) || idx + 1,
            priceINR: Math.max(1, Math.round(Number(pkg.priceINR) || 0)),
            coins: Math.max(1, Math.round(Number(pkg.coins) || 0)),
            label: String(pkg.label || `Pack ${idx + 1}`).trim().slice(0, 32),
            highlight: Boolean(pkg.highlight),
          }))
        : null;
    state.updatedAt = doc.updatedAt || null;
    state.updatedBy = doc.updatedBy || null;
  }

  for (const listener of listeners) {
    try {
      listener(getRuntimePlatformConfig());
    } catch {
      // Ignore listener failure
    }
  }
}

export function subscribeRuntimePlatformConfig(listener) {
  if (typeof listener !== "function") return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export default {
  getRuntimePlatformConfig,
  setRuntimePlatformConfig,
  subscribeRuntimePlatformConfig,
};

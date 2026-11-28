import { resolveAvatarSrc } from "../../utils/imageUpload";

// Legacy Storage Key cleared on mount so stale client caches are never trusted as state
export const STORAGE_KEY = "rosesparke_central_store_v1";

export const buildInitialHosts = () => [];

export const defaultPendingHosts = [];

export const defaultReportedUsers = [];

export const defaultCallTransactions = [];

export const defaultClients = [];

export const defaultHostInvites = [];

/**
 * Normalizes service preference string into standard UI display label.
 */
export function normalizeServicePreference(rawPref) {
  if (!rawPref) return "Both";
  const str = String(rawPref).toLowerCase();
  if (str.includes("both") || (str.includes("audio") && str.includes("video"))) {
    return "Both";
  }
  if (str.includes("audio")) return "Audio Call";
  if (str.includes("video")) return "Video Call";
  return "Both";
}

/**
 * Maps normalized service preference to technical serviceType ('audio' | 'video' | 'both').
 */
export function servicePreferenceToType(servicePreference) {
  if (servicePreference === "Audio Call") return "audio";
  if (servicePreference === "Video Call") return "video";
  return "both";
}

/**
 * Reusable host data normalizer for hosts array and currentHost state.
 */
export function normalizeHostData(h) {
  if (!h || typeof h !== "object") return null;
  const isOnline =
    h.isOnline !== undefined
      ? Boolean(h.isOnline)
      : h.online !== undefined
      ? Boolean(h.online)
      : false;
  const rawPref = h.servicePreference || h.serviceType || "Both";
  const normPref = normalizeServicePreference(rawPref);
  const resolvedImg = resolveAvatarSrc(h.image || h.avatar);

  return {
    ...h,
    image: resolvedImg,
    avatar: resolvedImg,
    online: isOnline,
    isOnline: isOnline,
    isBusy: h.isBusy !== undefined ? Boolean(h.isBusy) : false,
    servicePreference: normPref,
    serviceType: servicePreferenceToType(normPref),
    shifts: Array.isArray(h.shifts) ? h.shifts : [],
  };
}

const createDefaultStoreState = () => ({
  hosts: buildInitialHosts(),
  pendingHosts: defaultPendingHosts,
  currentHost: null,
  adminSession: { isAuthenticated: false, adminId: null },
  adminEarnings: 0,
  rewardFund: 0,
  cashfreeFees: 0,
  userBalance: 0,
  reportedUsers: defaultReportedUsers,
  activeCallEvent: null,
  payoutLogs: [],
  bannedUsers: [],
  callTransactions: defaultCallTransactions,
  clients: [],
  hostInvites: defaultHostInvites,
});

/**
 * Returns a clean in-memory initial store state; authoritative entities are hydrated from backend APIs.
 */
export const loadInitialStoreState = () => {
  if (typeof window !== "undefined") {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }
  return createDefaultStoreState();
};

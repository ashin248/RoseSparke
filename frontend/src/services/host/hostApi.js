/**
 * RoseSparke Host API Service
 * Strictly isolated to Host credentials (never falls back to Admin or Caller tokens).
 */

import { extractRetryAfterSeconds } from "../../utils/rateLimitHelper";
import { fetchApi } from "../../utils/apiClient";

const API_BASE = "/hosts";
const HOST_TOKEN_KEY = "rosesparke_host_token";

export const hostTokenStorage = {
  get: () => {
    try {
      return localStorage.getItem(HOST_TOKEN_KEY) || null;
    } catch {
      return null;
    }
  },
  set: (token) => {
    try {
      if (token) {
        localStorage.setItem(HOST_TOKEN_KEY, token);
      } else {
        localStorage.removeItem(HOST_TOKEN_KEY);
      }
    } catch {}
  },
  clear: () => {
    try {
      localStorage.removeItem(HOST_TOKEN_KEY);
    } catch {}
  },
};

async function apiFetch(endpoint = "", options = {}, base = API_BASE) {
  const explicitToken = options.authToken;
  const token = explicitToken !== undefined ? explicitToken : hostTokenStorage.get();

  const headers = {
    ...options.headers,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const fetchOpts = { ...options };
  delete fetchOpts.authToken;

  return fetchApi(`${base}${endpoint}`, {
    ...fetchOpts,
    headers,
    credentials: "include",
  });
}

async function parseHostResponse(res, { clearOn401 = true } = {}) {
  if (res.status === 401 && clearOn401) {
    hostTokenStorage.clear();
  }

  let data;
  try {
    const parsed = await res.json();
    data = parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    data = null;
  }

  const retryAfterSeconds = extractRetryAfterSeconds(res, data);
  const errorMeta = !res.ok
    ? {
        status: res.status,
        ...(retryAfterSeconds !== null ? { retryAfterSeconds } : {}),
        ...(res.status === 429 && !data?.code ? { code: "RATE_LIMITED" } : {}),
      }
    : {};

  if (!data) {
    return {
      success: false,
      ...errorMeta,
      message: !res.ok
        ? `Request failed with status ${res.status}`
        : "Invalid server response format",
    };
  }

  if (!res.ok) {
    return {
      ...data,
      success: false,
      ...errorMeta,
      message: data.message || `Request failed with status ${res.status}`,
    };
  }

  return data;
}

export const hostApi = {
  async getHosts(params = {}) {
    const query = new URLSearchParams(params).toString();
    const endpoint = query ? `?${query}` : "";
    const res = await fetchApi(`${API_BASE}${endpoint}`, {
      credentials: "include",
    });
    return parseHostResponse(res, { clearOn401: false });
  },

  async getHostDashboard(hostId = "", options = {}) {
    const base = hostId ? `/${encodeURIComponent(hostId)}/dashboard` : "/dashboard";
    const query = options?.resetPresence ? "?resetPresence=1" : "";
    const res = await apiFetch(`${base}${query}`);
    return parseHostResponse(res);
  },

  async login(identifier, password) {
    const res = await apiFetch("/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, password }),
      authToken: null,
    });
    const data = await parseHostResponse(res, { clearOn401: false });
    if (res.ok && data.token) {
      hostTokenStorage.set(data.token);
    }
    return data;
  },

  async logout() {
    const token = hostTokenStorage.get();
    hostTokenStorage.clear();
    try {
      await apiFetch("/logout", { method: "POST", authToken: token }).catch(() => {});
    } catch {
      // Token already cleared locally
    }
  },

  async forgotPin({ phone, mode = "auto", note = "" }) {
    const res = await apiFetch("/forgot-pin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, mode, note }),
      authToken: null,
    });
    return parseHostResponse(res, { clearOn401: false });
  },

  async resetPin({ phone, otp, newPin }) {
    const res = await apiFetch("/reset-pin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, otp, newPin }),
      authToken: null,
    });
    return parseHostResponse(res, { clearOn401: false });
  },

  async verifyInvite(token) {
    const res = await apiFetch(`/join?invite=${encodeURIComponent(token)}`, {
      authToken: null,
    });
    return parseHostResponse(res, { clearOn401: false });
  },

  async joinWithInvite(hostData) {
    const res = await apiFetch("/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(hostData),
      authToken: null,
    });
    const data = await parseHostResponse(res, { clearOn401: false });
    if (res.ok && data.token) {
      hostTokenStorage.set(data.token);
    }
    return data;
  },

  async updateStatus(hostId, status) {
    const res = await apiFetch(`/${encodeURIComponent(hostId)}/status`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(typeof status === "object" ? status : { status }),
    });
    return parseHostResponse(res);
  },

  async updateProfile(hostId, profileData) {
    const res = await apiFetch(`/${encodeURIComponent(hostId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profileData),
    });
    const data = await parseHostResponse(res);
    if (res.ok && data?.token) {
      hostTokenStorage.set(data.token);
    }
    return data;
  },

  async createBankLinkIntent() {
    const res = await apiFetch(
      "/payout/link-intent",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      },
      "/host"
    );
    return parseHostResponse(res);
  },

  async getBankLinkStatus(refId, options = {}) {
    const query = options?.simulate
      ? `?simulate=${encodeURIComponent(options.simulate)}`
      : "";
    const res = await apiFetch(
      `/payout/link-status/${encodeURIComponent(refId)}${query}`,
      {},
      "/host"
    );
    return parseHostResponse(res);
  },

  async withdrawAllBalance() {
    const res = await apiFetch(
      "/payout/withdraw-all",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      },
      "/host"
    );
    return parseHostResponse(res);
  },

  async getPayouts(hostId = "", options = {}) {
    const base = hostId ? `/${encodeURIComponent(hostId)}/payouts` : "/payouts";
    const query = options?.sync ? "?sync=1" : "";
    const res = await apiFetch(`${base}${query}`);
    return parseHostResponse(res);
  },

  async getBlockedCallers(hostId = "") {
    const endpoint = hostId
      ? `/${encodeURIComponent(hostId)}/blocked-callers`
      : "/blocked-callers";
    const res = await apiFetch(endpoint);
    return parseHostResponse(res);
  },

  async unblockCaller(hostId = "", callerId = "") {
    const endpoint = hostId
      ? `/${encodeURIComponent(hostId)}/blocked-callers/${encodeURIComponent(callerId)}`
      : `/blocked-callers/${encodeURIComponent(callerId)}`;
    const res = await apiFetch(endpoint, { method: "DELETE" });
    return parseHostResponse(res);
  },

  async getWebRtcStatus() {
    const res = await apiFetch("/status", {}, "/webrtc");
    return parseHostResponse(res, { clearOn401: false });
  },

  async getCallHistory({
    page = 1,
    limit = 15,
    callType = "all",
    dateRange = "all",
    from = "",
    to = "",
    search = "",
  } = {}) {
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("limit", String(limit));
    if (callType && callType !== "all") params.set("callType", callType);
    if (dateRange && dateRange !== "all" && dateRange !== "custom") {
      params.set("dateRange", dateRange);
    }
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (search && search.trim()) params.set("search", search.trim());
    const res = await apiFetch(`/call-history?${params.toString()}`, {}, "/auth");
    return parseHostResponse(res);
  },

  /**
   * Host safety: Report an abusive caller authenticated strictly with the Host token.
   */
  async reportIncident({ reportedUserId, reason, callId = null, notes = "" }) {
    const res = await apiFetch(
      "/report",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportedUserId, reason, callId, notes }),
      },
      "/auth"
    );
    return parseHostResponse(res, { clearOn401: false });
  },

  /**
   * Host safety: Block a caller authenticated strictly with the Host token.
   */
  async blockUser({ userId, hostId, reason, ip = "", session = "" }) {
    const res = await apiFetch(
      "/block-user",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, hostId, reason, ip, session }),
      },
      "/auth"
    );
    return parseHostResponse(res, { clearOn401: false });
  },
};

export default hostApi;

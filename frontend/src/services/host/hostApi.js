/**
 * RoseSparke Host API Service
 * Handles host directory, authentication, status, profile updates, withdrawals, and dashboard stats
 */

import { extractRetryAfterSeconds } from "../../utils/rateLimitHelper";
import { fetchApi } from "../../utils/apiClient";

const API_BASE = "/hosts";
const HOST_TOKEN_KEY = "rosesparke_host_token";
const ADMIN_TOKEN_KEY = "rosesparke_admin_token";

export const hostTokenStorage = {
  get: () => {
    try {
      return (
        localStorage.getItem(HOST_TOKEN_KEY) ||
        sessionStorage.getItem(ADMIN_TOKEN_KEY)
      );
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

async function apiFetch(endpoint = "", options = {}) {
  const token = hostTokenStorage.get();

  const headers = {
    ...options.headers,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  return fetchApi(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
    credentials: "include",
  });
}

async function parseHostResponse(res) {
  if (res.status === 401) {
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
    const res = await apiFetch(endpoint);
    return parseHostResponse(res);
  },

  async getHost(hostId) {
    const res = await apiFetch(`/${encodeURIComponent(hostId)}`);
    return parseHostResponse(res);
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
    });
    const data = await parseHostResponse(res);
    if (res.ok && data.token) {
      hostTokenStorage.set(data.token);
    }
    return data;
  },

  async logout() {
    try {
      await apiFetch("/logout", { method: "POST" }).catch(() => {});
    } finally {
      hostTokenStorage.clear();
    }
  },

  async verifyInvite(token) {
    const res = await apiFetch(`/join?invite=${encodeURIComponent(token)}`);
    return parseHostResponse(res);
  },

  async joinWithInvite(hostData) {
    const res = await apiFetch("/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(hostData),
    });
    const data = await parseHostResponse(res);
    if (res.ok && data.token) {
      hostTokenStorage.set(data.token);
    }
    return data;
  },

  async registerHost(hostData) {
    const res = await apiFetch("", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(hostData),
    });
    return parseHostResponse(res);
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

  async recordCallEnd(hostId, callData) {
    const res = await apiFetch(`/${encodeURIComponent(hostId)}/call-end`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(callData),
    });
    return parseHostResponse(res);
  },

  async requestWithdrawal(hostId, payloadOrAmount, paymentMethod = "UPI", accountDetails = {}) {
    let payload = {};
    if (typeof payloadOrAmount === "object" && payloadOrAmount !== null) {
      payload = payloadOrAmount;
    } else {
      payload = {
        amount: payloadOrAmount,
        paymentMethod,
        accountDetails,
      };
    }
    const endpoint = hostId ? `/${encodeURIComponent(hostId)}/withdraw` : "/withdraw";
    const res = await apiFetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return parseHostResponse(res);
  },

  async getPayouts(hostId = "") {
    const endpoint = hostId ? `/${encodeURIComponent(hostId)}/payouts` : "/payouts";
    const res = await apiFetch(endpoint);
    return parseHostResponse(res);
  },
};

export default hostApi;

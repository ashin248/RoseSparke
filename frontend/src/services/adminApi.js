/**
 * RoseSparke Admin API Service
 * Handles administrative operations: metrics, real-time income, host onboarding, moderation, and payouts
 */

import { extractRetryAfterSeconds } from "../utils/rateLimitHelper";
import { fetchApi } from "../utils/apiClient";

const API_BASE = "/admin";
const ADMIN_TOKEN_KEY = "rosesparke_admin_token";

export const adminTokenStorage = {
  get: () => {
    try {
      return sessionStorage.getItem(ADMIN_TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (token) => {
    try {
      localStorage.removeItem(ADMIN_TOKEN_KEY);
    } catch {}
    try {
      if (token) {
        sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
      } else {
        sessionStorage.removeItem(ADMIN_TOKEN_KEY);
      }
    } catch {}
  },
  clear: () => {
    try {
      sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    } catch {}
    try {
      localStorage.removeItem(ADMIN_TOKEN_KEY);
    } catch {}
  },
};

async function apiFetch(endpoint, options = {}, base = API_BASE) {
  const explicitToken = options.authToken;
  const token = explicitToken !== undefined ? explicitToken : adminTokenStorage.get();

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

async function parseAdminResponse(res, { clearOn401 = true } = {}) {
  if (res.status === 401 && clearOn401) {
    adminTokenStorage.clear();
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("rosesparke:admin-unauthorized"));
    }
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

export const adminApi = {
  async login(username, password) {
    const res = await apiFetch("/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
      authToken: null,
    });
    const data = await parseAdminResponse(res, { clearOn401: false });
    if (res.ok && data.token) {
      adminTokenStorage.set(data.token);
    }
    return data;
  },

  async logout() {
    const token = adminTokenStorage.get();
    adminTokenStorage.clear();
    try {
      await apiFetch("/logout", { method: "POST", authToken: token }).catch(() => {});
    } catch {
      // Token already cleared locally
    }
  },

  async changePassword(currentPassword, newPassword, username = "") {
    const res = await apiFetch("/change-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword, newPassword, username }),
    });
    const data = await parseAdminResponse(res);
    if (res.ok && data?.token) {
      adminTokenStorage.set(data.token);
    }
    return data;
  },

  async getMetrics() {
    const res = await apiFetch("/metrics");
    return parseAdminResponse(res);
  },

  async getIncome(filter = "today", date = null) {
    let url = `/income?filter=${encodeURIComponent(filter)}`;
    if (date) url += `&date=${encodeURIComponent(date)}`;
    const res = await apiFetch(url);
    return parseAdminResponse(res);
  },

  async registerLady(ladyData) {
    const res = await apiFetch("/register-lady", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(ladyData),
    });
    return parseAdminResponse(res);
  },

  async createHost(hostData) {
    const res = await apiFetch(
      "",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(hostData),
      },
      "/hosts"
    );
    return parseAdminResponse(res);
  },

  async getHostInvites() {
    const res = await apiFetch("/invites");
    return parseAdminResponse(res);
  },

  async revokeHostInvite(inviteId) {
    const res = await apiFetch(`/invites/${encodeURIComponent(inviteId)}/revoke`, {
      method: "PUT",
    });
    return parseAdminResponse(res);
  },

  async deleteHostInvite(inviteId) {
    const res = await apiFetch(`/invites/${encodeURIComponent(inviteId)}`, {
      method: "DELETE",
    });
    return parseAdminResponse(res);
  },

  async getLadies() {
    const res = await apiFetch("/ladies");
    return parseAdminResponse(res);
  },

  async updateLady(hostId, updateData) {
    const res = await apiFetch(`/ladies/${encodeURIComponent(hostId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updateData),
    });
    return parseAdminResponse(res);
  },

  async updateHostStatus(hostId, statusPayload) {
    const res = await apiFetch(
      `/${encodeURIComponent(hostId)}/status`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          typeof statusPayload === "object" ? statusPayload : { status: statusPayload }
        ),
      },
      "/hosts"
    );
    return parseAdminResponse(res);
  },

  async deleteLady(hostId) {
    const res = await apiFetch(`/ladies/${encodeURIComponent(hostId)}`, {
      method: "DELETE",
    });
    return parseAdminResponse(res);
  },

  async getClients(params = {}) {
    const query = new URLSearchParams(
      Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== "")
    ).toString();
    const res = await apiFetch(query ? `/clients?${query}` : "/clients");
    return parseAdminResponse(res);
  },

  async deleteClient(userId) {
    const res = await apiFetch(`/clients/${encodeURIComponent(userId)}`, {
      method: "DELETE",
    });
    return parseAdminResponse(res);
  },

  async getClientIdentity(userId) {
    const res = await apiFetch(`/clients/${encodeURIComponent(userId)}/identity`);
    return parseAdminResponse(res);
  },

  async updateClientCoins(userId, coinBalance, adjustment, options = {}) {
    const body = { coinBalance, adjustment };
    if (options?.fundingSource) body.fundingSource = options.fundingSource;
    if (
      options?.netAmountINR !== undefined &&
      options?.netAmountINR !== null &&
      String(options.netAmountINR).trim() !== ""
    ) {
      body.netAmountINR = Number(options.netAmountINR);
    }
    const res = await apiFetch(`/clients/${encodeURIComponent(userId)}/coins`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return parseAdminResponse(res);
  },

  async banClient(userId, isBanned, reason) {
    const res = await apiFetch(`/clients/${encodeURIComponent(userId)}/ban`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isBanned, reason }),
    });
    return parseAdminResponse(res);
  },

  async freezeClient(userId, reason = "Wallet frozen by Administrator") {
    const res = await apiFetch(`/clients/${encodeURIComponent(userId)}/freeze`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    return parseAdminResponse(res);
  },

  async unfreezeClient(userId) {
    const res = await apiFetch(`/clients/${encodeURIComponent(userId)}/unfreeze`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    return parseAdminResponse(res);
  },

  async getReports(params = {}) {
    const query = new URLSearchParams(
      Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== "")
    ).toString();
    const res = await apiFetch(query ? `/reports?${query}` : "/reports");
    return parseAdminResponse(res);
  },

  async resolveReport(reportId, actionTaken, status = "resolved") {
    const res = await apiFetch(`/reports/${encodeURIComponent(reportId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, actionTaken }),
    });
    return parseAdminResponse(res);
  },

  async warnReport(reportId, actionTaken = "Official Warning Issued by Moderator") {
    const res = await apiFetch(`/reports/${encodeURIComponent(reportId)}/warn`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actionTaken }),
    });
    return parseAdminResponse(res);
  },

  async dismissReport(
    reportId,
    actionTaken = "Dismissed as false/unsubstantiated report by Administrator"
  ) {
    return this.resolveReport(reportId, actionTaken, "dismissed");
  },

  async replyToGrievance(reportId, { message, markResolved = false } = {}) {
    const res = await apiFetch(`/grievances/${encodeURIComponent(reportId)}/reply`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, markResolved }),
    });
    return parseAdminResponse(res);
  },

  async getUserAuditTrail(userId) {
    const res = await apiFetch(`/clients/${encodeURIComponent(userId)}/audit-trail`);
    return parseAdminResponse(res);
  },

  async getPayouts(params = {}) {
    const query = new URLSearchParams(
      Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== "")
    ).toString();
    const res = await apiFetch(query ? `/payouts?${query}` : "/payouts");
    return parseAdminResponse(res);
  },

  async updatePayoutStatus(payoutId, status, adminNotes = "", utr = undefined) {
    const res = await apiFetch(`/payouts/${encodeURIComponent(payoutId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status,
        adminNotes,
        ...(utr !== undefined && utr !== null ? { utr } : {}),
      }),
    });
    return parseAdminResponse(res);
  },

  async syncPayoutStatus(payoutId) {
    const res = await apiFetch(`/payouts/${encodeURIComponent(payoutId)}/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    return parseAdminResponse(res);
  },

  async syncProcessingPayouts(minAgeMs = 0, limit = 30) {
    const res = await apiFetch("/payouts/sync-processing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ minAgeMs, limit }),
    });
    return parseAdminResponse(res);
  },

  async triggerPayout(payoutId, adminNotes = "") {
    const res = await apiFetch(`/payouts/${encodeURIComponent(payoutId)}/trigger`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adminNotes }),
    });
    return parseAdminResponse(res);
  },

  async retryPayout(payoutId, adminNotes = "") {
    const res = await apiFetch(`/payouts/${encodeURIComponent(payoutId)}/retry`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adminNotes }),
    });
    return parseAdminResponse(res);
  },

  async getPayoutSettings() {
    const res = await apiFetch("/payout-settings");
    return parseAdminResponse(res);
  },

  async updatePayoutSettings(settings) {
    const res = await apiFetch("/payout-settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    return parseAdminResponse(res);
  },

  async withdraw(amount) {
    const res = await apiFetch("/withdraw", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount }),
    });
    return parseAdminResponse(res);
  },

  async reconcileSettlements(limit = 50) {
    const token = adminTokenStorage.get();
    const res = await fetchApi("/payments/reconcile-settlements", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      credentials: "include",
      body: JSON.stringify({ limit }),
    });
    return parseAdminResponse(res);
  },

  async getOrders(params = {}) {
    const query = new URLSearchParams(
      Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== "")
    ).toString();
    const res = await apiFetch(query ? `/orders?${query}` : "/orders");
    return parseAdminResponse(res);
  },

  async refundOrder(orderId, { amount, reason = "Admin initiated refund" } = {}) {
    const payload = { reason };
    if (amount !== undefined && amount !== null && String(amount).trim() !== "") {
      payload.amount = Number(amount);
    }
    const res = await apiFetch(`/orders/${encodeURIComponent(orderId)}/refund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return parseAdminResponse(res);
  },

  async getPlatformSettings() {
    const res = await apiFetch("/settings");
    return parseAdminResponse(res);
  },

  async updatePlatformSettings(settingsPayload) {
    const res = await apiFetch("/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settingsPayload),
    });
    return parseAdminResponse(res);
  },

  async getAuditLogs(params = {}) {
    const query = new URLSearchParams(
      Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== "")
    ).toString();
    const res = await apiFetch(query ? `/audit-logs?${query}` : "/audit-logs");
    return parseAdminResponse(res);
  },

  async getLiveCalls() {
    const res = await apiFetch("/live-calls");
    return parseAdminResponse(res);
  },

  async disconnectLiveCall(callId, reason = "Emergency disconnect by Administrator") {
    const res = await apiFetch(`/live-calls/${encodeURIComponent(callId)}/disconnect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    return parseAdminResponse(res);
  },

  async getRewards(params = {}) {
    const query = new URLSearchParams(
      Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== "")
    ).toString();
    const res = await apiFetch(query ? `/rewards?${query}` : "/rewards");
    return parseAdminResponse(res);
  },

  async downloadCsvExport(exportSlug, params = {}, defaultFilename = "export.csv") {
    const query = new URLSearchParams(
      Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== "")
    ).toString();
    const res = await apiFetch(`/exports/${exportSlug}.csv${query ? `?${query}` : ""}`);
    if (res.status === 401) {
      adminTokenStorage.clear();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("rosesparke:admin-unauthorized"));
      }
      return { success: false, message: "Admin session expired. Please sign in again." };
    }
    if (!res.ok) {
      let errMsg = `Export failed (${res.status})`;
      try {
        const parsed = await res.json();
        if (parsed?.message) errMsg = parsed.message;
      } catch {
        // Ignore JSON parse errors on error text
      }
      return { success: false, message: errMsg };
    }

    const blob = await res.blob();
    const disposition = res.headers.get("content-disposition") || "";
    const match = /filename="?([^";]+)"?/i.exec(disposition);
    const filename = match?.[1] || defaultFilename;

    if (typeof window !== "undefined" && typeof document !== "undefined") {
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    return { success: true, filename };
  },
};

export default adminApi;

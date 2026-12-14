/**
 * RoseSparke Frontend Authentication API Client
 * Supports dual-session: HTTP-only cookies and Authorization Bearer token header
 */

import { buildApiError } from "../utils/rateLimitHelper";
import { fetchApi } from "../utils/apiClient";

const API_BASE = "/auth";
const TOKEN_KEY = "rosesparke_auth_token";

// Local storage helper for caller token
export const tokenStorage = {
  isAvailable: () => {
    try {
      if (typeof localStorage === "undefined") return false;
      const probeKey = "__rosesparke_storage_probe__";
      localStorage.setItem(probeKey, "1");
      localStorage.removeItem(probeKey);
      return true;
    } catch {
      return false;
    }
  },
  get: () => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (token) => {
    try {
      if (token) {
        localStorage.setItem(TOKEN_KEY, token);
      } else {
        localStorage.removeItem(TOKEN_KEY);
      }
    } catch {
      // ignore
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      // ignore
    }
  },
};

/**
 * Core Request wrapper
 */
async function request(endpoint, options = {}) {
  const explicitToken = options.authToken;
  const token = explicitToken !== undefined ? explicitToken : tokenStorage.get();

  const headers = {
    ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
    ...options.headers,
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const fetchOpts = { ...options };
  delete fetchOpts.authToken;
  delete fetchOpts.persistToken;

  const response = await fetchApi(`${API_BASE}${endpoint}`, {
    ...fetchOpts,
    headers,
    credentials: "include",
  });

  let data;
  try {
    data = await response.json();
  } catch {
    data = { success: false, message: "Invalid server response format" };
  }

  if (!response.ok) {
    if (response.status === 401 && token && explicitToken === undefined) {
      tokenStorage.clear();
    }
    throw buildApiError(
      response,
      data,
      `Request failed with status ${response.status}`
    );
  }

  if (options.persistToken && data.token) {
    tokenStorage.set(data.token);
  }

  return data;
}

export const authApi = {
  /**
   * Send 6-Digit OTP for Login or Registration
   */
  async sendOtp({ email, purpose = "verification", mode }) {
    return request("/send-otp", {
      method: "POST",
      body: JSON.stringify({ email, purpose, mode }),
    });
  },

  /**
   * Verify Email OTP (+ explicit 18+ terms acceptance & mandatory nickname on registration)
   */
  async verifyOtp({ email, otp, nickname, is18PlusVerified = false, termsAccepted = false, mode }) {
    return request("/verify-otp", {
      method: "POST",
      persistToken: true,
      body: JSON.stringify({ email, otp, nickname, is18PlusVerified, termsAccepted, mode }),
    });
  },

  /**
   * Real Google OAuth Sign-In (verifies Google ID Token or 15-min pendingToken on backend)
   */
  async googleLogin({
    credential,
    pendingToken,
    nickname,
    is18PlusVerified = false,
    termsAccepted = false,
    mode = "register",
  }) {
    return request("/google", {
      method: "POST",
      persistToken: true,
      body: JSON.stringify({
        credential,
        pendingToken,
        nickname,
        is18PlusVerified,
        termsAccepted,
        mode,
      }),
    });
  },

  /**
   * Logout user and clear tokens immediately to prevent reload resurrection
   */
  async logout() {
    const token = tokenStorage.get();
    tokenStorage.clear();
    try {
      await request("/logout", { method: "POST", authToken: token });
    } catch {
      // Token is already cleared locally
    }
  },

  /**
   * Get Current Authenticated User Session
   */
  async getMe() {
    return request("/me", { method: "GET" });
  },

  /**
   * Update User Profile (Nickname, Avatar, or Billing Mobile Number)
   */
  async updateProfile({ nickname, avatar, phone }) {
    const payload = {};
    if (nickname !== undefined) payload.nickname = nickname;
    if (avatar !== undefined) payload.avatar = avatar;
    if (phone !== undefined) payload.phone = phone;
    return request("/profile", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  /**
   * Real-time nickname availability check
   */
  async checkNickname(nickname) {
    return request("/check-nickname", {
      method: "POST",
      body: JSON.stringify({ nickname }),
    });
  },

  /**
   * Fetch authenticated caller's call history from backend database
   */
  async getCallHistory() {
    return request("/call-history", { method: "GET" });
  },

  /**
   * Submit safety incident report to backend moderation pipeline (Caller)
   */
  async reportIncident({ reportedUserId, reason, callId = null, notes = "" }) {
    return request("/report", {
      method: "POST",
      body: JSON.stringify({ reportedUserId, reason, callId, notes }),
    });
  },

  /**
   * Block a host from appearing in the caller's Discover feed
   */
  async blockHost(hostId) {
    return request("/block-host", {
      method: "POST",
      body: JSON.stringify({ hostId }),
    });
  },

  /**
   * Unblock a previously blocked host
   */
  async unblockHost(hostId) {
    return request(`/block-host/${encodeURIComponent(hostId)}`, {
      method: "DELETE",
    });
  },

  /**
   * Rate a host after a completed call (1-5 stars)
   */
  async rateHost({ hostId, callId = null, rating, feedback = "" }) {
    return request("/rate-host", {
      method: "POST",
      body: JSON.stringify({ hostId, callId, rating, feedback }),
    });
  },

  /**
   * Permanently delete the signed-in client account (DPDPA 2023)
   */
  async deleteAccount({ confirmText = "DELETE" } = {}) {
    const res = await request("/account", {
      method: "DELETE",
      body: JSON.stringify({ confirm: true, confirmText }),
    });
    tokenStorage.clear();
    return res;
  },
};

export default authApi;

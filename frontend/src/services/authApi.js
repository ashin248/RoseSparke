/**
 * RoseSparke Frontend Authentication API Client
 * Supports dual-session: HTTP-only cookies and Authorization Bearer token header
 */

import { buildApiError } from "../utils/rateLimitHelper";
import { fetchApi } from "../utils/apiClient";

const API_BASE = "/auth";
const TOKEN_KEY = "rosesparke_auth_token";

// Local storage helper for token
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
  const token = tokenStorage.get();

  const headers = {
    "Content-Type": "application/json",
    ...options.headers,
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const response = await fetchApi(`${API_BASE}${endpoint}`, {
    ...options,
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
    if (response.status === 401 && token) {
      tokenStorage.clear();
    }
    throw buildApiError(
      response,
      data,
      `Request failed with status ${response.status}`
    );
  }

  // If a new token is returned, update storage
  if (data.token) {
    tokenStorage.set(data.token);
  }

  return data;
}

export const authApi = {
  /**
   * Register with Email & Password (+ mandatory Nickname & explicit 18+ terms acceptance)
   */
  async register({ email, password, nickname, otp, is18PlusVerified = false, termsAccepted = false }) {
    return request("/register", {
      method: "POST",
      body: JSON.stringify({ email, password, nickname, otp, is18PlusVerified, termsAccepted }),
    });
  },

  /**
   * 1-Click Connect with Detected Browser / Google Account
   */
  async browserQuickConnect({ email, nickname, is18PlusVerified = false, termsAccepted = false }) {
    const res = await request("/browser-quick-connect", {
      method: "POST",
      body: JSON.stringify({ email, nickname, is18PlusVerified, termsAccepted }),
    });
    if (res.token) {
      tokenStorage.set(res.token);
    }
    return res;
  },

  /**
   * Real-time verification if an email domain exists and has active MX mail servers
   */
  async validateEmail(email) {
    return request("/validate-email", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  },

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
    const res = await request("/verify-otp", {
      method: "POST",
      body: JSON.stringify({ email, otp, nickname, is18PlusVerified, termsAccepted, mode }),
    });
    if (res.token) {
      tokenStorage.set(res.token);
    }
    return res;
  },

  /**
   * Resend Verification or Password Reset OTP
   */
  async resendOtp({ email, purpose = "verification", mode }) {
    return request("/resend-otp", {
      method: "POST",
      body: JSON.stringify({ email, purpose, mode }),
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
    const res = await request("/google", {
      method: "POST",
      body: JSON.stringify({
        credential,
        pendingToken,
        nickname,
        is18PlusVerified,
        termsAccepted,
        mode,
      }),
    });
    if (res.token) {
      tokenStorage.set(res.token);
    }
    return res;
  },

  /**
   * Login with Email & Password
   */
  async login({ email, password }) {
    const res = await request("/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    if (res.token) {
      tokenStorage.set(res.token);
    }
    return res;
  },

  /**
   * Logout user and clear tokens
   */
  async logout() {
    try {
      await request("/logout", { method: "POST" });
    } finally {
      tokenStorage.clear();
    }
  },

  /**
   * Get Current Authenticated User Session
   */
  async getMe() {
    return request("/me", { method: "GET" });
  },

  /**
   * Update User Profile (Nickname or Avatar)
   */
  async updateProfile({ nickname, avatar }) {
    return request("/profile", {
      method: "PUT",
      body: JSON.stringify({ nickname, avatar }),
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
   * Request password reset code
   */
  async forgotPassword(email) {
    return request("/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  },

  /**
   * Submit new password with OTP code
   */
  async resetPassword({ email, otp, newPassword }) {
    return request("/reset-password", {
      method: "POST",
      body: JSON.stringify({ email, otp, newPassword }),
    });
  },

  /**
   * Fetch authenticated caller's call history from backend database
   */
  async getCallHistory() {
    return request("/call-history", { method: "GET" });
  },

  /**
   * Submit safety incident report to backend moderation pipeline
   */
  async reportIncident({ reportedUserId, reason, callId = null, notes = "" }) {
    return request("/report", {
      method: "POST",
      body: JSON.stringify({ reportedUserId, reason, callId, notes }),
    });
  },

  /**
   * Caller moderation: Block user and sync ban record to backend
   */
  async blockUser({ userId, hostId, reason, ip, session }) {
    return request("/block-user", {
      method: "POST",
      body: JSON.stringify({ userId, hostId, reason, ip, session }),
    });
  },

  /**
   * Fetch authenticated user's server-backed scratch card rewards
   */
  async getRewards() {
    return request("/rewards", { method: "GET" });
  },

  /**
   * Claim a server-backed scratch card reward atomically
   */
  async claimReward(rewardId) {
    return request(`/rewards/${encodeURIComponent(rewardId)}/claim`, {
      method: "POST",
    });
  },
};

export async function reportAndBlockUser(payload) {
  try {
    return await authApi.blockUser(payload);
  } catch (err) {
    console.warn("[Auth API] reportAndBlockUser network fallback:", err);
    return {
      success: false,
      message: err?.message || "Failed to sync block with server.",
    };
  }
}

export default authApi;

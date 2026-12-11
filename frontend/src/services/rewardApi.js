/**
 * Reward API Service: Server-authoritative Scratch Card Rewards
 */

import { tokenStorage } from "./authApi";
import { buildApiError } from "../utils/rateLimitHelper";
import { fetchApi } from "../utils/apiClient";

const API_BASE = "/rewards";

async function apiFetch(endpoint, options = {}) {
  const token = tokenStorage.get();

  const headers = {
    ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
    ...options.headers,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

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

  if (response.status === 401 && token) {
    tokenStorage.clear();
  }

  if (!response.ok || data?.success === false) {
    throw buildApiError(
      response,
      data,
      `Request failed with status ${response.status}`
    );
  }

  return data;
}

export async function getRewards() {
  return apiFetch("", { method: "GET" });
}

export async function claimReward(rewardId) {
  const cleanId = String(rewardId || "").trim();
  if (!cleanId) {
    throw new Error("Invalid reward ID.");
  }
  return apiFetch(`/${encodeURIComponent(cleanId)}/claim`, {
    method: "POST",
  });
}

export default {
  getRewards,
  claimReward,
};

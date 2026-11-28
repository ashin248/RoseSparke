/**
 * Payment API Service: Authenticated communication with RoseSparke Payment Gateway
 */

import { tokenStorage } from "./authApi";
import { buildApiError } from "../utils/rateLimitHelper";
import { fetchApi } from "../utils/apiClient";

const API_BASE = "/payments";

async function parseJsonSafe(response) {
  try {
    const parsed = await response.json();
    return parsed && typeof parsed === "object"
      ? parsed
      : { success: false, message: "Invalid server response format" };
  } catch {
    return { success: false, message: "Invalid server response format" };
  }
}

async function apiFetch(endpoint, options = {}) {
  const token = tokenStorage.get();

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

export async function createPaymentOrder({ packId }) {
  const response = await apiFetch("/create-order", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ packId }),
  });

  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) {
    throw buildApiError(
      response,
      data,
      "Failed to create payment order on server."
    );
  }

  return data;
}

export async function verifyPayment({
  orderId,
  paymentId = null,
  paymentMethod = "Cashfree Checkout",
  userId = null,
}) {
  const response = await apiFetch("/verify-payment", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      orderId,
      paymentId,
      paymentMethod,
      userId,
    }),
  });

  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) {
    throw buildApiError(response, data, "Server payment verification failed.");
  }

  return data;
}

export const verifyPaymentSignature = verifyPayment;

export async function checkOrderStatus(orderId) {
  const response = await apiFetch(`/status/${encodeURIComponent(orderId)}`, {
    method: "GET",
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || data.success === false) {
    throw buildApiError(
      response,
      data,
      `Failed to check order status (${response.status}).`
    );
  }
  return data;
}

let cashfreeScriptPromise = null;

/**
 * Dynamically loads the official Cashfree Payment Gateway JS SDK v3
 */
export function loadCashfreeCheckoutScript() {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve(false);
  }
  if (typeof window.Cashfree === "function") return Promise.resolve(true);
  if (cashfreeScriptPromise) return cashfreeScriptPromise;

  cashfreeScriptPromise = new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
    script.async = true;
    script.onload = () => {
      if (typeof window.Cashfree !== "function") {
        cashfreeScriptPromise = null;
        script.remove();
        resolve(false);
        return;
      }
      resolve(true);
    };
    script.onerror = () => {
      console.warn("Failed to load Cashfree checkout script.");
      cashfreeScriptPromise = null;
      script.remove();
      resolve(false);
    };
    document.body.appendChild(script);
  });

  return cashfreeScriptPromise;
}

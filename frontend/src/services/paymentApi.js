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

  const res = await fetchApi(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
    credentials: "include",
  });

  if (res.status === 401 && token) {
    tokenStorage.clear();
  }

  return res;
}

export async function createPaymentOrder({ packId, customerPhone } = {}) {
  const payload = {
    packId,
    ...(customerPhone ? { customerPhone } : {}),
  };
  const response = await apiFetch("/create-order", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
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
    }),
  });

  const data = await parseJsonSafe(response);
  if (!response.ok || !data.success) {
    throw buildApiError(response, data, "Server payment verification failed.");
  }

  return data;
}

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

export async function getPaymentHistory() {
  const response = await apiFetch("/history", {
    method: "GET",
  });
  const data = await parseJsonSafe(response);
  if (!response.ok || data.success === false) {
    throw buildApiError(
      response,
      data,
      `Failed to load wallet transaction history (${response.status}).`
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
    let settled = false;
    const script = document.createElement("script");
    script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
    script.async = true;

    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      if (!ok) {
        cashfreeScriptPromise = null;
        script.remove();
      }
      resolve(ok);
    };

    const timeoutId = setTimeout(() => {
      console.warn("Cashfree checkout script load timed out.");
      finish(false);
    }, 15000);

    script.onload = () => {
      finish(typeof window.Cashfree === "function");
    };
    script.onerror = () => {
      console.warn("Failed to load Cashfree checkout script.");
      finish(false);
    };
    document.body.appendChild(script);
  });

  return cashfreeScriptPromise;
}

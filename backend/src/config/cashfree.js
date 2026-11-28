/**
 * Cashfree Payment Gateway Configuration & PG Orders API v2023-08-01 Client
 *
 * Uses Node.js native fetch (zero external gateway SDK dependencies).
 */

export const CASHFREE_API_VERSION = "2023-08-01";

/**
 * Resolves Cashfree configuration lazily from process.env.
 * Throws a clear configuration error in production if credentials are missing.
 */
export const getCashfreeConfig = () => {
  const clientId = String(
    process.env.CASHFREE_APP_ID || process.env.CASHFREE_CLIENT_ID || ""
  ).trim();
  const clientSecret = String(
    process.env.CASHFREE_SECRET_KEY || process.env.CASHFREE_CLIENT_SECRET || ""
  ).trim();

  const explicitEnv = String(process.env.CASHFREE_ENV || "").trim().toLowerCase();
  const isProductionNode = process.env.NODE_ENV === "production";

  let environment;
  if (
    explicitEnv === "production" ||
    explicitEnv === "prod" ||
    explicitEnv === "live"
  ) {
    environment = "production";
  } else if (
    explicitEnv === "sandbox" ||
    explicitEnv === "test" ||
    explicitEnv === "development"
  ) {
    environment = "sandbox";
  } else if (isProductionNode) {
    environment = "production";
  } else {
    environment = "sandbox";
  }

  const baseUrl =
    environment === "production"
      ? "https://api.cashfree.com/pg"
      : "https://sandbox.cashfree.com/pg";

  const isProductionMode = isProductionNode || environment === "production";
  const isPlaceholder = (value) => !value || /^your_cashfree_/i.test(value);
  const isConfigured = !isPlaceholder(clientId) && !isPlaceholder(clientSecret);

  if (!isConfigured && isProductionMode) {
    throw new Error(
      "Cashfree Payment Gateway configuration error: Missing CASHFREE_APP_ID/CASHFREE_CLIENT_ID or CASHFREE_SECRET_KEY/CASHFREE_CLIENT_SECRET in production."
    );
  }

  return {
    clientId: isConfigured ? clientId : "",
    clientSecret: isConfigured ? clientSecret : "",
    environment,
    cfMode: environment,
    baseUrl,
    apiVersion: String(process.env.CASHFREE_API_VERSION || "").trim() || CASHFREE_API_VERSION,
    isConfigured,
    isProductionMode,
    isDevSandbox: !isConfigured && !isProductionMode,
  };
};

/**
 * Builds standard Cashfree PG API request headers.
 */
export const buildCashfreeHeaders = (config) => ({
  "Content-Type": "application/json",
  Accept: "application/json",
  "x-api-version": config.apiVersion,
  "x-client-id": config.clientId,
  "x-client-secret": config.clientSecret,
});

/**
 * Executes an authenticated JSON request against the Cashfree PG API.
 */
export const cashfreeRequest = async (
  endpoint,
  { method = "GET", body = null, config = getCashfreeConfig() } = {}
) => {
  if (!config.isConfigured) {
    throw new Error("Cashfree API credentials are not configured.");
  }

  const response = await fetch(`${config.baseUrl}${endpoint}`, {
    method,
    headers: buildCashfreeHeaders(config),
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });

  const rawText = await response.text();
  let data = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = { message: rawText };
    }
  }

  if (!response.ok) {
    const err = new Error(
      data?.message || data?.code || `Cashfree API request failed (${response.status})`
    );
    err.status = response.status;
    err.gatewayResponse = data;
    throw err;
  }

  return data;
};

/**
 * Creates a Cashfree PG order (POST /orders).
 */
export const createCashfreeOrder = (payload, config = getCashfreeConfig()) =>
  cashfreeRequest("/orders", {
    method: "POST",
    body: payload,
    config,
  });

/**
 * Fetches a Cashfree PG order by order_id (GET /orders/{orderId}).
 */
export const fetchCashfreeOrder = (orderId, config = getCashfreeConfig()) =>
  cashfreeRequest(`/orders/${encodeURIComponent(orderId)}`, {
    method: "GET",
    config,
  });

/**
 * Fetches payment attempts for a Cashfree PG order (GET /orders/{orderId}/payments).
 */
export const fetchCashfreeOrderPayments = (orderId, config = getCashfreeConfig()) =>
  cashfreeRequest(`/orders/${encodeURIComponent(orderId)}/payments`, {
    method: "GET",
    config,
  });

export default {
  CASHFREE_API_VERSION,
  getCashfreeConfig,
  buildCashfreeHeaders,
  cashfreeRequest,
  createCashfreeOrder,
  fetchCashfreeOrder,
  fetchCashfreeOrderPayments,
};

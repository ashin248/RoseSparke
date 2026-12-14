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

  const fetchOptions = {
    method,
    headers: buildCashfreeHeaders(config),
    signal: AbortSignal.timeout(15000),
  };
  if (body && String(method).toUpperCase() !== "GET") {
    fetchOptions.body = JSON.stringify(body);
  }
  const response = await fetch(`${config.baseUrl}${endpoint}`, fetchOptions);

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

/**
 * Fetches settlement & exact commission breakdown for a Cashfree PG order
 * (GET /orders/{orderId}/settlements).
 */
export const fetchCashfreeOrderSettlements = (orderId, config = getCashfreeConfig()) =>
  cashfreeRequest(`/orders/${encodeURIComponent(orderId)}/settlements`, {
    method: "GET",
    config,
  });

/**
 * Initiates a Cashfree PG Refund for a paid order (POST /orders/{orderId}/refunds).
 */
export const createCashfreeRefund = (orderId, payload, config = getCashfreeConfig()) =>
  cashfreeRequest(`/orders/${encodeURIComponent(orderId)}/refunds`, {
    method: "POST",
    body: payload,
    config,
  });

/**
 * Fetches refunds for a Cashfree PG order (GET /orders/{orderId}/refunds).
 */
export const fetchCashfreeOrderRefunds = (orderId, config = getCashfreeConfig()) =>
  cashfreeRequest(`/orders/${encodeURIComponent(orderId)}/refunds`, {
    method: "GET",
    config,
  });

const parseFiniteNonNegative = (val) => {
  if (val === undefined || val === null || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const round2Local = (val) => {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  const r = Number(n.toFixed(2));
  return r === 0 ? 0 : r;
};

/**
 * Extracts Cashfree's exact transaction fee (service_charge + service_tax) and net settled amount
 * from Cashfree Settlements API, Payments API, or Webhook payload.
 * Strictly respects 0.00 commission (e.g., 0% UPI) as an exact value when explicitly reported.
 */
export const extractCashfreeFeeDetails = ({
  settlementData = null,
  paymentData = null,
  webhookData = null,
  grossAmountINR = 0,
} = {}) => {
  const gross = round2Local(Math.max(0, Number(grossAmountINR) || 0));

  const tryExtractFromRecord = (record, sourceName) => {
    if (!record || typeof record !== "object") return null;

    const serviceCharge = parseFiniteNonNegative(
      record.service_charge ??
        record.payment_service_charge ??
        record.transfer_service_charge
    );
    const serviceTax = parseFiniteNonNegative(
      record.service_tax ??
        record.payment_service_tax ??
        record.transfer_service_tax
    );
    const settlementAmt = parseFiniteNonNegative(
      record.settlement_amount ?? record.net_settlement_amount
    );

    if (serviceCharge !== null) {
      const charge = round2Local(serviceCharge);
      const tax = round2Local(serviceTax ?? 0);
      const totalFee = round2Local(Math.min(gross, charge + tax));
      // Derive net directly from explicit service_charge + service_tax so a pending
      // settlement_amount: 0 never falsely reconciles as a 100% fee.
      const net = round2Local(Math.max(0, gross - totalFee));
      return {
        hasExactFee: true,
        serviceChargeINR: charge,
        serviceTaxINR: tax,
        totalFeeINR: totalFee,
        netAmountINR: net,
        feeSource: sourceName,
      };
    }

    // Only accept settlement_amount-only fallback when positive (settlement_amount: 0
    // on a paid order indicates unsettled/pending payout rather than a 100% PG fee).
    if (settlementAmt !== null && gross > 0 && settlementAmt > 0 && settlementAmt <= gross) {
      const net = round2Local(settlementAmt);
      const totalFee = round2Local(Math.max(0, gross - net));
      return {
        hasExactFee: true,
        serviceChargeINR: totalFee,
        serviceTaxINR: 0,
        totalFeeINR: totalFee,
        netAmountINR: net,
        feeSource: sourceName,
      };
    }

    return null;
  };

  // 1. Highest priority: Cashfree /orders/{orderId}/settlements response
  if (settlementData) {
    const records = Array.isArray(settlementData)
      ? settlementData
      : Array.isArray(settlementData?.data)
      ? settlementData.data
      : [settlementData];

    // Strictly process PAYMENT / SETTLEMENT rows; never extract payment fees from REFUND/CHARGEBACK/DISPUTE rows.
    const paymentRecords = records.filter((r) => {
      if (!r || typeof r !== "object") return false;
      const evt = String(r.event_type || "").trim().toUpperCase();
      return !evt || evt === "PAYMENT" || evt === "SETTLEMENT";
    });

    for (const rec of paymentRecords) {
      const extracted = tryExtractFromRecord(rec, "cashfree_settlement_api");
      if (extracted) return extracted;
    }
  }

  // 2. Payment object from /orders/{orderId}/payments
  if (paymentData && typeof paymentData === "object") {
    const fromCharges = tryExtractFromRecord(
      paymentData.charges_details,
      "cashfree_payment_api"
    );
    if (fromCharges) return fromCharges;

    const fromPayment = tryExtractFromRecord(paymentData, "cashfree_payment_api");
    if (fromPayment) return fromPayment;
  }

  // 3. Webhook payload (data.charges_details, data.settlement, data.payment)
  if (webhookData && typeof webhookData === "object") {
    const fromWhCharges = tryExtractFromRecord(
      webhookData.charges_details,
      "cashfree_webhook"
    );
    if (fromWhCharges) return fromWhCharges;

    const fromWhSettlement = tryExtractFromRecord(
      webhookData.settlement,
      "cashfree_webhook"
    );
    if (fromWhSettlement) return fromWhSettlement;

    const fromWhPayment = tryExtractFromRecord(
      webhookData.payment,
      "cashfree_webhook"
    );
    if (fromWhPayment) return fromWhPayment;
  }

  return {
    hasExactFee: false,
    serviceChargeINR: 0,
    serviceTaxINR: 0,
    totalFeeINR: null,
    netAmountINR: null,
    feeSource: "estimated_pending_settlement",
  };
};

export default {
  CASHFREE_API_VERSION,
  getCashfreeConfig,
  buildCashfreeHeaders,
  cashfreeRequest,
  createCashfreeOrder,
  fetchCashfreeOrder,
  fetchCashfreeOrderPayments,
  fetchCashfreeOrderSettlements,
  createCashfreeRefund,
  fetchCashfreeOrderRefunds,
  extractCashfreeFeeDetails,
};

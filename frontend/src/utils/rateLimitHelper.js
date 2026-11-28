/**
 * Shared frontend rate-limit (HTTP 429) extraction and API error builder.
 */

export function extractRetryAfterSeconds(response, data = null) {
  const bodySeconds = Number(data?.retryAfterSeconds);
  if (Number.isFinite(bodySeconds) && bodySeconds > 0) {
    return Math.ceil(bodySeconds);
  }

  const headerRaw = response?.headers?.get?.("Retry-After");
  if (
    headerRaw !== null &&
    headerRaw !== undefined &&
    String(headerRaw).trim() !== ""
  ) {
    const trimmed = String(headerRaw).trim();
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric) && numeric > 0) {
      return Math.ceil(numeric);
    }
    const dateMs = Date.parse(trimmed);
    if (Number.isFinite(dateMs)) {
      const deltaSeconds = Math.ceil((dateMs - Date.now()) / 1000);
      if (deltaSeconds > 0) {
        return deltaSeconds;
      }
    }
  }

  if (response?.status === 429) {
    return 60;
  }

  return null;
}

export function buildApiError(
  response,
  data = null,
  fallbackMessage = "Request failed"
) {
  const status = response?.status;
  const retryAfterSeconds = extractRetryAfterSeconds(response, data);
  const code = data?.code || (status === 429 ? "RATE_LIMITED" : undefined);
  const message =
    data?.message ||
    (status === 429 && retryAfterSeconds
      ? `Too many requests. Please try again in ${retryAfterSeconds} seconds.`
      : fallbackMessage ||
        (status ? `Request failed with status ${status}` : "Request failed"));

  const error = new Error(message);
  error.status = status;
  if (code) {
    error.code = code;
  }
  if (retryAfterSeconds !== null) {
    error.retryAfterSeconds = retryAfterSeconds;
  }
  error.data = data;
  return error;
}

export default {
  extractRetryAfterSeconds,
  buildApiError,
};

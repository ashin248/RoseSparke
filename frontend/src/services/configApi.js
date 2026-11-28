import { buildApiError } from "../utils/rateLimitHelper";
import { fetchApi } from "../utils/apiClient";

const API_BASE = "/config";

async function parseJsonSafe(res) {
  try {
    const parsed = await res.json();
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export async function fetchPublicPricingConfig() {
  const res = await fetchApi(`${API_BASE}/pricing`, {
    method: "GET",
    credentials: "include",
  });

  const data = await parseJsonSafe(res);
  if (!res.ok || !data?.success) {
    throw buildApiError(res, data, "Failed to load platform pricing configuration.");
  }
  return data;
}

export const configApi = {
  getPricing: fetchPublicPricingConfig,
};

export default configApi;

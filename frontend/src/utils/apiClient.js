/**
 * Central Frontend API URL & Fetch Helper
 *
 * Resolves `VITE_API_BASE_URL` for split deployments (e.g. Vercel frontend -> Render backend)
 * while preserving relative `/api` proxy support in Vite dev and localhost:5858 fallback.
 */

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function isLoopbackHost(host) {
  return LOOPBACK_HOSTS.has(String(host || "").toLowerCase());
}

export function isLocalDevHost() {
  return (
    typeof window !== "undefined" &&
    isLoopbackHost(window.location.hostname) &&
    window.location.port !== "5858"
  );
}

/**
 * Resolves the API gateway base URL (ending in `/api`, without trailing slash).
 */
export function resolveApiBaseUrl() {
  const configured = import.meta.env?.VITE_API_BASE_URL?.trim();

  if (typeof window !== "undefined") {
    const { hostname, port, origin, protocol } = window.location;
    const isPageLoopback = isLoopbackHost(hostname);
    const isProxiedOrBackendPort = port === "5173" || port === "8956" || port === "5858";

    if (configured) {
      try {
        const parsed = new URL(configured, origin);
        const isTargetLoopback = isLoopbackHost(parsed.hostname);
        const isMixedContent = protocol === "https:" && parsed.protocol === "http:";
        if (!(isTargetLoopback && !isPageLoopback) && !isMixedContent) {
          const normalized = parsed.toString().replace(/\/+$/, "");
          return normalized.endsWith("/api") ? normalized : `${normalized}/api`;
        }
      } catch {
        // Invalid VITE_API_BASE_URL; fall back to origin-relative routing
      }
    }

    if (isPageLoopback && !isProxiedOrBackendPort) {
      return "http://localhost:5858/api";
    }
    return "/api";
  }

  if (configured) {
    const normalized = configured.replace(/\/+$/, "");
    return normalized.endsWith("/api") ? normalized : `${normalized}/api`;
  }
  return "/api";
}

/**
 * Returns true when the resolved API base URL points to a different origin than the current page
 * (e.g. Vercel frontend -> Render backend), where SameSite=Lax cookies are not sent cross-site.
 */
export function isCrossOriginApi() {
  if (typeof window === "undefined") return false;
  try {
    const resolved = new URL(resolveApiBaseUrl(), window.location.origin);
    return resolved.origin !== window.location.origin;
  } catch {
    return false;
  }
}

/**
 * Builds a full API URL from a route relative to `/api` (e.g. `/auth/login` -> `${base}/auth/login`).
 */
export function buildApiUrl(routePath = "") {
  const base = resolveApiBaseUrl();
  const suffix = String(routePath || "");
  if (!suffix) return base;
  return suffix.startsWith("/") ? `${base}${suffix}` : `${base}/${suffix}`;
}

/**
 * Executes `fetch` against the resolved API URL with localhost:5858 fallback when Vite proxy is absent.
 */
export async function fetchApi(routePath, options = {}) {
  const primaryUrl = buildApiUrl(routePath);
  const cleanSuffix = String(routePath || "").startsWith("/")
    ? routePath
    : `/${routePath}`;
  const fallbackUrl = `http://localhost:5858/api${cleanSuffix}`;
  // Never replay external/configured HTTPS requests (which may carry Bearer tokens) to plaintext localhost
  const canUseLocalFallback = isLocalDevHost() && primaryUrl.startsWith("/api");
  const fetchOptions = {
    credentials: "include",
    ...options,
  };

  try {
    const res = await fetch(primaryUrl, fetchOptions);
    // Only fall back on 404 if the response is NOT JSON from the backend (e.g. missing Vite proxy)
    const contentType = res.headers?.get("content-type") || "";
    if (
      res.status === 404 &&
      !contentType.includes("application/json") &&
      canUseLocalFallback &&
      primaryUrl !== fallbackUrl
    ) {
      return await fetch(fallbackUrl, fetchOptions);
    }
    return res;
  } catch (err) {
    if (canUseLocalFallback && primaryUrl !== fallbackUrl) {
      return await fetch(fallbackUrl, fetchOptions);
    }
    throw err;
  }
}

export default {
  isLocalDevHost,
  isCrossOriginApi,
  resolveApiBaseUrl,
  buildApiUrl,
  fetchApi,
};

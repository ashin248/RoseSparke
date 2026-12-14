import crypto from "crypto";

/**
 * Backend-Authoritative WebRTC ICE & TURN Credential Resolver
 *
 * Supports:
 * 1. Cloudflare Calls TURN (short-lived generated ICE credentials, cached)
 * 2. Metered.ca TURN (dynamic credentials API, cached)
 * 3. Self-hosted Coturn (time-limited HMAC-SHA1 ephemeral credentials)
 * 4. Static server-side TURN credentials
 * 5. STUN-only fallback (when no TURN provider is configured or upstream fails)
 */

export const DEFAULT_STUN_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

const turnCache = new Map();
let warnedStaticTurnInProd = false;
let warnedMissingTurnInProd = false;

export function resetTurnWarningsForTests() {
  warnedStaticTurnInProd = false;
  warnedMissingTurnInProd = false;
}

function redactSecretsFromMessage(err) {
  return String(err?.message || err || "Unknown error").replace(
    /(apiKey|token|secret|credential)=[^&\s]+/gi,
    "$1=[REDACTED]"
  );
}

export function clearTurnCache() {
  turnCache.clear();
}

export function getTurnTtlSeconds() {
  const raw = process.env.TURN_CREDENTIAL_TTL_SECONDS;
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return 3600;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 60) {
    return 3600;
  }
  return Math.min(86400, Math.floor(parsed));
}

export function getIceTransportPolicy() {
  const raw = String(process.env.WEBRTC_ICE_TRANSPORT_POLICY || "all")
    .trim()
    .toLowerCase();
  return raw === "relay" ? "relay" : "all";
}

function parseCommaUrls(raw) {
  return String(raw || "")
    .split(",")
    .map((u) => u.trim())
    .filter(Boolean);
}

export function detectActiveProvider() {
  const cfKeyId = String(process.env.CLOUDFLARE_TURN_KEY_ID || "").trim();
  const cfToken = String(process.env.CLOUDFLARE_TURN_API_TOKEN || "").trim();
  if (cfKeyId && cfToken) return "cloudflare";

  const meteredDomain = String(process.env.METERED_TURN_DOMAIN || "").trim();
  const meteredApiKey = String(process.env.METERED_TURN_API_KEY || "").trim();
  if (meteredDomain && meteredApiKey) return "metered";

  const coturnUrls = parseCommaUrls(process.env.COTURN_URLS);
  const coturnSecret = String(process.env.COTURN_SHARED_SECRET || "").trim();
  if (coturnUrls.length > 0 && coturnSecret) return "coturn";

  const staticUrls = parseCommaUrls(process.env.TURN_URLS);
  const staticUsername = String(process.env.TURN_USERNAME || "").trim();
  const staticCredential = String(process.env.TURN_CREDENTIAL || "").trim();
  if (staticUrls.length > 0 && staticUsername && staticCredential) return "static";

  return "stun-only";
}

function normalizeIceEntries(rawIceServers) {
  if (!rawIceServers) return [];
  const arr = Array.isArray(rawIceServers) ? rawIceServers : [rawIceServers];
  return arr
    .filter((item) => item && (item.urls || item.url))
    .map((item) => {
      const normalized = {
        urls: item.urls || item.url,
      };
      if (item.username) normalized.username = String(item.username);
      if (item.credential) normalized.credential = String(item.credential);
      return normalized;
    });
}

function stunOnlyResult(ttlSeconds) {
  return {
    iceServers: DEFAULT_STUN_SERVERS.map((s) => ({ ...s })),
    hasTurn: false,
    provider: "stun-only",
    ttlSeconds,
    iceTransportPolicy: "all",
  };
}

export async function resolveIceServers({ userId } = {}) {
  const ttlSeconds = getTurnTtlSeconds();
  const iceTransportPolicy = getIceTransportPolicy();
  const provider = detectActiveProvider();

  if (provider === "stun-only") {
    if (process.env.NODE_ENV === "production" && !warnedMissingTurnInProd) {
      warnedMissingTurnInProd = true;
      console.warn(
        "⚠️ [WebRTC TURN Warning] NODE_ENV=production is running WITHOUT TURN credentials (falling back to STUN-only). " +
          "Audio/Video calls will fail on symmetric NAT / Indian 4G/5G CGNAT networks (Jio/Airtel/Vi). " +
          "Configure CLOUDFLARE_TURN_KEY_ID + CLOUDFLARE_TURN_API_TOKEN or METERED_TURN_DOMAIN + METERED_TURN_API_KEY."
      );
    }
    return stunOnlyResult(ttlSeconds);
  }

  if (provider === "cloudflare") {
    const keyId = String(process.env.CLOUDFLARE_TURN_KEY_ID || "").trim();
    const apiToken = String(process.env.CLOUDFLARE_TURN_API_TOKEN || "").trim();
    const cacheKey = `cloudflare:${keyId}:${ttlSeconds}`;
    const cached = turnCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      const remainingTtlSeconds = Math.max(
        30,
        Math.floor((cached.upstreamExpiresAt - Date.now()) / 1000)
      );
      return {
        ...cached.value,
        ttlSeconds: remainingTtlSeconds,
        iceTransportPolicy,
      };
    }

    try {
      const res = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(
          keyId
        )}/credentials/generate-ice-servers`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiToken}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({ ttl: ttlSeconds }),
          signal: AbortSignal.timeout(4000),
        }
      );

      if (!res.ok) {
        throw new Error(`Cloudflare TURN API HTTP ${res.status}`);
      }

      const data = await res.json();
      const cfEntries = normalizeIceEntries(data?.iceServers);
      if (cfEntries.length === 0) {
        throw new Error("Cloudflare TURN API returned empty iceServers");
      }

      const value = {
        iceServers: [...DEFAULT_STUN_SERVERS.map((s) => ({ ...s })), ...cfEntries],
        hasTurn: true,
        provider: "cloudflare",
        ttlSeconds,
        iceTransportPolicy,
      };
      const now = Date.now();
      const cacheMs = Math.max(60, Math.floor(ttlSeconds * 0.75)) * 1000;
      turnCache.set(cacheKey, {
        value,
        expiresAt: now + cacheMs,
        upstreamExpiresAt: now + ttlSeconds * 1000,
      });
      return value;
    } catch (err) {
      console.warn(
        "[WebRTC TURN] Cloudflare TURN resolution failed; falling back to STUN:",
        redactSecretsFromMessage(err)
      );
      return stunOnlyResult(ttlSeconds);
    }
  }

  if (provider === "metered") {
    const rawDomain = String(process.env.METERED_TURN_DOMAIN || "").trim();
    const domain = rawDomain.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    const apiKey = String(process.env.METERED_TURN_API_KEY || "").trim();
    const cacheKey = `metered:${domain}:${ttlSeconds}`;
    const cached = turnCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      const remainingTtlSeconds = Math.max(
        30,
        Math.floor((cached.upstreamExpiresAt - Date.now()) / 1000)
      );
      return {
        ...cached.value,
        ttlSeconds: remainingTtlSeconds,
        iceTransportPolicy,
      };
    }

    try {
      const res = await fetch(
        `https://${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(apiKey)}`,
        {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(4000),
        }
      );

      if (!res.ok) {
        throw new Error(`Metered TURN API HTTP ${res.status}`);
      }

      const data = await res.json();
      const meteredEntries = normalizeIceEntries(Array.isArray(data) ? data : data?.iceServers);
      if (meteredEntries.length === 0) {
        throw new Error("Metered TURN API returned empty credentials");
      }

      const value = {
        iceServers: [...DEFAULT_STUN_SERVERS.map((s) => ({ ...s })), ...meteredEntries],
        hasTurn: true,
        provider: "metered",
        ttlSeconds,
        iceTransportPolicy,
      };
      const now = Date.now();
      const cacheMs = Math.max(60, Math.floor(ttlSeconds * 0.75)) * 1000;
      turnCache.set(cacheKey, {
        value,
        expiresAt: now + cacheMs,
        upstreamExpiresAt: now + ttlSeconds * 1000,
      });
      return value;
    } catch (err) {
      console.warn(
        "[WebRTC TURN] Metered TURN resolution failed; falling back to STUN:",
        redactSecretsFromMessage(err)
      );
      return stunOnlyResult(ttlSeconds);
    }
  }

  if (provider === "coturn") {
    const urls = parseCommaUrls(process.env.COTURN_URLS);
    const sharedSecret = String(process.env.COTURN_SHARED_SECRET || "").trim();
    const sanitizedUserId =
      String(userId || "anon")
        .replace(/[^a-zA-Z0-9_-]/g, "")
        .slice(0, 32) || "anon";
    const expiry = Math.floor(Date.now() / 1000) + ttlSeconds;
    const username = `${expiry}:${sanitizedUserId}`;
    const credential = crypto
      .createHmac("sha1", sharedSecret)
      .update(username)
      .digest("base64");

    return {
      iceServers: [
        ...DEFAULT_STUN_SERVERS.map((s) => ({ ...s })),
        {
          urls: urls.length === 1 ? urls[0] : urls,
          username,
          credential,
        },
      ],
      hasTurn: true,
      provider: "coturn",
      ttlSeconds,
      iceTransportPolicy,
    };
  }

  // provider === "static"
  if (process.env.NODE_ENV === "production" && !warnedStaticTurnInProd) {
    warnedStaticTurnInProd = true;
    console.warn(
      "[WebRTC TURN Warning] Static TURN credentials are active in production. Prefer short-lived ephemeral TURN providers (Cloudflare, Metered, or Coturn HMAC)."
    );
  }
  const staticUrls = parseCommaUrls(process.env.TURN_URLS);
  const staticUsername = String(process.env.TURN_USERNAME || "").trim();
  const staticCredential = String(process.env.TURN_CREDENTIAL || "").trim();

  return {
    iceServers: [
      ...DEFAULT_STUN_SERVERS.map((s) => ({ ...s })),
      {
        urls: staticUrls.length === 1 ? staticUrls[0] : staticUrls,
        username: staticUsername,
        credential: staticCredential,
      },
    ],
    hasTurn: true,
    provider: "static",
    ttlSeconds,
    iceTransportPolicy,
  };
}

export function getTurnProviderStatus() {
  const provider = detectActiveProvider();
  const hasTurn = provider !== "stun-only";
  return {
    hasTurn,
    provider,
    iceTransportPolicy: hasTurn ? getIceTransportPolicy() : "all",
  };
}

/**
 * Logs WebRTC TURN relay configuration health at server startup.
 * Emits a prominent production warning if no TURN provider (Cloudflare/Metered/Coturn) is configured.
 */
export function logTurnStartupStatus() {
  const status = getTurnProviderStatus();
  const isProd = process.env.NODE_ENV === "production";

  if (!status.hasTurn) {
    if (isProd) {
      warnedMissingTurnInProd = true;
      console.warn(
        "⚠️ [WebRTC TURN WARNING] NODE_ENV=production started WITHOUT a TURN relay (STUN-only fallback active)!\n" +
          "   Live Audio/Video calls WILL fail for users behind mobile CGNAT (Jio/Airtel/Vi) or strict firewalls.\n" +
          "   Configure CLOUDFLARE_TURN_KEY_ID + CLOUDFLARE_TURN_API_TOKEN (or METERED_TURN_DOMAIN + METERED_TURN_API_KEY / COTURN_URLS + COTURN_SHARED_SECRET)."
      );
    } else {
      console.log(
        "🌐 WebRTC ICE: STUN-only mode (development). Configure Cloudflare or Metered TURN before production launch."
      );
    }
    return status;
  }

  if (isProd && status.provider === "static") {
    warnedStaticTurnInProd = true;
    console.warn(
      "⚠️ [WebRTC TURN Warning] Static TURN credentials are active in production. Prefer short-lived ephemeral TURN (Cloudflare, Metered, or Coturn HMAC)."
    );
  } else {
    console.log(
      `🌐 WebRTC TURN relay active (provider: ${status.provider}, iceTransportPolicy: ${status.iceTransportPolicy})`
    );
  }

  return status;
}

export default {
  DEFAULT_STUN_SERVERS,
  clearTurnCache,
  resetTurnWarningsForTests,
  getTurnTtlSeconds,
  getIceTransportPolicy,
  detectActiveProvider,
  resolveIceServers,
  getTurnProviderStatus,
  logTurnStartupStatus,
};

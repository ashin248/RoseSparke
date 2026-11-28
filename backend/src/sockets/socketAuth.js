import { verifyToken } from "../utils/tokenGenerator.js";

const ROLE_COOKIE_PRIORITY = {
  host: ["rosesparke_host_token", "rosesparke_token", "rosesparke_admin_token"],
  admin: ["rosesparke_admin_token", "rosesparke_token", "rosesparke_host_token"],
  client: ["rosesparke_token", "rosesparke_host_token", "rosesparke_admin_token"],
};

/**
 * Safely parse a raw HTTP Cookie header string into a key-value map.
 */
export const parseCookieHeader = (cookieHeader) => {
  const cookies = {};
  if (typeof cookieHeader !== "string" || !cookieHeader.trim()) {
    return cookies;
  }

  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;

    const key = part.slice(0, eqIndex).trim();
    if (!key) continue;

    const rawVal = part.slice(eqIndex + 1).trim();
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }

  return cookies;
};

const extractBearerToken = (authHeader) => {
  if (typeof authHeader !== "string") return null;
  const trimmed = authHeader.trim();
  if (/^Bearer\s+/i.test(trimmed)) {
    const token = trimmed.slice(7).trim();
    return token || null;
  }
  return null;
};

/**
 * Socket.IO handshake middleware that verifies JWT tokens from handshake auth,
 * Authorization header, or cookies while allowing unauthenticated guest visitors.
 */
export const authenticateSocket = (socket, next) => {
  try {
    const handshake = socket?.handshake || {};
    const authToken =
      typeof handshake.auth?.token === "string" && handshake.auth.token.trim()
        ? handshake.auth.token.trim()
        : null;
    const bearerToken = extractBearerToken(handshake.headers?.authorization);
    const cookies = parseCookieHeader(handshake.headers?.cookie);

    const roleHint = String(handshake.auth?.role || "").trim().toLowerCase();
    const cookieKeys = ROLE_COOKIE_PRIORITY[roleHint] || ROLE_COOKIE_PRIORITY.client;

    const candidates = [
      authToken,
      bearerToken,
      ...cookieKeys.map((key) => (typeof cookies[key] === "string" ? cookies[key].trim() : null)),
    ].filter((token, idx, arr) => Boolean(token) && arr.indexOf(token) === idx);

    const verified = candidates.map((token) => verifyToken(token)).filter(Boolean);
    const matched =
      (["client", "host", "admin"].includes(roleHint)
        ? verified.find((decoded) => (decoded.role || "client") === roleHint)
        : null) || verified[0];

    const resolvedUserId = matched ? String(matched.id || matched.username || "").trim() : "";

    socket.data = socket.data || {};
    if (matched && resolvedUserId) {
      socket.data.auth = {
        authenticated: true,
        userId: resolvedUserId,
        role: matched.role || "client",
        email: matched.email || null,
        phone: matched.phone || null,
        username: matched.username || null,
      };
    } else {
      socket.data.auth = {
        authenticated: false,
        userId: null,
        role: "guest",
      };
    }
  } catch {
    if (socket) {
      socket.data = socket.data || {};
      socket.data.auth = {
        authenticated: false,
        userId: null,
        role: "guest",
      };
    }
  }

  if (typeof next === "function") {
    next();
  }
};

export default {
  parseCookieHeader,
  authenticateSocket,
};

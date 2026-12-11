import mongoose from "mongoose";
import { verifyToken } from "../utils/tokenGenerator.js";
import { User } from "../models/User.js";
import { Host } from "../models/Host.js";
import { verifyAdminTokenAgainstDb } from "../middlewares/adminMiddleware.js";

const ROLE_COOKIE_PRIORITY = {
  host: ["rosesparke_host_token", "rosesparke_token", "rosesparke_admin_token"],
  admin: ["rosesparke_admin_token", "rosesparke_token", "rosesparke_host_token"],
  client: ["rosesparke_token", "rosesparke_host_token", "rosesparke_admin_token"],
};

const GUEST_AUTH = {
  authenticated: false,
  userId: null,
  role: "guest",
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
 * Verify matched JWT payload against MongoDB for revocation (`tokenVersion`), bans,
 * deletions, and host suspensions. Fails closed to guest on any mismatch.
 */
const verifySocketIdentityAgainstDb = async (matched) => {
  if (!matched) return null;
  const role = matched.role || "client";

  if (role === "host") {
    if (!matched.id || !mongoose.isValidObjectId(matched.id)) return null;
    const host = await Host.findById(matched.id)
      .select("+tokenVersion _id status isDeleted phone")
      .lean();
    if (!host || host.isDeleted || host.status !== "active") return null;
    const currentVersion = Number(host.tokenVersion) || 0;
    const tokenVersion = Number(matched.tokenVersion) || 0;
    if (tokenVersion !== currentVersion) return null;
    return {
      authenticated: true,
      userId: String(host._id),
      role: "host",
      email: null,
      phone: host.phone || matched.phone || null,
      username: null,
    };
  }

  if (role === "admin") {
    const adminCheck = await verifyAdminTokenAgainstDb(matched);
    if (!adminCheck.ok || !adminCheck.admin) return null;
    return {
      authenticated: true,
      userId: String(adminCheck.admin._id || adminCheck.admin.username || "admin"),
      role: "admin",
      email: null,
      phone: null,
      username: adminCheck.admin.username || matched.username || "admin",
    };
  }

  if (!matched.id || !mongoose.isValidObjectId(matched.id)) return null;
  const user = await User.findById(matched.id)
    .select("+tokenVersion _id role email isBanned isDeleted")
    .lean();
  if (!user || user.isBanned || user.isDeleted) return null;
  const currentVersion = Number(user.tokenVersion) || 0;
  const tokenVersion = Number(matched.tokenVersion) || 0;
  if (tokenVersion !== currentVersion) return null;
  return {
    authenticated: true,
    userId: String(user._id),
    role: user.role || "client",
    email: user.email || matched.email || null,
    phone: null,
    username: null,
  };
};

/**
 * Async Socket.IO handshake middleware that verifies JWT tokens from handshake auth,
 * Authorization header, or cookies AND validates DB session state (tokenVersion, bans,
 * suspensions, deletions) while allowing unauthenticated guest visitors to receive public presence.
 */
export const authenticateSocket = async (socket, next) => {
  try {
    const handshake = socket?.handshake || {};
    const authToken =
      typeof handshake.auth?.token === "string" && handshake.auth.token.trim()
        ? handshake.auth.token.trim()
        : null;
    const bearerToken = extractBearerToken(handshake.headers?.authorization);
    const cookies = parseCookieHeader(handshake.headers?.cookie);

    const roleHint = String(handshake.auth?.role || "").trim().toLowerCase();
    const hasExplicitRoleHint = ["client", "host", "admin"].includes(roleHint);
    const cookieKeys = ROLE_COOKIE_PRIORITY[roleHint] || ROLE_COOKIE_PRIORITY.client;

    const candidates = [
      authToken,
      bearerToken,
      ...cookieKeys.map((key) => (typeof cookies[key] === "string" ? cookies[key].trim() : null)),
    ].filter((token, idx, arr) => Boolean(token) && arr.indexOf(token) === idx);

    const verified = candidates.map((token) => verifyToken(token)).filter(Boolean);

    // When an explicit roleHint is provided, never cross-authenticate using a different role's cookie!
    const matched = hasExplicitRoleHint
      ? verified.find((decoded) => (decoded.role || "client") === roleHint) || null
      : verified[0] || null;

    socket.data = socket.data || {};
    if (matched) {
      const dbAuth = await verifySocketIdentityAgainstDb(matched);
      socket.data.auth = dbAuth || { ...GUEST_AUTH };
    } else {
      socket.data.auth = { ...GUEST_AUTH };
    }
  } catch {
    if (socket) {
      socket.data = socket.data || {};
      socket.data.auth = { ...GUEST_AUTH };
    }
  } finally {
    if (typeof next === "function") {
      next();
    }
  }
};

export default {
  parseCookieHeader,
  authenticateSocket,
};

import crypto from "crypto";
import mongoose from "mongoose";
import { verifyToken } from "../utils/tokenGenerator.js";
import { Admin } from "../models/Admin.js";
import { Host } from "../models/Host.js";
import { getRequestIp } from "./rateLimiter.js";

const ADMIN_KEY_FAIL_WINDOW_MS = 15 * 60 * 1000;
const ADMIN_KEY_MAX_FAILURES = 10;
const failedAdminKeyAttempts = new Map();

const checkAdminKeyRateLimit = (req) => {
  const ip = getRequestIp(req);
  const now = Date.now();
  const entry = failedAdminKeyAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    return { blocked: false, ip };
  }
  if (entry.count >= ADMIN_KEY_MAX_FAILURES) {
    return {
      blocked: true,
      ip,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return { blocked: false, ip };
};

const recordFailedAdminKeyAttempt = (ip) => {
  const now = Date.now();
  if (failedAdminKeyAttempts.size > 5000) {
    for (const [k, v] of failedAdminKeyAttempts.entries()) {
      if (now > v.resetAt) failedAdminKeyAttempts.delete(k);
    }
  }
  const entry = failedAdminKeyAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    failedAdminKeyAttempts.set(ip, { count: 1, resetAt: now + ADMIN_KEY_FAIL_WINDOW_MS });
  } else {
    entry.count += 1;
  }
};

const timingSafeStringEqual = (provided, expected) => {
  if (typeof provided !== "string" || typeof expected !== "string" || !provided || !expected) {
    return false;
  }
  const hashA = crypto.createHash("sha256").update(provided).digest();
  const hashB = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
};

const extractBearerToken = (req) => {
  const authHeader = req.headers?.authorization;
  if (typeof authHeader === "string" && /^Bearer\s+/i.test(authHeader.trim())) {
    return authHeader.trim().slice(7).trim();
  }
  return null;
};

const resolveRoleToken = (candidateTokens, allowedRoles) => {
  const uniqueTokens = candidateTokens.filter(
    (t, idx, arr) => Boolean(t) && arr.indexOf(t) === idx
  );
  if (uniqueTokens.length === 0) {
    return { status: "missing", decoded: null };
  }

  const verified = uniqueTokens.map((t) => verifyToken(t)).filter(Boolean);
  if (verified.length === 0) {
    return { status: "invalid", decoded: null };
  }

  const matched = verified.find((d) => allowedRoles.includes(d.role));
  if (!matched) {
    return { status: "forbidden", decoded: verified[0] };
  }

  return { status: "ok", decoded: matched };
};

/**
 * Shared fail-closed Admin DB & tokenVersion verifier used across HTTP middlewares,
 * WebRTC ICE authorization, and Socket.IO authentication.
 */
export const verifyAdminTokenAgainstDb = async (decoded) => {
  if (!decoded || decoded.role !== "admin") {
    return { ok: false, status: 403, message: "Forbidden: Administrator privileges required." };
  }

  let admin = null;
  if (decoded.id && mongoose.isValidObjectId(decoded.id)) {
    admin = await Admin.findById(decoded.id).select("+tokenVersion");
  }
  const normalizedUsername =
    typeof decoded.username === "string" ? decoded.username.trim().toLowerCase() : "";
  if (!admin && normalizedUsername) {
    admin = await Admin.findOne({ username: normalizedUsername }).select("+tokenVersion");
  }

  if (!admin) {
    // Bootstrap dev-only fallback strictly outside production when zero Admin docs exist yet
    if (process.env.NODE_ENV !== "production") {
      const adminCount = await Admin.countDocuments();
      const defaultAdminUsername = String(process.env.ADMIN_DEFAULT_USERNAME || "admin")
        .trim()
        .toLowerCase();
      if (adminCount === 0 && normalizedUsername && normalizedUsername === defaultAdminUsername) {
        return {
          ok: true,
          admin: {
            _id: decoded.id || "admin_dev",
            username: normalizedUsername,
            role: "admin",
          },
        };
      }
    }
    return { ok: false, status: 401, message: "Admin record not found." };
  }

  const currentVersion = Number(admin.tokenVersion) || 0;
  const tokenVersion = Number(decoded.tokenVersion) || 0;
  if (tokenVersion !== currentVersion) {
    return {
      ok: false,
      status: 401,
      message: "Administrator session invalidated. Please sign in again.",
    };
  }

  return { ok: true, admin };
};

const evaluateAdminKeyHeader = (req, res) => {
  const adminKey = req.headers?.["x-admin-key"];
  if (!adminKey) {
    return { handled: false, authorized: false };
  }

  const limitState = checkAdminKeyRateLimit(req);
  if (limitState.blocked) {
    res.set("Retry-After", String(limitState.retryAfterSeconds));
    res.status(429).json({
      success: false,
      code: "RATE_LIMITED",
      retryAfterSeconds: limitState.retryAfterSeconds,
      message: "Too many invalid admin API key attempts.",
    });
    return { handled: true, authorized: false };
  }

  const configuredApiKey = String(process.env.ADMIN_API_KEY || "").trim();
  if (configuredApiKey && timingSafeStringEqual(String(adminKey), configuredApiKey)) {
    return { handled: false, authorized: true };
  }

  recordFailedAdminKeyAttempt(limitState.ip);
  return { handled: false, authorized: false };
};

/**
 * Admin authorization middleware
 * Verifies JWT token from Authorization header, cookies (rosesparke_admin_token or rosesparke_token),
 * or configured x-admin-key header.
 */
export const requireAdmin = async (req, res, next) => {
  try {
    const keyResult = evaluateAdminKeyHeader(req, res);
    if (keyResult.handled) return;
    if (keyResult.authorized) {
      req.admin = { username: "admin", role: "admin" };
      req.userRole = "admin";
      return next();
    }

    const { status, decoded } = resolveRoleToken(
      [
        extractBearerToken(req),
        req.cookies?.rosesparke_admin_token,
        req.cookies?.rosesparke_token,
      ],
      ["admin"]
    );

    if (status === "missing") {
      return res.status(401).json({
        success: false,
        message: "Admin authentication required. Please login with administrator credentials.",
      });
    }

    if (status === "invalid") {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired administrator session token.",
      });
    }

    if (status === "forbidden" || decoded?.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Administrator privileges required.",
      });
    }

    const verifiedAdmin = await verifyAdminTokenAgainstDb(decoded);
    if (!verifiedAdmin.ok) {
      return res.status(verifiedAdmin.status).json({
        success: false,
        message: verifiedAdmin.message,
      });
    }

    req.admin = verifiedAdmin.admin;
    req.userRole = "admin";
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Host authorization middleware
 * Verifies JWT token and ensures requester has 'host' (or 'admin') role.
 */
export const requireHost = async (req, res, next) => {
  try {
    const { status, decoded } = resolveRoleToken(
      [
        extractBearerToken(req),
        req.cookies?.rosesparke_host_token,
        req.cookies?.rosesparke_token,
      ],
      ["host", "admin"]
    );

    if (status === "missing") {
      return res.status(401).json({
        success: false,
        message: "Host authentication required. Please login with your Host PIN.",
      });
    }

    if (status === "invalid") {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired session token.",
      });
    }

    if (status === "forbidden") {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Host privileges required.",
      });
    }

    // Admins are allowed to inspect and manage host data (strictly DB-verified)
    if (decoded.role === "admin") {
      const verifiedAdmin = await verifyAdminTokenAgainstDb(decoded);
      if (!verifiedAdmin.ok) {
        return res.status(verifiedAdmin.status).json({
          success: false,
          message: verifiedAdmin.message,
        });
      }
      req.admin = verifiedAdmin.admin;
      req.isAdmin = true;
      req.userRole = "admin";
      return next();
    }

    if (decoded.role !== "host") {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Host privileges required.",
      });
    }

    if (!decoded.id || !mongoose.isValidObjectId(decoded.id)) {
      return res.status(401).json({ success: false, message: "Invalid host session token." });
    }

    const host = await Host.findById(decoded.id).select("+tokenVersion");
    if (!host) {
      return res.status(401).json({ success: false, message: "Host account not found." });
    }

    if (host.isDeleted || host.status === "suspended" || host.status === "deleted") {
      return res.status(403).json({
        success: false,
        message: "Host account is currently suspended. Please contact platform administration.",
      });
    }

    const hostVersion = Number(host.tokenVersion) || 0;
    const hostTokenVersion = Number(decoded.tokenVersion) || 0;
    if (hostTokenVersion !== hostVersion) {
      return res.status(401).json({
        success: false,
        message: "Host session has been invalidated. Please sign in again.",
      });
    }

    req.hostUser = host;
    req.currentHost = host;
    req.user = host;
    req.userRole = "host";
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Host Ownership or Admin RBAC Middleware
 * Ensures a host can ONLY modify their own profile, status, or earnings unless requester is an Admin.
 */
export const requireHostOrAdmin = async (req, res, next) => {
  try {
    const keyResult = evaluateAdminKeyHeader(req, res);
    if (keyResult.handled) return;
    if (keyResult.authorized) {
      req.admin = { username: "admin", role: "admin" };
      req.isAdmin = true;
      req.userRole = "admin";
      return next();
    }

    const { status, decoded } = resolveRoleToken(
      [
        extractBearerToken(req),
        req.cookies?.rosesparke_admin_token,
        req.cookies?.rosesparke_host_token,
        req.cookies?.rosesparke_token,
      ],
      ["admin", "host"]
    );

    if (status === "missing") {
      return res.status(401).json({
        success: false,
        message: "Authentication required for this host action.",
      });
    }

    if (status === "invalid") {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired token.",
      });
    }

    if (status === "forbidden") {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Host or Admin access required.",
      });
    }

    if (decoded.role === "admin") {
      const verifiedAdmin = await verifyAdminTokenAgainstDb(decoded);
      if (!verifiedAdmin.ok) {
        return res.status(verifiedAdmin.status).json({
          success: false,
          message: verifiedAdmin.message,
        });
      }
      req.admin = verifiedAdmin.admin;
      req.isAdmin = true;
      req.userRole = "admin";
      return next();
    }

    if (decoded.role === "host") {
      if (!decoded.id || !mongoose.isValidObjectId(decoded.id)) {
        return res.status(401).json({ success: false, message: "Invalid host session token." });
      }

      const host = await Host.findById(decoded.id).select("+tokenVersion");
      if (!host) {
        return res.status(401).json({ success: false, message: "Host not found." });
      }
      if (host.isDeleted || host.status === "suspended" || host.status === "deleted") {
        return res.status(403).json({
          success: false,
          message: "Host account is currently suspended or deactivated.",
        });
      }
      const hostVersion = Number(host.tokenVersion) || 0;
      const hostTokenVersion = Number(decoded.tokenVersion) || 0;
      if (hostTokenVersion !== hostVersion) {
        return res.status(401).json({
          success: false,
          message: "Host session has been invalidated. Please sign in again.",
        });
      }

      const targetHostId = String(req.params.hostId || "");
      const hostIdStr = String(host._id);
      const hostPhoneStr = String(host.phone || "");

      // Check ownership: target must match host id or phone
      if (targetHostId && targetHostId !== hostIdStr && targetHostId !== hostPhoneStr) {
        return res.status(403).json({
          success: false,
          message: "Forbidden: You cannot modify or access another host's resources.",
        });
      }

      req.hostUser = host;
      req.currentHost = host;
      req.user = host;
      req.userRole = "host";
      return next();
    }

    return res.status(403).json({
      success: false,
      message: "Forbidden: Host or Admin access required.",
    });
  } catch (error) {
    next(error);
  }
};

export default {
  verifyAdminTokenAgainstDb,
  requireAdmin,
  requireHost,
  requireHostOrAdmin,
};
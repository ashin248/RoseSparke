import crypto from "crypto";
import { verifyToken } from "../utils/tokenGenerator.js";
import { Admin } from "../models/Admin.js";
import { Host } from "../models/Host.js";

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
 * Admin authorization middleware
 * Verifies JWT token from Authorization header, cookies (rosesparke_admin_token or rosesparke_token),
 * or configured x-admin-key header.
 */
export const requireAdmin = async (req, res, next) => {
  try {
    // Optional admin API key header for automated server-to-server calls
    const adminKey = req.headers["x-admin-key"];
    const configuredApiKey = process.env.ADMIN_API_KEY;

    if (adminKey && configuredApiKey && timingSafeStringEqual(String(adminKey), String(configuredApiKey))) {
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

    let admin = null;
    if (decoded.id) {
      admin = await Admin.findById(decoded.id);
    }
    if (!admin && decoded.username) {
      admin = await Admin.findOne({ username: decoded.username });
    }

    // Fallback only if no Admin document exists yet (bootstrap dev mode)
    if (!admin) {
      const adminCount = await Admin.countDocuments();
      if (
        adminCount === 0 &&
        decoded.username === (process.env.ADMIN_DEFAULT_USERNAME || "admin")
      ) {
        admin = { _id: decoded.id || "admin_dev", username: decoded.username, role: "admin" };
      } else {
        return res.status(401).json({ success: false, message: "Admin record not found." });
      }
    } else {
      const currentVersion = Number(admin.tokenVersion) || 0;
      const tokenVersion = Number(decoded.tokenVersion) || 0;
      if (currentVersion > 0 && tokenVersion !== currentVersion) {
        return res.status(401).json({
          success: false,
          message: "Administrator session invalidated. Please sign in again.",
        });
      }
    }

    req.admin = admin;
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

    // Admins are allowed to inspect and manage host data
    if (decoded.role === "admin") {
      if (decoded.username) {
        const adminDoc = await Admin.findOne({ username: String(decoded.username).toLowerCase() });
        if (adminDoc) {
          const currentVersion = Number(adminDoc.tokenVersion) || 0;
          const tokenVersion = Number(decoded.tokenVersion) || 0;
          if (currentVersion > 0 && tokenVersion !== currentVersion) {
            return res.status(401).json({ success: false, message: "Session invalidated." });
          }
        }
      }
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
    if (hostVersion > 0 && hostTokenVersion !== hostVersion) {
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
    const adminKey = req.headers["x-admin-key"];
    const configuredApiKey = process.env.ADMIN_API_KEY;

    if (adminKey && configuredApiKey && timingSafeStringEqual(String(adminKey), String(configuredApiKey))) {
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
      if (decoded.username) {
        const adminDoc = await Admin.findOne({ username: String(decoded.username).toLowerCase() });
        if (adminDoc) {
          const currentVersion = Number(adminDoc.tokenVersion) || 0;
          const tokenVersion = Number(decoded.tokenVersion) || 0;
          if (currentVersion > 0 && tokenVersion !== currentVersion) {
            return res.status(401).json({ success: false, message: "Session invalidated." });
          }
        }
      }
      req.isAdmin = true;
      req.userRole = "admin";
      return next();
    }

    if (decoded.role === "host") {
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
      if (hostVersion > 0 && hostTokenVersion !== hostVersion) {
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
  requireAdmin,
  requireHost,
  requireHostOrAdmin,
};
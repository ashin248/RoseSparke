import mongoose from "mongoose";
import { verifyToken } from "../utils/tokenGenerator.js";
import { User } from "../models/User.js";
import { Host } from "../models/Host.js";

const extractBearerToken = (req) => {
  const authHeader = req.headers?.authorization;
  if (typeof authHeader === "string" && /^Bearer\s+/i.test(authHeader.trim())) {
    return authHeader.trim().slice(7).trim();
  }
  return null;
};

/**
 * Authentication Middleware: Extracts token from Authorization header or Cookie,
 * avoiding shadowing by stale or wrong-role cookies.
 */
export const requireAuth = async (req, res, next) => {
  try {
    const candidates = [
      extractBearerToken(req),
      req.cookies?.rosesparke_token,
      req.cookies?.rosesparke_host_token,
    ].filter((t, idx, arr) => Boolean(t) && arr.indexOf(t) === idx);

    if (candidates.length === 0) {
      return res.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
    }

    const verified = candidates.map((t) => verifyToken(t)).filter(Boolean);
    if (verified.length === 0) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired session token.",
      });
    }

    const decoded =
      verified.find((d) => d.role === "client" || d.role === "host") || verified[0];

    if (!decoded?.id || !mongoose.isValidObjectId(decoded.id)) {
      return res.status(401).json({
        success: false,
        message: "Invalid session token subject.",
      });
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
      const currentVersion = Number(host.tokenVersion) || 0;
      const tokenVersion = Number(decoded.tokenVersion) || 0;
      if (tokenVersion !== currentVersion) {
        return res.status(401).json({
          success: false,
          message: "Session has been invalidated. Please sign in again.",
        });
      }
      req.user = host;
      req.userRole = "host";
    } else if (decoded.role === "admin") {
      return res.status(403).json({
        success: false,
        message: "Client or host session required for this endpoint.",
      });
    } else {
      const user = await User.findById(decoded.id).select("+tokenVersion");
      if (!user) {
        return res.status(401).json({ success: false, message: "User not found." });
      }
      if (user.isBanned || user.isDeleted) {
        return res.status(403).json({
          success: false,
          message: `Your account has been banned: ${user.banReason || "Terms violation"}`,
        });
      }
      const currentVersion = Number(user.tokenVersion) || 0;
      const tokenVersion = Number(decoded.tokenVersion) || 0;
      if (tokenVersion !== currentVersion) {
        return res.status(401).json({
          success: false,
          message: "Session has been invalidated. Please sign in again.",
        });
      }
      req.user = user;
      req.userRole = user.role || "client";
    }

    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Strict Client-Only Authentication Middleware:
 * Ensures only active, unbanned client User accounts can access client wallet/payment/reward routes.
 */
export const requireClient = async (req, res, next) => {
  await requireAuth(req, res, (err) => {
    if (err) return next(err);
    if (req.userRole !== "client" || !req.user?._id) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: This action is restricted to client accounts.",
      });
    }
    return next();
  });
};

export default requireAuth;

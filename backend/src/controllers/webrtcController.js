import mongoose from "mongoose";
import { verifyToken } from "../utils/tokenGenerator.js";
import { User } from "../models/User.js";
import { Host } from "../models/Host.js";
import { verifyAdminTokenAgainstDb } from "../middlewares/adminMiddleware.js";
import { resolveIceServers, getTurnProviderStatus } from "../config/turnConfig.js";

const extractBearerToken = (req) => {
  const authHeader = req.headers?.authorization;
  if (typeof authHeader === "string" && /^Bearer\s+/i.test(authHeader.trim())) {
    return authHeader.trim().slice(7).trim();
  }
  return null;
};

/**
 * Lightweight session middleware allowing authenticated Client, Host, or Admin sessions
 * to fetch short-lived WebRTC ICE/TURN credentials.
 */
export const requireAnyAuthenticatedSession = async (req, res, next) => {
  try {
    const candidates = [
      extractBearerToken(req),
      req.cookies?.rosesparke_token,
      req.cookies?.rosesparke_host_token,
      req.cookies?.rosesparke_admin_token,
    ].filter((t, idx, arr) => Boolean(t) && arr.indexOf(t) === idx);

    if (candidates.length === 0) {
      return res.status(401).json({
        success: false,
        message: "Authentication required to fetch WebRTC ICE servers.",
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
      verified.find((d) => ["client", "host", "admin"].includes(d.role)) || verified[0];

    if (decoded.role === "host") {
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
          message: "Host account is currently suspended or deactivated.",
        });
      }
      const hostVersion = Number(host.tokenVersion) || 0;
      if ((Number(decoded.tokenVersion) || 0) !== hostVersion) {
        return res.status(401).json({ success: false, message: "Session invalidated." });
      }
      req.user = host;
      req.userRole = "host";
      req.authSession = { userId: String(host._id), role: "host" };
      return next();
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
      req.userRole = "admin";
      req.authSession = { userId: String(verifiedAdmin.admin._id || "admin"), role: "admin" };
      return next();
    }

    if (!decoded.id || !mongoose.isValidObjectId(decoded.id)) {
      return res.status(401).json({ success: false, message: "Invalid session token." });
    }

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
    const userVersion = Number(user.tokenVersion) || 0;
    if ((Number(decoded.tokenVersion) || 0) !== userVersion) {
      return res.status(401).json({ success: false, message: "Session invalidated." });
    }
    req.user = user;
    req.userRole = user.role || "client";
    req.authSession = { userId: String(user._id), role: req.userRole };
    return next();
  } catch (error) {
    next(error);
  }
};

export const getIceServers = async (req, res, next) => {
  try {
    const userId = req.authSession?.userId || req.user?._id || "anon";
    const resolved = await resolveIceServers({ userId });

    res.set("Cache-Control", "private, no-store");
    return res.json({
      success: true,
      ...resolved,
    });
  } catch (error) {
    next(error);
  }
};

export const getWebRTCStatus = (_req, res) => {
  res.set("Cache-Control", "private, no-store");
  return res.json({
    success: true,
    ...getTurnProviderStatus(),
  });
};

export default {
  requireAnyAuthenticatedSession,
  getIceServers,
  getWebRTCStatus,
};

import { Router } from "express";
import {
  requireAnyAuthenticatedSession,
  getIceServers,
  getWebRTCStatus,
} from "../controllers/webrtcController.js";
import { webrtcIceLimiter } from "../middlewares/rateLimiter.js";

const router = Router();

router.get("/ice-servers", requireAnyAuthenticatedSession, webrtcIceLimiter, getIceServers);
router.get("/status", requireAnyAuthenticatedSession, webrtcIceLimiter, getWebRTCStatus);

export default router;

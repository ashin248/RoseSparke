/**
 * RoseSparke Host Call Service
 * Call billing calculations, duration formatters, audio output device routing, and call events
 */

import { calculateCallBilling } from "../../config/pricing";
import { triggerHaptic } from "../../utils/haptics";
import {
  playCallSound,
  playConnectedSound,
  playCoinPurchaseSound,
} from "../../utils/soundEffects";

/**
 * Format seconds into MM:SS
 */
export function formatTimerDisplay(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

/**
 * Format seconds into HH:MM:SS
 */
export function formatDurationHHMMSS(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return `${hrs.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

/**
 * Compute real-time call billing 4-way split (Host, Admin, Reward Fund, Cashfree PG)
 */
export function computeCallBilling(callType = "video", callSeconds = 0) {
  const normalizedCallType = String(callType || "video").trim().toLowerCase() || "video";
  const durationSeconds = Number(callSeconds) || 0;
  return calculateCallBilling({
    callType: normalizedCallType,
    durationSeconds,
    isConnected: Boolean(durationSeconds > 0),
  });
}

/**
 * Audio output device routing (earpiece vs loudspeaker)
 * When a dedicated <audio> element plays remote audio, keep the <video> element muted
 * to prevent double-audio echo and mobile autoplay blocks.
 */
export async function routeAudioOutput(isSpeakerOn, videoEl, audioEl) {
  if (videoEl) {
    if (audioEl) {
      videoEl.muted = true;
    } else {
      videoEl.muted = false;
      videoEl.volume = isSpeakerOn ? 1.0 : 0.75;
    }
  }
  if (audioEl) {
    audioEl.muted = false;
    audioEl.volume = isSpeakerOn ? 1.0 : 0.75;
  }

  try {
    if (typeof navigator !== "undefined" && navigator.mediaDevices?.enumerateDevices) {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputs = devices.filter((d) => d.kind === "audiooutput");
      if (outputs.length > 1) {
        const target = isSpeakerOn
          ? outputs.find((d) => d.label.toLowerCase().includes("speaker"))
          : outputs.find((d) => d.label.toLowerCase().includes("earpiece") || d.deviceId === "default");
        if (target?.deviceId) {
          if (audioEl?.setSinkId) {
            await audioEl.setSinkId(target.deviceId);
          } else if (videoEl?.setSinkId) {
            await videoEl.setSinkId(target.deviceId);
          }
        }
      }
    }
  } catch {
    // Ignore unsupported browser features
  }
}

export const hostCallService = {
  formatTimerDisplay,
  formatDurationHHMMSS,
  computeCallBilling,
  routeAudioOutput,
  playCallSound,
  playConnectedSound,
  playCoinPurchaseSound,
  triggerHaptic,
};

export default hostCallService;

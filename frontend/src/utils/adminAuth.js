// Admin Authentication Cleanup & Feedback Utilities for RoseSparke

const LEGACY_ADMIN_STORAGE_KEY = "rosesparke_admin_credentials";

/**
 * Removes any legacy plaintext admin credentials previously stored in localStorage.
 */
export function clearLegacyAdminCredentials() {
  if (typeof window === "undefined") return;

  try {
    localStorage.removeItem(LEGACY_ADMIN_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

// ---------------------------------------------------------
// Sound Feedback Synthesizers (Web Audio API - No mp3s required)
// ---------------------------------------------------------

let audioCtx = null;
function getAudioContext() {
  if (typeof window === "undefined") return null;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioCtx) {
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/**
 * Futuristic rising triple-chime for successful authentication / password update.
 */
export function playAdminSuccessSound() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Ascending chord notes: D5 (587.33Hz), A5 (880Hz), D6 (1174.66Hz)
    const notes = [
      { freq: 587.33, offset: 0, dur: 0.18, vol: 0.1 },
      { freq: 880, offset: 0.1, dur: 0.22, vol: 0.12 },
      { freq: 1174.66, offset: 0.22, dur: 0.38, vol: 0.15 },
    ];

    notes.forEach((n) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(n.freq, now + n.offset);

      gain.gain.setValueAtTime(0, now + n.offset);
      gain.gain.linearRampToValueAtTime(n.vol, now + n.offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.offset + n.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + n.offset);
      osc.stop(now + n.offset + n.dur);
    });
  } catch {
    // Graceful silence on restricted autoplay
  }
}

/**
 * Subtle low-pitch dual buzz for invalid password / validation errors.
 */
export function playAdminErrorSound() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.setValueAtTime(130, now + 0.12);

    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.28);
  } catch {
    // Graceful silence
  }
}

/**
 * Crisp subtle click/pop sound for step transitions and button toggles.
 */
export function playAdminStepSound() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(950, now);
    osc.frequency.exponentialRampToValueAtTime(450, now + 0.08);

    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.08);
  } catch {
    // Graceful silence
  }
}

// ---------------------------------------------------------
// Haptic Feedback Helper
// ---------------------------------------------------------

export function triggerAdminHaptic(type = "success") {
  try {
    if (
      typeof window !== "undefined" &&
      typeof navigator !== "undefined" &&
      "vibrate" in navigator &&
      typeof navigator.vibrate === "function"
    ) {
      if (type === "success") {
        navigator.vibrate([25, 45, 25]);
      } else if (type === "error") {
        navigator.vibrate([50, 40, 50]);
      } else if (type === "tap") {
        navigator.vibrate(15);
      }
    }
  } catch {
    // Fallback gracefully
  }
}

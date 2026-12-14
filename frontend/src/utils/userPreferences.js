/**
 * Client-side Sound Effects & Haptic Feedback Preferences
 * Persisted cleanly in localStorage with safe fallbacks.
 */

const SOUND_PREF_KEY = "rosesparke_pref_sound";
const HAPTICS_PREF_KEY = "rosesparke_pref_haptics";

function readBoolPref(key, fallback = true) {
  try {
    if (typeof localStorage === "undefined") return fallback;
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw !== "false" && raw !== "0";
  } catch {
    return fallback;
  }
}

function writeBoolPref(key, enabled) {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(key, enabled ? "true" : "false");
    }
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

export function isSoundEnabled() {
  return readBoolPref(SOUND_PREF_KEY, true);
}

export function setSoundEnabled(enabled) {
  writeBoolPref(SOUND_PREF_KEY, Boolean(enabled));
}

export function isHapticsEnabled() {
  return readBoolPref(HAPTICS_PREF_KEY, true);
}

export function setHapticsEnabled(enabled) {
  writeBoolPref(HAPTICS_PREF_KEY, Boolean(enabled));
}

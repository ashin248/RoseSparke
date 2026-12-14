// Subtle frontend-only Web Audio API sound synthesizers for RoseSparke
// Complies with browser autoplay policies: only triggers on user interaction
// Gracefully falls back if Web Audio API is unsupported.
import { isSoundEnabled } from "./userPreferences";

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
 * Unlocks Web Audio API synchronously within a user gesture (e.g., Host clicking "Go Online")
 * so subsequent async incoming-call ringtones play reliably on mobile Safari & Chrome.
 */
export function unlockAudioContext() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    // 1-sample silent buffer unlock for iOS / WebKit autoplay policies
    const silentBuffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = silentBuffer;
    source.connect(ctx.destination);
    source.start(0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Plays a clear 3-note speaker verification chime (C5 -> E5 -> G5, ~0.65s).
 * Intentionally runs regardless of silent UI preference when triggered explicitly from Device Check.
 */
export function playTestTone() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;

    const triggerChime = (activeCtx) => {
      const now = activeCtx.currentTime;
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.14;
        const osc = activeCtx.createOscillator();
        const gain = activeCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(0.14, start + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
        osc.connect(gain);
        gain.connect(activeCtx.destination);
        osc.start(start);
        osc.stop(start + 0.34);
      });
    };

    if (ctx.state === "suspended") {
      ctx
        .resume()
        .then(() => triggerChime(ctx))
        .catch(() => {});
    } else {
      triggerChime(ctx);
    }
    return true;
  } catch {
    return false;
  }
}

function withAudioContext(playFn) {
  try {
    if (!isSoundEnabled()) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      ctx
        .resume()
        .then(() => {
          try {
            playFn(ctx);
          } catch {
            // Graceful silence
          }
        })
        .catch(() => {});
      return;
    }
    playFn(ctx);
  } catch {
    // Graceful error silence
  }
}

/**
 * Short subtle ringing sound (gentle dual harmonic pulse, ~0.65s)
 */
export function playCallSound() {
  withAudioContext((ctx) => {
    const now = ctx.currentTime;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gainNode = ctx.createGain();

    osc1.type = "sine";
    osc2.type = "sine";
    osc1.frequency.setValueAtTime(440, now);
    osc2.frequency.setValueAtTime(480, now);

    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(0.08, now + 0.05);
    gainNode.gain.setValueAtTime(0.08, now + 0.4);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);

    osc1.connect(gainNode);
    osc2.connect(gainNode);
    gainNode.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.65);
    osc2.stop(now + 0.65);
  });
}

/**
 * Connected sound: Pleasant harmonic two-note chime (D5 -> A5, ~0.5s)
 */
export function playConnectedSound() {
  withAudioContext((ctx) => {
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(587.33, now);
    gain1.gain.setValueAtTime(0, now);
    gain1.gain.linearRampToValueAtTime(0.09, now + 0.03);
    gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.28);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(880, now + 0.14);
    gain2.gain.setValueAtTime(0, now + 0.14);
    gain2.gain.linearRampToValueAtTime(0.11, now + 0.18);
    gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.14);
    osc2.stop(now + 0.5);
  });
}

/**
 * Call end sound: Soft descending two-tone chime (A4 -> E4, ~0.4s)
 */
export function playCallEndSound() {
  withAudioContext((ctx) => {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.exponentialRampToValueAtTime(329.63, now + 0.25);

    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.35);
  });
}

/**
 * Coin purchase sound: Sparkling upward arpeggio chime (B5 -> E6 -> A6, ~0.4s)
 */
export function playCoinPurchaseSound() {
  withAudioContext((ctx) => {
    const now = ctx.currentTime;
    const notes = [987.77, 1318.51, 1760];

    notes.forEach((freq, idx) => {
      const noteTime = now + idx * 0.08;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, noteTime);

      gain.gain.setValueAtTime(0, noteTime);
      gain.gain.linearRampToValueAtTime(0.1, noteTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, noteTime + 0.35);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(noteTime);
      osc.stop(noteTime + 0.36);
    });
  });
}

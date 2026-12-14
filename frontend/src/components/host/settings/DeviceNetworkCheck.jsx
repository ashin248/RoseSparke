/**
 * RoseSparke Host Pre-Call Device & Network Check
 * Tests Microphone (live level meter), Speaker (audio test chime),
 * Camera (live local preview), and WebRTC/TURN relay status via /api/webrtc/status.
 * Strictly releases all MediaStream tracks and audio contexts on stop/unmount.
 */

import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  Mic,
  Volume2,
  Camera,
  Wifi,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  Square,
  Play,
  Activity,
} from "lucide-react";
import hostApi from "../../../services/host/hostApi";
import { playTestTone } from "../../../utils/soundEffects";
import { triggerHaptic } from "../../../utils/haptics";

function stopStreamTracks(stream) {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // ignore track cleanup error
      }
    });
  } catch {
    // ignore
  }
}

export function DeviceNetworkCheck({ isInActiveCall = false }) {
  // 1. WebRTC / TURN Network status
  const [networkState, setNetworkState] = useState({
    status: "idle", // "idle" | "checking" | "ready" | "stun_only" | "error"
    provider: "",
    policy: "",
    latencyMs: null,
    message: "",
  });

  // 2. Microphone test
  const [micActive, setMicActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micLabel, setMicLabel] = useState("");
  const [micError, setMicError] = useState("");
  const [micVerified, setMicVerified] = useState(false);
  const micStreamRef = useRef(null);
  const micAudioCtxRef = useRef(null);
  const micRafRef = useRef(null);

  // 3. Speaker test
  const [speakerStatus, setSpeakerStatus] = useState("idle"); // "idle" | "playing" | "played" | "error"
  const speakerTimerRef = useRef(null);

  // 4. Camera test
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraMeta, setCameraMeta] = useState("");
  const [cameraError, setCameraError] = useState("");
  const camStreamRef = useRef(null);
  const camVideoRef = useRef(null);

  const stopMicTest = useCallback(() => {
    if (micRafRef.current) {
      cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
    }
    stopStreamTracks(micStreamRef.current);
    micStreamRef.current = null;
    if (micAudioCtxRef.current) {
      micAudioCtxRef.current.close().catch(() => {});
      micAudioCtxRef.current = null;
    }
    setMicActive(false);
    setMicLevel(0);
  }, []);

  const stopCameraTest = useCallback(() => {
    stopStreamTracks(camStreamRef.current);
    camStreamRef.current = null;
    if (camVideoRef.current) {
      camVideoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  // Cleanup everything on unmount or if a call becomes active
  useEffect(() => {
    if (isInActiveCall) {
      stopMicTest();
      stopCameraTest();
    }
  }, [isInActiveCall, stopMicTest, stopCameraTest]);

  useEffect(() => {
    return () => {
      stopMicTest();
      stopCameraTest();
      if (speakerTimerRef.current) {
        clearTimeout(speakerTimerRef.current);
      }
    };
  }, [stopMicTest, stopCameraTest]);

  // Attach camera stream once video element renders
  useEffect(() => {
    if (cameraActive && camVideoRef.current && camStreamRef.current) {
      camVideoRef.current.srcObject = camStreamRef.current;
      camVideoRef.current.play?.().catch(() => {});
    }
  }, [cameraActive]);

  const checkWebRtcNetwork = useCallback(async () => {
    setNetworkState((prev) => ({ ...prev, status: "checking", message: "" }));
    const startedAt = performance.now();
    try {
      const res = await hostApi.getWebRtcStatus();
      const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
      if (!res?.success) {
        setNetworkState({
          status: "error",
          provider: "",
          policy: "",
          latencyMs,
          message: res?.message || "Could not verify WebRTC relay status.",
        });
        return;
      }

      const hasTurn = Boolean(res.hasTurn);
      const provider = String(res.provider || (hasTurn ? "turn" : "stun-only"));
      setNetworkState({
        status: hasTurn ? "ready" : "stun_only",
        provider,
        policy: String(res.iceTransportPolicy || "all"),
        latencyMs,
        message: hasTurn
          ? `TURN relay active (${provider}) • Calls work across mobile 4G/5G & strict Wi-Fi.`
          : "Server is running in STUN-only mode (no TURN relay). Calls work on standard networks, though mobile CGNAT may restrict peer connections.",
      });
    } catch (err) {
      setNetworkState({
        status: "error",
        provider: "",
        policy: "",
        latencyMs: null,
        message: err?.message || "Network unreachable. Check your internet connection.",
      });
    }
  }, []);

  // Auto-run lightweight WebRTC status check on mount
  useEffect(() => {
    checkWebRtcNetwork();
  }, [checkWebRtcNetwork]);

  const handleToggleMicTest = async () => {
    triggerHaptic(12);
    if (micActive) {
      stopMicTest();
      return;
    }
    if (isInActiveCall) {
      setMicError("Pause microphone testing while a call is active.");
      return;
    }

    setMicError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError("Your browser does not support microphone diagnostics.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      micStreamRef.current = stream;
      const audioTrack = stream.getAudioTracks()[0];
      setMicLabel(audioTrack?.label || "Default Microphone");

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        micAudioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (!micStreamRef.current) return;
          analyser.getByteTimeDomainData(dataArray);
          let peak = 0;
          for (let i = 0; i < dataArray.length; i++) {
            const dev = Math.abs(dataArray[i] - 128) / 128;
            if (dev > peak) peak = dev;
          }
          const pct = Math.min(100, Math.round(peak * 220));
          setMicLevel(pct);
          if (pct >= 12) {
            setMicVerified(true);
          }
          micRafRef.current = requestAnimationFrame(tick);
        };
        micRafRef.current = requestAnimationFrame(tick);
      }

      setMicActive(true);
    } catch (err) {
      stopMicTest();
      const name = String(err?.name || "");
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setMicError("Microphone permission denied. Please allow mic access in browser settings.");
      } else if (name === "NotFoundError") {
        setMicError("No microphone detected on this device.");
      } else {
        setMicError(err?.message || "Unable to access microphone.");
      }
    }
  };

  const handleTestSpeaker = () => {
    triggerHaptic(12);
    const ok = playTestTone();
    if (!ok) {
      setSpeakerStatus("error");
      return;
    }
    setSpeakerStatus("playing");
    if (speakerTimerRef.current) clearTimeout(speakerTimerRef.current);
    speakerTimerRef.current = setTimeout(() => {
      setSpeakerStatus("played");
    }, 750);
  };

  const handleToggleCameraTest = async () => {
    triggerHaptic(12);
    if (cameraActive) {
      stopCameraTest();
      return;
    }
    if (isInActiveCall) {
      setCameraError("Pause camera testing while a call is active.");
      return;
    }

    setCameraError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Your browser does not support camera diagnostics.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      camStreamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      const settings = track?.getSettings?.() || {};
      const dims =
        settings.width && settings.height ? ` (${settings.width}×${settings.height})` : "";
      setCameraMeta(`${track?.label || "Front Camera"}${dims}`);
      setCameraActive(true);
    } catch (err) {
      stopCameraTest();
      const name = String(err?.name || "");
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setCameraError("Camera permission denied. Allow camera access in browser settings.");
      } else if (name === "NotReadableError") {
        setCameraError("Camera is currently in use by another tab or app.");
      } else if (name === "NotFoundError") {
        setCameraError("No camera detected on this device.");
      } else {
        setCameraError(err?.message || "Unable to start camera preview.");
      }
    }
  };

  return (
    <div className="p-4 rounded-2xl bg-[#090b1c] border border-white/10 space-y-3.5 shadow-xl">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-black text-white">Pre-Call Device &amp; Network Check</h2>
            <p className="text-[10px] text-gray-400">
              Verify audio, camera, and WebRTC relay before going online.
            </p>
          </div>
        </div>
      </div>

      {isInActiveCall && (
        <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>Microphone and camera checks are paused while a live call is active.</span>
        </div>
      )}

      {/* 1. WebRTC & TURN Network Status */}
      <div className="p-3 rounded-xl bg-[#0c0d1c] border border-white/10 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Wifi className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="text-xs font-bold text-white">WebRTC &amp; TURN Server</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {networkState.status === "ready" && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold">
                <CheckCircle2 className="w-3 h-3" />
                <span>TURN Ready</span>
              </span>
            )}
            {networkState.status === "stun_only" && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold">
                <AlertTriangle className="w-3 h-3" />
                <span>STUN Only</span>
              </span>
            )}
            {networkState.status === "error" && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[10px] font-bold">
                <XCircle className="w-3 h-3" />
                <span>Check Failed</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                checkWebRtcNetwork();
              }}
              disabled={networkState.status === "checking"}
              className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-bold text-cyan-300 flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3 h-3 ${networkState.status === "checking" ? "animate-spin" : ""}`}
              />
              <span>Re-test</span>
            </button>
          </div>
        </div>

        <p className="text-[11px] text-gray-400 leading-relaxed">
          {networkState.status === "checking"
            ? "Checking server WebRTC ICE/TURN relay configuration..."
            : networkState.message || "Tap Re-test to verify WebRTC network connectivity."}
        </p>

        {networkState.latencyMs !== null && (
          <div className="flex flex-wrap items-center gap-3 text-[10px] font-mono text-gray-400">
            <span>
              Latency: <strong className="text-white">{networkState.latencyMs}ms</strong>
            </span>
            {networkState.provider && (
              <span>
                Provider: <strong className="text-cyan-300 uppercase">{networkState.provider}</strong>
              </span>
            )}
            {networkState.policy && (
              <span>
                Policy: <strong className="text-gray-200">{networkState.policy}</strong>
              </span>
            )}
          </div>
        )}
      </div>

      {/* 2. Microphone Check */}
      <div className="p-3 rounded-xl bg-[#0c0d1c] border border-white/10 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Mic className={`w-4 h-4 shrink-0 ${micActive ? "text-emerald-400" : "text-purple-400"}`} />
            <div className="min-w-0">
              <span className="text-xs font-bold text-white block">Microphone</span>
              {micLabel && (
                <span className="text-[10px] text-gray-400 truncate block">{micLabel}</span>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={isInActiveCall}
            onClick={handleToggleMicTest}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              micActive
                ? "bg-rose-500/20 border border-rose-500/40 text-rose-300"
                : "bg-purple-500/15 border border-purple-500/40 text-purple-300 hover:bg-purple-500/25"
            }`}
          >
            {micActive ? (
              <>
                <Square className="w-3 h-3 fill-current" />
                <span>Stop Mic</span>
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current" />
                <span>Test Mic</span>
              </>
            )}
          </button>
        </div>

        {micActive && (
          <div className="space-y-1">
            <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-cyan-400 to-fuchsia-500 transition-all duration-75"
                style={{ width: `${Math.max(4, micLevel)}%` }}
              />
            </div>
            <p className="text-[10px] text-gray-400 flex items-center justify-between">
              <span>Speak normally — bar should react to your voice.</span>
              {micVerified && (
                <span className="text-emerald-400 font-bold">Voice Detected ✓</span>
              )}
            </p>
          </div>
        )}

        {micError && <p className="text-[11px] text-rose-400">{micError}</p>}
      </div>

      {/* 3. Speaker Check */}
      <div className="p-3 rounded-xl bg-[#0c0d1c] border border-white/10 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Volume2
              className={`w-4 h-4 shrink-0 ${
                speakerStatus === "playing" ? "text-cyan-400 animate-pulse" : "text-amber-400"
              }`}
            />
            <div>
              <span className="text-xs font-bold text-white block">Speaker / Earpiece</span>
              <span className="text-[10px] text-gray-400 block">
                {speakerStatus === "playing"
                  ? "Playing 3-note verification chime..."
                  : speakerStatus === "played"
                  ? "Chime played — make sure your device volume is up."
                  : speakerStatus === "error"
                  ? "Web Audio is unavailable on this browser."
                  : "Play a quick tone to verify audio output."}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleTestSpeaker}
            className="px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/40 hover:bg-amber-500/25 text-amber-300 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Play Tone</span>
          </button>
        </div>
      </div>

      {/* 4. Camera Check */}
      <div className="p-3 rounded-xl bg-[#0c0d1c] border border-white/10 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Camera
              className={`w-4 h-4 shrink-0 ${cameraActive ? "text-emerald-400" : "text-pink-400"}`}
            />
            <div className="min-w-0">
              <span className="text-xs font-bold text-white block">Camera Preview</span>
              <span className="text-[10px] text-gray-400 truncate block">
                {cameraActive && cameraMeta
                  ? cameraMeta
                  : "Preview your lighting and framing privately."}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={isInActiveCall}
            onClick={handleToggleCameraTest}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
              cameraActive
                ? "bg-rose-500/20 border border-rose-500/40 text-rose-300"
                : "bg-pink-500/15 border border-pink-500/40 text-pink-300 hover:bg-pink-500/25"
            }`}
          >
            {cameraActive ? (
              <>
                <Square className="w-3 h-3 fill-current" />
                <span>Stop Cam</span>
              </>
            ) : (
              <>
                <Camera className="w-3.5 h-3.5" />
                <span>Test Cam</span>
              </>
            )}
          </button>
        </div>

        {cameraActive && (
          <div className="relative rounded-xl overflow-hidden border border-white/15 bg-black aspect-video max-h-56 w-full">
            <video
              ref={camVideoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover scale-x-[-1]"
            />
            <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-black/70 border border-emerald-500/40 text-[10px] font-bold text-emerald-300">
              Local Preview Only
            </span>
          </div>
        )}

        {cameraError && <p className="text-[11px] text-rose-400">{cameraError}</p>}
      </div>
    </div>
  );
}

export default DeviceNetworkCheck;

import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  PhoneOff,
  RefreshCw,
  Volume2,
  Volume1,
  Camera,
  Mic,
  MicOff,
  Video,
  VideoOff,
  Flag,
  ShieldAlert,
  EyeOff,
  X,
  Check,
} from "lucide-react";

import { playCallSound, playConnectedSound, playCallEndSound } from "../utils/soundEffects";
import { triggerHaptic } from "../utils/haptics";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";
import { authApi } from "../services/authApi";
import socketService from "../services/socketService";
import { WebRTCManager } from "../services/webrtcService";
import { DEFAULT_APP_AVATAR, resolveAvatarSrc } from "../utils/imageUpload";
import { GoldCoin } from "./CoinIcon";

export default function CallModal({
  callData,
  customerBalance,
  releaseCallLock = null,
  showToast = null,
  onClose,
  onCallEnded,
}) {

  // Safe access to central store methods

  const store = useRoseSparkeStore();

  const notify = showToast;

  const effectiveReleaseLock = releaseCallLock || store?.releaseCallLock;
  const screenProtectionEnabled = Boolean(store?.screenProtectionEnabled);

  const currentUser = store?.currentUser || store?.authUser || null;

  // callData: { user, type: 'voice' | 'video', callEvent? }

  // Decoupled connection states: "calling" -> "ringing" -> "connected"

  const [callState, setCallState] = useState("calling");

  const [duration, setDuration] = useState(0);

  const [isFlipped, setIsFlipped] = useState(false); // camera flip (front: false / back: true)

  const [isSpeaker, setIsSpeaker] = useState(true); // speaker toggle

  const [isMuted, setIsMuted] = useState(false); // microphone mute toggle

  const [isCameraOff, setIsCameraOff] = useState(false); // camera on/off toggle

  const [isExhausted, setIsExhausted] = useState(false);
  const [liveCoins, setLiveCoins] = useState(() =>
    Number.isFinite(Number(customerBalance)) ? Number(customerBalance) : null
  );
  const [remainingSeconds, setRemainingSeconds] = useState(null);

  // Safety / Report Modal state

  const [showSafetyModal, setShowSafetyModal] = useState(false);

  const [selectedReportReason, setSelectedReportReason] = useState(
    "Inappropriate behavior or explicit content"
  );
  const [reportNotes, setReportNotes] = useState("");
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);

  // Live user camera states

  const [cameraActive, setCameraActive] = useState(false);

  const [cameraError, setCameraError] = useState(false);

  // Real-Time WebRTC Media Refs & States

  const localVideoRef = useRef(null);

  const localStreamRef = useRef(null);

  const remoteVideoRef = useRef(null);

  const remoteAudioRef = useRef(null);

  const remoteStreamRef = useRef(null);

  const webrtcManagerRef = useRef(null);

  const [hasRemoteStream, setHasRemoteStream] = useState(false);

  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);

  const [remoteStreamVersion, setRemoteStreamVersion] = useState(0);

  const [isReconnecting, setIsReconnecting] = useState(false);

  const [isMediaShielded, setIsMediaShielded] = useState(false);

  const unshieldTimeoutRef = useRef(null);

  const soundPlayedRef = useRef(false);

  const endedRef = useRef(false);

  const isMutedRef = useRef(isMuted);

  const isCameraOffRef = useRef(isCameraOff);

  const callStateRef = useRef(callState);

  // Real-time call deduction tracking refs

  const billedMinutesRef = useRef(0);

  const billedSecondsRef = useRef(0);

  const serverStartTimeRef = useRef(null);

  const totalCoinsDeductedRef = useRef(0);

  const totalCustomerINRRef = useRef(0);

  const totalHostINRRef = useRef(0);

  const totalAdminINRRef = useRef(0);

  const totalRewardsINRRef = useRef(0);

  const hasInitialMinuteBilledRef = useRef(false);

  const hasStartedServerSessionRef = useRef(false);

  const serverBalanceSyncedRef = useRef(false);

  const lastSyncedMinuteRef = useRef(0);

  const settledSummaryRef = useRef(null);

  const [fallbackCallId] = useState(() => `call_${Date.now()}`);

  const resolvedCallId =
    callData?.id || callData?.callEvent?.callId || fallbackCallId;

  const callSessionRef = useRef(resolvedCallId);

  const resolvedCallIdRef = useRef(resolvedCallId);

  const callLockReleasedRef = useRef(false);

  const terminateCallRef = useRef(null);

  const notifyRef = useRef(notify);

  const callDataRef = useRef(callData);

  const currentUserRef = useRef(currentUser);

  const effectiveReleaseLockRef = useRef(effectiveReleaseLock);

  const onCloseRef = useRef(onClose);

  const storeRef = useRef(store);

  const hasSentEndCallRef = useRef(false);

  const hasInitiatedCallRef = useRef(false);

  const isFlippingCameraRef = useRef(false);

  const isInitializingMediaRef = useRef(false);

  const liveCoinsRef = useRef(liveCoins);

  const awaitingMediaRef = useRef(false);

  const mediaConnectedSentRef = useRef(false);

  useEffect(() => {
    liveCoinsRef.current = liveCoins;
  }, [liveCoins]);

  useEffect(() => {
    if (!serverBalanceSyncedRef.current && Number.isFinite(Number(customerBalance))) {
      setLiveCoins(Number(customerBalance));
    }
  }, [customerBalance]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    isCameraOffRef.current = isCameraOff;
  }, [isCameraOff]);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    resolvedCallIdRef.current = resolvedCallId;
    callSessionRef.current = resolvedCallId;
    lastSyncedMinuteRef.current = 0;
  }, [resolvedCallId]);

  useEffect(() => {
    notifyRef.current = notify;
    callDataRef.current = callData;
    currentUserRef.current = currentUser;
    effectiveReleaseLockRef.current = effectiveReleaseLock;
    onCloseRef.current = onClose;
    storeRef.current = store;
  }, [notify, callData, currentUser, effectiveReleaseLock, onClose, store]);

  // Privacy-Safe System-Generated Unique ID for Dynamic Watermark (Strictly NO Email, NO IP)

  const systemUniqueId = useMemo(() => {
    const code = String(
      currentUser?.userCode || store?.authUser?.userCode || ""
    ).trim();
    if (code) return code;
    const raw = String(
      currentUser?.id ||
      currentUser?._id ||
      store?.authUser?.id ||
      store?.authUser?._id ||
      ""
    );
    const digits = raw.replace(/\D/g, "");
    if (digits.length > 0) return digits.slice(-6);
    return raw ? raw.slice(-6).toUpperCase() : "—";
  }, [currentUser, store?.authUser]);

  const isVideo = callData?.type === "video";

  // Thorough media stream cleanup to immediately turn off camera & microphone hardware privacy LEDs

  const cleanUpMediaStreams = useCallback(() => {
    // Notify signaling peer and server session that call ended
    const hostId = callDataRef.current?.user?.id || callDataRef.current?.user?._id;
    const activeCallId = resolvedCallIdRef.current || callSessionRef.current;
    if (hostId && !hasSentEndCallRef.current) {
      hasSentEndCallRef.current = true;
      socketService.endCall({ to: hostId, callId: activeCallId });
    }
    // Close WebRTC peer connection
    if (webrtcManagerRef.current) {
      webrtcManagerRef.current.close();
      webrtcManagerRef.current = null;
    }
    setIsReconnecting(false);
    // Stop remote media stream tracks
    if (remoteStreamRef.current) {
      try {
        remoteStreamRef.current.getTracks().forEach((track) => {
          try {
            track.stop();
            track.enabled = false;
          } catch {}
        });
      } catch {}
      remoteStreamRef.current = null;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
    setHasRemoteStream(false);
    setHasRemoteVideo(false);
    setRemoteStreamVersion(0);
    // Stop local media stream tracks
    if (localStreamRef.current) {
      try {
        localStreamRef.current.getTracks().forEach((track) => {
          try {
            track.stop();
            track.enabled = false;
          } catch (e) {
            console.warn("Error stopping media track:", e);
          }
        });
      } catch (e) {
        console.warn("Error iterating media tracks:", e);
      }
      localStreamRef.current = null;
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  // Request user camera and microphone stream with robust fallback

  const initUserMedia = useCallback(
    async (facingMode = "user", { initiateCall = true } = {}) => {
      if (isInitializingMediaRef.current) return;
      const activeUser = currentUserRef.current;
      const activeCallData = callDataRef.current;
      const callerId = activeUser?.id || activeUser?._id;
      const hostId = activeCallData?.user?.id || activeCallData?.user?._id;
      if (!callerId || !hostId) {
        notifyRef.current?.(
          "A signed-in caller and a valid host are required to start a call.",
          "error"
        );
        onCloseRef.current?.();
        return;
      }

      isInitializingMediaRef.current = true;
      try {
      const abortBeforeConnect = (msg) => {
        if (endedRef.current) return;
        notifyRef.current?.(msg, "error");
        terminateCallRef.current?.(false);
      };

      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        if (isVideo) {
          setCameraActive(false);
          setCameraError(true);
        }
        if (initiateCall && !hasInitiatedCallRef.current) {
          abortBeforeConnect("Camera and microphone access require a supported HTTPS browser.");
        }
        return;
      }

      const existingAudioTrack =
        localStreamRef.current?.getAudioTracks?.().find((t) => t.readyState === "live") || null;

      // Stop previous video tracks (keep live audio track when only retrying camera mid-call)
      if (localStreamRef.current) {
        if (!initiateCall && existingAudioTrack) {
          localStreamRef.current.getVideoTracks().forEach((t) => {
            try {
              t.stop();
            } catch {}
          });
        } else {
          localStreamRef.current.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {}
          });
          localStreamRef.current = null;
        }
      }

      let stream = null;
      let acquiredAudioOnlyFallback = false;

      try {
        if (isVideo) {
          if (!initiateCall && existingAudioTrack) {
            try {
              const videoOnly = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: facingMode } },
                audio: false,
              });
              const vTrack = videoOnly.getVideoTracks()[0];
              if (vTrack) {
                stream = new MediaStream([existingAudioTrack, vTrack]);
              }
            } catch {
              try {
                const videoOnlyBasic = await navigator.mediaDevices.getUserMedia({
                  video: true,
                  audio: false,
                });
                const vTrack = videoOnlyBasic.getVideoTracks()[0];
                if (vTrack) {
                  stream = new MediaStream([existingAudioTrack, vTrack]);
                }
              } catch {}
            }
          } else {
            // Attempt 1: Video with requested facingMode + Audio
            try {
              stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: facingMode } },
                audio: true,
              });
            } catch (err1) {
              console.warn("Attempt 1 (Video+Audio) failed, trying fallbacks:", err1);
              try {
                // Attempt 2: Video only with facingMode
                stream = await navigator.mediaDevices.getUserMedia({
                  video: { facingMode: { ideal: facingMode } },
                  audio: false,
                });
              } catch {
                try {
                  // Attempt 3: Direct basic video fallback
                  stream = await navigator.mediaDevices.getUserMedia({
                    video: true,
                    audio: false,
                  });
                } catch {
                  // Attempt 4: Audio-only fallback so call isn't dead if only camera is unavailable
                  try {
                    stream = await navigator.mediaDevices.getUserMedia({
                      video: false,
                      audio: true,
                    });
                    acquiredAudioOnlyFallback = Boolean(stream?.getAudioTracks?.().length);
                  } catch {}
                }
              }
            }
          }
        } else {
          // Audio call: Request audio track
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: true,
              video: false,
            });
          } catch (audioErr) {
            console.warn("Audio call microphone access error:", audioErr);
          }
        }
      } catch (generalErr) {
        console.warn("getUserMedia failed completely:", generalErr);
      }

      // If call ended while waiting on permission prompt, release hardware immediately
      if (endedRef.current) {
        if (stream) {
          stream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {}
          });
        }
        return;
      }

      if (!stream) {
        if (isVideo) {
          setCameraActive(false);
          setCameraError(true);
        }
        if (initiateCall && !hasInitiatedCallRef.current) {
          abortBeforeConnect(
            isVideo
              ? "Camera/Microphone permission is required to place a video call."
              : "Microphone permission is required to place an audio call."
          );
        } else {
          notifyRef.current?.("Unable to access camera. Please check browser permissions.", "warning");
        }
        return;
      }

      localStreamRef.current = stream;
      if (isMutedRef.current) {
        stream.getAudioTracks().forEach((t) => (t.enabled = false));
      }
      if (isCameraOffRef.current) {
        stream.getVideoTracks().forEach((t) => (t.enabled = false));
      }

      const hasVideoTrack = stream.getVideoTracks().length > 0;
      if (isVideo) {
        setCameraActive(hasVideoTrack);
        setCameraError(!hasVideoTrack || acquiredAudioOnlyFallback);
        if (hasVideoTrack && localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
          localVideoRef.current.onloadedmetadata = () => {
            localVideoRef.current?.play().catch(() => {});
          };
          try {
            await localVideoRef.current.play();
          } catch (playErr) {
            console.warn("Autoplay error on camera video element:", playErr);
          }
        }
      }

      if (!initiateCall || hasInitiatedCallRef.current) {
        if (webrtcManagerRef.current) {
          webrtcManagerRef.current.localStream = stream;
          const vTrack = stream.getVideoTracks()[0];
          if (vTrack) {
            await webrtcManagerRef.current
              .replaceTrack(vTrack, { renegotiateIfNeeded: true })
              .catch(() => {});
          }
        }
        return;
      }

      // Initialize WebRTC with backend-served TURN/STUN config and send SDP Offer to host
      if (webrtcManagerRef.current && hostId) {
        try {
          await webrtcManagerRef.current.initPeerConnectionWithTurn(hostId, stream, {
            isInitiator: true,
            callId: resolvedCallIdRef.current,
          });
          if (endedRef.current || !webrtcManagerRef.current) return;
          const offer = await webrtcManagerRef.current.createOffer();
          if (endedRef.current) return;
          hasInitiatedCallRef.current = true;
          socketService.initiateCall({
            toHostId: hostId,
            callerId,
            callerName: activeUser?.nickname || activeUser?.name || "",
            callerAvatar: DEFAULT_APP_AVATAR,
            callType: activeCallData.type,
            offer,
            callId: resolvedCallIdRef.current,
          });
        } catch (rtcErr) {
          console.warn("[WebRTC] Offer initiation failed:", rtcErr?.message || rtcErr);
          abortBeforeConnect("Unable to establish call connection. Please try again.");
        }
      }
      } finally {
        isInitializingMediaRef.current = false;
      }
    },
    [isVideo]
  );

  // WebRTC Signaling & Socket Event Subscriptions

  const callerId = currentUser?.id || currentUser?._id;

  useEffect(() => {
    endedRef.current = false;
    hasSentEndCallRef.current = false;
    hasInitiatedCallRef.current = false;
    awaitingMediaRef.current = false;
    mediaConnectedSentRef.current = false;
    const signalMediaConnectedOnce = () => {
      if (mediaConnectedSentRef.current || endedRef.current) return;
      const cid = resolvedCallIdRef.current || callSessionRef.current;
      if (!cid) return;
      mediaConnectedSentRef.current = true;
      socketService.emitMediaConnected({ callId: cid });
    };
    // Connect only an authenticated caller.
    const activeUser = currentUserRef.current;
    const activeCallerId = activeUser?.id || activeUser?._id || callerId;
    if (!activeCallerId) {
      notifyRef.current?.("Please sign in before starting a call.", "error");
      onCloseRef.current?.();
      return undefined;
    }
    socketService.connect(activeUser);
    // 2. Initialize WebRTC Manager
    const webrtc = new WebRTCManager({
      isInitiator: true,
      callId: resolvedCallIdRef.current,
      onRemoteStream: (stream, track) => {
        remoteStreamRef.current = stream;
        const hasLiveVideo = Boolean(
          stream?.getVideoTracks?.().some((t) => t.readyState === "live")
        );
        setHasRemoteStream(true);
        setHasRemoteVideo(hasLiveVideo);
        setRemoteStreamVersion((v) => v + 1);

        if (track && track.kind === "video") {
          track.onunmute = () => {
            setHasRemoteVideo(true);
            setRemoteStreamVersion((v) => v + 1);
            if (remoteVideoRef.current) {
              remoteVideoRef.current.muted = true;
              if (remoteVideoRef.current.srcObject !== stream) {
                remoteVideoRef.current.srcObject = stream;
              }
              remoteVideoRef.current.play().catch(() => {});
            }
          };
        }

        if (remoteVideoRef.current) {
          // Keep <video> muted because dedicated <audio ref={remoteAudioRef}> plays audio cleanly without echo
          remoteVideoRef.current.muted = true;
          if (remoteVideoRef.current.srcObject !== stream) {
            remoteVideoRef.current.srcObject = stream;
          }
          remoteVideoRef.current.play().catch(() => {});
        }
        if (remoteAudioRef.current) {
          if (remoteAudioRef.current.srcObject !== stream) {
            remoteAudioRef.current.srcObject = stream;
          }
          remoteAudioRef.current.play().catch(() => {});
        }
      },
      onConnectionStateChange: (state) => {
        if (state === "connected" && !endedRef.current) {
          signalMediaConnectedOnce();
          setCallState("connected");
          setIsReconnecting(false);
          if (!soundPlayedRef.current) {
            soundPlayedRef.current = true;
            playConnectedSound();
            triggerHaptic([15, 60, 20]);
          }
        }
      },
      onReconnectingChange: (reconnecting) => {
        if (!endedRef.current) {
          setIsReconnecting(Boolean(reconnecting));
        }
      },
      onFatalDisconnect: (reason) => {
        if (endedRef.current) return;
        notifyRef.current?.(reason || "Network connection lost.", "warning");
        terminateCallRef.current?.(false);
      },
    });
    webrtcManagerRef.current = webrtc;
    // 3. Signaling Event Handlers
    const matchesCurrentCallId = (data) => {
      if (!data?.callId || !resolvedCallIdRef.current) return true;
      return String(data.callId) === String(resolvedCallIdRef.current);
    };
    const handleCallAccepted = (data) => {
      if (!matchesCurrentCallId(data)) return;
      if (data?.answer && webrtcManagerRef.current) {
        webrtcManagerRef.current.handleAnswer(data.answer);
      }
      if (data?.awaitingMedia === true) {
        awaitingMediaRef.current = true;
        const alreadyLive =
          webrtcManagerRef.current?.pc?.connectionState === "connected";
        if (alreadyLive) {
          signalMediaConnectedOnce();
          setCallState("connected");
          if (!soundPlayedRef.current) {
            soundPlayedRef.current = true;
            playConnectedSound();
            triggerHaptic([15, 60, 20]);
          }
        } else {
          setCallState("connecting");
        }
        return;
      }
      if (typeof data?.serverStartTime === "number" && Number.isFinite(data.serverStartTime)) {
        serverStartTimeRef.current = data.serverStartTime;
      }
      setCallState("connected");
      if (!soundPlayedRef.current) {
        soundPlayedRef.current = true;
        playConnectedSound();
        triggerHaptic([15, 60, 20]);
      }
    };
    const handleCallRejected = (data) => {
      if (!matchesCurrentCallId(data)) return;
      triggerHaptic([30, 80, 40]);
      const reasonText = String(data?.reason || "");
      const hostWasBusy =
        data?.code === "HOST_BUSY" ||
        reasonText.toLowerCase().includes("busy") ||
        reasonText.toLowerCase().includes("another call");
      notifyRef.current?.(reasonText || "Host is busy or declined the call.", "warning");
      terminateCallRef.current?.(false, { wasHostBusy: hostWasBusy });
    };
    const handleIceCandidate = (data) => {
      if (!matchesCurrentCallId(data)) return;
      if (data?.candidate && webrtcManagerRef.current) {
        webrtcManagerRef.current.addIceCandidate(data.candidate);
      }
    };
    const handleRenegotiateOffer = (data) => {
      if (!matchesCurrentCallId(data)) return;
      if (data?.offer && webrtcManagerRef.current) {
        webrtcManagerRef.current.handleRenegotiateOffer(data.offer);
      }
    };
    const handleRenegotiateAnswer = (data) => {
      if (!matchesCurrentCallId(data)) return;
      if (data?.answer && webrtcManagerRef.current) {
        webrtcManagerRef.current.handleRenegotiateAnswer(data.answer);
      }
    };
    const handleCallEnded = (data) => {
      if (!matchesCurrentCallId(data)) return;
      notifyRef.current?.("Host ended the call.", "info");
      terminateCallRef.current?.(false);
    };
    const handleCallUnavailable = (data) => {
      if (!matchesCurrentCallId(data)) return;
      const msg = data?.message || data?.reason || "The host is unavailable. Please try again later.";
      const hostWasBusy =
        data?.code === "HOST_BUSY" ||
        String(msg).toLowerCase().includes("busy") ||
        String(msg).toLowerCase().includes("another call");
      notifyRef.current?.(msg, "warning");
      terminateCallRef.current?.(false, { wasHostBusy: hostWasBusy });
    };
    const handleForceDisconnect = (data) => {
      if (!matchesCurrentCallId(data)) return;
      const isBalanceExhausted =
        !data?.reason || data?.reason === "insufficient_balance";
      notifyRef.current?.(
        data?.message ||
          (isBalanceExhausted
            ? "Call ended: Insufficient balance."
            : "Call ended by server."),
        isBalanceExhausted ? "warning" : "error"
      );
      if (isBalanceExhausted) {
        setIsExhausted(true);
      }
      terminateCallRef.current?.(isBalanceExhausted);
    };
    const handleBalanceUpdated = (data) => {
      if (!matchesCurrentCallId(data)) return;
      serverBalanceSyncedRef.current = true;
      if (typeof data?.totalDeducted === "number") {
        totalCoinsDeductedRef.current = data.totalDeducted;
      } else if (typeof data?.coinsDeducted === "number" && data?.minuteIndex === 1) {
        totalCoinsDeductedRef.current = data.coinsDeducted;
      }
      if (typeof data?.totalNetSpentINR === "number" && Number.isFinite(data.totalNetSpentINR)) {
        totalCustomerINRRef.current = Number(data.totalNetSpentINR.toFixed(2));
      } else if (
        typeof data?.minuteNetINR === "number" &&
        Number.isFinite(data.minuteNetINR) &&
        typeof data?.minuteIndex === "number" &&
        data.minuteIndex > lastSyncedMinuteRef.current
      ) {
        totalCustomerINRRef.current = Number(
          (totalCustomerINRRef.current + data.minuteNetINR).toFixed(2)
        );
      }
      if (typeof data?.hostEarningsRupees === "number" && Number.isFinite(data.hostEarningsRupees)) {
        totalHostINRRef.current = Number(data.hostEarningsRupees.toFixed(2));
      }
      if (typeof data?.adminCommissionRupees === "number" && Number.isFinite(data.adminCommissionRupees)) {
        totalAdminINRRef.current = Number(data.adminCommissionRupees.toFixed(2));
      }
      if (typeof data?.rewardsRupees === "number" && Number.isFinite(data.rewardsRupees)) {
        totalRewardsINRRef.current = Number(data.rewardsRupees.toFixed(2));
      }
      if (typeof data?.billedSeconds === "number" && data.billedSeconds > 0) {
        billedSecondsRef.current = Math.max(billedSecondsRef.current, Math.floor(data.billedSeconds));
        billedMinutesRef.current = Number((billedSecondsRef.current / 60).toFixed(2));
      } else if (typeof data?.minuteIndex === "number" && data.minuteIndex > 0) {
        lastSyncedMinuteRef.current = Math.max(lastSyncedMinuteRef.current, data.minuteIndex);
        billedMinutesRef.current = Math.max(billedMinutesRef.current, data.minuteIndex);
      }
      if (typeof data?.serverStartTime === "number" && Number.isFinite(data.serverStartTime)) {
        serverStartTimeRef.current = data.serverStartTime;
      }
      if (callStateRef.current !== "connected" && !endedRef.current) {
        setCallState("connected");
        if (!soundPlayedRef.current) {
          soundPlayedRef.current = true;
          playConnectedSound();
          triggerHaptic([15, 60, 20]);
        }
      }
      if (typeof data?.elapsedSeconds === "number" && Number.isFinite(data.elapsedSeconds)) {
        setDuration(Math.max(0, Math.floor(data.elapsedSeconds)));
      }
      if (typeof data?.remainingSeconds === "number" && Number.isFinite(data.remainingSeconds)) {
        setRemainingSeconds(Math.max(0, Math.floor(data.remainingSeconds)));
      }
      if (typeof data?.currentBalance === "number") {
        setLiveCoins(data.currentBalance);
        if (storeRef.current?.setUserBalance) {
          storeRef.current.setUserBalance(data.currentBalance);
        }
      }
    };
    const handleCallSettled = (data) => {
      if (
        data?.callId &&
        resolvedCallIdRef.current &&
        String(data.callId) !== String(resolvedCallIdRef.current)
      ) {
        return;
      }
      serverBalanceSyncedRef.current = true;
      settledSummaryRef.current = data;
      if (typeof data?.billedSeconds === "number") {
        billedSecondsRef.current = data.billedSeconds;
      }
      if (typeof data?.billedMinutes === "number") {
        billedMinutesRef.current = data.billedMinutes;
      }
      if (typeof data?.coinsDeducted === "number") {
        totalCoinsDeductedRef.current = data.coinsDeducted;
      }
      if (typeof data?.netBilledRupees === "number") {
        totalCustomerINRRef.current = data.netBilledRupees;
      }
      if (typeof data?.hostEarningsRupees === "number") {
        totalHostINRRef.current = data.hostEarningsRupees;
      }
      if (typeof data?.adminCommissionRupees === "number") {
        totalAdminINRRef.current = data.adminCommissionRupees;
      }
      if (typeof data?.rewardsRupees === "number") {
        totalRewardsINRRef.current = data.rewardsRupees;
      }
      if (
        typeof data?.callerRemainingBalance === "number" &&
        storeRef.current?.setUserBalance
      ) {
        storeRef.current.setUserBalance(data.callerRemainingBalance);
      }
    };
    socketService.on("call:accepted", handleCallAccepted);
    socketService.on("call:rejected", handleCallRejected);
    socketService.on("webrtc:ice-candidate", handleIceCandidate);
    socketService.on("webrtc:renegotiate-offer", handleRenegotiateOffer);
    socketService.on("webrtc:renegotiate-answer", handleRenegotiateAnswer);
    socketService.on("call:ended", handleCallEnded);
    socketService.on("call:unavailable", handleCallUnavailable);
    socketService.on("call:force-disconnect", handleForceDisconnect);
    socketService.on("call:balance-updated", handleBalanceUpdated);
    socketService.on("call:settled", handleCallSettled);
    return () => {
      socketService.off("call:accepted", handleCallAccepted);
      socketService.off("call:rejected", handleCallRejected);
      socketService.off("webrtc:ice-candidate", handleIceCandidate);
      socketService.off("webrtc:renegotiate-offer", handleRenegotiateOffer);
      socketService.off("webrtc:renegotiate-answer", handleRenegotiateAnswer);
      socketService.off("call:ended", handleCallEnded);
      socketService.off("call:unavailable", handleCallUnavailable);
      socketService.off("call:force-disconnect", handleForceDisconnect);
      socketService.off("call:balance-updated", handleBalanceUpdated);
      socketService.off("call:settled", handleCallSettled);
    };
  }, [callerId]);

  // Initialize media on mount

  useEffect(() => {
    const timer = setTimeout(() => {
      initUserMedia(isVideo ? "user" : undefined);
    }, 0);
    return () => {
      clearTimeout(timer);
      cleanUpMediaStreams();
    };
  }, [isVideo, initUserMedia, cleanUpMediaStreams]);

  // Ensure video element plays when camera becomes active or ref attaches

  useEffect(() => {
    if (cameraActive && localStreamRef.current && localVideoRef.current && !isCameraOff) {
      localVideoRef.current.srcObject = localStreamRef.current;
      localVideoRef.current.play().catch(() => {});
    }
  }, [cameraActive, isCameraOff]);

  // Callback ref to attach remote video stream immediately upon mount
  const attachRemoteVideo = useCallback((element) => {
    remoteVideoRef.current = element;
    if (element && remoteStreamRef.current) {
      element.muted = true;
      if (element.srcObject !== remoteStreamRef.current) {
        element.srcObject = remoteStreamRef.current;
      }
      element.play().catch(() => {});
    }
  }, []);

  // Ensure remote video element plays when remote stream attaches or updates

  useEffect(() => {
    if (hasRemoteStream && remoteStreamRef.current && remoteVideoRef.current) {
      remoteVideoRef.current.muted = true;
      if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
      }
      remoteVideoRef.current.play().catch(() => {});
    }
  }, [hasRemoteStream, hasRemoteVideo, remoteStreamVersion]);

  // Handle camera flip toggle (Front <-> Back) without tearing down audio or re-emitting call:initiate

  const handleFlipCamera = async () => {
    if (isCameraOff || !isVideo || isFlippingCameraRef.current) return;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      notifyRef.current?.("Camera switching is not supported on this device.", "warning");
      return;
    }

    isFlippingCameraRef.current = true;
    triggerHaptic(10);
    const nextFlipped = !isFlipped;
    const prevFacing = isFlipped ? "environment" : "user";
    const nextFacing = nextFlipped ? "environment" : "user";

    const existingStream = localStreamRef.current;
    const existingAudioTracks = existingStream ? existingStream.getAudioTracks() : [];

    // Release active video tracks before opening the alternate lens (mobile hardware lock fix)
    if (existingStream) {
      existingStream.getVideoTracks().forEach((oldTrack) => {
        try {
          oldTrack.stop();
        } catch {}
      });
    }

    const requestCameraStream = async (facing) => {
      try {
        return await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: facing } },
          audio: false,
        });
      } catch {
        return await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing } },
          audio: false,
        });
      }
    };

    try {
      const newVideoStream = await requestCameraStream(nextFacing);
      const newVideoTrack = newVideoStream.getVideoTracks()[0];
      if (!newVideoTrack) {
        newVideoStream.getTracks().forEach((track) => track.stop());
        throw new Error("No video track returned for camera flip.");
      }

      if (endedRef.current) {
        newVideoStream.getTracks().forEach((track) => track.stop());
        return;
      }

      newVideoTrack.enabled = !isCameraOffRef.current;
      const combinedStream = new MediaStream([...existingAudioTracks, newVideoTrack]);
      localStreamRef.current = combinedStream;
      if (webrtcManagerRef.current) {
        webrtcManagerRef.current.localStream = combinedStream;
        await webrtcManagerRef.current.replaceTrack(newVideoTrack).catch(() => {});
      }

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = combinedStream;
        localVideoRef.current.play().catch(() => {});
      }

      setIsFlipped(nextFlipped);
      setCameraActive(true);
      setCameraError(false);
    } catch (flipErr) {
      console.warn("[CallModal] Failed to flip camera mid-call:", flipErr);
      notifyRef.current?.("Unable to switch camera. Restoring previous camera.", "warning");
      try {
        const restoreStream = await requestCameraStream(prevFacing);
        if (endedRef.current) {
          restoreStream.getTracks().forEach((track) => {
            try {
              track.stop();
            } catch {}
          });
          return;
        }
        const restoredTrack = restoreStream.getVideoTracks()[0];
        if (restoredTrack) {
          restoredTrack.enabled = !isCameraOffRef.current;
          const combined = new MediaStream([...existingAudioTracks, restoredTrack]);
          localStreamRef.current = combined;
          if (webrtcManagerRef.current) {
            webrtcManagerRef.current.localStream = combined;
            await webrtcManagerRef.current.replaceTrack(restoredTrack).catch(() => {});
          }
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = combined;
            localVideoRef.current.play().catch(() => {});
          }
          setCameraActive(true);
          setCameraError(false);
        } else {
          restoreStream.getTracks().forEach((track) => {
            try {
              track.stop();
            } catch {}
          });
          setCameraActive(false);
          setCameraError(true);
        }
      } catch {
        setCameraActive(false);
        setCameraError(true);
      }
    } finally {
      isFlippingCameraRef.current = false;
    }
  };

  // Handle microphone mute toggle

  const handleToggleMute = () => {
    triggerHaptic(10);
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !nextMuted;
      });
    }
  };

  // Handle camera on/off toggle (video call)

  const handleToggleCamera = () => {
    triggerHaptic(10);
    const nextCameraOff = !isCameraOff;
    setIsCameraOff(nextCameraOff);
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((track) => {
        track.enabled = !nextCameraOff;
      });
    }
  };

  // Handle speaker toggle (High Sound / Loudspeaker vs Normal Sound - audio plays via remoteAudioRef only to prevent echo)

  const handleToggleSpeaker = () => {
    triggerHaptic(10);
    const nextSpeaker = !isSpeaker;
    setIsSpeaker(nextSpeaker);
    if (remoteVideoRef.current) {
      if (remoteAudioRef.current) {
        remoteVideoRef.current.muted = true;
      } else {
        remoteVideoRef.current.muted = false;
        remoteVideoRef.current.volume = nextSpeaker ? 1.0 : 0.75;
      }
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = false;
      remoteAudioRef.current.volume = nextSpeaker ? 1.0 : 0.75;
      if (typeof remoteAudioRef.current.setSinkId === "function") {
        navigator.mediaDevices?.enumerateDevices?.().then((devices) => {
          const outputs = devices.filter((d) => d.kind === "audiooutput");
          const target = nextSpeaker
            ? outputs.find((d) => d.label.toLowerCase().includes("speaker"))
            : outputs.find((d) => d.label.toLowerCase().includes("earpiece") || d.label.toLowerCase().includes("receiver")) || outputs[0];
          if (target && target.deviceId) {
            remoteAudioRef.current.setSinkId(target.deviceId).catch(() => {});
          }
        }).catch(() => {});
      }
    }
  };

  // 1. Initial Connection Sequence: "calling" -> "ringing"

  useEffect(() => {
    playCallSound();
    // Transition from "calling" to "ringing" after realistic dial tone (1.2s)
    const ringTimer = setTimeout(() => {
      setCallState((current) => {
        if (current === "calling") {
          playCallSound();
          return "ringing";
        }
        return current;
      });
    }, 1200);
    // Call Timeout: If host does not explicitly answer within 45 seconds while still calling/ringing, release line
    // Do NOT abort "connecting" state where host already accepted and ICE media is handshaking
    const noAnswerTimeout = setTimeout(() => {
      if (
        !endedRef.current &&
        (callStateRef.current === "calling" || callStateRef.current === "ringing")
      ) {
        endedRef.current = true;
        triggerHaptic([30, 80, 40]);
        notifyRef.current?.("Host did not answer. Line freed.", "warning");
        cleanUpMediaStreams();
        const hostId = callDataRef.current?.user?.id || callDataRef.current?.user?._id;
        if (!callLockReleasedRef.current && effectiveReleaseLockRef.current && hostId) {
          callLockReleasedRef.current = true;
          effectiveReleaseLockRef.current(hostId);
        }
        setCallState("ended");
        onCloseRef.current?.();
      }
    }, 45000);
    return () => {
      clearTimeout(ringTimer);
      clearTimeout(noAnswerTimeout);
    };
  }, [cleanUpMediaStreams]);

  // 2. Reactive listener for host answer event from central store

  const activeCallEventId = store?.activeCallEvent?.callId;
  const activeCallStatus = store?.activeCallEvent?.status;

  useEffect(() => {
    if (
      activeCallEventId &&
      resolvedCallIdRef.current &&
      String(activeCallEventId) !== String(resolvedCallIdRef.current)
    ) {
      return;
    }
    if (activeCallStatus === "connected" && callState !== "connected" && !endedRef.current) {
      setCallState("connected");
      if (!soundPlayedRef.current) {
        soundPlayedRef.current = true;
        playConnectedSound();
        triggerHaptic([15, 60, 20]);
      }
    } else if (
      (activeCallStatus === "declined" || activeCallStatus === "rejected") &&
      !endedRef.current
    ) {
      triggerHaptic([30, 80, 40]);
      notifyRef.current?.("Host is busy or declined the call.", "warning");
      terminateCallRef.current?.(false);
    }
  }, [activeCallEventId, activeCallStatus, callState]);

  // Safeguard: Unload / Tab close listeners to release host lock immediately (mount-only so state transitions never abort the call)

  useEffect(() => {
    const releaseActiveHostLock = () => {
      if (!endedRef.current) {
        const hostId = callDataRef.current?.user?.id || callDataRef.current?.user?._id;
        if (!callLockReleasedRef.current && effectiveReleaseLockRef.current && hostId) {
          callLockReleasedRef.current = true;
          effectiveReleaseLockRef.current(hostId);
        }
      }
    };
    const handleUnload = () => {
      cleanUpMediaStreams();
      releaseActiveHostLock();
    };
    window.addEventListener("beforeunload", handleUnload);
    window.addEventListener("pagehide", handleUnload);
    return () => {
      window.removeEventListener("beforeunload", handleUnload);
      window.removeEventListener("pagehide", handleUnload);
      cleanUpMediaStreams();
      releaseActiveHostLock();
    };
  }, [cleanUpMediaStreams]);

  // Blur live media when the page loses focus or becomes hidden.

  // Browser focus events are best-effort privacy signals and cannot detect every recording method.

  // Apply a temporary privacy overlay while the page is inactive.

  useEffect(() => {
    if (!screenProtectionEnabled) {
      setIsMediaShielded(false);
      return;
    }
    const handleBlurOrHidden = () => {
      if (unshieldTimeoutRef.current) clearTimeout(unshieldTimeoutRef.current);
      setIsMediaShielded(true);
    };
    const handleFocusOrVisible = () => {
      if (unshieldTimeoutRef.current) clearTimeout(unshieldTimeoutRef.current);
      // Delay restoring the stream after the page becomes active.
      unshieldTimeoutRef.current = setTimeout(() => {
        if (typeof document !== "undefined" && document.hasFocus() && !document.hidden) {
          setIsMediaShielded(false);
        }
      }, 2000);
    };
    const handleVisibilityChange = () => {
      if (document.hidden || document.visibilityState === "hidden") {
        handleBlurOrHidden();
      } else {
        handleFocusOrVisible();
      }
    };
    window.addEventListener("blur", handleBlurOrHidden);
    window.addEventListener("focus", handleFocusOrVisible);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handleBlurOrHidden);
    return () => {
      if (unshieldTimeoutRef.current) clearTimeout(unshieldTimeoutRef.current);
      window.removeEventListener("blur", handleBlurOrHidden);
      window.removeEventListener("focus", handleFocusOrVisible);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handleBlurOrHidden);
    };
  }, [screenProtectionEnabled]);

  // Start a server-authoritative call session upon connection (idempotent safety nudge).

  useEffect(() => {
    if (callState !== "connected" || hasInitialMinuteBilledRef.current) return;
    hasInitialMinuteBilledRef.current = true;
    const activeCallerId = currentUser?.id || currentUser?._id;
    const hostId = callData?.user?.id || callData?.user?._id;
    const callId = resolvedCallId;
    if (!activeCallerId || !hostId || !callId) {
      notifyRef.current?.(
        "Call setup information is incomplete. The call cannot continue.",
        "error"
      );
      terminateCallRef.current?.(false);
      return;
    }
    if (!hasStartedServerSessionRef.current && !awaitingMediaRef.current) {
      hasStartedServerSessionRef.current = true;
      callSessionRef.current = callId;
      socketService.startCallSession({
        callId,
        callerId: activeCallerId,
        callerName: currentUser?.nickname || currentUser?.name || "",
        hostId,
        hostName: callData?.user?.name || "",
        callType: isVideo ? "video" : "audio",
      });
    }
  }, [callState, callData, currentUser, isVideo, resolvedCallId]);

  // UI duration display timer (billing is strictly server-authoritative via Socket.IO)

  useEffect(() => {
    let interval;
    if (callState === "connected" && !isExhausted) {
      const localStartMs = Date.now();
      interval = setInterval(() => {
        const baseStart = serverStartTimeRef.current || localStartMs;
        const elapsed = Math.max(0, Math.floor((Date.now() - baseStart) / 1000));
        setDuration(elapsed);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [callState, isExhausted]);

  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  const isConnected = callState === "connected";

  // Function to terminate call and finalize server-synced coins & earnings summary

  const terminateCall = useCallback(
    (exhausted = false, { wasHostBusy = false } = {}) => {
      if (endedRef.current) return;
      endedRef.current = true;
      playCallEndSound();
      triggerHaptic(15);
      // Clean up all camera and microphone media stream tracks & WebRTC connection
      cleanUpMediaStreams();
      const targetHostId = callData?.user?.id || callData?.user?._id;
      if (!wasHostBusy && !callLockReleasedRef.current && targetHostId && effectiveReleaseLock) {
        callLockReleasedRef.current = true;
        effectiveReleaseLock(targetHostId);
      }
      const settled = settledSummaryRef.current;
      const isServerSynced = Boolean(settled || serverBalanceSyncedRef.current);
      const finalDurationSeconds =
        typeof settled?.durationSeconds === "number" ? settled.durationSeconds : duration;
      const billedSeconds =
        settled?.billedSeconds ??
        (billedSecondsRef.current > 0 ? billedSecondsRef.current : finalDurationSeconds);
      const billedMinutes =
        settled?.billedMinutes ??
        (billedMinutesRef.current > 0
          ? billedMinutesRef.current
          : Number((billedSeconds / 60).toFixed(2)));
      const coinsDeducted =
        settled?.coinsDeducted ?? (isServerSynced ? totalCoinsDeductedRef.current : 0);
      const customerAmount =
        settled?.netBilledRupees ?? (isServerSynced ? totalCustomerINRRef.current : 0);
      const providerAmount =
        settled?.hostEarningsRupees ?? (isServerSynced ? totalHostINRRef.current : 0);
      const platformAmount =
        settled?.adminCommissionRupees ?? (isServerSynced ? totalAdminINRRef.current : 0);
      const rewardsAmount =
        settled?.rewardsRupees ?? (isServerSynced ? totalRewardsINRRef.current : 0);
      const cashfreeAmount = 0;
      const startingBalance = Number.isFinite(Number(customerBalance))
        ? Number(customerBalance)
        : 0;
      const fallbackRemaining =
        typeof liveCoinsRef.current === "number" && Number.isFinite(liveCoinsRef.current)
          ? liveCoinsRef.current
          : startingBalance;
      const summary = {
        callId: resolvedCallId || null,
        user: callData?.user || null,
        callType: callData?.type,
        duration: formatTime(finalDurationSeconds),
        durationSeconds: finalDurationSeconds,
        billedSeconds,
        billedMinutes,
        coinsDeducted,
        customerAmount,
        providerAmount,
        platformAmount,
        rewardsAmount,
        rewardFundRupees: rewardsAmount,
        cashfreeAmount,
        cashfreeFeeRupees: cashfreeAmount,
        gatewayRupees: cashfreeAmount,
        totalBilledRupees: customerAmount,
        hostEarningsRupees: providerAmount,
        adminCommissionRupees: platformAmount,
        rewardsRupees: rewardsAmount,
        remainingBalance:
          typeof settled?.callerRemainingBalance === "number"
            ? settled.callerRemainingBalance
            : fallbackRemaining,
        isExhausted: exhausted || isExhausted,
        wasHostBusy,
        isConnected,
        alreadyDeducted: isServerSynced,
        serverSynced: isServerSynced,
      };
      if (onCallEnded) {
        onCallEnded(summary);
      }
      onClose();
    },
    [
      resolvedCallId,
      callData,
      isConnected,
      duration,
      customerBalance,
      isExhausted,
      onCallEnded,
      onClose,
      cleanUpMediaStreams,
      effectiveReleaseLock,
    ]
  );

  useEffect(() => {
    terminateCallRef.current = terminateCall;
  }, [terminateCall]);

  const handleEndCall = () => {
    terminateCall(false);
  };

  // Safety / Report handler

  const handleReportAndEndCall = async () => {
    if (isSubmittingReport) return;
    setIsSubmittingReport(true);
    triggerHaptic([30, 80, 40]);

    const reportedUserId = callData?.user?.id || callData?.user?._id;
    let reportedSuccessfully = false;
    let failureMessage = "";

    if (reportedUserId) {
      try {
        const cleanNotes = reportNotes.trim();
        const res = await authApi.reportIncident({
          reportedUserId,
          reason: selectedReportReason,
          notes: cleanNotes
            ? `${cleanNotes} (Live ${isVideo ? "video" : "audio"} call report)`
            : `Live ${isVideo ? "video" : "audio"} call report: ${selectedReportReason}`,
          callId: resolvedCallId || null,
        });
        reportedSuccessfully = Boolean(res?.success !== false);
        if (!reportedSuccessfully) {
          failureMessage = res?.message || "Unable to submit incident report.";
        }
      } catch (err) {
        failureMessage = err?.message || "Unable to submit incident report.";
      }
    } else {
      failureMessage = "Host identifier unavailable for report submission.";
    }

    if (reportedSuccessfully) {
      notify?.("Incident reported. Call ended safely.", "info");
    } else {
      notify?.(
        `Call ended safely, but the report could not be saved: ${failureMessage}`,
        "warning"
      );
    }

    setIsSubmittingReport(false);
    setReportNotes("");
    setShowSafetyModal(false);
    terminateCall(false);
  };

  const hostDisplayName = callData?.user?.name || "Host";
  const hostAvatarSrc = resolveAvatarSrc(callData?.user?.image || callData?.user?.avatar);

  const modalContent = (
    <div className="fixed inset-0 w-screen h-[100dvh] z-[99999999] bg-[#070710] m-0 p-0 overflow-hidden flex flex-col justify-between select-none">
      {/* Hidden audio element for audio call streams */}
      <audio ref={remoteAudioRef} autoPlay playsInline />
      {/* ========================================================*
*          1. AUDIO CALL SCREEN (100% FULLSCREEN)*
*          Shows:*
*          - Safety / Report Flag (top-left)*
*          - Dynamic Call Status ("Calling..." -> "Ringing..." -> "Audio Call") & Timer*
*          - Other person's profile picture + name*
*          - Controls: Mic Mute, Speaker toggle, End Call*
*          ======================================================== */}
      {!isVideo ? (
        <div className="relative w-full h-full flex flex-col justify-between p-6 overflow-hidden">
          {/* Fullscreen Background Ambient Blur */}
          <div className="absolute inset-0 -z-10 overflow-hidden pointer-events-none">
            <img
              src={hostAvatarSrc}
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = DEFAULT_APP_AVATAR;
              }}
              alt={hostDisplayName}
              className="w-full h-full object-cover filter blur-3xl opacity-30 scale-125"
            />
            <div className="absolute inset-0 bg-[#070710]/85" />
          </div>
          {isMediaShielded && (
            <div className="absolute inset-0 z-30 bg-black/98 backdrop-blur-[60px] flex flex-col items-center justify-center p-6 text-center select-none pointer-events-none">
              <div className="w-16 h-16 rounded-full bg-violet-600/20 border border-violet-500/40 flex items-center justify-center mb-3 animate-pulse">
                <EyeOff className="w-8 h-8 text-violet-400" />
              </div>
              <h3 className="text-base font-extrabold text-white tracking-wide">
                Privacy Protection Active
              </h3>
              <p className="text-xs text-gray-400 mt-1 max-w-xs font-sans">
                Call screen blanked while window is inactive. Return to resume.
              </p>
            </div>
          )}
          {/* Top Bar: Safety Flag, Call Status, Timer & Mute Status */}
          <div className="pt-6 px-2 flex items-center justify-between z-10 w-full max-w-md mx-auto">
            {/* Safety / Report Flag Button */}
            <button
              onClick={() => setShowSafetyModal(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-gray-300 hover:text-rose-400 border border-white/15 backdrop-blur-md transition-all text-xs font-medium cursor-pointer"
              title="Report / Safety Incident"
            >
              <Flag className="w-3.5 h-3.5 text-rose-400" />
              <span className="text-[11px] font-medium">Safety</span>
            </button>
            {/* Status & Timer */}
            <div className="flex flex-col items-center justify-center text-center">
              <span className="text-xs font-semibold tracking-wider uppercase text-cyan-400/90 mb-0.5">
                {callState === "calling"
                  ? "Calling..."
                  : callState === "ringing"
                  ? "Ringing..."
                  : callState === "connecting"
                  ? "Connecting Media..."
                  : "Audio Call"}
              </span>
              <div className="text-3xl font-mono font-bold tracking-widest text-white drop-shadow-md">
                {formatTime(duration)}
              </div>
              {isConnected && liveCoins !== null && (
                <div className="mt-1 flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-amber-300">
                  <GoldCoin className="w-3.5 h-3.5 shrink-0" />
                  <span>{liveCoins.toLocaleString("en-IN")}</span>
                  {remainingSeconds !== null && (
                    <span className="text-gray-300 font-mono">
                      • ~{formatTime(remainingSeconds)} left
                    </span>
                  )}
                </div>
              )}
              {isConnected && remainingSeconds !== null && remainingSeconds <= 30 && (
                <div
                  className={`mt-1.5 px-3 py-0.5 rounded-full text-[11px] font-bold animate-pulse border ${
                    remainingSeconds <= 15
                      ? "bg-rose-600/30 border-rose-400/60 text-rose-200"
                      : "bg-amber-500/25 border-amber-400/50 text-amber-200"
                  }`}
                >
                  Low Balance • ~{remainingSeconds}s left
                </div>
              )}
            </div>
            {/* Muted Badge / Spacer */}
            <div className="w-16 flex justify-end">
              {isMuted && (
                <span className="px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/40 text-[10px] text-rose-300 font-semibold animate-pulse">
                  Muted
                </span>
              )}
            </div>
          </div>
          {/* Center Area: Other person's profile picture + name */}
          <div className="flex-1 flex flex-col items-center justify-center z-10 my-4">
            {/* Watermark / Emblem during calling and ringing */}
            {(callState === "calling" || callState === "ringing") && (
              <div className="mb-4 flex flex-col items-center animate-pulse">
                <img
                  src="/rosesparke.logoMain.png"
                  alt="RoseSparke Emblem"
                  className="w-14 h-14 object-contain drop-shadow-[0_0_24px_rgba(244,63,94,0.6)]"
                />
              </div>
            )}
            <div className="relative">
              <div className="absolute -inset-4 rounded-full bg-cyan-500/20 blur-2xl animate-pulse" />
              <div className="relative w-44 h-44 rounded-full overflow-hidden border-4 border-cyan-400/50 shadow-2xl shadow-cyan-950">
                <img
                  src={hostAvatarSrc}
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = DEFAULT_APP_AVATAR;
                  }}
                  alt={hostDisplayName}
                  className={`w-full h-full object-cover transition-all duration-300 ${
                    isMediaShielded ? "filter blur-[60px] brightness-0 scale-105" : ""
                  }`}
                />
              </div>
            </div>
            <h2 className="mt-5 text-2xl font-bold text-white tracking-wide drop-shadow-md">
              {hostDisplayName}
            </h2>
            {isConnected && isReconnecting && (
              <span className="mt-2 px-3 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-[11px] text-amber-300 font-semibold animate-pulse">
                Reconnecting network...
              </span>
            )}
            {isConnected && !isReconnecting && (
              <span className="mt-2 px-3 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-[11px] text-emerald-300 font-semibold">
                ● Live Audio Streaming
              </span>
            )}
          </div>
          {/* Mobile-Optimized Dynamic Floating Watermark for Audio Call */}
          {isConnected && (
            <div className="animate-floating-watermark flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/50 backdrop-blur-md border border-white/20 shadow-[0_4px_16px_rgba(0,0,0,0.7)] pointer-events-none select-none">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="text-[10px] sm:text-[11px] font-mono tracking-widest text-white/80 font-bold drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
                RoseSparke • UID: {systemUniqueId}
              </span>
            </div>
          )}
          {/* Bottom Area: Controls (Mic Mute, Speaker, End Call) */}
          <div className="pb-10 flex items-center justify-center gap-6 sm:gap-8 z-10">
            {/* Mic Mute / Unmute Button */}
            <button
              onClick={handleToggleMute}
              className={`w-14 h-14 rounded-full flex items-center justify-center border transition-all active:scale-95 cursor-pointer backdrop-blur-md ${
                isMuted
                  ? "bg-rose-600/35 text-rose-300 border-rose-500/50 shadow-lg shadow-rose-950/40"
                  : "bg-white/10 text-white border-white/20 hover:bg-white/20"
              }`}
              title={isMuted ? "Unmute Microphone" : "Mute Microphone"}
            >
              {isMuted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
            </button>
            {/* Speaker Button (High Sound / Loudspeaker vs Normal Sound) */}
            <button
              onClick={handleToggleSpeaker}
              className={`w-14 h-14 rounded-full flex items-center justify-center border transition-all active:scale-95 cursor-pointer backdrop-blur-md ${
                isSpeaker
                  ? "bg-cyan-500/25 border-2 border-cyan-400 text-cyan-300 shadow-[0_0_22px_rgba(6,182,212,0.6)]"
                  : "bg-white/10 hover:bg-white/20 text-gray-200 border border-white/25 hover:border-white/40 shadow-md"
              }`}
              title={isSpeaker ? "High Sound (Loudspeaker) • Tap for Normal Sound" : "Normal Sound • Tap for High Sound (Loudspeaker)"}
            >
              {isSpeaker ? <Volume2 className="w-6 h-6 text-cyan-300" /> : <Volume1 className="w-6 h-6 text-gray-200" />}
            </button>
            {/* End Call Button */}
            <button
              onClick={handleEndCall}
              className="w-16 h-16 rounded-full flex items-center justify-center bg-rose-600 hover:bg-rose-500 active:scale-95 text-white shadow-2xl shadow-rose-900/60 transition-all cursor-pointer"
              title="End Call"
            >
              <PhoneOff className="w-7 h-7" />
            </button>
          </div>
        </div>
      ) : (
        /* ========================================================*
*           2. VIDEO CALL SCREEN (100% FULLSCREEN)*
*           Shows:*
*           - 100% Fullscreen Real-Time Remote Video Stream (<video>)*
*           - Safety / Report Flag (top-left)*
*           - Host Name & Dynamic Call Timer*
*           - Picture-in-Picture Local Camera (with Camera Off card)*
*           - Mobile-optimized in-call controls:*
*             * Mic Mute / Unmute*
*             * Camera On / Off*
*             * Camera Flip (front / back)*
*             * Speaker toggle*
*             * End Call*
*           ======================================================== */
        <div className="relative w-full h-full flex flex-col justify-between overflow-hidden">
          {/* Full-Screen 100% Edge-to-Edge Remote Video Feed */}
          <div className="absolute inset-0 -z-10 overflow-hidden bg-black pointer-events-none">
            {/* Real-Time WebRTC Remote Video Stream (muted: audio plays via remoteAudioRef) */}
            <video
              ref={attachRemoteVideo}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover transition-all duration-300 ${
                hasRemoteVideo ? "opacity-100" : "opacity-0"
              } ${isMediaShielded ? "filter blur-[60px] brightness-0 scale-105" : ""}`}
            />
            {/* Avatar fallback displayed before stream attaches */}
            {!hasRemoteVideo && (
              <img
                src={hostAvatarSrc}
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = DEFAULT_APP_AVATAR;
                }}
                alt={hostDisplayName}
                className={`w-full h-full object-cover filter brightness-95 contrast-105 scale-105 animate-[pulse_7s_ease-in-out_infinite] ${
                  isMediaShielded ? "blur-[60px] brightness-0" : ""
                }`}
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/70 pointer-events-none" />
          </div>
          {/* Anti-Screen Record & Mobile Notification Shade Blackout Shield */}
          {isMediaShielded && (
            <div className="absolute inset-0 z-30 bg-black/98 backdrop-blur-[60px] flex flex-col items-center justify-center p-6 text-center select-none pointer-events-none">
              <div className="w-16 h-16 rounded-full bg-violet-600/20 border border-violet-500/40 flex items-center justify-center mb-3 animate-pulse">
                <EyeOff className="w-8 h-8 text-violet-400" />
              </div>
              <h3 className="text-base font-extrabold text-white tracking-wide">
                Privacy Protection Active
              </h3>
              <p className="text-xs text-gray-400 mt-1 max-w-xs font-sans">
                Stream blanked while window is inactive for visual privacy. Return to the call window to resume.
              </p>
            </div>
          )}
          {/* Mobile-Optimized Dynamic Floating Watermark (Forensic Anti-Leak Protection) */}
          {/* Strictly complies with rule: NO email, NO IP address; ONLY App Name and System-Generated Unique ID */}
          {callState === "connected" && (
            <div className="animate-floating-watermark flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/50 backdrop-blur-md border border-white/20 shadow-[0_4px_16px_rgba(0,0,0,0.7)] pointer-events-none select-none">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="text-[10px] sm:text-[11px] font-mono tracking-widest text-white/80 font-bold drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
                RoseSparke • UID: {systemUniqueId}
              </span>
            </div>
          )}
          {/* RoseSparke Emblem watermark during calling / ringing for Video Call */}
          {(callState === "calling" || callState === "ringing" || callState === "connecting") && (
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-20 animate-pulse">
              <img
                src="/rosesparke.logoMain.png"
                alt="RoseSparke Emblem"
                className="w-20 h-20 object-contain drop-shadow-[0_0_30px_rgba(244,63,94,0.7)]"
              />
              <span className="mt-3 px-3 py-1 rounded-full bg-black/60 border border-cyan-400/40 text-xs font-semibold text-cyan-300 shadow-md">
                {callState === "calling"
                  ? "Calling Host..."
                  : callState === "ringing"
                  ? "Ringing..."
                  : "Connecting Media (0 coins charged)..."}
              </span>
            </div>
          )}
          {/* Top Bar: Safety Flag, Host Name, Call Timer & Muted Badge */}
          <div className="pt-6 px-4 flex items-center justify-between z-10 w-full max-w-md mx-auto">
            {/* Safety / Report Flag Button */}
            <button
              onClick={() => setShowSafetyModal(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/60 hover:bg-black/80 active:scale-95 text-gray-300 hover:text-rose-400 border border-white/20 backdrop-blur-md transition-all text-xs font-medium cursor-pointer shadow-lg"
              title="Report / Safety Incident"
            >
              <Flag className="w-3.5 h-3.5 text-rose-400" />
              <span className="text-[11px] font-medium">Safety</span>
            </button>
            {/* Other Person's Name & Call Timer */}
            <div className="flex flex-col items-center justify-center text-center space-y-0.5">
              <span className="text-sm font-semibold text-white drop-shadow-md tracking-wide">
                {hostDisplayName}
              </span>
              <div className="px-3 py-0.5 rounded-full bg-black/60 backdrop-blur-md border border-white/20 text-xl font-mono font-bold tracking-widest text-white shadow-lg">
                {formatTime(duration)}
              </div>
              {isConnected && liveCoins !== null && (
                <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-black/60 backdrop-blur-md border border-white/15 text-[10px] font-semibold text-amber-300 shadow">
                  <GoldCoin className="w-3 h-3 shrink-0" />
                  <span>{liveCoins.toLocaleString("en-IN")}</span>
                  {remainingSeconds !== null && (
                    <span className="text-gray-200 font-mono">
                      • ~{formatTime(remainingSeconds)} left
                    </span>
                  )}
                </div>
              )}
              {isConnected && remainingSeconds !== null && remainingSeconds <= 30 && (
                <div
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold animate-pulse border backdrop-blur-md ${
                    remainingSeconds <= 15
                      ? "bg-rose-600/45 border-rose-400/70 text-rose-100"
                      : "bg-amber-500/35 border-amber-400/60 text-amber-100"
                  }`}
                >
                  Low Balance • ~{remainingSeconds}s left
                </div>
              )}
            </div>
            {/* Muted indicator / Reconnecting / Live Stream Tag */}
            <div className="w-24 flex justify-end">
              {isReconnecting && isConnected ? (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-[10px] text-amber-300 font-semibold backdrop-blur-sm animate-pulse">
                  Reconnecting
                </span>
              ) : isMuted ? (
                <span className="px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/40 text-[10px] text-rose-300 font-semibold backdrop-blur-sm animate-pulse">
                  Muted
                </span>
              ) : hasRemoteStream ? (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-[10px] text-emerald-300 font-semibold backdrop-blur-sm">
                  ● Live
                </span>
              ) : null}
            </div>
          </div>
          {/* Center / Bottom-Right Area: Picture-in-Picture Local User's Camera Feed */}
          <div className="flex-1 relative z-10 pointer-events-none p-4">
            <div
              onClick={() => {
                if (isCameraOff) {
                  handleToggleCamera();
                } else if (!cameraActive) {
                  initUserMedia(isFlipped ? "environment" : "user", { initiateCall: false });
                }
              }}
              className="absolute bottom-4 right-4 w-32 h-44 rounded-2xl overflow-hidden border-2 border-white/30 shadow-2xl bg-black/95 pointer-events-auto cursor-pointer"
              title={
                isCameraOff
                  ? "Camera Off — Tap to activate"
                  : cameraActive
                  ? "Live Camera"
                  : "Tap to activate camera"
              }
            >
              {/* Permanently Mounted Video Element for Real Camera Feed */}
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover transition-transform duration-300 ${
                  cameraActive && !cameraError && !isCameraOff ? "block" : "hidden"
                } ${isFlipped ? "" : "scale-x-[-1]"}`}
              />
              {/* Camera Off State Display */}
              {isCameraOff && (
                <div className="w-full h-full bg-[#110f1e] flex flex-col items-center justify-center p-2 text-center select-none">
                  <div className="w-10 h-10 rounded-full bg-rose-950/60 border border-rose-500/40 flex items-center justify-center mb-1 shadow-md">
                    <VideoOff className="w-5 h-5 text-rose-400" />
                  </div>
                  <span className="text-[10px] font-semibold text-rose-200 leading-tight">
                    Camera Off
                  </span>
                  <span className="text-[8px] text-gray-400 mt-0.5">
                    Tap to turn on
                  </span>
                </div>
              )}
              {/* Graceful Live Fallback when camera is starting, denied, or insecure HTTP context */}
              {!isCameraOff && (!cameraActive || cameraError) && (
                <div className="w-full h-full bg-gradient-to-br from-[#1b1030] to-[#0a0714] flex flex-col items-center justify-center p-2 text-center relative overflow-hidden">
                  <div className="absolute inset-3 border border-white/10 rounded-lg pointer-events-none flex items-center justify-center">
                    <div className="w-1.5 h-1.5 rounded-full bg-purple-400/40" />
                  </div>
                  {cameraError ? (
                    <>
                      <div className="relative mb-1">
                        <div className="w-10 h-10 rounded-full bg-purple-900/40 border border-purple-500/30 flex items-center justify-center">
                          <Camera className="w-5 h-5 text-purple-300 animate-pulse" />
                        </div>
                      </div>
                      <span className="text-[10px] font-semibold text-purple-200 leading-tight">
                        Camera unavailable
                      </span>
                      <span className="text-[8px] text-gray-400 mt-0.5">
                        Tap to retry
                      </span>
                    </>
                  ) : (
                    <>
                      <Camera className="w-6 h-6 text-purple-400 animate-pulse mb-1" />
                      <span className="text-[10px] text-gray-300 leading-tight">
                        Connecting...
                      </span>
                    </>
                  )}
                </div>
              )}
              {/* Local camera label tag */}
              <div className="absolute bottom-1.5 inset-x-0 flex justify-center pointer-events-none">
                <span className="text-[9px] font-medium bg-black/75 px-2 py-0.5 rounded-full text-white/90 backdrop-blur-sm border border-white/10">
                  {isCameraOff ? "Off" : isFlipped ? "Back Cam" : "Front Cam"}
                </span>
              </div>
            </div>
          </div>
          {/* Bottom Area: Controls (Mic Mute, Camera On/Off, Camera Flip, Speaker, End Call) */}
          <div className="pb-10 px-4 flex items-center justify-center gap-2.5 sm:gap-3.5 z-10 w-full max-w-md mx-auto">
            {/* Mic Toggle Button */}
            <button
              onClick={handleToggleMute}
              className={`w-12 h-12 rounded-full flex items-center justify-center border transition-all active:scale-95 cursor-pointer backdrop-blur-md ${
                isMuted
                  ? "bg-rose-600/35 text-rose-300 border-rose-500/50 shadow-lg shadow-rose-950/40"
                  : "bg-black/60 hover:bg-black/80 text-white border-white/20"
              }`}
              title={isMuted ? "Unmute Microphone" : "Mute Microphone"}
            >
              {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
            {/* Camera On / Off Toggle Button */}
            <button
              onClick={handleToggleCamera}
              className={`w-12 h-12 rounded-full flex items-center justify-center border transition-all active:scale-95 cursor-pointer backdrop-blur-md ${
                isCameraOff
                  ? "bg-rose-600/35 text-rose-300 border-rose-500/50 shadow-lg shadow-rose-950/40"
                  : "bg-black/60 hover:bg-black/80 text-white border-white/20"
              }`}
              title={isCameraOff ? "Turn Camera On" : "Turn Camera Off"}
            >
              {isCameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
            </button>
            {/* Camera Flip Button (front / back) */}
            <button
              onClick={handleFlipCamera}
              disabled={isCameraOff}
              className={`w-12 h-12 rounded-full flex items-center justify-center border backdrop-blur-md transition-all active:scale-95 cursor-pointer ${
                isCameraOff
                  ? "bg-black/30 text-gray-600 border-white/10 opacity-50 cursor-not-allowed"
                  : "bg-black/60 hover:bg-black/80 text-white border-white/20"
              }`}
              title="Flip Camera (Front / Back)"
            >
              <RefreshCw
                className={`w-5 h-5 transition-transform duration-300 ${
                  isFlipped ? "rotate-180" : ""
                }`}
              />
            </button>
            {/* Speaker Button (High Sound / Loudspeaker vs Normal Sound) */}
            <button
              onClick={handleToggleSpeaker}
              className={`w-12 h-12 rounded-full flex items-center justify-center border transition-all active:scale-95 cursor-pointer backdrop-blur-md ${
                isSpeaker
                  ? "bg-cyan-500/25 border-2 border-cyan-400 text-cyan-300 shadow-[0_0_22px_rgba(6,182,212,0.6)]"
                  : "bg-black/60 hover:bg-black/80 text-gray-200 border border-white/25 hover:border-white/40 shadow-md"
              }`}
              title={isSpeaker ? "High Sound (Loudspeaker) • Tap for Normal Sound" : "Normal Sound • Tap for High Sound (Loudspeaker)"}
            >
              {isSpeaker ? <Volume2 className="w-5 h-5 text-cyan-300" /> : <Volume1 className="w-5 h-5 text-gray-200" />}
            </button>
            {/* End Call Button */}
            <button
              onClick={handleEndCall}
              className="w-14 h-14 rounded-full flex items-center justify-center bg-rose-600 hover:bg-rose-500 active:scale-95 text-white shadow-2xl shadow-rose-900/60 transition-all cursor-pointer ml-1"
              title="End Call"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
          </div>
        </div>
      )}
      {/* Safety & Incident Report Modal */}
      {showSafetyModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Safety and Incident Report"
          className="fixed inset-0 z-[100000000] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#0f0e1a] border border-white/15 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-rose-950/80 border border-rose-500/40 flex items-center justify-center">
                  <ShieldAlert className="w-4 h-4 text-rose-400" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Safety & Incident Report</h3>
                  <p className="text-[11px] text-gray-400">Host: {hostDisplayName}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={isSubmittingReport}
                onClick={() => setShowSafetyModal(false)}
                aria-label="Close safety report"
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-gray-400 hover:text-white transition-all cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-gray-300 leading-relaxed">
              If this host violated community guidelines or made you feel unsafe, select a reason below. The call will end immediately and a confidential report will be filed.
            </p>
            {/* Reasons Selection (hide video-only reason on audio-only calls) */}
            <div className="space-y-2">
              {[
                "Inappropriate behavior or explicit content",
                "Abusive language or verbal harassment",
                "Commercial scam, extortion or fraud",
                "Underage host or safety concern",
                ...(isVideo ? ["Host was not visible or static image"] : []),
              ].map((reasonOption) => {
                const isSelected = selectedReportReason === reasonOption;
                return (
                  <button
                    key={reasonOption}
                    type="button"
                    disabled={isSubmittingReport}
                    onClick={() => setSelectedReportReason(reasonOption)}
                    className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs transition-all flex items-center justify-between cursor-pointer ${
                      isSelected
                        ? "bg-rose-950/40 border-rose-500/60 text-rose-200 font-medium"
                        : "bg-white/5 border-white/10 text-gray-300 hover:bg-white/10"
                    }`}
                  >
                    <span>{reasonOption}</span>
                    {isSelected && <Check className="w-4 h-4 text-rose-400 shrink-0" />}
                  </button>
                );
              })}
            </div>

            {/* Optional Free-Text Details */}
            <div className="space-y-1">
              <label
                htmlFor="in-call-report-notes"
                className="text-[11px] font-semibold text-gray-300"
              >
                Additional Notes (Optional)
              </label>
              <textarea
                id="in-call-report-notes"
                rows={2}
                maxLength={500}
                disabled={isSubmittingReport}
                value={reportNotes}
                onChange={(e) => setReportNotes(e.target.value)}
                placeholder="Describe what happened..."
                className="w-full resize-none rounded-xl border border-white/10 bg-black/50 px-3 py-2 text-xs text-white placeholder-gray-500 focus:border-rose-500/70 focus:outline-none select-text"
              />
            </div>
            {/* Modal Actions */}
            <div className="pt-2 flex flex-col gap-2">
              <button
                type="button"
                disabled={isSubmittingReport}
                onClick={handleReportAndEndCall}
                className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 active:scale-[0.98] text-white text-xs font-semibold shadow-lg shadow-rose-950/50 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60"
              >
                <ShieldAlert className="w-4 h-4" />
                {isSubmittingReport ? "Submitting Report..." : "Report & End Call Safely"}
              </button>
              <button
                type="button"
                disabled={isSubmittingReport}
                onClick={() => setShowSafetyModal(false)}
                className="w-full py-2 rounded-xl bg-white/10 hover:bg-white/15 text-gray-300 text-xs font-medium transition-all cursor-pointer disabled:opacity-40"
              >
                Cancel & Resume Call
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  // Render directly into document.body to ensure 100% full screen coverage
  if (typeof document !== "undefined") {
    return createPortal(modalContent, document.body);
  }

  return modalContent;
}

/**
 * RoseSparke Host WebRTC Hook
 * Handles local camera/mic stream, camera flip, mute/video toggles,
 * peer connection signaling via WebRTCManager, and remote caller stream routing.
 */

import { useState, useRef, useCallback, useEffect } from "react";
import { triggerHaptic } from "../../utils/haptics";
import { WebRTCManager } from "../../services/webrtcService";
import { routeAudioOutput } from "../../services/host/hostCallService";
import hostSocket from "../../services/host/hostSocket";

export function useHostWebRTC({
  isAudioExperience = false,
  isHostOnline = false,
  activeSection = "calls",
  activeCallStatus = null,
  activeCallId = null,
  onAvailabilityFeedback = null,
  onFatalDisconnect = null,
  onUnmountActiveCall = null,
} = {}) {
  const localVideoRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteCallerVideoRef = useRef(null);
  const remoteCallerStreamRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const hostWebrtcRef = useRef(null);
  const incomingOfferRef = useRef(null);
  const pendingIceCandidatesRef = useRef([]);
  const mediaConnectedCallIdRef = useRef(null);
  const isMountedRef = useRef(true);
  const mediaRequestGenRef = useRef(0);
  const activeCallIdRef = useRef(activeCallId);
  activeCallIdRef.current = activeCallId;
  const activeCallStatusRef = useRef(activeCallStatus);
  activeCallStatusRef.current = activeCallStatus;
  const isHostOnlineRef = useRef(isHostOnline);
  isHostOnlineRef.current = isHostOnline;
  const onUnmountActiveCallRef = useRef(onUnmountActiveCall);
  onUnmountActiveCallRef.current = onUnmountActiveCall;

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraInUseConflict, setCameraInUseConflict] = useState(false);
  const [hasRemoteCallerStream, setHasRemoteCallerStream] = useState(false);
  const [hasRemoteCallerVideo, setHasRemoteCallerVideo] = useState(false);
  const [remoteStreamVersion, setRemoteStreamVersion] = useState(0);
  const [isReconnecting, setIsReconnecting] = useState(false);

  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [isFrontCamera, setIsFrontCamera] = useState(true);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);

  const onAvailabilityFeedbackRef = useRef(onAvailabilityFeedback);
  onAvailabilityFeedbackRef.current = onAvailabilityFeedback;
  const onFatalDisconnectRef = useRef(onFatalDisconnect);
  onFatalDisconnectRef.current = onFatalDisconnect;

  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;
  const isVideoOffRef = useRef(isVideoOff);
  isVideoOffRef.current = isVideoOff;
  const isFrontCameraRef = useRef(isFrontCamera);
  isFrontCameraRef.current = isFrontCamera;

  // Seamlessly replace outgoing video track on active RTCPeerConnection
  const replaceOutgoingVideoTrack = useCallback(async (newVideoTrack) => {
    if (!hostWebrtcRef.current || !newVideoTrack) {
      return;
    }

    try {
      await hostWebrtcRef.current.replaceTrack(newVideoTrack, { renegotiateIfNeeded: true });
    } catch (err) {
      console.warn("[HostWebRTC] Failed to replace outgoing video track:", err);
    }
  }, []);

  // Stop all local camera and microphone tracks immediately
  const stopLocalMedia = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
          track.enabled = false;
        } catch {}
      });
      localStreamRef.current = null;
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    if (hostWebrtcRef.current) {
      hostWebrtcRef.current.localStream = null;
    }
    setCameraActive(false);
    setCameraInUseConflict(false);
  }, []);

  // Initialize and stream host camera and microphone tracks
  const startCamera = useCallback(async (facingOverride, { audioOnlyOverride = null } = {}) => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraActive(false);
      return null;
    }

    const requestGen = ++mediaRequestGenRef.current;
    const isStaleMediaRequest = () =>
      !isMountedRef.current ||
      mediaRequestGenRef.current !== requestGen ||
      (!activeCallStatusRef.current && !isHostOnlineRef.current && audioOnlyOverride === null);

    const stopStreamSafely = (streamToStop) => {
      if (!streamToStop) return;
      streamToStop.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
    };

    const effectiveAudioOnly =
      audioOnlyOverride !== null ? Boolean(audioOnlyOverride) : isAudioExperience;

    const facing = facingOverride !== undefined
      ? (facingOverride ? "user" : "environment")
      : (isFrontCameraRef.current ? "user" : "environment");

    try {
      setCameraInUseConflict(false);
      const existingAudioTrack = localStreamRef.current
        ?.getAudioTracks()
        ?.find((t) => t.readyState === "live");

      // Stop only existing video tracks
      if (localStreamRef.current) {
        localStreamRef.current.getVideoTracks().forEach((vt) => {
          try {
            vt.stop();
          } catch {}
        });
      }

      let newStream = null;
      let missingMicFallback = false;

      // If in Audio Call mode, acquire only audio to avoid holding camera lock
      if (effectiveAudioOnly) {
        if (existingAudioTrack) {
          existingAudioTrack.enabled = !isMutedRef.current;
          newStream = new MediaStream([existingAudioTrack]);
          localStreamRef.current = newStream;
        } else {
          try {
            const acquired = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            if (isStaleMediaRequest()) {
              stopStreamSafely(acquired);
              return null;
            }
            newStream = acquired;
            newStream.getAudioTracks().forEach((at) => {
              at.enabled = !isMutedRef.current;
            });
            localStreamRef.current = newStream;
          } catch {}
        }
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = null;
        }
        setCameraActive(false);
        return localStreamRef.current;
      }

      // If no audio track exists yet, acquire video with facingMode + audio
      if (!existingAudioTrack) {
        try {
          newStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facing } },
            audio: true,
          });
        } catch (err1) {
          if (err1?.name === "NotReadableError") {
            setCameraInUseConflict(true);
            try {
              newStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            } catch {}
          } else {
            try {
              newStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: facing } },
                audio: false,
              });
              missingMicFallback = true;
            } catch {
              try {
                newStream = await navigator.mediaDevices.getUserMedia({
                  video: true,
                  audio: false,
                });
                missingMicFallback = true;
              } catch (err2) {
                if (err2?.name === "NotReadableError") {
                  setCameraInUseConflict(true);
                }
              }
            }
          }
        }
      } else {
        // Audio track already active: re-acquire ONLY video stream seamlessly to preserve call audio
        try {
          const videoOnlyStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facing } },
            audio: false,
          });
          const newVideoTrack = videoOnlyStream.getVideoTracks()[0];
          if (newVideoTrack) {
            newStream = new MediaStream([newVideoTrack, existingAudioTrack]);
          } else {
            stopStreamSafely(videoOnlyStream);
          }
        } catch (err3) {
          if (err3?.name === "NotReadableError") {
            setCameraInUseConflict(true);
          } else {
            try {
              const videoOnlyStream = await navigator.mediaDevices.getUserMedia({
                video: true,
                audio: false,
              });
              const newVideoTrack = videoOnlyStream.getVideoTracks()[0];
              if (newVideoTrack) {
                newStream = new MediaStream([newVideoTrack, existingAudioTrack]);
              } else {
                stopStreamSafely(videoOnlyStream);
              }
            } catch (err4) {
              if (err4?.name === "NotReadableError") {
                setCameraInUseConflict(true);
              }
            }
          }
        }
      }

      if (isStaleMediaRequest()) {
        // Never stop an existingAudioTrack that belongs to an ongoing call; only stop newly acquired tracks
        if (newStream) {
          newStream.getTracks().forEach((t) => {
            if (t !== existingAudioTrack) {
              try {
                t.stop();
              } catch {}
            }
          });
        }
        return null;
      }

      if (newStream) {
        if (missingMicFallback && onAvailabilityFeedbackRef.current) {
          onAvailabilityFeedbackRef.current(
            {
              message: "⚠️ Microphone unavailable. Callers may not hear your audio.",
              type: "offline",
            },
            4500
          );
        }
        localStreamRef.current = newStream;
        newStream.getAudioTracks().forEach((at) => {
          at.enabled = !isMutedRef.current;
        });
        newStream.getVideoTracks().forEach((vt) => {
          vt.enabled = !isVideoOffRef.current;
        });

        const newVideoTrack = newStream.getVideoTracks()[0];
        const hasVideoTrack = Boolean(newVideoTrack);
        setCameraActive(hasVideoTrack);
        if (localVideoRef.current && hasVideoTrack) {
          localVideoRef.current.srcObject = newStream;
          localVideoRef.current.play().catch(() => {});
        }
        if (newVideoTrack) {
          if (hostWebrtcRef.current) {
            hostWebrtcRef.current.localStream = newStream;
          }
          await replaceOutgoingVideoTrack(newVideoTrack);
        }
        return newStream;
      } else {
        setCameraActive(false);
        return null;
      }
    } catch (err) {
      if (err?.name === "NotReadableError") {
        setCameraInUseConflict(true);
      }
      console.warn("Camera preview unavailable or permission denied:", err?.name || err?.message || err);
      setCameraActive(false);
      return null;
    }
  }, [isAudioExperience, replaceOutgoingVideoTrack]);

  // Handle seamless camera flip without dropping call audio
  const handleFlipCamera = useCallback(async () => {
    triggerHaptic(15);
    const nextFront = !isFrontCameraRef.current;
    isFrontCameraRef.current = nextFront;
    setIsFrontCamera(nextFront);
    const nextFacingMode = nextFront ? "user" : "environment";

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return;
    }

    const requestGen = ++mediaRequestGenRef.current;

    try {
      const existingAudioTrack = localStreamRef.current
        ?.getAudioTracks()
        ?.find((t) => t.readyState === "live");

      if (localStreamRef.current) {
        localStreamRef.current.getVideoTracks().forEach((vt) => {
          try {
            vt.stop();
          } catch {}
        });
      }

      let videoOnlyStream = null;
      try {
        videoOnlyStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: nextFacingMode } },
          audio: false,
        });
      } catch {
        videoOnlyStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: nextFacingMode } },
          audio: false,
        });
      }

      if (!isMountedRef.current || mediaRequestGenRef.current !== requestGen) {
        videoOnlyStream?.getTracks?.().forEach((t) => {
          try {
            t.stop();
          } catch {}
        });
        return;
      }

      const newVideoTrack = videoOnlyStream?.getVideoTracks()?.[0];
      if (newVideoTrack) {
        newVideoTrack.enabled = !isVideoOffRef.current;
        const tracks = [newVideoTrack];
        if (existingAudioTrack) tracks.push(existingAudioTrack);
        const combinedStream = new MediaStream(tracks);

        localStreamRef.current = combinedStream;
        setCameraActive(true);

        if (localVideoRef.current) {
          localVideoRef.current.srcObject = combinedStream;
          localVideoRef.current.play().catch(() => {});
        }

        if (hostWebrtcRef.current) {
          hostWebrtcRef.current.localStream = combinedStream;
        }
        await replaceOutgoingVideoTrack(newVideoTrack);
      }

      if (onAvailabilityFeedback) {
        onAvailabilityFeedback({
          message: nextFront
            ? "🔄 Flipped to Front Camera (Selfie View)"
            : "🔄 Flipped to Rear Camera (Environment View)",
          type: "online",
        });
      }
    } catch (err) {
      console.warn("Failed to switch facingMode seamlessly, falling back to full startCamera:", err);
      await startCamera(nextFront);
    }
  }, [startCamera, replaceOutgoingVideoTrack, onAvailabilityFeedback]);

  // Handle microphone mute toggle
  const handleToggleMute = useCallback(() => {
    triggerHaptic(15);
    const nextMuted = !isMutedRef.current;
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);

    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !nextMuted;
      });
    }

    if (onAvailabilityFeedback) {
      onAvailabilityFeedback({
        message: nextMuted ? "🔇 Microphone Muted" : "🎙️ Microphone Unmuted",
        type: nextMuted ? "offline" : "online",
      });
    }
  }, [onAvailabilityFeedback]);

  // Handle camera video on / off toggle
  const handleToggleVideo = useCallback(() => {
    triggerHaptic(15);
    const nextVideoOff = !isVideoOffRef.current;
    isVideoOffRef.current = nextVideoOff;
    setIsVideoOff(nextVideoOff);

    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((track) => {
        track.enabled = !nextVideoOff;
      });
    }

    if (onAvailabilityFeedback) {
      onAvailabilityFeedback({
        message: nextVideoOff
          ? "📷 Camera Paused • Avatar preview active"
          : "🎥 Camera Resumed • Live stream active",
        type: nextVideoOff ? "offline" : "online",
      });
    }
  }, [onAvailabilityFeedback]);

  // Toggle loudspeaker vs normal earpiece
  const handleToggleSpeaker = useCallback(async () => {
    triggerHaptic(15);
    const nextSpeaker = !isSpeakerOn;
    setIsSpeakerOn(nextSpeaker);
    await routeAudioOutput(nextSpeaker, remoteCallerVideoRef.current, remoteAudioRef.current);
  }, [isSpeakerOn]);

  // Ensure media tracks matching the incoming callType are active before answering WebRTC
  const ensureMediaForCall = useCallback(
    async (callType = "video") => {
      const isAudioCall = callType === "audio" || callType === "voice";
      const existing = localStreamRef.current;
      const hasLiveAudio = Boolean(existing?.getAudioTracks?.().some((t) => t.readyState === "live"));
      const hasLiveVideo = Boolean(existing?.getVideoTracks?.().some((t) => t.readyState === "live"));

      if (isAudioCall) {
        if (hasLiveVideo) {
          existing.getVideoTracks().forEach((vt) => {
            try {
              vt.stop();
            } catch {}
          });
          setCameraActive(false);
        }
        if (hasLiveAudio) {
          const audioOnly = new MediaStream(existing.getAudioTracks().filter((t) => t.readyState === "live"));
          localStreamRef.current = audioOnly;
          return audioOnly;
        }
        return await startCamera(undefined, { audioOnlyOverride: true });
      }

      if (hasLiveVideo && hasLiveAudio) {
        return existing;
      }
      return await startCamera(undefined, { audioOnlyOverride: false });
    },
    [startCamera]
  );

  // Setup WebRTC peer connection with backend-served TURN/STUN and generate answer
  const answerWebRTCCall = useCallback(async (callerId, offer, callId = null, callType = "video") => {
    try {
      const mediaStream = await ensureMediaForCall(callType);
      const isAudioCall = callType === "audio" || callType === "voice";
      if (!mediaStream || mediaStream.getTracks().length === 0) {
        throw new Error(
          isAudioCall
            ? "Microphone access is required to accept audio calls."
            : "Camera or microphone access is required to accept calls."
        );
      }

      if (hostWebrtcRef.current) {
        hostWebrtcRef.current.close();
        hostWebrtcRef.current = null;
      }

      const notifyMediaConnected = () => {
        if (callId && mediaConnectedCallIdRef.current !== String(callId)) {
          mediaConnectedCallIdRef.current = String(callId);
          hostSocket.emitMediaConnected({ callId });
        }
      };

      const webrtc = new WebRTCManager({
        isInitiator: false,
        callId,
        onConnectionStateChange: (state) => {
          if (state === "connected") {
            notifyMediaConnected();
          }
        },
        onRemoteStream: (stream, track) => {
          notifyMediaConnected();
          remoteCallerStreamRef.current = stream;
          const hasLiveVideo = Boolean(
            stream?.getVideoTracks?.().some((t) => t.readyState === "live")
          );
          setHasRemoteCallerStream(true);
          setHasRemoteCallerVideo(hasLiveVideo);
          setRemoteStreamVersion((v) => v + 1);

          if (track && track.kind === "video") {
            track.onunmute = () => {
              setHasRemoteCallerVideo(true);
              setRemoteStreamVersion((v) => v + 1);
              if (remoteCallerVideoRef.current) {
                remoteCallerVideoRef.current.muted = true;
                if (remoteCallerVideoRef.current.srcObject !== stream) {
                  remoteCallerVideoRef.current.srcObject = stream;
                }
                remoteCallerVideoRef.current.play().catch(() => {});
              }
            };
          }

          if (remoteCallerVideoRef.current) {
            remoteCallerVideoRef.current.muted = true;
            if (remoteCallerVideoRef.current.srcObject !== stream) {
              remoteCallerVideoRef.current.srcObject = stream;
            }
            remoteCallerVideoRef.current.play().catch(() => {});
          }
          if (remoteAudioRef.current) {
            if (remoteAudioRef.current.srcObject !== stream) {
              remoteAudioRef.current.srcObject = stream;
            }
            remoteAudioRef.current.play().catch(() => {});
          }
        },
        onReconnectingChange: (reconnecting) => {
          setIsReconnecting(Boolean(reconnecting));
          if (reconnecting && onAvailabilityFeedbackRef.current) {
            onAvailabilityFeedbackRef.current(
              { message: "Reconnecting caller network...", type: "offline" },
              3000
            );
          }
        },
        onFatalDisconnect: (reason) => {
          setIsReconnecting(false);
          if (onAvailabilityFeedbackRef.current) {
            onAvailabilityFeedbackRef.current(
              { message: reason || "Network connection lost.", type: "offline" },
              4000
            );
          }
          onFatalDisconnectRef.current?.(reason || "Network connection lost.");
        },
      });
      hostWebrtcRef.current = webrtc;
      await webrtc.initPeerConnectionWithTurn(callerId, localStreamRef.current, {
        isInitiator: false,
        callId,
      });

      if (offer) {
        const answer = await webrtc.handleOfferAndCreateAnswer(offer);
        // Flush any ICE candidates received from caller while host was ringing
        if (pendingIceCandidatesRef.current.length > 0) {
          const queuedCandidates = pendingIceCandidatesRef.current.splice(0);
          for (const queuedCand of queuedCandidates) {
            await webrtc.addIceCandidate(queuedCand);
          }
        }
        return answer;
      }
      return null;
    } catch (e) {
      console.warn("[HostWebRTC] WebRTC answer error:", e);
      if (hostWebrtcRef.current) {
        hostWebrtcRef.current.close();
        hostWebrtcRef.current = null;
      }
      throw e;
    }
  }, [ensureMediaForCall]);

  // Cleanup active WebRTC call and streams
  const cleanupCallWebRTC = useCallback(() => {
    mediaConnectedCallIdRef.current = null;
    if (hostWebrtcRef.current) {
      hostWebrtcRef.current.close();
      hostWebrtcRef.current = null;
    }
    if (remoteCallerStreamRef.current) {
      try {
        remoteCallerStreamRef.current.getTracks().forEach((t) => {
          t.onunmute = null;
          t.stop();
        });
      } catch {}
      remoteCallerStreamRef.current = null;
    }
    if (remoteCallerVideoRef.current) {
      remoteCallerVideoRef.current.srcObject = null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
    stopLocalMedia();
    incomingOfferRef.current = null;
    pendingIceCandidatesRef.current = [];
    setHasRemoteCallerStream(false);
    setHasRemoteCallerVideo(false);
    setRemoteStreamVersion(0);
    setIsReconnecting(false);
  }, [stopLocalMedia]);

  // Clear buffered ringing ICE candidates when a brand new call starts ringing
  const clearPendingIceCandidates = useCallback(() => {
    pendingIceCandidatesRef.current = [];
  }, []);

  // Add ICE candidate from socket (buffer while ringing until PeerConnection is initialized on accept)
  const handleIceCandidate = useCallback((candidate) => {
    if (!candidate) return;
    if (hostWebrtcRef.current) {
      hostWebrtcRef.current.addIceCandidate(candidate);
    } else if (pendingIceCandidatesRef.current.length < 100) {
      pendingIceCandidatesRef.current.push(candidate);
    }
  }, []);

  // Callback ref to attach remote caller stream the instant the <video> element mounts on "connected"
  const attachRemoteCallerVideo = useCallback((element) => {
    remoteCallerVideoRef.current = element;
    if (element && remoteCallerStreamRef.current) {
      element.muted = true;
      if (element.srcObject !== remoteCallerStreamRef.current) {
        element.srcObject = remoteCallerStreamRef.current;
      }
      element.play().catch(() => {});
    }
  }, []);

  // Sync track states
  useEffect(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !isMuted;
      });
      localStreamRef.current.getVideoTracks().forEach((track) => {
        track.enabled = !isVideoOff;
      });
    }
  }, [isMuted, isVideoOff]);

  // Re-attach local stream to video element when not in connected call
  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current && !isVideoOff && activeCallStatus !== "connected") {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
        localVideoRef.current.play().catch(() => {});
      }
    }
  }, [isVideoOff, cameraActive, activeCallStatus]);

  // Remote caller stream attachment (re-runs when call transitions to connected, tracks arrive, or video element remounts)
  useEffect(() => {
    if (hasRemoteCallerStream && remoteCallerStreamRef.current) {
      if (remoteCallerVideoRef.current) {
        remoteCallerVideoRef.current.muted = true;
        if (remoteCallerVideoRef.current.srcObject !== remoteCallerStreamRef.current) {
          remoteCallerVideoRef.current.srcObject = remoteCallerStreamRef.current;
        }
        remoteCallerVideoRef.current.play().catch(() => {});
      }
      if (remoteAudioRef.current) {
        if (remoteAudioRef.current.srcObject !== remoteCallerStreamRef.current) {
          remoteAudioRef.current.srcObject = remoteCallerStreamRef.current;
        }
        remoteAudioRef.current.play().catch(() => {});
      }
    }
  }, [
    hasRemoteCallerStream,
    hasRemoteCallerVideo,
    remoteStreamVersion,
    activeCallStatus,
    isVideoOff,
    isAudioExperience,
  ]);

  const cleanupCallWebRTCRef = useRef(cleanupCallWebRTC);
  cleanupCallWebRTCRef.current = cleanupCallWebRTC;

  // Subscribe to WebRTC ICE-restart renegotiation offers & answers
  useEffect(() => {
    const unsubOffer = hostSocket.subscribeRenegotiateOffer((data) => {
      if (
        data?.callId &&
        activeCallIdRef.current &&
        String(data.callId) !== String(activeCallIdRef.current)
      ) {
        return;
      }
      if (data?.offer && hostWebrtcRef.current) {
        hostWebrtcRef.current.handleRenegotiateOffer(data.offer);
      }
    });
    const unsubAnswer = hostSocket.subscribeRenegotiateAnswer((data) => {
      if (
        data?.callId &&
        activeCallIdRef.current &&
        String(data.callId) !== String(activeCallIdRef.current)
      ) {
        return;
      }
      if (data?.answer && hostWebrtcRef.current) {
        hostWebrtcRef.current.handleRenegotiateAnswer(data.answer);
      }
    });
    return () => {
      unsubOffer();
      unsubAnswer();
    };
  }, []);

  // Unmount cleanup (camera stays off in standby until explicitly previewed or accepting a call)
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      mediaRequestGenRef.current += 1;
      onUnmountActiveCallRef.current?.();
      cleanupCallWebRTCRef.current();
    };
  }, []);

  // Release camera/mic hardware immediately when offline, away from Calls tab, or in audio-only standby
  useEffect(() => {
    if (activeCallStatus) return;
    if (!isHostOnline || activeSection !== "calls" || isAudioExperience) {
      stopLocalMedia();
    }
  }, [isHostOnline, activeSection, isAudioExperience, activeCallStatus, stopLocalMedia]);

  return {
    localVideoRef,
    localStreamRef,
    remoteCallerVideoRef,
    attachRemoteCallerVideo,
    remoteCallerStreamRef,
    remoteAudioRef,
    hostWebrtcRef,
    incomingOfferRef,
    cameraActive,
    cameraInUseConflict,
    hasRemoteCallerStream,
    hasRemoteCallerVideo,
    isReconnecting,
    isMuted,
    isVideoOff,
    isFrontCamera,
    isSpeakerOn,
    startCamera,
    stopLocalMedia,
    handleFlipCamera,
    handleToggleMute,
    handleToggleVideo,
    handleToggleSpeaker,
    answerWebRTCCall,
    cleanupCallWebRTC,
    clearPendingIceCandidates,
    handleIceCandidate,
  };
}

export default useHostWebRTC;

/**
 * RoseSparke Host Calls View
 * Embedded live call workstation inside HostDashboard integrating the active
 * video/audio stream panel and floating bottom call controls.
 */

import React from "react";
import ActiveCallPanel from "../../components/host/calls/ActiveCallPanel";
import CallControls from "../../components/host/calls/CallControls";

export function HostCalls(props) {
  const isAudioExperience = props.isAudioExperience ?? false;
  const isHostOnline = props.isHostOnline ?? false;
  const activeHost = props.activeHost;
  const activeHostAvatar = props.activeHostAvatar;
  const activeCallEvent = props.activeCallEvent;
  const callSeconds = props.callSeconds ?? 0;
  const ringingCountdown = props.ringingCountdown ?? 30;

  const localVideoRef = props.localVideoRef;
  const localStreamRef = props.localStreamRef;
  const remoteCallerVideoRef = props.remoteCallerVideoRef;
  const attachRemoteCallerVideo = props.attachRemoteCallerVideo;
  const cameraActive = props.cameraActive ?? false;
  const cameraInUseConflict = props.cameraInUseConflict ?? false;
  const hasRemoteCallerStream = props.hasRemoteCallerStream ?? false;
  const hasRemoteCallerVideo = props.hasRemoteCallerVideo;
  const isReconnecting = props.isReconnecting ?? false;
  const isVideoOff = props.isVideoOff ?? false;
  const isFrontCamera = props.isFrontCamera ?? true;
  const isMuted = props.isMuted ?? false;
  const isSpeakerOn = props.isSpeakerOn ?? true;
  const startCamera = props.startCamera;
  const stopCamera = props.stopCamera;

  const handleFlipCamera = props.handleFlipCamera;
  const handleToggleMute = props.handleToggleMute;
  const handleToggleVideo = props.handleToggleVideo;
  const handleToggleSpeaker = props.handleToggleSpeaker;

  const isFullscreen = props.isFullscreen ?? false;
  const videoCardRef = props.videoCardRef;
  const toggleFullscreen = props.toggleFullscreen;
  const pipPosition = props.pipPosition ?? { x: 16, y: 76 };
  const handlePipMouseDown = props.handlePipMouseDown;
  const handlePipTouchStart = props.handlePipTouchStart;

  const hostTopMenuOpen = props.hostTopMenuOpen ?? false;
  const setHostTopMenuOpen = props.setHostTopMenuOpen;
  const hostTopMenuRef = props.hostTopMenuRef;
  const moreMenuOpen = props.moreMenuOpen ?? false;
  const setMoreMenuOpen = props.setMoreMenuOpen;
  const moreMenuRef = props.moreMenuRef;

  const onSwitchSection = props.onSwitchSection;
  const onToggleOnline = props.onToggleOnline;
  const onOpenWalletSheet = props.onOpenWalletSheet;
  const onOpenPhotoModal = props.onOpenPhotoModal;
  const onOpenChangePinModal = props.onOpenChangePinModal;
  const onLogout = props.onLogout;

  const onAcceptCall = props.onAcceptCall;
  const onDeclineCall = props.onDeclineCall;
  const onEndCall = props.onEndCall;
  const onOpenReportModal = props.onOpenReportModal;
  const onOpenBlockModal = props.onOpenBlockModal;

  return (
    <ActiveCallPanel
      isAudioExperience={isAudioExperience}
      isHostOnline={isHostOnline}
      activeHost={activeHost}
      activeHostAvatar={activeHostAvatar}
      activeCallEvent={activeCallEvent}
      callSeconds={callSeconds}
      ringingCountdown={ringingCountdown}
      localVideoRef={localVideoRef}
      localStreamRef={localStreamRef}
      remoteCallerVideoRef={remoteCallerVideoRef}
      attachRemoteCallerVideo={attachRemoteCallerVideo}
      cameraActive={cameraActive}
      cameraInUseConflict={cameraInUseConflict}
      hasRemoteCallerStream={hasRemoteCallerStream}
      hasRemoteCallerVideo={hasRemoteCallerVideo}
      isReconnecting={isReconnecting}
      isVideoOff={isVideoOff}
      isFrontCamera={isFrontCamera}
      startCamera={startCamera}
      stopCamera={stopCamera}
      isFullscreen={isFullscreen}
      videoCardRef={videoCardRef}
      toggleFullscreen={toggleFullscreen}
      pipPosition={pipPosition}
      handlePipMouseDown={handlePipMouseDown}
      handlePipTouchStart={handlePipTouchStart}
      hostTopMenuOpen={hostTopMenuOpen}
      setHostTopMenuOpen={setHostTopMenuOpen}
      hostTopMenuRef={hostTopMenuRef}
      onSwitchSection={onSwitchSection}
      onToggleOnline={onToggleOnline}
      onOpenWalletSheet={onOpenWalletSheet}
      onOpenPhotoModal={onOpenPhotoModal}
      onOpenChangePinModal={onOpenChangePinModal}
      onLogout={onLogout}
    >
      <CallControls
        isAudioExperience={isAudioExperience}
        isHostOnline={isHostOnline}
        activeCallEvent={activeCallEvent}
        isMuted={isMuted}
        isVideoOff={isVideoOff}
        isFrontCamera={isFrontCamera}
        isSpeakerOn={isSpeakerOn}
        moreMenuOpen={moreMenuOpen}
        setMoreMenuOpen={setMoreMenuOpen}
        moreMenuRef={moreMenuRef}
        onToggleMute={handleToggleMute}
        onToggleVideo={handleToggleVideo}
        onFlipCamera={handleFlipCamera}
        onToggleSpeaker={handleToggleSpeaker}
        onAcceptCall={onAcceptCall}
        onDeclineCall={onDeclineCall}
        onEndCall={onEndCall}
        onOpenReportModal={onOpenReportModal}
        onOpenBlockModal={onOpenBlockModal}
      />
    </ActiveCallPanel>
  );
}

export default HostCalls;

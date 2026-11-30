/**
 * RoseSparke Host Calls Page
 * Live call workstation view integrating the active video/audio stream panel
 * and floating bottom call controls.
 * Supports both embedded dashboard view and standalone page route.
 */

import React from "react";
import { useHostDashboard } from "../../hooks/host/useHostDashboard";
import HostLayout from "../../components/host/layout/HostLayout";
import HostNavigation from "../../components/host/layout/HostNavigation";
import ActiveCallPanel from "../../components/host/calls/ActiveCallPanel";
import CallControls from "../../components/host/calls/CallControls";
import CallSummary from "../../components/host/calls/CallSummary";
import ReportUserModal from "../../components/host/safety/ReportUserModal";
import BlockUserModal from "../../components/host/safety/BlockUserModal";
import ProfileEditor from "../../components/host/profile/ProfileEditor";

function HostCallsContent(props) {
  const isAudioExperience = props.isAudioExperience ?? false;
  const isHostOnline = props.isHostOnline ?? false;
  const activeHost = props.activeHost;
  const activeHostAvatar = props.activeHostAvatar;
  const activeCallEvent = props.activeCallEvent;
  const callSeconds = props.callSeconds ?? 0;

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

  const formattedTodayEarnings = props.formattedTodayEarnings ?? "0.00";
  const onSwitchSection = props.onSwitchSection;
  const onToggleOnline = props.onToggleOnline;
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
      formattedTodayEarnings={formattedTodayEarnings}
      onSwitchSection={onSwitchSection}
      onToggleOnline={onToggleOnline}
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
        onFlipCamera={handleFlipCamera}
        onToggleVideo={handleToggleVideo}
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

function HostCallsStandalone(props) {
  const d = useHostDashboard();

  const isAudioExperience = props.isAudioExperience ?? d?.hostStatus?.isAudioExperience ?? false;
  const isHostOnline = props.isHostOnline ?? d?.hostStatus?.isHostOnline ?? false;
  const activeHost = props.activeHost ?? d?.activeHost;
  const activeHostAvatar = props.activeHostAvatar ?? d?.activeHostAvatar;
  const activeCallEvent = props.activeCallEvent ?? d?.store?.activeCallEvent;
  const callSeconds = props.callSeconds ?? d?.hostCalls?.callSeconds ?? 0;

  const localVideoRef = props.localVideoRef ?? d?.hostWebRTC?.localVideoRef;
  const localStreamRef = props.localStreamRef ?? d?.hostWebRTC?.localStreamRef;
  const remoteCallerVideoRef = props.remoteCallerVideoRef ?? d?.hostWebRTC?.remoteCallerVideoRef;
  const attachRemoteCallerVideo = props.attachRemoteCallerVideo ?? d?.hostWebRTC?.attachRemoteCallerVideo;
  const cameraActive = props.cameraActive ?? d?.hostWebRTC?.cameraActive ?? false;
  const cameraInUseConflict = props.cameraInUseConflict ?? d?.hostWebRTC?.cameraInUseConflict ?? false;
  const hasRemoteCallerStream = props.hasRemoteCallerStream ?? d?.hostWebRTC?.hasRemoteCallerStream ?? false;
  const hasRemoteCallerVideo = props.hasRemoteCallerVideo ?? d?.hostWebRTC?.hasRemoteCallerVideo;
  const isReconnecting = props.isReconnecting ?? d?.hostWebRTC?.isReconnecting ?? false;
  const isVideoOff = props.isVideoOff ?? d?.hostWebRTC?.isVideoOff ?? false;
  const isFrontCamera = props.isFrontCamera ?? d?.hostWebRTC?.isFrontCamera ?? true;
  const isMuted = props.isMuted ?? d?.hostWebRTC?.isMuted ?? false;
  const isSpeakerOn = props.isSpeakerOn ?? d?.hostWebRTC?.isSpeakerOn ?? true;
  const startCamera = props.startCamera ?? d?.hostWebRTC?.startCamera;
  const stopCamera = props.stopCamera ?? d?.hostWebRTC?.stopLocalMedia;

  const handleFlipCamera = props.handleFlipCamera ?? d?.hostWebRTC?.handleFlipCamera;
  const handleToggleMute = props.handleToggleMute ?? d?.hostWebRTC?.handleToggleMute;
  const handleToggleVideo = props.handleToggleVideo ?? d?.hostWebRTC?.handleToggleVideo;
  const handleToggleSpeaker = props.handleToggleSpeaker ?? d?.hostWebRTC?.handleToggleSpeaker;

  const isFullscreen = props.isFullscreen ?? d?.hostCalls?.isFullscreen ?? false;
  const videoCardRef = props.videoCardRef ?? d?.hostCalls?.videoCardRef;
  const toggleFullscreen = props.toggleFullscreen ?? d?.hostCalls?.toggleFullscreen;
  const pipPosition = props.pipPosition ?? d?.hostCalls?.pipPosition ?? { x: 16, y: 76 };
  const handlePipMouseDown = props.handlePipMouseDown ?? d?.hostCalls?.handlePipMouseDown;
  const handlePipTouchStart = props.handlePipTouchStart ?? d?.hostCalls?.handlePipTouchStart;

  const hostTopMenuOpen = props.hostTopMenuOpen ?? d?.hostTopMenuOpen ?? false;
  const setHostTopMenuOpen = props.setHostTopMenuOpen ?? d?.setHostTopMenuOpen;
  const hostTopMenuRef = props.hostTopMenuRef ?? d?.hostTopMenuRef;
  const moreMenuOpen = props.moreMenuOpen ?? (isAudioExperience ? d?.audioMoreMenuOpen : d?.moreMenuOpen) ?? false;
  const setMoreMenuOpen = props.setMoreMenuOpen ?? (isAudioExperience ? d?.setAudioMoreMenuOpen : d?.setMoreMenuOpen);
  const moreMenuRef = props.moreMenuRef ?? (isAudioExperience ? d?.audioMoreMenuRef : d?.moreMenuRef);

  const formattedTodayEarnings = props.formattedTodayEarnings ?? d?.formattedTodayEarnings ?? "0.00";
  const onSwitchSection = props.onSwitchSection ?? d?.handleSwitchSection;
  const onToggleOnline = props.onToggleOnline ?? d?.hostStatus?.handleToggleOnline;
  const onOpenPhotoModal = props.onOpenPhotoModal ?? d?.openPhotoModal;
  const onOpenChangePinModal = props.onOpenChangePinModal ?? d?.openChangePinModal;
  const onLogout = props.onLogout ?? (() => {
    d?.logoutHost();
    d?.navigate("/host/login", { replace: true });
  });

  const onAcceptCall = props.onAcceptCall ?? (() => d?.hostCalls?.handleAcceptCall(d?.hostWebRTC?.incomingOfferRef?.current));
  const onDeclineCall = props.onDeclineCall ?? d?.hostCalls?.handleDeclineCall;
  const onEndCall = props.onEndCall ?? d?.hostCalls?.handleEndActiveCall;
  const onOpenReportModal = props.onOpenReportModal ?? (() => d?.setShowReportModal(true));
  const onOpenBlockModal = props.onOpenBlockModal ?? ((reason) => {
    if (reason && d?.setSelectedBlockReason) d.setSelectedBlockReason(reason);
    if (d?.setShowBlockConfirmModal) d.setShowBlockConfirmModal(true);
  });

  // Standalone page rendering with full layout & modals
  return (
    <HostLayout
      activeSection="calls"
      remoteAudioRef={d?.hostWebRTC?.remoteAudioRef}
      reportSuccessToast={d?.reportSuccessToast}
      blockSuccessToast={d?.blockSuccessToast}
      availabilityFeedback={d?.hostStatus?.availabilityFeedback}
      footer={
        <HostNavigation
          activeHost={activeHost}
          activeSection="calls"
          onSelectServiceMode={d?.hostStatus?.handleSelectServiceMode}
          onSwitchSection={d?.handleSwitchSection}
        />
      }
    >
      <HostCallsContent
        isAudioExperience={isAudioExperience}
        isHostOnline={isHostOnline}
        activeHost={activeHost}
        activeHostAvatar={activeHostAvatar}
        activeCallEvent={activeCallEvent}
        callSeconds={callSeconds}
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
        isMuted={isMuted}
        isSpeakerOn={isSpeakerOn}
        startCamera={startCamera}
        stopCamera={stopCamera}
        handleFlipCamera={handleFlipCamera}
        handleToggleMute={handleToggleMute}
        handleToggleVideo={handleToggleVideo}
        handleToggleSpeaker={handleToggleSpeaker}
        isFullscreen={isFullscreen}
        videoCardRef={videoCardRef}
        toggleFullscreen={toggleFullscreen}
        pipPosition={pipPosition}
        handlePipMouseDown={handlePipMouseDown}
        handlePipTouchStart={handlePipTouchStart}
        hostTopMenuOpen={hostTopMenuOpen}
        setHostTopMenuOpen={setHostTopMenuOpen}
        hostTopMenuRef={hostTopMenuRef}
        moreMenuOpen={moreMenuOpen}
        setMoreMenuOpen={setMoreMenuOpen}
        moreMenuRef={moreMenuRef}
        formattedTodayEarnings={formattedTodayEarnings}
        onSwitchSection={onSwitchSection}
        onToggleOnline={onToggleOnline}
        onOpenPhotoModal={onOpenPhotoModal}
        onOpenChangePinModal={onOpenChangePinModal}
        onLogout={onLogout}
        onAcceptCall={onAcceptCall}
        onDeclineCall={onDeclineCall}
        onEndCall={onEndCall}
        onOpenReportModal={onOpenReportModal}
        onOpenBlockModal={onOpenBlockModal}
      />

      {/* Modals when standalone */}
      {d && (
        <>
          <CallSummary
            callSummaryModal={d.hostCalls.callSummaryModal}
            onClose={() => d.hostCalls.setCallSummaryModal(null)}
          />
          <ReportUserModal
            showReportModal={d.showReportModal}
            setShowReportModal={d.setShowReportModal}
            isAudioExperience={isAudioExperience}
            selectedReportReason={d.selectedReportReason}
            setSelectedReportReason={d.setSelectedReportReason}
            reportNotes={d.reportNotes}
            setReportNotes={d.setReportNotes}
            onSubmitReport={d.handleSubmitSafetyReportAndDisconnect}
          />
          <BlockUserModal
            showBlockConfirmModal={d.showBlockConfirmModal}
            setShowBlockConfirmModal={d.setShowBlockConfirmModal}
            isAudioExperience={isAudioExperience}
            activeCallEvent={activeCallEvent}
            selectedBlockReason={d.selectedBlockReason}
            setSelectedBlockReason={d.setSelectedBlockReason}
            onConfirmBlock={d.handleConfirmBlockCaller}
          />
          <ProfileEditor
            showPhotoModal={d.showPhotoModal}
            setShowPhotoModal={d.setShowPhotoModal}
            photoDraft={d.photoDraft}
            setPhotoDraft={d.setPhotoDraft}
            photoError={d.photoError}
            setPhotoError={d.setPhotoError}
            isUploadingHostPhoto={d.isUploadingHostPhoto}
            setIsUploadingHostPhoto={d.setIsUploadingHostPhoto}
            photoSuccessToast={d.photoSuccessToast}
            onSavePhoto={d.handleSavePhoto}
            showChangePinModal={d.showChangePinModal}
            setShowChangePinModal={d.setShowChangePinModal}
            newPinInput={d.newPinInput}
            setNewPinInput={d.setNewPinInput}
            confirmPinInput={d.confirmPinInput}
            setConfirmPinInput={d.setConfirmPinInput}
            showNewPin={d.showNewPin}
            setShowNewPin={d.setShowNewPin}
            pinChangeError={d.pinChangeError}
            pinSuccessToast={d.pinSuccessToast}
            onChangePinSubmit={d.handleChangePinSubmit}
          />
        </>
      )}
    </HostLayout>
  );
}

export function HostCalls(props) {
  if (props.isEmbedded) {
    return <HostCallsContent {...props}/>;
  }
  return <HostCallsStandalone {...props}/>;
}

export default HostCalls;

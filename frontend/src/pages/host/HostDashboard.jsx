/**
 * RoseSparke Host Dashboard View
 * Consumes persistent HostWorkspaceContext so active calls, WebRTC SDP offers,
 * and shared modals stay mounted seamlessly across all /host/* routes.
 */

import React from "react";

import { useHostWorkspace } from "../../context/HostWorkspaceContext";
import HostCalls from "./HostCalls";
import HostOverview from "./HostOverview";

export function HostDashboard() {
  const dashboard = useHostWorkspace();

  const {
    activeHost,
    activeHostAvatar,
    activeSection,
    handleSwitchSection,
    hostStatus,
    hostWebRTC,
    hostCalls,
    hostPayouts,
    // Ledger & Stats
    mergedLedger,
    ledgerFilter,
    setLedgerFilter,
    searchCaller,
    setSearchCaller,
    formattedTodayEarnings,
    lifetimeEarnings,
    todayTalktimeMinutes,
    todayCallsCount,
    // Menus
    hostTopMenuOpen,
    setHostTopMenuOpen,
    moreMenuOpen,
    setMoreMenuOpen,
    audioMoreMenuOpen,
    setAudioMoreMenuOpen,
    moreMenuRef,
    audioMoreMenuRef,
    hostTopMenuRef,
    // Modals triggers
    setShowReportModal,
    setShowBlockConfirmModal,
    setSelectedBlockReason,
    openChangePinModal,
    openPhotoModal,
    // Auth
    handleSafeLogout,
  } = dashboard;

  if (!activeHost?.id) return null;

  const {
    isHostOnline,
    isAudioExperience,
    handleToggleOnline,
  } = hostStatus;

  const {
    localVideoRef,
    localStreamRef,
    remoteCallerVideoRef,
    attachRemoteCallerVideo,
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
    handleFlipCamera,
    handleToggleMute,
    handleToggleVideo,
    handleToggleSpeaker,
    stopLocalMedia,
    incomingOfferRef,
  } = hostWebRTC;

  const {
    callSeconds,
    ringingCountdown,
    isFullscreen,
    videoCardRef,
    toggleFullscreen,
    pipPosition,
    handlePipMouseDown,
    handlePipTouchStart,
    handleAcceptCall,
    handleDeclineCall,
    handleEndActiveCall,
  } = hostCalls;

  const {
    setShowWithdrawModal,
    setWithdrawError,
    activePayoutRequest,
    payoutHistory,
    payoutMinAmount,
    setShowEditPayoutModal,
  } = hostPayouts;

  const activeCallEvent = dashboard.store?.activeCallEvent ?? null;

  return (
    <>
      {/* SECTION 1: Calls Workstation */}
      {activeSection === "calls" && (
        <HostCalls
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
          isMuted={isMuted}
          isSpeakerOn={isSpeakerOn}
          startCamera={startCamera}
          stopCamera={stopLocalMedia}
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
          moreMenuOpen={isAudioExperience ? audioMoreMenuOpen : moreMenuOpen}
          setMoreMenuOpen={isAudioExperience ? setAudioMoreMenuOpen : setMoreMenuOpen}
          moreMenuRef={isAudioExperience ? audioMoreMenuRef : moreMenuRef}
          onSwitchSection={handleSwitchSection}
          onToggleOnline={handleToggleOnline}
          onOpenPhotoModal={openPhotoModal}
          onOpenChangePinModal={openChangePinModal}
          onLogout={handleSafeLogout}
          onAcceptCall={() => handleAcceptCall(incomingOfferRef.current)}
          onDeclineCall={handleDeclineCall}
          onEndCall={handleEndActiveCall}
          onOpenReportModal={() => setShowReportModal(true)}
          onOpenBlockModal={(reason) => {
            if (reason) setSelectedBlockReason(reason);
            setShowBlockConfirmModal(true);
          }}
        />
      )}

      {/* SECTION 2: Financial Overview & About */}
      {activeSection === "about" && (
        <HostOverview
          formattedTodayEarnings={formattedTodayEarnings}
          lifetimeEarnings={lifetimeEarnings}
          todayTalktimeMinutes={todayTalktimeMinutes}
          todayCallsCount={todayCallsCount}
          activeHost={activeHost}
          activePayoutRequest={activePayoutRequest}
          payoutHistory={payoutHistory}
          payoutMinAmount={payoutMinAmount}
          onOpenWithdrawModal={() => {
            setWithdrawError("");
            setShowWithdrawModal(true);
          }}
          onOpenEditPayoutModal={() => setShowEditPayoutModal(true)}
          onOpenChangePinModal={openChangePinModal}
          callLedger={mergedLedger}
          ledgerFilter={ledgerFilter}
          setLedgerFilter={setLedgerFilter}
          searchCaller={searchCaller}
          setSearchCaller={setSearchCaller}
          onSwitchSection={handleSwitchSection}
        />
      )}
    </>
  );
}

export default HostDashboard;

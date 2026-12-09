/**
 * RoseSparke Host Dashboard Main Container
 * Modular orchestrator connecting custom hooks, layout, call workstations,
 * financial ledgers, profile management, and safety modals.
 */

import React from "react";
import { Link } from "react-router-dom";
import { ShieldAlert } from "lucide-react";

import { useHostDashboard } from "../../hooks/host/useHostDashboard";

import HostLayout from "../../components/host/layout/HostLayout";
import HostHeader from "../../components/host/layout/HostHeader";
import HostNavigation from "../../components/host/layout/HostNavigation";

import HostCalls from "./HostCalls";
import HostOverview from "./HostOverview";

import PayoutHistory from "../../components/host/earnings/PayoutHistory";
import CallSummary from "../../components/host/calls/CallSummary";
import ReportUserModal from "../../components/host/safety/ReportUserModal";
import BlockUserModal from "../../components/host/safety/BlockUserModal";
import ProfileEditor from "../../components/host/profile/ProfileEditor";

export function HostDashboard() {
  const dashboard = useHostDashboard();

  const {
    navigate,
    activeHost,
    activeHostAvatar,
    activeSection,
    handleSwitchSection,
    hostStatus,
    hostWebRTC,
    hostCalls,
    hostPayouts,
    // Ledger & Stats
    filteredCallLedger,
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
    // Modals
    showReportModal,
    setShowReportModal,
    reportSuccessToast,
    selectedReportReason,
    setSelectedReportReason,
    reportNotes,
    setReportNotes,
    handleSubmitSafetyReportAndDisconnect,
    showBlockConfirmModal,
    setShowBlockConfirmModal,
    blockSuccessToast,
    selectedBlockReason,
    setSelectedBlockReason,
    handleConfirmBlockCaller,
    // PIN
    showChangePinModal,
    setShowChangePinModal,
    newPinInput,
    setNewPinInput,
    confirmPinInput,
    setConfirmPinInput,
    showNewPin,
    setShowNewPin,
    pinChangeError,
    openChangePinModal,
    handleChangePinSubmit,
    // Photo
    showPhotoModal,
    setShowPhotoModal,
    photoDraft,
    setPhotoDraft,
    photoError,
    setPhotoError,
    isUploadingHostPhoto,
    setIsUploadingHostPhoto,
    openPhotoModal,
    handleSavePhoto,
    // Auth
    logoutHost,
  } = dashboard;

  // Unauthenticated / No Host Session Guard
  if (!activeHost || !activeHost.id) {
    return (
      <div className="min-h-[100dvh] h-[100dvh] w-full bg-[#070712] text-white flex flex-col items-center justify-center p-4">
        <div className="p-6 rounded-3xl bg-[#0F0F22] border border-white/10 text-center max-w-xs space-y-3 shadow-2xl">
          <ShieldAlert className="w-10 h-10 text-pink-500 mx-auto" />
          <h2 className="text-base font-bold">No Host Session Found</h2>
          <p className="text-xs text-gray-400">
            Please log in or select an existing creator profile to view the workstation dashboard.
          </p>
          <div className="pt-2 flex flex-col gap-2">
            <Link
              to="/host/login"
              className="px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-500 text-xs font-bold text-white transition-all shadow-lg shadow-pink-900/40 text-center"
            >
              Go to Host Login
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const {
    isHostOnline,
    isAudioExperience,
    availabilityFeedback,
    handleToggleOnline,
    handleSelectServiceMode,
  } = hostStatus;

  const {
    localVideoRef,
    localStreamRef,
    remoteCallerVideoRef,
    attachRemoteCallerVideo,
    remoteAudioRef,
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
    callSummaryModal,
    setCallSummaryModal,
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
    showWithdrawModal,
    setShowWithdrawModal,
    withdrawAmount,
    setWithdrawAmount,
    withdrawError,
    setWithdrawError,
    isSubmittingPayout,
    activePayoutRequest,
    payoutHistory,
    payoutMinAmount,
    dailyAutoLimitINR,
    todayWithdrawnINR,
    autoPayoutsPaused,
    autoPayoutsPausedReason,
    showEditPayoutModal,
    setShowEditPayoutModal,
    payoutFormMethod,
    setPayoutFormMethod,
    editGpayNumber,
    setEditGpayNumber,
    editBankAccount,
    setEditBankAccount,
    editIfsc,
    setEditIfsc,
    editAccountName,
    setEditAccountName,
    payoutSaveSuccess,
    payoutSaveError,
    isSavingPayout,
    handleRequestPayoutSubmit,
    handleSavePayoutDetails,
  } = hostPayouts;

  const activeCallEvent = dashboard.store?.activeCallEvent ?? null;

  return (
    <HostLayout
      remoteAudioRef={remoteAudioRef}
      reportSuccessToast={reportSuccessToast}
      blockSuccessToast={blockSuccessToast}
      availabilityFeedback={availabilityFeedback}
      activeSection={activeSection}
      header={
        activeSection === "about" ? (
          <HostHeader
            activeHost={activeHost}
            activeHostAvatar={activeHostAvatar}
            onOpenPhotoModal={openPhotoModal}
            onSwitchSection={handleSwitchSection}
            onLogout={() => {
              logoutHost();
              navigate("/host/login", { replace: true });
            }}
            showHomeButton={true}
          />
        ) : null
      }
      footer={
        <HostNavigation
          activeHost={activeHost}
          activeSection={activeSection}
          onSelectServiceMode={handleSelectServiceMode}
          onSwitchSection={handleSwitchSection}
        />
      }
    >
      {/* SECTION 1: Calls Workstation */}
      {activeSection === "calls" && (
        <HostCalls
          isEmbedded={true}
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
          formattedTodayEarnings={formattedTodayEarnings}
          onSwitchSection={handleSwitchSection}
          onToggleOnline={handleToggleOnline}
          onOpenPhotoModal={openPhotoModal}
          onOpenChangePinModal={openChangePinModal}
          onLogout={() => {
            logoutHost();
            navigate("/host/login", { replace: true });
          }}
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
          isEmbedded={true}
          formattedTodayEarnings={formattedTodayEarnings}
          lifetimeEarnings={lifetimeEarnings}
          todayTalktimeMinutes={todayTalktimeMinutes}
          todayCallsCount={todayCallsCount}
          activeHost={activeHost}
          activePayoutRequest={activePayoutRequest}
          payoutHistory={payoutHistory}
          onOpenWithdrawModal={() => {
            setWithdrawError("");
            setShowWithdrawModal(true);
          }}
          onOpenEditPayoutModal={() => setShowEditPayoutModal(true)}
          onOpenChangePinModal={openChangePinModal}
          callLedger={filteredCallLedger}
          ledgerFilter={ledgerFilter}
          setLedgerFilter={setLedgerFilter}
          searchCaller={searchCaller}
          setSearchCaller={setSearchCaller}
          onSwitchSection={handleSwitchSection}
        />
      )}

      {/* MODALS */}
      {/* 1. Request Payout Modal & Edit Payout Modal */}
      <PayoutHistory
        activeHost={activeHost}
        showWithdrawModal={showWithdrawModal}
        setShowWithdrawModal={setShowWithdrawModal}
        withdrawAmount={withdrawAmount}
        setWithdrawAmount={setWithdrawAmount}
        withdrawError={withdrawError}
        setWithdrawError={setWithdrawError}
        isSubmittingPayout={isSubmittingPayout}
        payoutMinAmount={payoutMinAmount}
        dailyAutoLimitINR={dailyAutoLimitINR}
        todayWithdrawnINR={todayWithdrawnINR}
        autoPayoutsPaused={autoPayoutsPaused}
        autoPayoutsPausedReason={autoPayoutsPausedReason}
        onRequestPayoutSubmit={handleRequestPayoutSubmit}
        showEditPayoutModal={showEditPayoutModal}
        setShowEditPayoutModal={setShowEditPayoutModal}
        payoutFormMethod={payoutFormMethod}
        setPayoutFormMethod={setPayoutFormMethod}
        editGpayNumber={editGpayNumber}
        setEditGpayNumber={setEditGpayNumber}
        editBankAccount={editBankAccount}
        setEditBankAccount={setEditBankAccount}
        editIfsc={editIfsc}
        setEditIfsc={setEditIfsc}
        editAccountName={editAccountName}
        setEditAccountName={setEditAccountName}
        payoutSaveSuccess={payoutSaveSuccess}
        payoutSaveError={payoutSaveError}
        isSavingPayout={isSavingPayout}
        onSavePayoutDetails={handleSavePayoutDetails}
      />

      {/* 2. Call Summary Modal */}
      <CallSummary
        callSummaryModal={callSummaryModal}
        onClose={() => setCallSummaryModal(null)}
      />

      {/* 3. Safety Report Modal */}
      <ReportUserModal
        showReportModal={showReportModal}
        setShowReportModal={setShowReportModal}
        isAudioExperience={isAudioExperience}
        selectedReportReason={selectedReportReason}
        setSelectedReportReason={setSelectedReportReason}
        reportNotes={reportNotes}
        setReportNotes={setReportNotes}
        onSubmitReport={handleSubmitSafetyReportAndDisconnect}
      />

      {/* 4. Block User Modal */}
      <BlockUserModal
        showBlockConfirmModal={showBlockConfirmModal}
        setShowBlockConfirmModal={setShowBlockConfirmModal}
        isAudioExperience={isAudioExperience}
        activeCallEvent={activeCallEvent}
        selectedBlockReason={selectedBlockReason}
        setSelectedBlockReason={setSelectedBlockReason}
        onConfirmBlock={handleConfirmBlockCaller}
      />

      {/* 5. Profile Photo & PIN Editor */}
      <ProfileEditor
        showPhotoModal={showPhotoModal}
        setShowPhotoModal={setShowPhotoModal}
        photoDraft={photoDraft}
        setPhotoDraft={setPhotoDraft}
        photoError={photoError}
        setPhotoError={setPhotoError}
        isUploadingHostPhoto={isUploadingHostPhoto}
        setIsUploadingHostPhoto={setIsUploadingHostPhoto}
        onSavePhoto={handleSavePhoto}
        showChangePinModal={showChangePinModal}
        setShowChangePinModal={setShowChangePinModal}
        newPinInput={newPinInput}
        setNewPinInput={setNewPinInput}
        confirmPinInput={confirmPinInput}
        setConfirmPinInput={setConfirmPinInput}
        showNewPin={showNewPin}
        setShowNewPin={setShowNewPin}
        pinChangeError={pinChangeError}
        onChangePinSubmit={handleChangePinSubmit}
      />
    </HostLayout>
  );
}

export default HostDashboard;

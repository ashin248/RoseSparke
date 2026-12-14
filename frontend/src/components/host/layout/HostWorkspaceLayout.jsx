/**
 * RoseSparke Persistent Host Workspace Layout
 * Keeps useHostDashboard(), Socket.IO signaling, WebRTC PeerConnection / SDP offers,
 * remote audio playback, and shared modals mounted seamlessly across all /host/* routes.
 */

import React, { Suspense } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { ShieldAlert } from "lucide-react";

import { useHostDashboard } from "../../../hooks/host/useHostDashboard";
import { HostWorkspaceContext } from "../../../context/HostWorkspaceContext";

import HostLayout from "./HostLayout";
import HostHeader from "./HostHeader";
import HostNavigation from "./HostNavigation";

import PayoutModals from "../earnings/PayoutModals";
import CallSummary from "../calls/CallSummary";
import ReportUserModal from "../safety/ReportUserModal";
import BlockUserModal from "../safety/BlockUserModal";
import ProfileEditor from "../profile/ProfileEditor";

export function HostWorkspaceLayout() {
  const location = useLocation();
  const dashboard = useHostDashboard();

  const {
    activeHost,
    activeHostAvatar,
    activeSection,
    handleSwitchSection,
    hostStatus,
    hostWebRTC,
    hostCalls,
    hostPayouts,
    // Modals & Toasts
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
    currentPinInput,
    setCurrentPinInput,
    newPinInput,
    setNewPinInput,
    confirmPinInput,
    setConfirmPinInput,
    showNewPin,
    setShowNewPin,
    pinChangeError,
    pinSuccessToast,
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
    photoSuccessToast,
    openPhotoModal,
    handleSavePhoto,
    // Auth
    handleSafeLogout,
  } = dashboard;

  // Unauthenticated / No Host Session Guard
  if (!activeHost || !activeHost.id) {
    return (
      <div className="min-h-[100dvh] h-[100dvh] w-full bg-[#070712] text-white flex flex-col items-center justify-center p-4">
        <div className="p-6 rounded-3xl bg-[#0F0F22] border border-white/10 text-center max-w-xs space-y-3 shadow-2xl">
          <ShieldAlert className="w-10 h-10 text-pink-500 mx-auto" />
          <h2 className="text-base font-bold">No Host Session Found</h2>
          <p className="text-xs text-gray-400">
            Please log in with your Host account to view the workstation dashboard.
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

  const normalizedPath = String(location.pathname || "").replace(/\/+$/, "").toLowerCase();
  const isDashboardRoute = normalizedPath === "/host/dashboard" || normalizedPath === "/host";
  const layoutSection = isDashboardRoute ? activeSection : "about";
  const activeCallEvent = dashboard.store?.activeCallEvent ?? null;

  return (
    <HostWorkspaceContext.Provider value={dashboard}>
      <HostLayout
        remoteAudioRef={hostWebRTC.remoteAudioRef}
        reportSuccessToast={reportSuccessToast}
        blockSuccessToast={blockSuccessToast}
        availabilityFeedback={hostStatus.availabilityFeedback}
        activeSection={layoutSection}
        header={
          layoutSection === "about" ? (
            <HostHeader
              activeHost={activeHost}
              activeHostAvatar={activeHostAvatar}
              onOpenPhotoModal={openPhotoModal}
              onSwitchSection={handleSwitchSection}
              onLogout={handleSafeLogout}
              showHomeButton={true}
            />
          ) : null
        }
        footer={
          <HostNavigation
            activeHost={activeHost}
            activeSection={layoutSection}
            onSelectServiceMode={hostStatus.handleSelectServiceMode}
            onSwitchSection={handleSwitchSection}
          />
        }
      >
        <Suspense
          fallback={
            <div className="flex flex-1 items-center justify-center py-16">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-violet-500/20 border-t-violet-500" />
            </div>
          }
        >
          <Outlet />
        </Suspense>

        {/* Shared Host Modals (mounted once across all /host/* routes) */}
        <PayoutModals
          activeHost={activeHost}
          showWithdrawModal={hostPayouts.showWithdrawModal}
          setShowWithdrawModal={hostPayouts.setShowWithdrawModal}
          withdrawAmount={hostPayouts.withdrawAmount}
          setWithdrawAmount={hostPayouts.setWithdrawAmount}
          withdrawMethod={hostPayouts.withdrawMethod}
          setWithdrawMethod={hostPayouts.setWithdrawMethod}
          withdrawError={hostPayouts.withdrawError}
          setWithdrawError={hostPayouts.setWithdrawError}
          isSubmittingPayout={hostPayouts.isSubmittingPayout}
          isUnlinkingPayout={hostPayouts.isUnlinkingPayout}
          payoutMinAmount={hostPayouts.payoutMinAmount}
          dailyAutoLimitINR={hostPayouts.dailyAutoLimitINR}
          todayWithdrawnINR={hostPayouts.todayWithdrawnINR}
          autoPayoutsPaused={hostPayouts.autoPayoutsPaused}
          autoPayoutsPausedReason={hostPayouts.autoPayoutsPausedReason}
          onRequestPayoutSubmit={hostPayouts.handleRequestPayoutSubmit}
          showEditPayoutModal={hostPayouts.showEditPayoutModal}
          setShowEditPayoutModal={hostPayouts.setShowEditPayoutModal}
          payoutFormMethod={hostPayouts.payoutFormMethod}
          setPayoutFormMethod={hostPayouts.setPayoutFormMethod}
          editGpayNumber={hostPayouts.editGpayNumber}
          setEditGpayNumber={hostPayouts.setEditGpayNumber}
          editBankAccount={hostPayouts.editBankAccount}
          setEditBankAccount={hostPayouts.setEditBankAccount}
          editIfsc={hostPayouts.editIfsc}
          setEditIfsc={hostPayouts.setEditIfsc}
          editAccountName={hostPayouts.editAccountName}
          setEditAccountName={hostPayouts.setEditAccountName}
          payoutSaveSuccess={hostPayouts.payoutSaveSuccess}
          payoutSaveError={hostPayouts.payoutSaveError}
          isSavingPayout={hostPayouts.isSavingPayout}
          onSavePayoutDetails={hostPayouts.handleSavePayoutDetails}
          onUnlinkPayoutMethod={hostPayouts.handleUnlinkPayoutMethod}
        />

        <CallSummary
          callSummaryModal={hostCalls.callSummaryModal}
          onClose={() => hostCalls.setCallSummaryModal(null)}
        />

        <ReportUserModal
          showReportModal={showReportModal}
          setShowReportModal={setShowReportModal}
          isAudioExperience={hostStatus.isAudioExperience}
          selectedReportReason={selectedReportReason}
          setSelectedReportReason={setSelectedReportReason}
          reportNotes={reportNotes}
          setReportNotes={setReportNotes}
          onSubmitReport={handleSubmitSafetyReportAndDisconnect}
        />

        <BlockUserModal
          showBlockConfirmModal={showBlockConfirmModal}
          setShowBlockConfirmModal={setShowBlockConfirmModal}
          isAudioExperience={hostStatus.isAudioExperience}
          activeCallEvent={activeCallEvent}
          selectedBlockReason={selectedBlockReason}
          setSelectedBlockReason={setSelectedBlockReason}
          onConfirmBlock={handleConfirmBlockCaller}
        />

        <ProfileEditor
          showPhotoModal={showPhotoModal}
          setShowPhotoModal={setShowPhotoModal}
          photoDraft={photoDraft}
          setPhotoDraft={setPhotoDraft}
          photoError={photoError}
          setPhotoError={setPhotoError}
          isUploadingHostPhoto={isUploadingHostPhoto}
          setIsUploadingHostPhoto={setIsUploadingHostPhoto}
          photoSuccessToast={photoSuccessToast}
          onSavePhoto={handleSavePhoto}
          showChangePinModal={showChangePinModal}
          setShowChangePinModal={setShowChangePinModal}
          currentPinInput={currentPinInput}
          setCurrentPinInput={setCurrentPinInput}
          newPinInput={newPinInput}
          setNewPinInput={setNewPinInput}
          confirmPinInput={confirmPinInput}
          setConfirmPinInput={setConfirmPinInput}
          showNewPin={showNewPin}
          setShowNewPin={setShowNewPin}
          pinChangeError={pinChangeError}
          pinSuccessToast={pinSuccessToast}
          onChangePinSubmit={handleChangePinSubmit}
        />
      </HostLayout>
    </HostWorkspaceContext.Provider>
  );
}

export default HostWorkspaceLayout;

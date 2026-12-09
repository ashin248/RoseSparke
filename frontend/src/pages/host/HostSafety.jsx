/**
 * RoseSparke Host Safety Page
 * Host safety standards, emergency moderation triggers, and protection guidelines.
 */

import React from "react";
import { Link } from "react-router-dom";
import { ShieldAlert, ArrowLeft, ShieldCheck, UserX, AlertTriangle, Lock } from "lucide-react";
import { useHostDashboard } from "../../hooks/host/useHostDashboard";
import HostLayout from "../../components/host/layout/HostLayout";
import HostHeader from "../../components/host/layout/HostHeader";
import HostNavigation from "../../components/host/layout/HostNavigation";
import ReportUserModal from "../../components/host/safety/ReportUserModal";
import ProfileEditor from "../../components/host/profile/ProfileEditor";
import { triggerHaptic } from "../../utils/haptics";

export function HostSafety() {
  const d = useHostDashboard();
  const activeHost = d.activeHost;

  if (!activeHost?.id) return null;

  const hasActiveCaller = Boolean(d.store?.activeCallEvent?.callerId);

  return (
    <HostLayout
      activeSection="about"
      remoteAudioRef={d.hostWebRTC.remoteAudioRef}
      reportSuccessToast={d.reportSuccessToast}
      blockSuccessToast={d.blockSuccessToast}
      availabilityFeedback={d.hostStatus.availabilityFeedback}
      header={
        <HostHeader
          activeHost={activeHost}
          activeHostAvatar={d.activeHostAvatar}
          onOpenPhotoModal={d.openPhotoModal}
          onSwitchSection={d.handleSwitchSection}
          onLogout={d.handleSafeLogout}
          showHomeButton={true}
        />
      }
      footer={
        <HostNavigation
          activeHost={activeHost}
          activeSection="about"
          onSelectServiceMode={d.hostStatus.handleSelectServiceMode}
          onSwitchSection={d.handleSwitchSection}
        />
      }
    >
      <div className="w-full space-y-4 p-2 sm:p-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                d.navigate("/host/dashboard");
              }}
              aria-label="Back to Dashboard"
              className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-300 hover:text-white transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-rose-500" />
              <h1 className="text-xl font-black text-white tracking-tight">Host Safety &amp; Moderation</h1>
            </div>
          </div>
        </div>

        {/* Safety Notice Card */}
        <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 space-y-2 shadow-lg">
          <div className="flex items-center gap-2 text-rose-300 font-bold text-sm">
            <AlertTriangle className="w-4 h-4" />
            <span>Zero Tolerance Policy</span>
          </div>
          <p className="leading-relaxed text-[11px] text-rose-200/90">
            RoseSparke prioritizes your privacy and protection. You have full authority to end calls, report inappropriate callers, and block users at any time without penalty.
          </p>
        </div>

        {/* Safety Features */}
        <div className="space-y-2">
          <div className="p-3.5 rounded-2xl bg-[#0c0d1c] border border-white/10 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0">
              <UserX className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-white">Instant Block &amp; Disconnect</h4>
              <p className="text-[10px] text-gray-400">
                Ends an active call immediately and prevents the blocked caller from reaching your account again.
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#0c0d1c] border border-white/10 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-purple-500/15 text-purple-400 flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-white">Account &amp; Moderation Enforcement</h4>
              <p className="text-[10px] text-gray-400">
                Reports are logged directly to Admin Trust &amp; Safety for account restriction or permanent ban review.
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#0c0d1c] border border-white/10 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-white">Earnings Protection</h4>
              <p className="text-[10px] text-gray-400">
                You retain all valid INR earnings accrued up to the moment of a safety disconnect.
              </p>
            </div>
          </div>
        </div>

        {/* Trigger Action: Live Call Emergency Report OR Offline Grievance Portal */}
        {hasActiveCaller ? (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              d.setShowReportModal(true);
            }}
            className="w-full py-2.5 rounded-full bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-bold text-xs shadow-lg shadow-rose-950/60 active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-2"
          >
            <ShieldAlert className="w-4 h-4" />
            <span>File Emergency Safety Report</span>
          </button>
        ) : (
          <div className="space-y-2">
            <p className="text-center text-[11px] text-gray-400">
              Live emergency reporting is available during an active call. For past incidents or offline complaints, use the Grievance Portal:
            </p>
            <Link
              to="/grievance"
              className="w-full py-2.5 rounded-full bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-bold text-xs shadow-lg shadow-rose-950/60 active:scale-95 transition-all flex items-center justify-center gap-2"
            >
              <ShieldAlert className="w-4 h-4" />
              <span>Report Past Incident via Grievance Portal</span>
            </Link>
          </div>
        )}
      </div>

      <ReportUserModal
        showReportModal={d.showReportModal}
        setShowReportModal={d.setShowReportModal}
        isAudioExperience={d.hostStatus.isAudioExperience}
        selectedReportReason={d.selectedReportReason}
        setSelectedReportReason={d.setSelectedReportReason}
        reportNotes={d.reportNotes}
        setReportNotes={d.setReportNotes}
        onSubmitReport={d.handleSubmitSafetyReportAndDisconnect}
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
    </HostLayout>
  );
}

export default HostSafety;

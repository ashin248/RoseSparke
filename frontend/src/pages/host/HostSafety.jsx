/**
 * RoseSparke Host Safety Page
 * Creator safety standards, emergency moderation triggers, and protection guidelines.
 * Supports both embedded dashboard view and standalone page route.
 */

import React from "react";
import { ShieldAlert, ArrowLeft, ShieldCheck, UserX, AlertTriangle, Lock } from "lucide-react";
import { useHostDashboard } from "../../hooks/host/useHostDashboard";
import HostLayout from "../../components/host/layout/HostLayout";
import HostHeader from "../../components/host/layout/HostHeader";
import HostNavigation from "../../components/host/layout/HostNavigation";
import ReportUserModal from "../../components/host/safety/ReportUserModal";
import ProfileEditor from "../../components/host/profile/ProfileEditor";
import { triggerHaptic } from "../../utils/haptics";

function HostSafetyContent(props) {
  const onOpenReportModal = props.onOpenReportModal;
  const onBack = props.onBack;

  return (
    <div className="w-full space-y-4 animate-in fade-in duration-200 p-2 sm:p-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              onBack?.();
            }}
            className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-300 hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-rose-500" />
            <h1 className="text-xl font-black text-white tracking-tight">Host Safety & Moderation</h1>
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
          RoseSparke prioritizes your privacy and protection. You have total authority to terminate calls, report inappropriate callers, and permanently block users anytime without penalty.
        </p>
      </div>

      {/* Safety Features */}
      <div className="space-y-2">
        <div className="p-3.5 rounded-2xl bg-[#0c0d1c] border border-white/10 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0">
            <UserX className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-white">Instant Block & Disconnect</h4>
            <p className="text-[10px] text-gray-400">
              Drops active call immediately and prevents user from reaching you again.
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#0c0d1c] border border-white/10 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-purple-500/15 text-purple-400 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-white">IP & Device Level Bans</h4>
            <p className="text-[10px] text-gray-400">
              Offenders are locked out across hardware identifiers, not just user accounts.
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
              You retain all valid coins earned up to the moment of safety disconnect.
            </p>
          </div>
        </div>
      </div>

      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => {
          triggerHaptic(15);
          onOpenReportModal?.();
        }}
        className="w-full py-2.5 rounded-full bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-bold text-xs shadow-lg shadow-rose-950/60 active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-2"
      >
        <ShieldAlert className="w-4 h-4" />
        <span>File Emergency Safety Report</span>
      </button>
    </div>
  );
}

function HostSafetyStandalone(props) {
  const d = useHostDashboard();

  const activeHost = props.activeHost ?? d?.activeHost;
  const activeHostAvatar = props.activeHostAvatar ?? d?.activeHostAvatar;
  const onOpenReportModal = props.onOpenReportModal ?? (() => d?.setShowReportModal(true));
  const onBack = props.onBack ?? (() => d?.navigate("/host/dashboard"));

  return (
    <HostLayout
      activeSection="about"
      header={
        <HostHeader
          activeHost={activeHost}
          activeHostAvatar={activeHostAvatar}
          onOpenPhotoModal={d?.openPhotoModal}
          onSwitchSection={d?.handleSwitchSection}
          onLogout={() => {
            d?.logoutHost();
            d?.navigate("/host/login", { replace: true });
          }}
          showHomeButton={true}
        />
      }
      footer={
        <HostNavigation
          activeHost={activeHost}
          activeSection="about"
          onSelectServiceMode={d?.hostStatus?.handleSelectServiceMode}
          onSwitchSection={d?.handleSwitchSection}
        />
      }
    >
      <HostSafetyContent
        onOpenReportModal={onOpenReportModal}
        onBack={onBack}
      />

      {d && (
        <>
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
            onChangePinSubmit={d.handleChangePinSubmit}
          />
        </>
      )}
    </HostLayout>
  );
}

export function HostSafety(props) {
  if (props.isEmbedded) {
    return <HostSafetyContent {...props} />;
  }
  return <HostSafetyStandalone {...props} />;
}

export default HostSafety;

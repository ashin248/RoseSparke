/**
 * RoseSparke Host Settings Page
 * Workstation preferences: service mode selection, online toggle, and security PIN management.
 */

import React from "react";
import { Settings, ArrowLeft } from "lucide-react";
import { useHostDashboard } from "../../hooks/host/useHostDashboard";
import HostLayout from "../../components/host/layout/HostLayout";
import HostHeader from "../../components/host/layout/HostHeader";
import HostNavigation from "../../components/host/layout/HostNavigation";
import ProfileEditor from "../../components/host/profile/ProfileEditor";
import { triggerHaptic } from "../../utils/haptics";

export function HostSettings() {
  const d = useHostDashboard();
  const activeHost = d.activeHost;

  if (!activeHost?.id) return null;

  const isHostOnline = d.hostStatus.isHostOnline;
  const currentPref = String(
    activeHost.servicePreference || activeHost.serviceType || "both"
  ).toLowerCase();
  const hasAudio = currentPref.includes("audio") || currentPref.includes("voice");
  const hasVideo = currentPref.includes("video");
  const isBothSelected =
    currentPref.includes("both") || (hasAudio && hasVideo) || (!hasAudio && !hasVideo);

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
              <Settings className="w-5 h-5 text-gray-400" />
              <h1 className="text-xl font-black text-white tracking-tight">Workstation Settings</h1>
            </div>
          </div>
        </div>

        {/* Online / Offline Status */}
        <div className="p-4 rounded-2xl bg-[#0c0d1c] border border-white/10 flex items-center justify-between gap-3 shadow-md">
          <div>
            <span className="text-xs font-bold text-white block">Workstation Discoverability</span>
            <span className="text-[11px] text-gray-400 block">
              {isHostOnline ? "You are visible in Discover" : "Hidden from Discover & incoming calls"}
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              d.hostStatus.handleToggleOnline(!isHostOnline);
            }}
            className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
              isHostOnline
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                : "bg-zinc-800 text-zinc-400 border border-zinc-700"
            }`}
          >
            {isHostOnline ? "Online" : "Offline"}
          </button>
        </div>

        {/* Service Mode Selector */}
        <div className="p-4 rounded-2xl bg-[#0c0d1c] border border-white/10 space-y-2.5 shadow-md">
          <span className="text-xs font-bold text-white block">Call Type Preference</span>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: "Audio Call", label: "Audio Only" },
              { id: "Video Call", label: "Video Only" },
              { id: "Both", label: "Audio & Video" },
            ].map((mode) => {
              const isSelected =
                mode.id === "Both"
                  ? isBothSelected
                  : mode.id === "Audio Call"
                  ? !isBothSelected && hasAudio
                  : !isBothSelected && hasVideo;

              return (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    triggerHaptic(15);
                    d.hostStatus.handleSelectServiceMode(mode.id);
                  }}
                  className={`py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    isSelected
                      ? "bg-purple-600 text-white shadow-md shadow-purple-950/50"
                      : "bg-white/5 text-gray-400 hover:text-white"
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Security PIN Settings */}
        <div className="p-4 rounded-2xl bg-[#0c0d1c] border border-white/10 flex items-center justify-between gap-3 shadow-md">
          <div>
            <span className="text-xs font-bold text-white block">Host Login PIN</span>
            <div className="text-xs font-mono text-cyan-300 mt-0.5 flex items-center gap-2">
              <span>Configured (Protected on Server)</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              d.openChangePinModal();
            }}
            className="px-3 py-1 rounded-full bg-cyan-950/80 border border-cyan-500/50 text-cyan-300 text-xs font-bold cursor-pointer"
          >
            Change PIN
          </button>
        </div>
      </div>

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

export default HostSettings;

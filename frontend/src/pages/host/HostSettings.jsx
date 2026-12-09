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

export function HostSettings(props) {
  const fallbackDashboard = useHostDashboard();
  const d = props.isEmbedded ? null : fallbackDashboard;

  const activeHost = props.activeHost ?? d?.activeHost;
  const isHostOnline = props.isHostOnline ?? d?.hostStatus?.isHostOnline ?? false;
  const onToggleOnline = props.onToggleOnline ?? d?.hostStatus?.handleToggleOnline;
  const onSelectServiceMode = props.onSelectServiceMode ?? d?.hostStatus?.handleSelectServiceMode;
  const onOpenChangePinModal = props.onOpenChangePinModal ?? d?.openChangePinModal;
  const onBack = props.onBack ?? (() => d?.navigate("/host/dashboard"));

  const currentPref = String(activeHost?.servicePreference || activeHost?.serviceType || "both").toLowerCase();

  const content = (
    <div className="w-full space-y-4 animate-in fade-in duration-200 p-2 sm:p-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              onBack();
            }}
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
            {isHostOnline ? "You are visible in client search" : "Hidden from Discover & incoming calls"}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(15);
            if (onToggleOnline) onToggleOnline(!isHostOnline);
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
              mode.id === "Audio Call"
                ? currentPref.includes("audio")
                : mode.id === "Video Call"
                ? !currentPref.includes("audio") && currentPref.includes("video")
                : !currentPref.includes("audio") && !currentPref.includes("video");

            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  if (onSelectServiceMode) onSelectServiceMode(mode.id);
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
            if (onOpenChangePinModal) onOpenChangePinModal();
          }}
          className="px-3 py-1 rounded-full bg-cyan-950/80 border border-cyan-500/50 text-cyan-300 text-xs font-bold cursor-pointer"
        >
          Change PIN
        </button>
      </div>
    </div>
  );

  if (props.isEmbedded) {
    return content;
  }

  return (
    <HostLayout
      activeSection="about"
      header={
        <HostHeader
          activeHost={activeHost}
          activeHostAvatar={d?.activeHostAvatar}
          onOpenPhotoModal={d?.openPhotoModal}
          onSwitchSection={d?.handleSwitchSection}
          onLogout={() => {
            d?.logoutHost();
            d?.navigate("/host/login");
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
      {content}

      {d && (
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
      )}
    </HostLayout>
  );
}

export default HostSettings;

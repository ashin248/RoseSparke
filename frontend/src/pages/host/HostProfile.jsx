/**
 * RoseSparke Host Profile Page
 * Dedicated page for viewing and managing creator profile information.
 */

import React from "react";
import { User, ArrowLeft, Camera, Lock } from "lucide-react";
import { useHostDashboard } from "../../hooks/host/useHostDashboard";
import HostLayout from "../../components/host/layout/HostLayout";
import HostHeader from "../../components/host/layout/HostHeader";
import HostNavigation from "../../components/host/layout/HostNavigation";
import HostProfileCard from "../../components/host/profile/HostProfileCard";
import ProfileEditor from "../../components/host/profile/ProfileEditor";
import { triggerHaptic } from "../../utils/haptics";

export function HostProfile(props) {
  const fallbackDashboard = useHostDashboard();
  const d = props.isEmbedded ? null : fallbackDashboard;

  const activeHost = props.activeHost ?? d?.activeHost;
  const activeHostAvatar = props.activeHostAvatar ?? d?.activeHostAvatar;
  const onOpenPhotoModal = props.onOpenPhotoModal ?? d?.openPhotoModal;
  const onOpenChangePinModal = props.onOpenChangePinModal ?? d?.openChangePinModal;
  const onBack = props.onBack ?? (() => d?.navigate("/host/dashboard"));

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
            <User className="w-5 h-5 text-fuchsia-400" />
            <h1 className="text-xl font-black text-white tracking-tight">Host Profile</h1>
          </div>
        </div>
      </div>

      {/* Profile Card */}
      <HostProfileCard
        activeHost={activeHost}
        activeHostAvatar={activeHostAvatar}
        onOpenPhotoModal={onOpenPhotoModal}
      />

      {/* Quick Settings Actions */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            onOpenPhotoModal();
          }}
          className="p-3.5 rounded-2xl bg-[#0c0d1c] border border-white/10 hover:border-fuchsia-500/40 text-left transition-all cursor-pointer flex items-center gap-3"
        >
          <div className="w-9 h-9 rounded-xl bg-fuchsia-500/15 text-fuchsia-400 flex items-center justify-center shrink-0">
            <Camera className="w-4 h-4" />
          </div>
          <div>
            <span className="text-xs font-bold text-white block">Profile Photo</span>
            <span className="text-[10px] text-gray-400 block">Change avatar image</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            onOpenChangePinModal();
          }}
          className="p-3.5 rounded-2xl bg-[#0c0d1c] border border-white/10 hover:border-cyan-500/40 text-left transition-all cursor-pointer flex items-center gap-3"
        >
          <div className="w-9 h-9 rounded-xl bg-cyan-500/15 text-cyan-400 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div>
            <span className="text-xs font-bold text-white block">Security PIN</span>
            <span className="text-[10px] text-gray-400 block">Update 4-digit PIN</span>
          </div>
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
          activeHostAvatar={activeHostAvatar}
          onOpenPhotoModal={onOpenPhotoModal}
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

export default HostProfile;

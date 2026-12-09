/**
 * RoseSparke Host Call History Page
 * Dedicated page for browsing and filtering call transaction history.
 */

import React from "react";
import { Clock, ArrowLeft } from "lucide-react";
import { useHostDashboard } from "../../hooks/host/useHostDashboard";
import HostLayout from "../../components/host/layout/HostLayout";
import HostHeader from "../../components/host/layout/HostHeader";
import HostNavigation from "../../components/host/layout/HostNavigation";
import CallLedger from "../../components/host/earnings/CallLedger";
import ProfileEditor from "../../components/host/profile/ProfileEditor";
import { triggerHaptic } from "../../utils/haptics";

export function HostCallHistory() {
  const d = useHostDashboard();
  const activeHost = d.activeHost;

  if (!activeHost?.id) return null;

  const totalCount = d.mergedLedger.length;
  const filteredCount = d.filteredCallLedger.length;
  const isFiltered = d.ledgerFilter !== "all" || Boolean(d.searchCaller.trim());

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
              <Clock className="w-5 h-5 text-purple-400" />
              <h1 className="text-xl font-black text-white tracking-tight">Call History</h1>
            </div>
          </div>

          <span className="text-xs text-gray-400 font-mono">
            {isFiltered
              ? `${filteredCount} of ${totalCount}`
              : `${totalCount} ${totalCount === 1 ? "Record" : "Records"}`}
          </span>
        </div>

        {/* Call Ledger (pass unfiltered mergedLedger so filtered empty states are accurate) */}
        <CallLedger
          callLedger={d.mergedLedger}
          ledgerFilter={d.ledgerFilter}
          setLedgerFilter={d.setLedgerFilter}
          searchCaller={d.searchCaller}
          setSearchCaller={d.setSearchCaller}
        />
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

export default HostCallHistory;

/**
 * RoseSparke Host Call History Page
 * Dedicated page for browsing and filtering call transaction history.
 * Supports both embedded dashboard view and standalone page route.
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

function HostCallHistoryContent(props) {
  const callLedger = props.callLedger ?? [];
  const ledgerFilter = props.ledgerFilter ?? "all";
  const setLedgerFilter = props.setLedgerFilter;
  const searchCaller = props.searchCaller ?? "";
  const setSearchCaller = props.setSearchCaller;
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
            <Clock className="w-5 h-5 text-purple-400" />
            <h1 className="text-xl font-black text-white tracking-tight">Call History</h1>
          </div>
        </div>

        <span className="text-xs text-gray-400 font-mono">
          {callLedger.length} Records
        </span>
      </div>

      {/* Call Ledger */}
      <CallLedger
        callLedger={callLedger}
        ledgerFilter={ledgerFilter}
        setLedgerFilter={setLedgerFilter}
        searchCaller={searchCaller}
        setSearchCaller={setSearchCaller}
      />
    </div>
  );
}

function HostCallHistoryStandalone(props) {
  const d = useHostDashboard();

  const activeHost = props.activeHost ?? d?.activeHost;
  const activeHostAvatar = props.activeHostAvatar ?? d?.activeHostAvatar;
  const callLedger = props.callLedger ?? d?.filteredCallLedger ?? [];
  const ledgerFilter = props.ledgerFilter ?? d?.ledgerFilter ?? "all";
  const setLedgerFilter = props.setLedgerFilter ?? d?.setLedgerFilter;
  const searchCaller = props.searchCaller ?? d?.searchCaller ?? "";
  const setSearchCaller = props.setSearchCaller ?? d?.setSearchCaller;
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
      <HostCallHistoryContent
        callLedger={callLedger}
        ledgerFilter={ledgerFilter}
        setLedgerFilter={setLedgerFilter}
        searchCaller={searchCaller}
        setSearchCaller={setSearchCaller}
        onBack={onBack}
      />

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
      )}
    </HostLayout>
  );
}

export function HostCallHistory(props) {
  if (props.isEmbedded) {
    return <HostCallHistoryContent {...props} />;
  }
  return <HostCallHistoryStandalone {...props} />;
}

export default HostCallHistory;

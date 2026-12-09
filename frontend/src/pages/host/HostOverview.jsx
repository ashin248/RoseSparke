/**
 * RoseSparke Host Overview Page
 * Financial overview displaying metric cards, quick wallet actions,
 * destination bank/UPI details, and recent call history.
 * Supports both embedded dashboard view and standalone page route.
 */

import React from "react";
import { Link } from "react-router-dom";
import { Phone, ChevronDown, Clock, Building2, User, ShieldAlert, Settings } from "lucide-react";
import { useHostDashboard } from "../../hooks/host/useHostDashboard";
import HostLayout from "../../components/host/layout/HostLayout";
import HostHeader from "../../components/host/layout/HostHeader";
import HostNavigation from "../../components/host/layout/HostNavigation";
import HostStats from "../../components/host/dashboard/HostStats";
import HostQuickActions from "../../components/host/dashboard/HostQuickActions";
import CallLedger from "../../components/host/earnings/CallLedger";
import PayoutHistory from "../../components/host/earnings/PayoutHistory";
import ProfileEditor from "../../components/host/profile/ProfileEditor";

function HostOverviewContent(props) {
  const formattedTodayEarnings = props.formattedTodayEarnings ?? "0.00";
  const lifetimeEarnings = props.lifetimeEarnings ?? 0;
  const todayTalktimeMinutes = props.todayTalktimeMinutes ?? 0;
  const todayCallsCount = props.todayCallsCount ?? 0;
  const activeHost = props.activeHost;
  const activePayoutRequest = props.activePayoutRequest;
  const payoutHistory = props.payoutHistory ?? [];
  const onOpenWithdrawModal = props.onOpenWithdrawModal;
  const onOpenEditPayoutModal = props.onOpenEditPayoutModal;
  const onOpenChangePinModal = props.onOpenChangePinModal;
  const callLedger = props.callLedger ?? [];
  const ledgerFilter = props.ledgerFilter ?? "all";
  const setLedgerFilter = props.setLedgerFilter;
  const searchCaller = props.searchCaller ?? "";
  const setSearchCaller = props.setSearchCaller;
  const onSwitchSection = props.onSwitchSection;

  return (
    <div className="w-full space-y-3.5 animate-in fade-in duration-200">
      {/* Title Row */}
      <div className="flex items-center justify-between pt-1">
        <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
          Financial Overview
        </h1>
        {onSwitchSection && (
          <button
            type="button"
            onClick={() => onSwitchSection("calls")}
            className="py-1.5 px-3.5 rounded-full bg-[#34115b] hover:bg-[#46177b] border border-purple-500/40 text-purple-200 font-bold text-xs flex items-center gap-1.5 shadow-md active:scale-95 transition-all cursor-pointer"
          >
            <Phone className="w-3.5 h-3.5 text-purple-300" />
            <span>Calls</span>
            <ChevronDown className="w-3.5 h-3.5 text-purple-300" />
          </button>
        )}
      </div>

      {/* 2x2 Metric Cards */}
      <HostStats
        formattedTodayEarnings={formattedTodayEarnings}
        lifetimeEarnings={lifetimeEarnings}
        todayTalktimeMinutes={todayTalktimeMinutes}
        todayCallsCount={todayCallsCount}
      />

      {/* Available Balance & Quick Actions */}
      <HostQuickActions
        activeHost={activeHost}
        activePayoutRequest={activePayoutRequest}
        payoutHistory={payoutHistory}
        onOpenWithdrawModal={onOpenWithdrawModal}
        onOpenEditPayoutModal={onOpenEditPayoutModal}
        onOpenChangePinModal={onOpenChangePinModal}
      />

      {/* Quick Navigation Links to Dedicated Pages */}
      <div className="grid grid-cols-5 gap-1.5">
        {[
          { to: "/host/history", label: "History", icon: Clock, color: "text-purple-400" },
          { to: "/host/payouts", label: "Payouts", icon: Building2, color: "text-orange-400" },
          { to: "/host/profile", label: "Profile", icon: User, color: "text-fuchsia-400" },
          { to: "/host/safety", label: "Safety", icon: ShieldAlert, color: "text-rose-400" },
          { to: "/host/settings", label: "Settings", icon: Settings, color: "text-cyan-400" },
        ].map((item) => {
          const NavIcon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-white/10 bg-[#0b0d1f] py-2 px-1 text-[10px] font-bold text-gray-300 transition-all hover:border-purple-500/40 hover:text-white active:scale-95"
            >
              <NavIcon className={`h-3.5 w-3.5 ${item.color}`} />
              <span className="truncate max-w-full">{item.label}</span>
            </Link>
          );
        })}
      </div>

      {/* Call History Section */}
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

function HostOverviewStandalone(props) {
  const d = useHostDashboard();

  const formattedTodayEarnings = props.formattedTodayEarnings ?? d?.formattedTodayEarnings ?? "0.00";
  const lifetimeEarnings = props.lifetimeEarnings ?? d?.lifetimeEarnings ?? 0;
  const todayTalktimeMinutes = props.todayTalktimeMinutes ?? d?.todayTalktimeMinutes ?? 0;
  const todayCallsCount = props.todayCallsCount ?? d?.todayCallsCount ?? 0;
  const activeHost = props.activeHost ?? d?.activeHost;
  const activeHostAvatar = props.activeHostAvatar ?? d?.activeHostAvatar;
  const activePayoutRequest = props.activePayoutRequest ?? d?.hostPayouts?.activePayoutRequest;
  const payoutHistory = props.payoutHistory ?? d?.hostPayouts?.payoutHistory ?? [];
  const onOpenWithdrawModal = props.onOpenWithdrawModal ?? (() => d?.hostPayouts?.setShowWithdrawModal(true));
  const onOpenEditPayoutModal = props.onOpenEditPayoutModal ?? (() => d?.hostPayouts?.setShowEditPayoutModal(true));
  const onOpenChangePinModal = props.onOpenChangePinModal ?? d?.openChangePinModal;
  const callLedger = props.callLedger ?? d?.filteredCallLedger ?? [];
  const ledgerFilter = props.ledgerFilter ?? d?.ledgerFilter ?? "all";
  const setLedgerFilter = props.setLedgerFilter ?? d?.setLedgerFilter;
  const searchCaller = props.searchCaller ?? d?.searchCaller ?? "";
  const setSearchCaller = props.setSearchCaller ?? d?.setSearchCaller;
  const onSwitchSection = props.onSwitchSection ?? d?.handleSwitchSection;

  // Standalone page rendering with full layout & modals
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
      <HostOverviewContent
        formattedTodayEarnings={formattedTodayEarnings}
        lifetimeEarnings={lifetimeEarnings}
        todayTalktimeMinutes={todayTalktimeMinutes}
        todayCallsCount={todayCallsCount}
        activeHost={activeHost}
        activePayoutRequest={activePayoutRequest}
        payoutHistory={payoutHistory}
        onOpenWithdrawModal={onOpenWithdrawModal}
        onOpenEditPayoutModal={onOpenEditPayoutModal}
        onOpenChangePinModal={onOpenChangePinModal}
        callLedger={callLedger}
        ledgerFilter={ledgerFilter}
        setLedgerFilter={setLedgerFilter}
        searchCaller={searchCaller}
        setSearchCaller={setSearchCaller}
        onSwitchSection={onSwitchSection}
      />

      {/* Modals when standalone */}
      {d && (
        <>
          <PayoutHistory
            activeHost={activeHost}
            showWithdrawModal={d.hostPayouts.showWithdrawModal}
            setShowWithdrawModal={d.hostPayouts.setShowWithdrawModal}
            withdrawAmount={d.hostPayouts.withdrawAmount}
            setWithdrawAmount={d.hostPayouts.setWithdrawAmount}
            withdrawError={d.hostPayouts.withdrawError}
            setWithdrawError={d.hostPayouts.setWithdrawError}
            isSubmittingPayout={d.hostPayouts.isSubmittingPayout}
            payoutMinAmount={d.hostPayouts.payoutMinAmount}
            dailyAutoLimitINR={d.hostPayouts.dailyAutoLimitINR}
            todayWithdrawnINR={d.hostPayouts.todayWithdrawnINR}
            autoPayoutsPaused={d.hostPayouts.autoPayoutsPaused}
            autoPayoutsPausedReason={d.hostPayouts.autoPayoutsPausedReason}
            onRequestPayoutSubmit={d.hostPayouts.handleRequestPayoutSubmit}
            showEditPayoutModal={d.hostPayouts.showEditPayoutModal}
            setShowEditPayoutModal={d.hostPayouts.setShowEditPayoutModal}
            payoutFormMethod={d.hostPayouts.payoutFormMethod}
            setPayoutFormMethod={d.hostPayouts.setPayoutFormMethod}
            editGpayNumber={d.hostPayouts.editGpayNumber}
            setEditGpayNumber={d.hostPayouts.setEditGpayNumber}
            editBankAccount={d.hostPayouts.editBankAccount}
            setEditBankAccount={d.hostPayouts.setEditBankAccount}
            editIfsc={d.hostPayouts.editIfsc}
            setEditIfsc={d.hostPayouts.setEditIfsc}
            editAccountName={d.hostPayouts.editAccountName}
            setEditAccountName={d.hostPayouts.setEditAccountName}
            payoutSaveSuccess={d.hostPayouts.payoutSaveSuccess}
            payoutSaveError={d.hostPayouts.payoutSaveError}
            isSavingPayout={d.hostPayouts.isSavingPayout}
            onSavePayoutDetails={d.hostPayouts.handleSavePayoutDetails}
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
        </>
      )}
    </HostLayout>
  );
}

export function HostOverview(props) {
  if (props.isEmbedded) {
    return <HostOverviewContent {...props} />;
  }
  return <HostOverviewStandalone {...props} />;
}

export default HostOverview;

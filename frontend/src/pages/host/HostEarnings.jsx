/**
 * RoseSparke Host Earnings Page
 * Dedicated page for viewing wallet balance, today's income, and lifetime revenue.
 * Supports both embedded dashboard view and standalone page route.
 */

import React from "react";
import { ArrowLeft, Wallet } from "lucide-react";
import { useHostDashboard } from "../../hooks/host/useHostDashboard";
import HostLayout from "../../components/host/layout/HostLayout";
import HostHeader from "../../components/host/layout/HostHeader";
import HostNavigation from "../../components/host/layout/HostNavigation";
import EarningsSummary from "../../components/host/earnings/EarningsSummary";
import PayoutHistory from "../../components/host/earnings/PayoutHistory";
import ProfileEditor from "../../components/host/profile/ProfileEditor";
import { triggerHaptic } from "../../utils/haptics";

function HostEarningsContent(props) {
  const activeHost = props.activeHost;
  const formattedTodayEarnings = props.formattedTodayEarnings ?? "0.00";
  const lifetimeEarnings = props.lifetimeEarnings ?? 0;
  const onOpenWithdrawModal = props.onOpenWithdrawModal;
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
            <Wallet className="w-5 h-5 text-emerald-400" />
            <h1 className="text-xl font-black text-white tracking-tight">Earnings & Wallet</h1>
          </div>
        </div>
      </div>

      {/* Main Earnings Card */}
      <EarningsSummary
        walletBalance={activeHost?.walletBalance || 0}
        formattedTodayEarnings={formattedTodayEarnings}
        lifetimeEarnings={lifetimeEarnings}
        onOpenWithdrawModal={onOpenWithdrawModal}
      />
    </div>
  );
}

function HostEarningsStandalone(props) {
  const d = useHostDashboard();

  const activeHost = props.activeHost ?? d?.activeHost;
  const activeHostAvatar = props.activeHostAvatar ?? d?.activeHostAvatar;
  const formattedTodayEarnings = props.formattedTodayEarnings ?? d?.formattedTodayEarnings ?? "0.00";
  const lifetimeEarnings = props.lifetimeEarnings ?? d?.lifetimeEarnings ?? 0;
  const onOpenWithdrawModal = props.onOpenWithdrawModal ?? (() => d?.hostPayouts?.setShowWithdrawModal(true));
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
      <HostEarningsContent
        activeHost={activeHost}
        formattedTodayEarnings={formattedTodayEarnings}
        lifetimeEarnings={lifetimeEarnings}
        onOpenWithdrawModal={onOpenWithdrawModal}
        onBack={onBack}
      />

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

export function HostEarnings(props) {
  if (props.isEmbedded) {
    return <HostEarningsContent {...props} />;
  }
  return <HostEarningsStandalone {...props} />;
}

export default HostEarnings;

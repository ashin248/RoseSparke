/**
 * RoseSparke Host Payouts Page
 * Dedicated page for managing withdrawals and bank / Google Pay accounts.
 * Supports both embedded dashboard view and standalone page route.
 */

import React from "react";
import { Building2, ArrowLeft } from "lucide-react";
import { useHostDashboard } from "../../hooks/host/useHostDashboard";
import HostLayout from "../../components/host/layout/HostLayout";
import HostHeader from "../../components/host/layout/HostHeader";
import HostNavigation from "../../components/host/layout/HostNavigation";
import PayoutHistory from "../../components/host/earnings/PayoutHistory";
import { renderPayoutStatusBadge } from "../../components/host/dashboard/HostQuickActions";
import ProfileEditor from "../../components/host/profile/ProfileEditor";
import { triggerHaptic } from "../../utils/haptics";
import { UPI_VPA_REGEX } from "../../utils/payoutValidation";

function HostPayoutsContent(props) {
  const activeHost = props.activeHost;
  const activePayoutRequest = props.activePayoutRequest;
  const payoutHistory = props.payoutHistory ?? [];
  const onOpenWithdrawModal = props.onOpenWithdrawModal;
  const onOpenEditPayoutModal = props.onOpenEditPayoutModal;
  const onBack = props.onBack;

  const balance = Number(activeHost?.walletBalance || 0);
  const resolvedUpi = String(
    activeHost?.upiId ||
      (UPI_VPA_REGEX.test(String(activeHost?.gpayNumber || "").trim())
        ? activeHost.gpayNumber
        : "")
  ).trim();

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
            <Building2 className="w-5 h-5 text-orange-400" />
            <h1 className="text-xl font-black text-white tracking-tight">Payouts & Banking</h1>
          </div>
        </div>
      </div>

      {/* Available Balance Box */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-[#290c58] via-[#350d68] to-[#450d5e] border border-purple-500/50 shadow-xl space-y-2">
        <span className="text-purple-200/90 font-bold text-xs block">Available Balance</span>
        <div className="text-3xl font-black text-white">
          ₹{balance.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
        <div className="pt-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              if (onOpenWithdrawModal) onOpenWithdrawModal();
            }}
            className="py-2 px-5 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-extrabold text-xs shadow-lg shadow-orange-950/50 transition-all cursor-pointer active:scale-95"
          >
            Request Payout Transfer
          </button>
        </div>
      </div>

      {/* Linked Account */}
      <div className="p-4 rounded-2xl bg-[#090b1c] border border-white/10 flex items-center justify-between gap-3 shadow-md">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-400 shrink-0">
            <Building2 className="w-5 h-5" />
          </div>

          <div className="min-w-0">
            <span className="text-xs text-gray-400 font-medium block">
              {!(activeHost?.preferredPayoutMethod === "upi" && resolvedUpi) && activeHost?.bankAccount
                ? "Bank Account Transfer (Default)"
                : resolvedUpi
                  ? "Google Pay / UPI (Default)"
                  : "Payout Method"}
            </span>
            <div className="text-sm font-black text-white truncate">
              {!(activeHost?.preferredPayoutMethod === "upi" && resolvedUpi) && activeHost?.bankAccount ? (
                <span>
                  ••••{activeHost.bankAccount.slice(-4)}{" "}
                  <span className="text-xs text-purple-300 font-mono">({activeHost.ifsc})</span>
                </span>
              ) : (
                resolvedUpi || "Not Linked"
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            if (onOpenEditPayoutModal) onOpenEditPayoutModal();
          }}
          className="px-3 py-1 rounded-full bg-purple-950/80 border border-purple-500/40 text-purple-300 text-xs font-bold hover:bg-purple-900/80 transition-colors cursor-pointer shrink-0"
        >
          Change
        </button>
      </div>

      {/* Active Payout Request */}
      {activePayoutRequest && (
        <div className="p-3 rounded-2xl bg-[#090918] border border-pink-500/30 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white">
              Latest Transfer: ₹{Number(activePayoutRequest.amount || 0).toFixed(2)}
            </span>
            {renderPayoutStatusBadge(
              activePayoutRequest.status,
              activePayoutRequest.refundedAt
            )}
          </div>
          <div className="text-[10px] text-gray-400 flex items-center justify-between gap-2">
            <span className="truncate">
              {activePayoutRequest.method}
              {activePayoutRequest.utr ? ` • UTR: ${activePayoutRequest.utr}` : ""}
            </span>
            <span className="font-mono text-gray-500 shrink-0">{activePayoutRequest.time}</span>
          </div>
        </div>
      )}

      {/* Full Payout History */}
      {payoutHistory.length > 0 && (
        <div className="p-4 rounded-2xl bg-[#090b1c] border border-white/10 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
            Transfer History
          </h3>
          <div className="divide-y divide-white/5">
            {payoutHistory.map((item) => (
              <div
                key={item.payoutId || item.id}
                className="py-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-bold text-white block">
                    ₹{Number(item.amount || 0).toFixed(2)}
                  </span>
                  <span className="text-[11px] text-gray-400 truncate block">
                    {item.method}
                    {item.utr ? ` • UTR: ${item.utr}` : ""}
                  </span>
                  {item.failureReason && (
                    <span className="text-[10px] text-rose-400 block">
                      {item.failureReason}
                    </span>
                  )}
                </div>
                <div className="text-right shrink-0 space-y-1">
                  {renderPayoutStatusBadge(item.status, item.refundedAt)}
                  <span className="text-[10px] text-gray-500 font-mono block">
                    {item.time}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function HostPayoutsStandalone(props) {
  const d = useHostDashboard();

  const activeHost = props.activeHost ?? d?.activeHost;
  const activeHostAvatar = props.activeHostAvatar ?? d?.activeHostAvatar;
  const activePayoutRequest = props.activePayoutRequest ?? d?.hostPayouts?.activePayoutRequest;
  const payoutHistory = props.payoutHistory ?? d?.hostPayouts?.payoutHistory ?? [];
  const onOpenWithdrawModal = props.onOpenWithdrawModal ?? (() => d?.hostPayouts?.setShowWithdrawModal(true));
  const onOpenEditPayoutModal = props.onOpenEditPayoutModal ?? (() => d?.hostPayouts?.setShowEditPayoutModal(true));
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
      <HostPayoutsContent
        activeHost={activeHost}
        activePayoutRequest={activePayoutRequest}
        payoutHistory={payoutHistory}
        onOpenWithdrawModal={onOpenWithdrawModal}
        onOpenEditPayoutModal={onOpenEditPayoutModal}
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

export function HostPayouts(props) {
  if (props.isEmbedded) {
    return <HostPayoutsContent {...props} />;
  }
  return <HostPayoutsStandalone {...props} />;
}

export default HostPayouts;

import React, { useState, useCallback } from "react";
import Toast from "../../Toast";
import RegistrationHeader from "./components/RegistrationHeader";
import RegistrationTabs from "./components/RegistrationTabs";
import RegistrationForm from "./components/RegistrationForm";
import HostRegistrationSuccess from "./components/HostRegistrationSuccess";
import HostInviteForm from "./components/HostInviteForm";
import HostInviteList from "./components/HostInviteList";
import ConfirmActionModal from "./components/ConfirmActionModal";
import { useHostRegistration } from "./hooks/useHostRegistration";
import { useHostInvites } from "./hooks/useHostInvites";
import { triggerHaptic } from "../../../utils/haptics";
import { playAdminStepSound } from "../../../utils/adminAuth";

export default function AdminRegisterLady() {
  const [activeTab, setActiveTab] = useState("manual");
  const [toast, setToast] = useState(null);

  // Tab 1: Manual Registration hook
  const registration = useHostRegistration(setToast);

  // Tab 2: Invite Links & Tracking hook
  const invites = useHostInvites(setToast);

  // Tab switch handler
  const handleSwitchTab = useCallback((tab) => {
    triggerHaptic(15);
    playAdminStepSound();
    setActiveTab(tab);
  }, []);

  return (
    <div className="min-h-screen w-full bg-[#030308] text-white flex flex-col justify-start selection:bg-pink-500 selection:text-white relative overflow-x-hidden font-sans p-4 sm:p-8">
      {/* Toast Notification Container */}
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Ambient Cyber Neon Background Glows */}
      <div className="fixed top-[-10%] left-[-10%] w-[500px] h-[500px] rounded-full bg-blue-600/10 blur-[150px] pointer-events-none" />
      <div className="fixed bottom-[-10%] right-[-10%] w-[500px] h-[500px] rounded-full bg-pink-600/10 blur-[150px] pointer-events-none" />

      {/* Page Container */}
      <div className="max-w-4xl w-full mx-auto relative z-10">
        {/* Top Header */}
        <RegistrationHeader />

        {/* Dual Tab Switcher */}
        <RegistrationTabs activeTab={activeTab} onSwitchTab={handleSwitchTab} />

        {/* TAB 1: MANUAL REGISTRATION BY ADMIN */}
        {activeTab === "manual" && (
          <div className="rounded-3xl bg-[#070714] border border-[#3b1d60] shadow-[0_0_50px_rgba(59,29,96,0.35)] p-6 sm:p-8 relative">
            {registration.createdHost ? (
              <HostRegistrationSuccess
                createdHost={registration.createdHost}
                pin={registration.pin}
                onRegisterAnother={registration.handleResetRegistration}
                setToast={setToast}
              />
            ) : (
              <RegistrationForm
                name={registration.name}
                setName={registration.setName}
                age={registration.age}
                setAge={registration.setAge}
                phone={registration.phone}
                setPhone={registration.setPhone}
                serviceType={registration.serviceType}
                setServiceType={registration.setServiceType}
                selectedLanguages={registration.selectedLanguages}
                onToggleLanguage={registration.handleToggleLanguage}
                gpayNumber={registration.gpayNumber}
                setGpayNumber={registration.setGpayNumber}
                bankAccountName={registration.bankAccountName}
                setBankAccountName={registration.setBankAccountName}
                bankAccount={registration.bankAccount}
                setBankAccount={registration.setBankAccount}
                ifsc={registration.ifsc}
                setIfsc={registration.setIfsc}
                pin={registration.pin}
                setPin={registration.setPin}
                showPin={registration.showPin}
                setShowPin={registration.setShowPin}
                hostImage={registration.hostImage}
                isUploadingPhoto={registration.isUploadingPhoto}
                onPhotoUpload={registration.handlePhotoUpload}
                onResetPhoto={registration.handleResetPhoto}
                manualError={registration.manualError}
                isManualSubmitting={registration.isManualSubmitting}
                onGenerateRandomPin={registration.handleGenerateRandomPin}
                onSubmit={registration.handleManualSubmit}
              />
            )}
          </div>
        )}

        {/* TAB 2: REGISTER LADY SELF / INVITE LINK */}
        {activeTab === "invite" && (
          <div className="space-y-8">
            <HostInviteForm
              invitePhone={invites.invitePhone}
              setInvitePhone={invites.setInvitePhone}
              nameNote={invites.nameNote}
              setNameNote={invites.setNameNote}
              validity={invites.validity}
              setValidity={invites.setValidity}
              isGenerating={invites.isGenerating}
              inviteError={invites.inviteError}
              generatedInvite={invites.generatedInvite}
              hasCopiedMain={invites.hasCopiedMain}
              onGenerateInvite={invites.handleGenerateInvite}
              onCopyMainLink={invites.handleCopyMainLink}
              onDispatchMainWhatsApp={invites.handleDispatchMainWhatsApp}
            />

            <HostInviteList
              isLoading={invites.isLoadingInvites}
              totalCount={invites.processedInvites.length}
              trackingFilter={invites.trackingFilter}
              setTrackingFilter={invites.setTrackingFilter}
              searchQuery={invites.searchQuery}
              setSearchQuery={invites.setSearchQuery}
              filteredInvites={invites.filteredInvites}
              copiedRowId={invites.copiedRowId}
              activeMenuId={invites.activeMenuId}
              setActiveMenuId={invites.setActiveMenuId}
              menuRef={invites.menuRef}
              onInspectInvite={invites.setSelectedInviteModal}
              onCopyRowLink={invites.handleCopyRowLink}
              onDispatchRowWhatsApp={invites.handleDispatchRowWhatsApp}
              onRevokeInvite={invites.requestRevokeInvite}
              onDeleteInvite={invites.requestDeleteInvite}
            />
          </div>
        )}
      </div>

      {/* INSPECTION MODAL */}
      <ConfirmActionModal
        selectedInvite={invites.selectedInviteModal}
        onClose={() => invites.setSelectedInviteModal(null)}
        onCopyLink={invites.handleCopyRowLink}
        onDispatchWhatsApp={invites.handleDispatchRowWhatsApp}
      />

      {/* DESTRUCTIVE INVITE ACTION CONFIRMATION MODAL */}
      {invites.pendingAction && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (!invites.isProcessingAction && event.target === event.currentTarget) {
              invites.setPendingAction(null);
            }
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="invite-action-confirm-title"
            className="w-full max-w-sm rounded-3xl bg-[#0c0c1e] border border-rose-500/40 p-6 shadow-2xl space-y-4 text-left"
          >
            <h3
              id="invite-action-confirm-title"
              className="text-base font-bold text-white"
            >
              {invites.pendingAction.type === "revoke"
                ? "Revoke Invite Token?"
                : "Delete Invite Record?"}
            </h3>
            <p className="text-xs text-gray-300 leading-relaxed">
              {invites.pendingAction.type === "revoke" ? (
                <>
                  Immediately invalidate the invite link for{" "}
                  <span className="font-bold text-white font-mono">
                    {invites.pendingAction.invite?.phone}
                  </span>
                  ? They will no longer be able to self-register with this link.
                </>
              ) : (
                <>
                  Permanently remove the invite audit record for{" "}
                  <span className="font-bold text-white font-mono">
                    {invites.pendingAction.invite?.phone}
                  </span>
                  ? This cannot be undone.
                </>
              )}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={invites.isProcessingAction}
                onClick={() => invites.setPendingAction(null)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-gray-200 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={invites.isProcessingAction}
                onClick={invites.handleConfirmPendingAction}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {invites.isProcessingAction
                  ? "Processing..."
                  : invites.pendingAction.type === "revoke"
                  ? "Yes, Revoke"
                  : "Yes, Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

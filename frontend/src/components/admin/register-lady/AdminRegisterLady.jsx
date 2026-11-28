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
                selectedLanguages={registration.selectedLanguages}
                onToggleLanguage={registration.handleToggleLanguage}
                gpayNumber={registration.gpayNumber}
                setGpayNumber={registration.setGpayNumber}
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
              onRevokeInvite={invites.handleRevokeInvite}
              onDeleteInvite={invites.handleDeleteInvite}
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
    </div>
  );
}

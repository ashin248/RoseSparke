import React from "react";
import {
  ShieldCheck,
  X,
  Download,
  Printer,
  AlertCircle,
} from "lucide-react";
import DossierSection from "./DossierSection";
import { downloadDossierJson, printDossier } from "../utils/dossierExport";
import { formatSafeDateTime } from "../utils/reportFormatters";

export default function DossierModal({
  dossierData,
  dossierError,
  onClose,
}) {
  if (!dossierData && !dossierError) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose?.();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dossier-modal-title"
        className="max-w-3xl w-full max-h-[90vh] bg-[#0c0c1a] border border-violet-500/50 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-left"
      >
        {/* Dossier Header */}
        <div className="px-6 py-4 border-b border-white/10 bg-[#070714] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-violet-600/20 border border-violet-500/40 flex items-center justify-center text-violet-300">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3
                id="dossier-modal-title"
                className="text-sm sm:text-base font-black text-white flex items-center gap-2 flex-wrap"
              >
                <span>Section 79 IT Act Compliance Audit Dossier</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-violet-950 text-violet-300 border border-violet-500/40 font-mono">
                  AUDIT LOG EXPORT
                </span>
              </h3>
              <p className="text-[11px] text-gray-400 font-mono">
                User ID: {dossierData?.userRegistration?.userCode || dossierData?.userRegistration?.userId || "N/A"} • Generated:{" "}
                {formatSafeDateTime(
                  dossierData?.complianceCertificate?.generatedAt,
                  "Not recorded"
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close audit dossier"
            className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Dossier Content Body */}
        <div className="p-6 overflow-y-auto space-y-4 text-xs font-sans text-gray-300">
          {dossierError ? (
            <div className="p-6 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 space-y-2 text-center">
              <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
              <h4 className="text-sm font-bold text-white">Audit Dossier Unavailable</h4>
              <p className="text-xs text-gray-400 max-w-md mx-auto">{dossierError}</p>
            </div>
          ) : (
            <>
              {/* Section 1: Server-Recorded Compliance Metadata */}
              <DossierSection title="1. Server-Recorded Compliance Metadata">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono">
                  <div className="p-2.5 rounded-xl bg-black/40 border border-white/5 space-y-0.5">
                    <span className="text-gray-500 block text-[10px]">Statutory Authority:</span>
                    <span className="text-violet-300 font-semibold">
                      {dossierData.complianceCertificate?.statutoryAuthority ||
                        "Not specified in record"}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-black/40 border border-white/5 space-y-0.5">
                    <span className="text-gray-500 block text-[10px]">Data Retention Standard:</span>
                    <span className="text-white">
                      {dossierData.complianceCertificate?.dataRetentionStandard ||
                        "Not specified in record"}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-black/40 border border-white/5 space-y-0.5">
                    <span className="text-gray-500 block text-[10px]">Platform Intermediary:</span>
                    <span className="text-pink-300">
                      {dossierData.complianceCertificate?.platformName ||
                        "Not specified in record"}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-black/40 border border-white/5 space-y-0.5">
                    <span className="text-gray-500 block text-[10px]">Transmission Mode:</span>
                    <span className="text-cyan-300">
                      {dossierData.complianceCertificate?.transmissionMode ||
                        "Not specified in record"}
                    </span>
                  </div>
                </div>

                {dossierData.complianceCertificate?.serverMediaStorage && (
                  <div className="p-2.5 rounded-xl bg-emerald-950/20 border border-emerald-500/20 text-[11px] text-emerald-300">
                    <span className="font-bold">Server Media Storage Note: </span>
                    <span>{dossierData.complianceCertificate.serverMediaStorage}</span>
                  </div>
                )}
              </DossierSection>

              {/* Section 2: User Account Registration & Forensic Records */}
              <DossierSection
                title="2. User Account Registration &amp; Forensic Profile"
                badge="Access Logged in AuditLog"
              >
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] font-mono">
                  <div className="p-2 rounded-xl bg-black/40 border border-teal-500/25">
                    <span className="text-gray-500 block text-[10px]">User ID Number:</span>
                    <span className="text-teal-300 font-bold">
                      {dossierData.userRegistration?.userCode || "N/A"}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-black/40 border border-white/5">
                    <span className="text-gray-500 block text-[10px]">Internal Account ID:</span>
                    <span className="text-white font-bold break-all">
                      {dossierData.userRegistration?.userId || "N/A"}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-black/40 border border-white/5">
                    <span className="text-gray-500 block text-[10px]">Client Nickname:</span>
                    <span className="text-white">
                      {dossierData.userRegistration?.nickname || "User"}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-black/40 border border-violet-500/25">
                    <span className="text-gray-500 block text-[10px]">Registered Email (LE Dossier):</span>
                    <span className="text-white break-all">
                      {dossierData.userRegistration?.email || "N/A"}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-black/40 border border-white/5">
                    <span className="text-gray-500 block text-[10px]">Account Role:</span>
                    <span className="text-cyan-300 uppercase">
                      {dossierData.userRegistration?.role || "client"}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-black/40 border border-white/5">
                    <span className="text-gray-500 block text-[10px]">Coin Balance:</span>
                    <span className="text-amber-400">
                      🪙 {dossierData.userRegistration?.currentCoinBalance ?? 0}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-black/40 border border-white/5">
                    <span className="text-gray-500 block text-[10px]">Sanction Status:</span>
                    <span
                      className={
                        dossierData.userRegistration?.isBanned
                          ? "text-rose-400 font-bold uppercase"
                          : "text-emerald-400 uppercase"
                      }
                    >
                      {dossierData.userRegistration?.isBanned ? "Permanently Banned" : "Active"}
                    </span>
                  </div>
                </div>
              </DossierSection>

              {/* Section 3: Legal Consent & Age Verification */}
              {dossierData.legalConsentAndAgeVerification && (
                <DossierSection title="3. Legal Consent &amp; Age Verification Records">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono">
                    <div className="p-2 rounded-xl bg-black/40 border border-white/5">
                      <span className="text-gray-500 block text-[10px]">Age Verification Status:</span>
                      <span className="text-emerald-400 font-bold">
                        {dossierData.legalConsentAndAgeVerification.is18PlusVerified
                          ? "✓ Verified 18+ Adult"
                          : "Pending Verification"}
                      </span>
                    </div>
                    <div className="p-2 rounded-xl bg-black/40 border border-white/5">
                      <span className="text-gray-500 block text-[10px]">Terms Acceptance Timestamp:</span>
                      <span className="text-white">
                        {formatSafeDateTime(
                          dossierData.legalConsentAndAgeVerification.termsAcceptedAt,
                          "N/A"
                        )}
                      </span>
                    </div>
                  </div>

                  {Array.isArray(dossierData.legalConsentAndAgeVerification.legalDeclarations) && (
                    <div className="p-2.5 rounded-xl bg-black/40 border border-white/5 space-y-1 text-[11px]">
                      <span className="text-gray-400 font-semibold block">Affirmed Declarations:</span>
                      {dossierData.legalConsentAndAgeVerification.legalDeclarations.map((dec, i) => (
                        <div key={i} className="flex items-start gap-1.5 text-gray-300">
                          <span className="text-emerald-400">✓</span>
                          <span>{dec}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </DossierSection>
              )}

              {/* Section 4: Access & Device Login History */}
              {Array.isArray(dossierData.accessAndLoginHistory) && (
                <DossierSection title="4. Access &amp; Device Session Audit History">
                  <div className="space-y-1.5 font-mono text-xs">
                    {dossierData.accessAndLoginHistory.map((entry, idx) => (
                      <div
                        key={idx}
                        className="p-2 rounded-xl bg-black/40 border border-white/5 flex items-center justify-between"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-violet-400 font-bold">{entry.ip || "N/A"}</span>
                          <span className="text-gray-500 text-[10px] truncate max-w-xs">
                            {entry.userAgent || "Client Device"}
                          </span>
                        </div>
                        <span className="text-gray-400 text-[10px]">
                          {formatSafeDateTime(entry.timestamp, "Recent")}
                        </span>
                      </div>
                    ))}
                  </div>
                </DossierSection>
              )}

              {/* Section 5: Misconduct Incident Reports & Strikes */}
              <DossierSection
                title="5. Misconduct Incident Reports &amp; Community Strikes"
                badge={`Strike Count: ${dossierData.userRegistration?.strikeCount || 0}/3`}
              >
                <div className="space-y-2">
                  {(dossierData.incidentReportsAgainstUser || []).map((rep, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-xl bg-rose-950/20 border border-rose-500/20 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-rose-300 font-bold">
                          Report #{idx + 1} • {rep.reasonTag || rep.reason || "Incident"}
                        </span>
                        <span className="text-gray-500">{rep.timestamp || "Recent"}</span>
                      </div>
                      <p className="text-gray-300 text-[11px]">{rep.notes || rep.reason}</p>
                    </div>
                  ))}
                  {(!dossierData.incidentReportsAgainstUser ||
                    dossierData.incidentReportsAgainstUser.length === 0) && (
                    <p className="text-gray-500 text-xs italic">No prior incidents logged.</p>
                  )}
                </div>
              </DossierSection>
            </>
          )}
        </div>

        {/* Dossier Footer Actions */}
        <div className="px-6 py-4 border-t border-white/10 bg-[#0a0a18] flex flex-wrap items-center justify-between gap-3">
          <span className="text-[10px] text-gray-500 font-mono">
            Server-generated audit record export
          </span>
          <div className="flex items-center gap-2">
            {dossierData && (
              <>
                <button
                  type="button"
                  onClick={() => downloadDossierJson(dossierData)}
                  className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-lg transition-all"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download JSON Dossier</span>
                </button>

                <button
                  type="button"
                  onClick={() => printDossier(dossierData)}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-all"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Dossier</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white text-xs cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

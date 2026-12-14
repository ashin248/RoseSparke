import React, { useEffect } from "react";
import { ShieldCheck, X, Mail, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { COMPLIANCE_INFO } from "../../config/compliance";

/**
 * RoseSparke Community Guidelines, Privacy & Terms Modal
 */
export default function TermsModal({ isOpen, onClose, onAccept }) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        onClose?.();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleAgree = () => {
    onAccept?.();
    onClose?.();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className="relative w-full max-w-2xl max-h-[85vh] bg-[#0c0c1d] border border-white/10 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-gray-200"
        role="dialog"
        aria-modal="true"
        aria-labelledby="terms-modal-title"
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-white/10 flex items-center justify-between bg-[#12122b]/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-rose-500 to-pink-600 flex items-center justify-center text-white shadow-lg shadow-rose-500/20">
              <ShieldCheck className="w-5 h-5" />
            </div>

            <div>
              <h2
                id="terms-modal-title"
                className="text-base sm:text-lg font-bold text-white tracking-wide"
              >
                Terms, Privacy &amp; Community Guidelines
              </h2>

              <p className="text-xs text-rose-300">
                Safe, Private &amp; Respectful Platform Standards (18+ Only)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close terms and conditions"
            className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-gray-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 text-xs sm:text-sm leading-relaxed text-gray-300">
          {/* Welcome */}
          <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-start gap-3 text-rose-200 text-xs">
            <Sparkles className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />

            <span>
              Welcome to RoseSparke. By creating an account or using our voice and video calling
              platform, you agree to these Terms of Service, Privacy standards, and Community
              Guidelines governed by the laws of India.
            </span>
          </div>

          {/* 1. Age Restriction */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-white font-bold text-sm">
              <span className="w-6 h-6 rounded-lg bg-rose-600/20 border border-rose-500/30 flex items-center justify-center text-rose-300 text-xs font-mono">
                1
              </span>

              <h3>18+ Community for Adults</h3>
            </div>

            <p className="text-gray-400 pl-8">
              RoseSparke is strictly for adults aged 18 years and older. Minors are not permitted to
              register, purchase coins, or join audio/video calls. Accounts suspected of belonging
              to minors are immediately closed.
            </p>
          </section>

          {/* 2. Call Privacy & Transport Encryption */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-white font-bold text-sm">
              <span className="w-6 h-6 rounded-lg bg-rose-600/20 border border-rose-500/30 flex items-center justify-center text-rose-300 text-xs font-mono">
                2
              </span>

              <h3>Private, Unrecorded Calls</h3>
            </div>

            <p className="text-gray-400 pl-8">
              Live audio and video streams are transmitted via WebRTC with DTLS-SRTP transport
              encryption (direct or via secure TURN relay servers when required by network
              conditions):
            </p>

            <ul className="list-disc pl-12 space-y-1.5 text-gray-400 text-xs">
              <li>RoseSparke servers never record, monitor, or store live audio or video streams.</li>
              <li>Each participant is solely responsible for their conduct during live calls.</li>
              <li>
                Call metadata (timestamps, duration, billing) is retained for 180 days for billing
                integrity and statutory compliance under IT Rules 2021.
              </li>
            </ul>
          </section>

          {/* 3. Respectful Interaction */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-white font-bold text-sm">
              <span className="w-6 h-6 rounded-lg bg-rose-600/20 border border-rose-500/30 flex items-center justify-center text-rose-300 text-xs font-mono">
                3
              </span>

              <h3>Respectful &amp; Safe Conduct</h3>
            </div>

            <ul className="list-disc pl-12 space-y-1.5 text-gray-400 text-xs">
              <li>Harassment, abusive language, threats, or extortion are strictly prohibited.</li>
              <li>
                Taking unauthorized screenshots, recording calls, or redistributing another
                member&apos;s private video/audio without consent is prohibited.
              </li>
              <li>Exploitative, unlawful, or non-consensual content is zero-tolerance.</li>
              <li>
                Repeated verified abuse reports (including reports from 3 distinct community
                members) may result in immediate account suspension or permanent ban.
              </li>
            </ul>
          </section>

          {/* 4. Coins, Billing & Refund Policy */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-white font-bold text-sm">
              <span className="w-6 h-6 rounded-lg bg-rose-600/20 border border-rose-500/30 flex items-center justify-center text-rose-300 text-xs font-mono">
                4
              </span>

              <h3>Coins, Billing &amp; Refunds</h3>
            </div>

            <p className="text-gray-400 pl-8">
              Calls are billed per second using server-configured coin rates. Purchased coins are
              non-transferable digital credits for in-app calling and are non-refundable once
              credited, except in verified cases of duplicate charges or failed payment settlement
              reviewed through our support desk (5–7 working days to original payment method). See
              our{" "}
              <Link to="/refund-policy" onClick={onClose} className="text-rose-400 underline">
                Refund &amp; Cancellation Policy
              </Link>{" "}
              for details.
            </p>
          </section>

          {/* 5. Privacy & Data Retention */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-white font-bold text-sm">
              <span className="w-6 h-6 rounded-lg bg-rose-600/20 border border-rose-500/30 flex items-center justify-center text-rose-300 text-xs font-mono">
                5
              </span>

              <h3>Privacy &amp; Data Protection</h3>
            </div>

            <p className="text-gray-400 pl-8">
              We collect only essential account, authentication (Email OTP / Google Sign-In),
              payment receipt (processed via Cashfree), and safety log metadata. In line with IT
              Rules 2021 Rule 3(1)(h), security and transaction records are preserved for 180 days.
              See our full{" "}
              <Link to="/privacy" onClick={onClose} className="text-rose-400 underline">
                Privacy Policy
              </Link>{" "}
              for details.
            </p>
          </section>

          {/* 6. Help & Support */}
          <section className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
            <div className="flex items-center gap-2 text-rose-300 font-bold text-sm">
              <Mail className="w-4 h-4" />
              <h3>Safety &amp; Grievance Support</h3>
            </div>

            <div className="pt-1 text-xs space-y-1 font-mono text-gray-400">
              <p>
                • Officer:{" "}
                <span className="text-white">{COMPLIANCE_INFO.grievanceOfficer.name}</span>
              </p>
              <p>
                • Email:{" "}
                <a
                  href={`mailto:${COMPLIANCE_INFO.grievanceEmail}`}
                  className="text-rose-400 hover:underline font-semibold"
                >
                  {COMPLIANCE_INFO.grievanceEmail}
                </a>{" "}
                (CC:{" "}
                <a
                  href={`mailto:${COMPLIANCE_INFO.legalEmail}`}
                  className="text-gray-300 hover:underline"
                >
                  {COMPLIANCE_INFO.legalEmail}
                </a>
                )
              </p>
              <p>• SLA: Acknowledgment &le; 24 Hours | Resolution &le; 15 Days</p>
            </div>

            <div className="pt-2 flex flex-wrap gap-4">
              <Link
                to="/grievance"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 text-xs text-rose-400 hover:text-rose-300 underline font-semibold"
              >
                <span>Grievance &amp; Abuse Portal &rarr;</span>
              </Link>
              <Link
                to="/terms"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 text-xs text-gray-300 hover:text-white underline font-semibold"
              >
                <span>Full Terms &amp; Privacy &rarr;</span>
              </Link>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-white/10 bg-[#0a0a18] flex items-center justify-between">
          <span className="text-[11px] text-gray-500 font-mono">
            RoseSparke Standards • Governed by Indian Law
          </span>

          <button
            type="button"
            onClick={handleAgree}
            className="px-5 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 hover:opacity-95 text-white font-semibold text-xs transition-all cursor-pointer shadow-md shadow-rose-950/40"
          >
            I Understand &amp; Agree
          </button>
        </div>
      </div>
    </div>
  );
}

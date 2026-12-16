import React from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowLeft, ShieldCheck, Mail, Sparkles, Lock } from "lucide-react";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";
import { COMPLIANCE_INFO } from "../config/compliance";

export default function TermsPage() {
  const location = useLocation();
  const { authUser, currentHost, adminSession } = useRoseSparkeStore();
  const isPrivacyView = String(location.pathname || "").toLowerCase() === "/privacy";

  const backTarget = adminSession?.isAuthenticated
    ? "/admin/dashboard"
    : currentHost?.id
    ? "/host/dashboard"
    : authUser?.id
    ? "/"
    : "/auth";
  const backLabel = adminSession?.isAuthenticated
    ? "Back to Admin"
    : currentHost?.id
    ? "Back to Workstation"
    : authUser?.id
    ? "Back to App"
    : "Back to Sign In";

  return (
    <div className="min-h-screen bg-[#070712] text-white flex flex-col items-center justify-start py-8 px-4 sm:px-6">
      <div className="w-full max-w-3xl space-y-6">
        {/* Top Navigation */}
        <div className="flex items-center justify-between gap-2">
          <Link
            to={backTarget}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white text-xs font-semibold transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{backLabel}</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Link
              to="/terms"
              className={`px-3 py-1 rounded-full border transition-colors ${
                !isPrivacyView
                  ? "bg-rose-500/20 border-rose-500/40 text-rose-200 font-semibold"
                  : "bg-white/5 border-white/10 text-gray-400 hover:text-white"
              }`}
            >
              Terms
            </Link>
            <Link
              to="/privacy"
              className={`px-3 py-1 rounded-full border transition-colors ${
                isPrivacyView
                  ? "bg-rose-500/20 border-rose-500/40 text-rose-200 font-semibold"
                  : "bg-white/5 border-white/10 text-gray-400 hover:text-white"
              }`}
            >
              Privacy Policy
            </Link>
            <Link
              to="/refund-policy"
              className="px-3 py-1 rounded-full border bg-white/5 border-white/10 text-gray-400 hover:text-white transition-colors"
            >
              Refund Policy
            </Link>
          </div>
        </div>

        {/* Header */}
        <div className="space-y-2 text-left">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-500/10 border border-rose-500/30 text-xs font-medium text-rose-300">
            {isPrivacyView ? (
              <Lock className="w-3.5 h-3.5" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5" />
            )}
            <span>
              {isPrivacyView
                ? "Privacy & Data Protection Policy"
                : "Terms of Service & Community Guidelines"}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white">
            {isPrivacyView
              ? "Privacy Policy & Data Protection"
              : "Terms of Service & Community Guidelines"}
          </h1>
          <p className="text-xs text-gray-400">
            Effective Date: {COMPLIANCE_INFO.effectiveDate} • Governed by the Laws of India (including IT Rules 2021)
          </p>
        </div>

        {/* Welcome Banner */}
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-start gap-3 text-rose-200 text-xs sm:text-sm leading-relaxed">
          <Sparkles className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <span>
            {isPrivacyView
              ? "RoseSparke respects your privacy. This policy explains what account, payment, and call-metadata records we process, how real-time WebRTC media is protected, and how you can request account support or data deletion."
              : "Welcome to RoseSparke. These terms outline our 18+ eligibility standards, call billing and refund policy, host payout standards, privacy protections, and community conduct rules."}
          </span>
        </div>

        {isPrivacyView ? (
          <>
            <section className="p-6 rounded-3xl bg-[#0a0a1a] border border-white/10 space-y-3">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-rose-600/20 text-rose-300 text-xs flex items-center justify-center font-mono">1</span>
                Data We Collect
              </h2>
              <ul className="list-disc pl-6 space-y-1.5 text-xs sm:text-sm text-gray-400">
                <li><strong>Account Information:</strong> Email address (via Email OTP or Google Sign-In), chosen display nickname, and for Hosts, registered mobile number, spoken languages, profile photo, and payout bank/UPI details.</li>
                <li><strong>Transaction &amp; Call Metadata:</strong> Coin pack orders, Cashfree payment/payout reference IDs, call timestamps, durations, and coin/INR settlement amounts.</li>
                <li><strong>Safety &amp; Moderation Records:</strong> Abuse reports, block records, and security login logs used to enforce community protection.</li>
              </ul>
            </section>

            <section className="p-6 rounded-3xl bg-[#0a0a1a] border border-white/10 space-y-3">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-rose-600/20 text-rose-300 text-xs flex items-center justify-center font-mono">2</span>
                Live Audio &amp; Video Privacy
              </h2>
              <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
                Live calls are established via WebRTC using DTLS-SRTP transport encryption (direct peer-to-peer or through encrypted TURN relay servers when required by network NAT/firewall rules). RoseSparke servers do not record, store, or inspect live audio or video streams.
              </p>
            </section>

            <section className="p-6 rounded-3xl bg-[#0a0a1a] border border-white/10 space-y-3">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-rose-600/20 text-rose-300 text-xs flex items-center justify-center font-mono">3</span>
                Cookies, Local Storage &amp; Third-Party Processors
              </h2>
              <ul className="list-disc pl-6 space-y-1.5 text-xs sm:text-sm text-gray-400">
                <li><strong>Session Storage &amp; Cookies:</strong> Used strictly to keep your portal session authenticated and preserve lightweight UI preferences.</li>
                <li><strong>Google Sign-In:</strong> Used when you choose Google OAuth authentication.</li>
                <li><strong>Cashfree Payments &amp; Payouts:</strong> Processes INR coin purchases and Host/Admin bank or UPI transfers under PCI-DSS &amp; RBI norms.</li>
              </ul>
            </section>

            <section className="p-6 rounded-3xl bg-[#0a0a1a] border border-white/10 space-y-3">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-rose-600/20 text-rose-300 text-xs flex items-center justify-center font-mono">4</span>
                Data Retention &amp; Deletion Rights
              </h2>
              <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
                Pursuant to Rule 3(1)(h) of the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021, access logs, account identifiers, and transaction records are retained for a minimum of 180 days. You may request account closure or data review at any time by writing to{" "}
                <a
                  href={`mailto:${COMPLIANCE_INFO.grievanceEmail}`}
                  className="text-rose-300 hover:underline font-mono"
                >
                  {COMPLIANCE_INFO.grievanceEmail}
                </a>.
              </p>
            </section>
          </>
        ) : (
          <>
            {/* Section 1 */}
            <section className="p-6 rounded-3xl bg-[#0a0a1a] border border-white/10 space-y-3">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-rose-600/20 text-rose-300 text-xs flex items-center justify-center font-mono">1</span>
                18+ Community for Adults
              </h2>
              <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
                RoseSparke is created exclusively for consenting adults aged 18 and older to connect and converse. Accounts created by or on behalf of minors are strictly prohibited and will be promptly terminated.
              </p>
            </section>

            {/* Section 2 */}
            <section className="p-6 rounded-3xl bg-[#0a0a1a] border border-white/10 space-y-3">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-rose-600/20 text-rose-300 text-xs flex items-center justify-center font-mono">2</span>
                Private, Unrecorded Conversations
              </h2>
              <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
                RoseSparke connects participants via secure real-time WebRTC audio and video infrastructure:
              </p>
              <ul className="list-disc pl-6 space-y-1.5 text-xs text-gray-400">
                <li>Media streams are protected in transit using WebRTC DTLS-SRTP encryption (direct or via TURN relay when network conditions require).</li>
                <li>RoseSparke servers never record, listen in on, or store live audio or video calls.</li>
                <li>Each adult participant is independently responsible for their own words and actions during conversations.</li>
              </ul>
            </section>

            {/* Section 3 */}
            <section className="p-6 rounded-3xl bg-[#0a0a1a] border border-white/10 space-y-3">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-rose-600/20 text-rose-300 text-xs flex items-center justify-center font-mono">3</span>
                Respectful &amp; Safe Conduct
              </h2>
              <ul className="list-disc pl-6 space-y-1.5 text-xs text-gray-400">
                <li>Harassment, abusive language, threats, or extortion toward callers or hosts are strictly prohibited.</li>
                <li>Taking unauthorized screenshots, recording calls, or redistributing another person&apos;s private moments without consent is prohibited.</li>
                <li>Exploitative, unlawful, or non-consensual material of any kind is strictly banned.</li>
                <li>Accounts receiving repeated genuine abuse reports (including from 3 distinct community members) may be suspended or permanently banned following moderation review.</li>
              </ul>
            </section>

            {/* Section 4 */}
            <section className="p-6 rounded-3xl bg-[#0a0a1a] border border-white/10 space-y-3">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-rose-600/20 text-rose-300 text-xs flex items-center justify-center font-mono">4</span>
                Coins, Billing, Refunds &amp; Host Payouts
              </h2>
              <ul className="list-disc pl-6 space-y-1.5 text-xs text-gray-400">
                <li>Voice and video calls are billed per second at the server-configured coin rates displayed before and during calls.</li>
                <li>Purchased coins are non-transferable in-app credits for calling and are non-refundable once credited, except for verified duplicate payments or unsettled gateway charges investigated by support (processed within 5–7 working days to the original payment method).</li>
                <li>Host earnings are credited in INR and eligible for withdrawal to verified UPI or bank accounts subject to platform minimum withdrawal limits, daily auto-payout caps, and security review.</li>
              </ul>
              <div className="pt-1">
                <Link
                  to="/refund-policy"
                  className="text-xs text-rose-400 hover:text-rose-300 underline font-semibold"
                >
                  Read full Refund &amp; Cancellation Policy &rarr;
                </Link>
              </div>
            </section>

            {/* Section 5 */}
            <section className="p-6 rounded-3xl bg-[#0a0a1a] border border-white/10 space-y-3">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-rose-600/20 text-rose-300 text-xs flex items-center justify-center font-mono">5</span>
                Account Security, Data Retention &amp; Governing Law
              </h2>
              <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
                Basic account details, coin purchase receipts, and login activity logs are retained for 180 days in accordance with Indian digital platform safety regulations (IT Rules 2021). These Terms are governed by the laws of India.
              </p>
            </section>
          </>
        )}

        {/* Section 6: Shared Support & Grievance Desk */}
        <section className="p-6 rounded-3xl bg-white/[0.03] border border-white/10 space-y-3">
          <h2 className="text-base font-bold text-rose-300 flex items-center gap-2">
            <Mail className="w-5 h-5 text-rose-400" />
            Dedicated Support &amp; Grievance Help
          </h2>
          <p className="text-xs text-gray-300 leading-relaxed">
            If you face an issue, payment dispute, privacy request, or wish to report a concern about another user or host, contact our support desk:
          </p>
          <div className="text-xs font-mono text-gray-300 space-y-1.5 bg-black/40 p-4 rounded-xl border border-white/10">
            <p>
              Grievance Officer:{" "}
              <span className="text-white">{COMPLIANCE_INFO.grievanceOfficer.name}</span>{" "}
              ({COMPLIANCE_INFO.legalEntityName})
            </p>
            <p>
              Email:{" "}
              <a
                href={`mailto:${COMPLIANCE_INFO.grievanceEmail}`}
                className="text-rose-400 hover:underline"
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
            {(COMPLIANCE_INFO.grievanceOfficer.phone || COMPLIANCE_INFO.grievanceOfficer.address) && (
              <p>
                {COMPLIANCE_INFO.grievanceOfficer.phone && (
                  <>
                    Phone: <span className="text-cyan-300">{COMPLIANCE_INFO.grievanceOfficer.phone}</span>
                  </>
                )}
                {COMPLIANCE_INFO.grievanceOfficer.phone && COMPLIANCE_INFO.grievanceOfficer.address ? " • " : ""}
                {COMPLIANCE_INFO.grievanceOfficer.address && (
                  <>
                    Office: <span className="text-gray-300 font-sans">{COMPLIANCE_INFO.grievanceOfficer.address}</span>
                  </>
                )}
              </p>
            )}
            <p>Acknowledgment: &le; 24 Hours | Resolution: &le; 15 Days</p>
          </div>
          <div className="pt-1 flex flex-wrap items-center gap-4">
            <Link to="/grievance" className="text-xs text-rose-400 hover:text-rose-300 underline font-semibold">
              Grievance &amp; Abuse Portal &rarr;
            </Link>
            <Link to="/refund-policy" className="text-xs text-gray-300 hover:text-white underline font-semibold">
              Refund Policy &rarr;
            </Link>
            <Link to="/contact" className="text-xs text-gray-300 hover:text-white underline font-semibold">
              Contact Us &rarr;
            </Link>
            <Link to="/faq" className="text-xs text-gray-300 hover:text-white underline font-semibold">
              Help Center / FAQ &rarr;
            </Link>
          </div>
        </section>

        {/* Footer */}
        <footer className="text-center text-xs text-gray-500 pt-4 space-y-2">
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-gray-400">
            <Link to={authUser?.id ? "/" : "/auth"} className="hover:text-white transition-colors">
              {authUser?.id ? "App" : "Sign In"}
            </Link>
            <Link to="/about" className="hover:text-white transition-colors">About Us</Link>
            <Link to="/refund-policy" className="hover:text-white transition-colors">Refund Policy</Link>
            <Link to="/contact" className="hover:text-white transition-colors">Contact Us</Link>
            <Link to="/faq" className="hover:text-white transition-colors">FAQ</Link>
          </div>
          <p>
            &copy; {new Date().getFullYear()} {COMPLIANCE_INFO.brandName}
            {COMPLIANCE_INFO.legalEntityName &&
            COMPLIANCE_INFO.legalEntityName !== COMPLIANCE_INFO.brandName
              ? ` (${COMPLIANCE_INFO.legalEntityName})`
              : ""}
            . All rights reserved. Governed by the laws of India.
          </p>
        </footer>
      </div>
    </div>
  );
}

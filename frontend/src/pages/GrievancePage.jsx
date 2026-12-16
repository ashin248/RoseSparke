import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ShieldAlert,
  Scale,
  Mail,
  Clock,
  AlertTriangle,
  ArrowLeft,
  FileCheck2,
  Phone,
  MapPin,
  UserCheck,
} from "lucide-react";
import { fetchApi } from "../utils/apiClient";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";
import { COMPLIANCE_INFO } from "../config/compliance";

export default function GrievancePage() {
  const { authUser, currentHost, adminSession } = useRoseSparkeStore();
  const backTarget = adminSession?.isAuthenticated
    ? "/admin/dashboard"
    : currentHost?.id
    ? "/host/dashboard"
    : authUser?.id
    ? "/"
    : "/auth";
  const [formData, setFormData] = useState({
    complainantName: "",
    complainantEmail: "",
    phone: "",
    incidentType: "Harassment / Abuse",
    reportedUserId: "",
    description: "",
    declaration: false,
  });

  useEffect(() => {
    if (!authUser) return;
    setFormData((prev) => ({
      ...prev,
      complainantName: prev.complainantName || authUser.nickname || authUser.name || "",
      complainantEmail: prev.complainantEmail || authUser.email || "",
    }));
  }, [authUser]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionResult, setSubmissionResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");

  const incidentTypes = [
    "Harassment / Abuse",
    "Child Safety / Minor Protection (CSAM)",
    "Non-Consensual Recording / Screen Capture",
    "Blackmail / Extortion",
    "Impersonation / Fraud",
    "Other Violation of Intermediary Guidelines",
  ];

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");

    const cleanEmail = formData.complainantEmail.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg("Please enter a valid contact email address.");
      return;
    }

    if (!formData.description.trim()) {
      setErrorMsg("Please provide a description of the grievance.");
      return;
    }

    if (!formData.declaration) {
      setErrorMsg("Please accept the legal declaration before submitting.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetchApi("/auth/grievance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });

      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setSubmissionResult(data);
      } else {
        setErrorMsg(
          data?.message ||
            `Unable to submit grievance right now. Please try again or email ${COMPLIANCE_INFO.grievanceEmail}.`
        );
      }
    } catch {
      setErrorMsg(
        `Unable to reach the server right now. Please try again or email ${COMPLIANCE_INFO.grievanceEmail}.`
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#050510] text-gray-200 font-sans flex flex-col justify-between selection:bg-rose-500 selection:text-white">
      {/* Background ambient lighting */}
      <div className="fixed top-[-10%] left-[-10%] w-[500px] h-[500px] rounded-full bg-violet-600/10 blur-[140px] pointer-events-none" />
      <div className="fixed bottom-[-10%] right-[-10%] w-[500px] h-[500px] rounded-full bg-rose-600/10 blur-[140px] pointer-events-none" />

      {/* Navigation Bar */}
      <header className="sticky top-0 z-40 bg-[#0a0a1a]/90 backdrop-blur-xl border-b border-white/10 px-4 sm:px-8 py-3.5">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              to={backTarget}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-all"
              title="Return Back"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="flex items-center gap-2">
              <span className="text-lg font-black tracking-tight text-white">
                Rose<span className="text-rose-500">Sparke</span>
              </span>
              <span className="text-gray-500 text-sm">/</span>
              <span className="text-xs font-semibold text-gray-300 uppercase tracking-wider">
                Grievance &amp; Compliance Portal
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-emerald-400 font-mono bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 rounded-full">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Rule 3(2) IT Rules 2021 Active</span>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-8 py-8 sm:py-12 space-y-8 relative z-10">
        {/* Statutory Intro Header */}
        <div className="text-center space-y-3 max-w-2xl mx-auto">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-violet-500/10 border border-violet-500/30 text-xs font-mono text-violet-300">
            <Scale className="w-3.5 h-3.5" />
            <span>Grievance Redressal Mechanism</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            Report Abuse &amp; Statutory Grievance Desk
          </h1>
          <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
            To ensure a safe, welcoming, and transparent environment in line with
            community standards, RoseSparke provides a dedicated and responsive support process.
          </p>
        </div>

        {/* Statutory Grievance Officer Disclosure Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-5 rounded-2xl bg-[#0c0c20] border border-white/10 space-y-2.5">
            <div className="flex items-center gap-2 text-violet-400 font-semibold text-sm">
              <UserCheck className="w-4 h-4" />
              <span>Designated Grievance Officer</span>
            </div>
            <div className="space-y-1 text-xs">
              <p className="text-white font-bold">
                {COMPLIANCE_INFO.grievanceOfficer.name}
              </p>
              <p className="text-[11px] text-violet-300">
                {COMPLIANCE_INFO.grievanceOfficer.designation}
              </p>
              <p className="text-[11px] text-gray-500">
                Entity: {COMPLIANCE_INFO.legalEntityName}
              </p>
            </div>
            {COMPLIANCE_INFO.grievanceOfficer.address && (
              <div className="pt-1.5 border-t border-white/10 flex items-start gap-2 text-[11px] text-gray-400">
                <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>{COMPLIANCE_INFO.grievanceOfficer.address}</span>
              </div>
            )}
          </div>

          <div className="p-5 rounded-2xl bg-[#0c0c20] border border-white/10 space-y-2.5">
            <div className="flex items-center gap-2 text-rose-400 font-semibold text-sm">
              <Mail className="w-4 h-4" />
              <span>Official Contact &amp; Helpline</span>
            </div>
            <div className="space-y-1.5 text-xs">
              <p>
                <span className="text-gray-500">Email: </span>
                <a
                  href={`mailto:${COMPLIANCE_INFO.grievanceOfficer.email}`}
                  className="text-rose-300 hover:underline font-mono font-semibold break-all"
                >
                  {COMPLIANCE_INFO.grievanceOfficer.email}
                </a>
              </p>
              <p className="text-[11px] text-gray-400">
                CC:{" "}
                <a
                  href={`mailto:${COMPLIANCE_INFO.legalEmail}`}
                  className="text-gray-300 hover:underline font-mono"
                >
                  {COMPLIANCE_INFO.legalEmail}
                </a>
              </p>
              {COMPLIANCE_INFO.grievanceOfficer.phone && (
                <p className="flex items-center gap-1.5 text-xs text-gray-200 font-mono">
                  <Phone className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span>{COMPLIANCE_INFO.grievanceOfficer.phone}</span>
                </p>
              )}
              <p className="text-[11px] text-gray-500">
                Hours: {COMPLIANCE_INFO.supportHours}
              </p>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-[#0c0c20] border border-white/10 space-y-2.5">
            <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm">
              <Clock className="w-4 h-4" />
              <span>Statutory SLA Timeline</span>
            </div>
            <p className="text-xs text-emerald-300 font-semibold">
              Acknowledgment: &le; 24 Hours
              <br />
              Resolution: &le; 15 Days
            </p>
            <p className="text-[11px] text-gray-400 leading-relaxed">
              Immediate escalation (within 24 hours) for non-consensual content,
              CSAM, extortion, or account suspension appeals.
            </p>
          </div>
        </div>

        {/* Submission Result Success State */}
        {submissionResult ? (
          <div className="p-8 rounded-3xl bg-emerald-950/30 border border-emerald-500/40 text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-emerald-500/20 border border-emerald-500/40 mx-auto flex items-center justify-center text-emerald-400 shadow-xl">
              <FileCheck2 className="w-7 h-7" />
            </div>
            <h2 className="text-xl font-bold text-white">Grievance Successfully Registered</h2>
            <div className="inline-block px-4 py-2 rounded-xl bg-black/50 border border-white/10 font-mono text-sm text-emerald-300">
              Reference Ticket: <strong>{submissionResult.ticketNumber}</strong>
            </div>
            <p className="text-xs sm:text-sm text-gray-300 max-w-lg mx-auto leading-relaxed">
              {submissionResult.message}
            </p>
            {submissionResult.acknowledgmentEmailSent && (
              <p className="text-xs text-emerald-300/90 max-w-md mx-auto">
                An automatic acknowledgment email with your ticket number has been sent to your contact email.
              </p>
            )}
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setSubmissionResult(null);
                  setFormData({
                    complainantName: authUser?.nickname || authUser?.name || "",
                    complainantEmail: authUser?.email || "",
                    phone: "",
                    incidentType: "Harassment / Abuse",
                    reportedUserId: "",
                    description: "",
                    declaration: false,
                  });
                }}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold cursor-pointer"
              >
                Submit Another Report
              </button>
              <Link
                to={backTarget}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
              >
                Return to RoseSparke
              </Link>
            </div>
          </div>
        ) : (
          /* Grievance Submission Form */
          <form
            onSubmit={handleSubmit}
            className="p-6 sm:p-8 rounded-3xl bg-[#0a0a1a] border border-white/10 space-y-5 shadow-2xl shadow-black/80"
          >
            <div className="border-b border-white/10 pb-4">
              <h2 className="text-lg font-bold text-white">Submit a Formal Complaint</h2>
              <p className="text-xs text-gray-400 mt-1">
                Please provide complete details so the compliance officer can inspect server logs
                and user audit trails under Rule 3(1)(h).
              </p>
            </div>

            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="grievance-name" className="text-xs font-medium text-gray-300">
                  Your Full Name (Optional)
                </label>
                <input
                  id="grievance-name"
                  type="text"
                  value={formData.complainantName}
                  onChange={(e) => setFormData({ ...formData, complainantName: e.target.value })}
                  placeholder="Enter your name"
                  className="w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 text-white text-xs focus:outline-none focus:border-violet-500"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="grievance-email" className="text-xs font-medium text-gray-300">
                  Contact Email <span className="text-rose-400">*</span>
                </label>
                <input
                  id="grievance-email"
                  type="email"
                  required
                  value={formData.complainantEmail}
                  onChange={(e) => setFormData({ ...formData, complainantEmail: e.target.value })}
                  placeholder="your-email@example.com"
                  className="w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 text-white text-xs focus:outline-none focus:border-violet-500"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="grievance-phone" className="text-xs font-medium text-gray-300">
                  Contact Phone (Optional)
                </label>
                <input
                  id="grievance-phone"
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="+91 98XXXXXXXX"
                  className="w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 text-white text-xs focus:outline-none focus:border-violet-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="grievance-category" className="text-xs font-medium text-gray-300">
                  Incident Category
                </label>
                <select
                  id="grievance-category"
                  value={formData.incidentType}
                  onChange={(e) => setFormData({ ...formData, incidentType: e.target.value })}
                  className="w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 text-white text-xs focus:outline-none focus:border-violet-500"
                >
                  {incidentTypes.map((t) => (
                    <option key={t} value={t} className="bg-[#0c0c1d] text-white">
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="grievance-reported-id" className="text-xs font-medium text-gray-300">
                  Reported User ID / Nickname / Phone (if known)
                </label>
                <input
                  id="grievance-reported-id"
                  type="text"
                  value={formData.reportedUserId}
                  onChange={(e) => setFormData({ ...formData, reportedUserId: e.target.value })}
                  placeholder="UID or nickname involved"
                  className="w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 text-white text-xs focus:outline-none focus:border-violet-500"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="grievance-description" className="text-xs font-medium text-gray-300">
                Detailed Statement of Grievance <span className="text-rose-400">*</span>
              </label>
              <textarea
                id="grievance-description"
                required
                rows={4}
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Describe what occurred, approximate time, and any relevant details..."
                className="w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 text-white text-xs focus:outline-none focus:border-violet-500 resize-none"
              />
            </div>

            {/* Legal Affirmation Checkbox */}
            <div className="pt-2">
              <label className="flex items-start gap-2.5 cursor-pointer text-xs text-gray-400">
                <input
                  type="checkbox"
                  checked={formData.declaration}
                  onChange={(e) => setFormData({ ...formData, declaration: e.target.checked })}
                  className="mt-0.5 rounded border-white/20 bg-black text-violet-600 focus:ring-0"
                />
                <span>
                  I declare under penalty of law that the information furnished herein is accurate to the best of my knowledge, and I am the aggrieved party or authorized by law to submit this report.
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-rose-600 via-pink-600 to-violet-600 text-white font-bold text-xs sm:text-sm hover:opacity-95 transition-opacity cursor-pointer shadow-lg shadow-rose-950/40 disabled:opacity-50"
            >
              {isSubmitting ? "Submitting to Community Care..." : "Submit to Community Care Team"}
            </button>
          </form>
        )}

        {/* Technical Intermediary Disclosure Footer Note */}
        <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5 text-[11px] text-gray-500 leading-normal space-y-1">
          <p className="font-semibold text-gray-400">
            Legal Disclaimer regarding Section 79 Intermediary Status:
          </p>
          <p>
            RoseSparke does not originate transmissions, select recipients, or alter user audiovisual streams. Real-time media streams are encrypted in transit via WebRTC DTLS-SRTP (direct or via TURN relay) and are never recorded on intermediary servers. Pursuant to Rule 3(1)(h), access logs and transaction metadata are preserved for 180 days to aid lawful investigations.
          </p>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-white/10 py-6 px-4 text-center text-xs text-gray-500 bg-[#070712] space-y-2.5">
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-gray-400">
          <Link to={authUser?.id ? "/" : "/auth"} className="hover:text-white transition-colors">
            {authUser?.id ? "App" : "Sign In"}
          </Link>
          <Link to="/about" className="hover:text-white transition-colors">About</Link>
          <Link to="/terms" className="hover:text-white transition-colors">Terms</Link>
          <Link to="/privacy" className="hover:text-white transition-colors">Privacy</Link>
          <Link to="/refund-policy" className="hover:text-white transition-colors">Refund Policy</Link>
          <Link to="/contact" className="hover:text-white transition-colors">Contact</Link>
          <Link to="/faq" className="hover:text-white transition-colors">FAQ</Link>
        </div>
        <p>
          &copy; {new Date().getFullYear()} {COMPLIANCE_INFO.brandName} ({COMPLIANCE_INFO.legalEntityName}). All rights reserved. Governed by the laws of India.
        </p>
      </footer>
    </div>
  );
}

import React from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, X } from "lucide-react";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";
import { TERMS_GUIDELINES, TERMS_SUPPORT_EMAIL } from "../config/termsGuidelines";

export default function TermsPage() {
  const navigate = useNavigate();
  const { authUser, currentHost, adminSession } = useRoseSparkeStore();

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

  const handleBack = () => {
    if (window.history.state?.idx > 0) {
      navigate(-1);
    } else {
      navigate(backTarget);
    }
  };

  return (
    <div className="min-h-screen bg-[#070712] text-gray-200 flex items-center justify-center p-3 sm:p-6">
      <main className="w-full max-w-xl bg-[#0c0c1d] border border-white/10 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-gray-200">
        {/* Header */}
        <div className="px-5 py-4 sm:px-6 border-b border-white/10 flex items-center justify-between gap-3">
          <h1 className="text-base sm:text-lg font-bold text-white tracking-tight">
            Terms, Privacy &amp; Community Guidelines
          </h1>

          <button
            type="button"
            onClick={handleBack}
            aria-label={backLabel}
            className="w-8 h-8 shrink-0 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-gray-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="px-5 py-4 sm:px-6">
          <ul className="list-disc pl-4 space-y-2.5 text-[13px] sm:text-sm leading-relaxed text-gray-300 marker:text-rose-400/80">
            {TERMS_GUIDELINES.map(({ title, body }) => (
              <li key={title} className="pl-1">
                <strong className="font-semibold text-white">{title}</strong>{" "}
                {body}
              </li>
            ))}
          </ul>

          <p className="mt-4 pt-3 border-t border-white/10 text-xs sm:text-[13px] text-gray-400">
            Contact &amp; Support:{" "}
            <a
              href={`mailto:${TERMS_SUPPORT_EMAIL}`}
              className="text-rose-400 hover:text-rose-300 hover:underline font-medium transition-colors"
            >
              {TERMS_SUPPORT_EMAIL}
            </a>
          </p>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 sm:px-6 border-t border-white/10 flex items-center justify-between gap-3">
          <span className="text-[11px] sm:text-xs text-gray-400">
            Governed by Indian Law
          </span>

          <button
            type="button"
            onClick={handleBack}
            className="shrink-0 inline-flex items-center gap-1.5 px-4 sm:px-5 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 hover:opacity-95 text-white font-semibold text-xs sm:text-[13px] transition-all cursor-pointer shadow-md shadow-rose-950/40"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{backLabel}</span>
          </button>
        </div>
      </main>
    </div>
  );
}

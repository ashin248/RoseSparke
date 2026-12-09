
import React from "react";
import { ShieldCheck, X, Mail, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";

/**
 * RoseSparke Community Guidelines & Terms Modal
 *
 * Displays the platform's community guidelines,
 * privacy information, account policies, and support details.
 */

export default function TermsModal({ isOpen, onClose, onAccept }) {
  if (!isOpen) return null;

  const handleAgree = () => {
    onAccept?.();
    onClose?.();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
      role="presentation"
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
                Community Guidelines &amp; Terms
              </h2>

              <p className="text-xs text-rose-300">
                Safe, Private &amp; Respectful Platform Standards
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
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 text-xs sm:text-sm leading-relaxed text-gray-300 custom-scrollbar">
          {/* Welcome */}
          <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-start gap-3 text-rose-200 text-xs">
            <Sparkles className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />

            <span>
              Welcome to RoseSparke! We want everyone to enjoy
              pleasant, safe, and meaningful conversations.
              Here is an overview of how our platform works and
              the community standards expected from everyone.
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
              RoseSparke is designed exclusively for adults aged
              18 and older. Individuals under 18 are not permitted
              to create accounts or participate in calls. Accounts
              identified as belonging to minors may be restricted
              or closed in accordance with applicable policies.
            </p>
          </section>

          {/* 2. Private & Direct Calls */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-white font-bold text-sm">
              <span className="w-6 h-6 rounded-lg bg-rose-600/20 border border-rose-500/30 flex items-center justify-center text-rose-300 text-xs font-mono">
                2
              </span>

              <h3>Private Conversations</h3>
            </div>

            <p className="text-gray-400 pl-8">
              RoseSparke supports conversations between callers
              and hosts using its communication infrastructure.
              Privacy and security depend on the actual
              communication implementation and applicable
              platform policies.
            </p>

            <ul className="list-disc pl-12 space-y-1.5 text-gray-400 text-xs">
              <li>
                The platform provides the infrastructure required
                to establish and maintain calls.
              </li>

              <li>
                WebRTC encryption and connection security depend
                on the actual implementation.
              </li>

              <li>
                Recording, storage, and processing practices must
                follow the platform's verified privacy policy.
              </li>
            </ul>
          </section>

          {/* 3. Respectful Interaction */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-white font-bold text-sm">
              <span className="w-6 h-6 rounded-lg bg-rose-600/20 border border-rose-500/30 flex items-center justify-center text-rose-300 text-xs font-mono">
                3
              </span>

              <h3>Respectful &amp; Friendly Atmosphere</h3>
            </div>

            <p className="text-gray-400 pl-8">
              We believe in kindness, comfort, and mutual respect.
              Every member is expected to follow these standards:
            </p>

            <ul className="list-disc pl-12 space-y-1.5 text-gray-400 text-xs">
              <li>
                Harassment, abusive language, and disrespectful
                behavior are not permitted.
              </li>

              <li>
                Taking screenshots, recording calls, or
                redistributing another person's private video
                without consent is prohibited.
              </li>

              <li>
                Exploitative or non-consensual material is not
                tolerated.
              </li>

              <li>
                Everyone must treat other members with courtesy
                and follow community safety standards.
              </li>
            </ul>
          </section>

          {/* 4. Community Protection */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-white font-bold text-sm">
              <span className="w-6 h-6 rounded-lg bg-rose-600/20 border border-rose-500/30 flex items-center justify-center text-rose-300 text-xs font-mono">
                4
              </span>

              <h3>Community Care &amp; Feedback Standards</h3>
            </div>

            <p className="text-gray-400 pl-8">
              We value feedback from both callers and hosts.
              Reports of misconduct are reviewed according to
              platform moderation policies. Repeated genuine
              reports from distinct community members may result
              in account restrictions or a review, subject to
              verification and moderation procedures.
            </p>
          </section>

          {/* 5. Account Security */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-white font-bold text-sm">
              <span className="w-6 h-6 rounded-lg bg-rose-600/20 border border-rose-500/30 flex items-center justify-center text-rose-300 text-xs font-mono">
                5
              </span>

              <h3>Secure Account &amp; Transaction Protection</h3>
            </div>

            <p className="text-gray-400 pl-8">
              Account information, transaction records, and
              relevant security logs may be processed and retained
              for legitimate security, operational, and dispute
              resolution purposes in accordance with the
              platform's applicable privacy and data-retention
              policies.
            </p>
          </section>

          {/* 6. Help & Support */}
          <section className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
            <div className="flex items-center gap-2 text-rose-300 font-bold text-sm">
              <Mail className="w-4 h-4" />
              <h3>We're Always Here to Help</h3>
            </div>

            <p className="text-xs text-gray-300 leading-normal">
              If you have a concern, need assistance, or want to
              report an issue involving another user, contact
              our support team through the available support
              channels.
            </p>

            <div className="pt-2 text-xs space-y-1 font-mono text-gray-400">
              <p>
                • Support Desk:{" "}
                <span className="text-white">
                  Safety &amp; Community Care
                </span>
              </p>

              <p>
                • Email:{" "}
                <span className="text-rose-400 font-semibold">
                  grievance@rosesparke.com
                </span>
              </p>
            </div>

            <div className="pt-2">
              <Link
                to="/grievance"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 text-xs text-rose-400 hover:text-rose-300 underline font-semibold"
              >
                <span>
                  Visit our Help &amp; Grievance Support Page &rarr;
                </span>
              </Link>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-white/10 bg-[#0a0a18] flex items-center justify-between">
          <span className="text-[11px] text-gray-500 font-mono">
            RoseSparke Community Guidelines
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

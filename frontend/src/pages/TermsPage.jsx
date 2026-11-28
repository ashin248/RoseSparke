import React from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ShieldCheck, Mail, Sparkles } from "lucide-react";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";

export default function TermsPage() {
  const { authUser, currentHost } = useRoseSparkeStore();
  const backTarget = currentHost?.id ? "/host/dashboard" : authUser?.id ? "/" : "/auth";
  const backLabel = currentHost?.id ? "Back to Workstation" : authUser?.id ? "Back to App" : "Back to Account";

  return (
    <div className="min-h-screen bg-[#070712] text-white flex flex-col items-center justify-start py-8 px-4 sm:px-6">
      <div className="w-full max-w-3xl space-y-6">
        {/* Top Navigation */}
        <div className="flex items-center justify-between">
          <Link
            to={backTarget}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white text-xs font-semibold transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{backLabel}</span>
          </Link>
          <span className="text-xs font-mono text-gray-500">RoseSparke Standards</span>
        </div>

        {/* Header */}
        <div className="space-y-2 text-left">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-500/10 border border-rose-500/30 text-xs font-medium text-rose-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Community Guidelines &amp; Terms</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white">
            Terms of Service &amp; Community Guidelines
          </h1>
          <p className="text-xs text-gray-400">
            Clear, transparent standards to ensure safe, respectful, and private conversations for all members.
          </p>
        </div>

        {/* Welcome Banner */}
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-start gap-3 text-rose-200 text-xs sm:text-sm leading-relaxed">
          <Sparkles className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <span>
            Welcome to RoseSparke! We believe in transparent, safe, and positive social interactions. Here is an open overview of our principles, user safety commitments, and terms so you can connect with confidence.
          </span>
        </div>

        {/* Section 1 */}
        <section className="p-6 rounded-3xl bg-[#0a0a1a] border border-white/10 space-y-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-rose-600/20 text-rose-300 text-xs flex items-center justify-center font-mono">1</span>
            18+ Community for Adults
          </h2>
          <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
            RoseSparke is created exclusively for consenting adults aged 18 and older to connect, converse, and share great moments. To ensure safety and responsible interactions, users must be at least 18 years old to register. Accounts created by or on behalf of minors are strictly not permitted and will be promptly closed to protect young people.
          </p>
        </section>

        {/* Section 2 */}
        <section className="p-6 rounded-3xl bg-[#0a0a1a] border border-white/10 space-y-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-rose-600/20 text-rose-300 text-xs flex items-center justify-center font-mono">2</span>
            100% Private, Unrecorded Conversations
          </h2>
          <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
            Your conversations are completely confidential. RoseSparke provides the technology to connect two people directly via secure real-time audio and video:
          </p>
          <ul className="list-disc pl-6 space-y-1.5 text-xs text-gray-400">
            <li>Our platform provides the connection infrastructure and never alters or interferes with your calls.</li>
            <li>Calls connect directly peer-to-peer using modern end-to-end encryption (WebRTC).</li>
            <li>RoseSparke servers never record, listen in on, or store your live audio or video calls.</li>
          </ul>
          <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
            As mature, independent adults, each participant is naturally responsible for their own words and actions during conversations.
          </p>
        </section>

        {/* Section 3 */}
        <section className="p-6 rounded-3xl bg-[#0a0a1a] border border-white/10 space-y-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-rose-600/20 text-rose-300 text-xs flex items-center justify-center font-mono">3</span>
            Respectful &amp; Friendly Atmosphere
          </h2>
          <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
            We value positive, comfortable conversations. To ensure everyone feels safe and respected, the following are not allowed:
          </p>
          <ul className="list-disc pl-6 space-y-1.5 text-xs text-gray-400">
            <li>Harassment, abusive language, or disrespectful behavior toward callers or hosts.</li>
            <li>Taking unauthorized screenshots, recording calls, or redistributing another person's private moments without consent.</li>
            <li>Exploitative or non-consensual material of any kind.</li>
            <li>Engaging in any activity that violates community harmony or applicable digital safety rules.</li>
          </ul>
        </section>

        {/* Section 4 */}
        <section className="p-6 rounded-3xl bg-[#0a0a1a] border border-white/10 space-y-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-rose-600/20 text-rose-300 text-xs flex items-center justify-center font-mono">4</span>
            Community Care &amp; Feedback Standards
          </h2>
          <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
            We care deeply about maintaining a positive environment. If an account receives repeated genuine reports or negative feedback from 3 distinct community members, it will be temporarily placed on hold for a safety review to keep the community welcoming for all.
          </p>
        </section>

        {/* Section 5 */}
        <section className="p-6 rounded-3xl bg-[#0a0a1a] border border-white/10 space-y-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-rose-600/20 text-rose-300 text-xs flex items-center justify-center font-mono">5</span>
            Secure Account &amp; Transaction Protection
          </h2>
          <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
            To protect users from payment disputes and unauthorized account access, basic account details, coin purchase receipts, and login activity timestamps are safely stored under standard digital platform security practices for a standard 180-day safety period.
          </p>
        </section>

        {/* Section 6 */}
        <section className="p-6 rounded-3xl bg-white/[0.03] border border-white/10 space-y-3">
          <h2 className="text-base font-bold text-rose-300 flex items-center gap-2">
            <Mail className="w-5 h-5 text-rose-400" />
            Dedicated Support &amp; Grievance Help
          </h2>
          <p className="text-xs text-gray-300 leading-relaxed">
            If you ever face an issue, have a question, or wish to report a concern about another user or host, our dedicated support team is available to assist you quickly and fairly:
          </p>
          <div className="text-xs font-mono text-gray-300 space-y-1.5 bg-black/40 p-4 rounded-xl border border-white/10">
            <p>Desk: <span className="text-white">Safety &amp; Community Care, RoseSparke India</span></p>
            <p>Email: <span className="text-rose-400">grievance@rosesparke.com</span> (CC: legal@rosesparke.com)</p>
            <p>Prompt Acknowledgment: &le; 24 Hours | Fair Resolution: &le; 15 Days</p>
          </div>
          <div className="pt-1">
            <Link to="/grievance" className="text-xs text-rose-400 hover:text-rose-300 underline font-semibold">
              Visit our Help &amp; Grievance Support Page &rarr;
            </Link>
          </div>
        </section>

        {/* Footer */}
        <footer className="text-center text-xs text-gray-500 pt-4">
          <p>&copy; {new Date().getFullYear()} RoseSparke. All rights reserved.</p>
        </footer>
      </div>
    </div>
  );
}

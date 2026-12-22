import React from "react";
import { Link } from "react-router-dom";
import {
  Sparkles,
  ShieldCheck,
  Lock,
  Phone,
  Video,
  Globe,
  Scale,
  ArrowRight,
} from "lucide-react";
import PublicLayout from "../components/common/PublicLayout";
import { COMPLIANCE_INFO } from "../config/compliance";

export default function AboutPage() {
  return (
    <PublicLayout>
      <div className="w-full px-3.5 py-5 space-y-5">
        {/* Header */}
        <div className="space-y-2.5 text-center">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/10 border border-rose-500/30 text-[11px] font-semibold text-rose-300">
            <Sparkles className="w-3.5 h-3.5" />
            <span>About {COMPLIANCE_INFO.brandName}</span>
          </div>
          <h1 className="text-2xl font-black tracking-tight text-white leading-tight">
            Safe, Private 1-on-1 Social Calling for Adults in India
          </h1>
          <p className="text-xs text-gray-400 leading-relaxed">
            Operated by <strong className="text-gray-200">{COMPLIANCE_INFO.legalEntityName}</strong>, RoseSparke is a digital real-time communication platform enabling consenting adults (18+) to connect through live 1-on-1 audio and video conversations.
          </p>
        </div>

        {/* Service Overview */}
        <section className="p-4 rounded-3xl bg-[#0a0b1a] border border-white/10 space-y-3.5">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Globe className="w-4 h-4 text-cyan-400" />
            <span>What We Offer</span>
          </h2>
          <p className="text-xs text-gray-300 leading-relaxed">
            RoseSparke provides a simple, transparent way for adult members across India to discover online conversational hosts speaking their preferred language (Malayalam, English, Hindi, Tamil, Telugu, Kannada, and more) and start private voice or video sessions on demand.
          </p>
          <div className="grid grid-cols-1 gap-3 pt-0.5">
            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-1.5">
              <div className="flex items-center gap-2 text-pink-300 font-bold text-xs">
                <Phone className="w-4 h-4" />
                <span>Real-Time Voice &amp; Video</span>
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">
                Powered by WebRTC with DTLS-SRTP transport encryption and instant per-second coin metering so users only pay for actual talktime.
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-1.5">
              <div className="flex items-center gap-2 text-cyan-300 font-bold text-xs">
                <Video className="w-4 h-4" />
                <span>Prepaid Digital Coin Wallet</span>
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">
                Users recharge coins securely in INR through Cashfree Payment Gateway (UPI, Cards, NetBanking) with instant digital credit and server-verified receipts.
              </p>
            </div>
          </div>
        </section>

        {/* Safety & Privacy Commitment */}
        <section className="p-4 rounded-3xl bg-[#0a0b1a] border border-white/10 space-y-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Lock className="w-4 h-4 text-emerald-400" />
            <span>Our Privacy &amp; Safety Commitment</span>
          </h2>
          <ul className="space-y-2 text-xs text-gray-300 list-disc pl-4 leading-relaxed">
            <li>
              <strong className="text-white">Strictly 18+ Community:</strong> RoseSparke is exclusively for consenting adults aged 18 and above. Accounts suspected of belonging to minors are terminated immediately.
            </li>
            <li>
              <strong className="text-white">Unrecorded Live Streams:</strong> Live audio and video streams are transmitted directly via encrypted WebRTC channels (or encrypted TURN relays) and are never recorded, monitored, or archived by RoseSparke servers.
            </li>
            <li>
              <strong className="text-white">Private Client Identity:</strong> Callers appear to hosts using only their chosen nickname and the RoseSparke emblem — personal email addresses and Google profile photos are never shared with hosts.
            </li>
            <li>
              <strong className="text-white">Proactive Moderation &amp; IT Rules 2021:</strong> In-call emergency reporting, instant caller blocking, automated 3-strike abuse enforcement, and responsive safety moderation keep our community safe.
            </li>
          </ul>
        </section>

        {/* Legal & Registered Info Card */}
        <section className="p-4 rounded-3xl bg-white/[0.03] border border-white/10 space-y-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Scale className="w-4 h-4 text-violet-400" />
            <span>Legal &amp; Compliance Entity</span>
          </h2>
          <div className="text-[11px] text-gray-300 space-y-1.5 font-mono bg-black/40 p-3.5 rounded-2xl border border-white/10 break-words">
            <p>
              Entity: <span className="text-white">{COMPLIANCE_INFO.legalEntityName}</span>
            </p>
            {COMPLIANCE_INFO.companyAddress && (
              <p>
                Registered Office:{" "}
                <span className="text-gray-200">{COMPLIANCE_INFO.companyAddress}</span>
              </p>
            )}
            <p>
              Support Email:{" "}
              <a
                href={`mailto:${COMPLIANCE_INFO.supportEmail}`}
                className="text-cyan-300 underline"
              >
                {COMPLIANCE_INFO.supportEmail}
              </a>
            </p>
          </div>
          <div className="pt-2 flex flex-wrap gap-3">
            <Link
              to="/contact"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white transition-colors"
            >
              <span>Contact Us</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link
              to="/refund-policy"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/8 hover:bg-white/12 border border-white/10 text-xs font-semibold text-gray-200 transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Refund &amp; Delivery Policy</span>
            </Link>
          </div>
        </section>
      </div>
    </PublicLayout>
  );
}

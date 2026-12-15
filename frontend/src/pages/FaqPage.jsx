import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { HelpCircle, ChevronDown, Coins, Clock, Gift, Wifi, ShieldCheck } from "lucide-react";
import PublicLayout from "../components/common/PublicLayout";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";

function buildFaqSections({ minPackPrice, audioRate, videoRate }) {
  const packPriceText =
    minPackPrice > 0 ? ` (starting from ₹${minPackPrice.toLocaleString("en-IN")})` : "";
  const rateDetailsText =
    audioRate > 0 && videoRate > 0
      ? `Audio calls cost ${audioRate} coins per minute (~${(audioRate / 60).toFixed(2)} coins/sec) and Video calls cost ${videoRate} coins per minute (${Number((videoRate / 60).toFixed(2))} coins/sec), so zero talktime is wasted.`
      : "Live per-minute audio and video rates are displayed directly in the app and charged strictly per second, so zero talktime is wasted.";

  return [
    {
      title: "Coins, Recharges & UPI Payments",
      icon: Coins,
      color: "text-amber-400",
      items: [
        {
          q: "How do I buy coins on RoseSparke?",
          a: `Sign in to your account, open the Coin Store tab from the bottom navigation bar, choose a recharge pack${packPriceText}, and complete payment securely via Cashfree using UPI, UPI QR, Google Pay, Debit/Credit Cards, or NetBanking. Coins are credited to your wallet immediately upon server verification.`,
        },
        {
          q: "My UPI payment is pending or money was debited without adding coins. What should I do?",
          a: "If you were redirected from a UPI app, tap 'Check Payment Status' inside the purchase window or wait 1–2 minutes for Cashfree's automatic webhook confirmation. If the amount was debited and coins still do not appear after 15 minutes, submit your Order ID / UTR on our Contact page — verified failed/duplicate debits are reconciled or refunded to your original payment method within 5–7 working days.",
        },
        {
          q: "Do purchased coins expire or can I transfer them to another account?",
          a: "Purchased coins are tied to your RoseSparke account for calling and are non-transferable. You can use them across both audio and video calls whenever you wish.",
        },
      ],
    },
    {
      title: "Per-Second Calling & Billing",
      icon: Clock,
      color: "text-cyan-400",
      items: [
        {
          q: "How does per-second billing work?",
          a: `Instead of charging a full minute when a call lasts only 20 seconds, RoseSparke bills strictly per second! ${rateDetailsText}`,
        },
        {
          q: "What happens if my coin balance runs low during a call?",
          a: "When your remaining balance drops below 30 seconds of talktime, an on-screen low-balance alert appears. Once your balance reaches zero, the call ends cleanly and automatically with a full summary — you are never charged extra or pushed into a negative balance.",
        },
      ],
    },
    {
      title: "Scratch Card Rewards",
      icon: Gift,
      color: "text-fuchsia-400",
      items: [
        {
          q: "How do I earn and claim Scratch Card rewards?",
          a: "Qualifying completed calls automatically unlock digital Scratch Cards funded from the platform rewards pool. Open the Coin Store tab and tap the Rewards Box at the top to scratch your cards and credit bonus coins directly to your wallet.",
        },
      ],
    },
    {
      title: "Call Quality & Technical Tips",
      icon: Wifi,
      color: "text-emerald-400",
      items: [
        {
          q: "My audio or video is not connecting or looks blurry. How can I fix it?",
          a: "1) Ensure Camera and Microphone permissions are allowed for RoseSparke in your mobile browser settings. 2) Close other apps using your camera/mic. 3) Switch between Wi-Fi and 4G/5G if your network firewall restricts real-time traffic. 4) For the smoothest mobile experience, install RoseSparke to your home screen using the 'App' button in the header.",
        },
      ],
    },
    {
      title: "Privacy, 18+ Safety & Support",
      icon: ShieldCheck,
      color: "text-rose-400",
      items: [
        {
          q: "Can hosts see my email address or Google profile picture?",
          a: "No. RoseSparke is private by design: hosts only see your chosen nickname and the official RoseSparke emblem. Your email address and Google profile picture are never shared with hosts.",
        },
        {
          q: "Are audio or video calls recorded?",
          a: "Never. Live media streams are encrypted in transit using WebRTC DTLS-SRTP and are neither recorded nor stored on RoseSparke servers.",
        },
        {
          q: "How do I report misconduct or file a grievance?",
          a: "During an active call, tap the Safety / Report flag icon to report immediately. For offline complaints, billing disputes, or account appeals, visit our Grievance & Abuse Portal — every complaint receives an official ticket number and automatic acknowledgment within 24 hours.",
        },
      ],
    },
  ];
}

export default function FaqPage() {
  const { coinPackages, callPricing } = useRoseSparkeStore();
  const [openKey, setOpenKey] = useState("0-0");

  const faqSections = useMemo(() => {
    const prices = (Array.isArray(coinPackages) ? coinPackages : [])
      .map((p) => Number(p?.price ?? p?.priceINR))
      .filter((n) => Number.isFinite(n) && n > 0);
    const minPackPrice = prices.length > 0 ? Math.min(...prices) : 0;
    const audioRate = Number(callPricing?.audioCoinsPerMinute) || 0;
    const videoRate = Number(callPricing?.videoCoinsPerMinute) || 0;
    return buildFaqSections({ minPackPrice, audioRate, videoRate });
  }, [coinPackages, callPricing]);

  return (
    <PublicLayout>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-8">
        {/* Header */}
        <div className="text-center space-y-3 max-w-2xl mx-auto">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-purple-500/10 border border-purple-500/30 text-xs font-semibold text-purple-300">
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Help Center &amp; Frequently Asked Questions</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-white">
            How Can We Help You?
          </h1>
          <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
            Everything you need to know about coin packs, per-second billing, UPI payments, scratch card rewards, and call quality on RoseSparke.
          </p>
        </div>

        {/* FAQ Sections */}
        <div className="space-y-6">
          {faqSections.map((section, sIdx) => {
            const SectionIcon = section.icon;
            return (
              <div
                key={section.title}
                className="rounded-3xl bg-[#0a0b1a] border border-white/10 overflow-hidden"
              >
                <div className="px-5 py-4 border-b border-white/10 bg-white/[0.02] flex items-center gap-2.5">
                  <SectionIcon className={`w-4 h-4 ${section.color}`} />
                  <h2 className="text-sm sm:text-base font-bold text-white">
                    {section.title}
                  </h2>
                </div>

                <div className="divide-y divide-white/5">
                  {section.items.map((item, iIdx) => {
                    const key = `${sIdx}-${iIdx}`;
                    const isOpen = openKey === key;
                    return (
                      <div key={item.q}>
                        <button
                          type="button"
                          onClick={() => setOpenKey(isOpen ? "" : key)}
                          aria-expanded={isOpen}
                          className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
                        >
                          <span className="text-xs sm:text-sm font-semibold text-white">
                            {item.q}
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 text-gray-400 shrink-0 transition-transform duration-200 ${
                              isOpen ? "rotate-180 text-rose-400" : ""
                            }`}
                          />
                        </button>
                        {isOpen && (
                          <div className="px-5 pb-4 text-xs sm:text-sm text-gray-300 leading-relaxed">
                            {item.a}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Bottom CTA */}
        <div className="p-6 rounded-3xl bg-white/[0.03] border border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
          <div>
            <h3 className="text-sm font-bold text-white">Still need assistance?</h3>
            <p className="text-xs text-gray-400 mt-0.5">
              Our support and grievance care team is ready to help you.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <Link
              to="/contact"
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-rose-600 to-violet-600 text-xs font-bold text-white hover:opacity-95"
            >
              Contact Support
            </Link>
            <Link
              to="/refund-policy"
              className="px-4 py-2 rounded-xl bg-white/8 hover:bg-white/12 border border-white/10 text-xs font-semibold text-gray-200"
            >
              Refund Policy
            </Link>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
}

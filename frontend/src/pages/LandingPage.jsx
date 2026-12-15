import React from "react";
import { Link } from "react-router-dom";
import {
  Phone,
  Video,
  ShieldCheck,
  Lock,
  Coins,
  Sparkles,
  ArrowRight,
  Gift,
  Clock,
  Globe,
  CheckCircle2,
  UserCheck,
} from "lucide-react";
import PublicLayout from "../components/common/PublicLayout";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";

const FEATURES = [
  {
    icon: Phone,
    color: "text-pink-400 bg-pink-500/15 border-pink-500/30",
    title: "1-on-1 Live Audio Calling",
    description:
      "Connect instantly in crystal-clear real-time voice conversations with verified language hosts across India.",
  },
  {
    icon: Video,
    color: "text-cyan-400 bg-cyan-500/15 border-cyan-500/30",
    title: "HD Live Video Calling",
    description:
      "Low-latency WebRTC video calling engineered for Indian 4G/5G mobile networks with seamless camera controls.",
  },
  {
    icon: Clock,
    color: "text-amber-400 bg-amber-500/15 border-amber-500/30",
    title: "Exact Per-Second Billing",
    description:
      "Pay strictly for the exact seconds you converse — zero rounded-up minute charges or hidden subscription fees.",
  },
  {
    icon: Lock,
    color: "text-emerald-400 bg-emerald-500/15 border-emerald-500/30",
    title: "Private & Unrecorded Calls",
    description:
      "Media streams use DTLS-SRTP transport encryption and are never recorded or stored on RoseSparke servers.",
  },
  {
    icon: UserCheck,
    color: "text-violet-400 bg-violet-500/15 border-violet-500/30",
    title: "Privacy-First Client Profiles",
    description:
      "Hosts only see your chosen nickname and the RoseSparke emblem — never your email address or Google photo.",
  },
  {
    icon: Gift,
    color: "text-fuchsia-400 bg-fuchsia-500/15 border-fuchsia-500/30",
    title: "In-App Scratch Card Rewards",
    description:
      "Unlock digital scratch cards after qualifying calls to earn bonus calling coins directly into your wallet.",
  },
];

export default function LandingPage() {
  const {
    coinPackages,
    callPricing,
    authUser,
    isConfigLoaded,
    configError,
    reloadConfig,
  } = useRoseSparkeStore();
  const isSignedIn = Boolean(authUser?.id && authUser.isBanned !== true);

  const packsToDisplay = Array.isArray(coinPackages) ? coinPackages : [];
  const audioRate = Number(callPricing?.audioCoinsPerMinute) || 0;
  const videoRate = Number(callPricing?.videoCoinsPerMinute) || 0;

  return (
    <PublicLayout>
      {/* Hero Section */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 sm:pt-20 pb-14 text-center space-y-6">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-rose-500/12 border border-rose-500/35 text-xs font-semibold text-rose-200 shadow-lg shadow-rose-950/30">
          <ShieldCheck className="w-4 h-4 text-rose-400" />
          <span>18+ Adults-Only Social Calling Platform • India</span>
        </div>

        <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black tracking-tight leading-[1.1] max-w-4xl mx-auto">
          Private, Real-Time{" "}
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#ff2a85] via-[#a855f7] to-[#00c2ff]">
            1-on-1 Audio &amp; Video
          </span>{" "}
          Conversations
        </h1>

        <p className="text-sm sm:text-base lg:text-lg text-gray-300 max-w-2xl mx-auto leading-relaxed">
          RoseSparke connects consenting adults across Malayalam, English, Hindi, Tamil, Telugu, and Kannada for instant, unrecorded 1-on-1 voice and video conversations with transparent per-second coin billing.
        </p>

        {/* Primary CTAs */}
        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            to={isSignedIn ? "/" : "/register"}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-2xl bg-gradient-to-r from-[#ff2a85] via-[#ec4899] to-[#7c3aed] hover:opacity-95 text-sm sm:text-base font-bold text-white shadow-xl shadow-rose-950/50 transition-all active:scale-[0.98]"
          >
            <span>{isSignedIn ? "Open Calling App" : "Get Started — Create Account"}</span>
            <ArrowRight className="w-4 h-4" />
          </Link>

          {!isSignedIn && (
            <Link
              to="/auth"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-2xl bg-white/8 hover:bg-white/12 border border-white/15 text-sm sm:text-base font-bold text-white transition-all"
            >
              <span>Sign In</span>
            </Link>
          )}
        </div>

        <div className="pt-1 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-gray-400">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            Instant UPI / Card / NetBanking via Cashfree
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5 text-cyan-400" />
            6+ Indian Languages
          </span>
          <Link
            to="/host/login"
            className="inline-flex items-center gap-1 text-purple-300 hover:text-purple-200 font-semibold underline underline-offset-2"
          >
            <span>Are you a registered Host? Host Login &rarr;</span>
          </Link>
        </div>
      </section>

      {/* Core Platform Features */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8">
        <div className="text-center space-y-2 max-w-2xl mx-auto">
          <span className="text-[11px] font-bold uppercase tracking-widest text-rose-400">
            Platform Highlights
          </span>
          <h2 className="text-2xl sm:text-3xl font-black text-white">
            Built for Privacy, Clarity &amp; Safety
          </h2>
          <p className="text-xs sm:text-sm text-gray-400">
            Every call is encrypted in transit, billed transparently per second, and backed by Indian IT Rules 2021 safety safeguards.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {FEATURES.map(({ icon: Icon, color, title, description }) => (
            <div
              key={title}
              className="p-5 sm:p-6 rounded-3xl bg-[#0a0b1a]/90 border border-white/10 hover:border-white/20 transition-all space-y-3 shadow-xl"
            >
              <div
                className={`w-11 h-11 rounded-2xl border flex items-center justify-center ${color}`}
              >
                <Icon className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">{title}</h3>
              <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
                {description}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Public Pricing & Coin Packages Preview (Cashfree Transparency) */}
      <section id="pricing" className="max-w-6xl mx-auto px-4 sm:px-6 py-12 space-y-8">
        <div className="text-center space-y-3 max-w-2xl mx-auto">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-xs font-semibold text-amber-300">
            <Coins className="w-3.5 h-3.5" />
            <span>Transparent Coin Packages (INR)</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-black text-white">
            Simple Recharge Packs &amp; Calling Rates
          </h2>
          <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
            {audioRate > 0 && videoRate > 0 ? (
              <>
                Audio calls are billed at{" "}
                <strong className="text-pink-300">{audioRate} coins / min</strong> and Video calls at{" "}
                <strong className="text-cyan-300">{videoRate} coins / min</strong> (charged strictly per second). Coins are credited instantly as digital wallet credits upon Cashfree payment verification.
              </>
            ) : (
              <>
                Audio and Video calls are billed transparently per second using live server-configured coin rates. Coins are credited instantly as digital wallet credits upon Cashfree payment verification.
              </>
            )}
          </p>
        </div>

        {packsToDisplay.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {packsToDisplay.map((pack) => {
              const price = Number(pack.price ?? pack.priceINR) || 0;
              const coins = Number(pack.coins) || 0;
              const isPopular = Boolean(pack.highlight);
              const audioShort =
                pack.audioTimeShort || (audioRate > 0 ? `${Math.floor(coins / audioRate)}m` : "—");
              const videoShort =
                pack.videoTimeShort || (videoRate > 0 ? `${Math.floor(coins / videoRate)}m` : "—");

              return (
                <div
                  key={pack.id || price}
                  className={`p-5 rounded-3xl bg-[#0b0d1b] border flex flex-col justify-between space-y-4 transition-all ${
                    isPopular
                      ? "border-amber-500/70 ring-1 ring-amber-400/30 shadow-xl shadow-amber-950/25"
                      : "border-white/10 hover:border-white/20"
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-gray-400">
                        {pack.label || "Coin Pack"}
                      </span>
                      {isPopular && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-400 text-black text-[9px] font-black uppercase tracking-wider">
                          ★ Popular
                        </span>
                      )}
                    </div>

                    <div className="flex items-baseline justify-between">
                      <div className="text-2xl font-black text-white">
                        ₹{price.toLocaleString("en-IN")}
                      </div>
                      <div className="text-sm font-extrabold text-amber-300">
                        {coins.toLocaleString("en-IN")} Coins
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 p-2.5 rounded-2xl bg-white/[0.04] border border-white/[0.06] text-[11px]">
                    <div className="flex items-center gap-1.5 text-pink-300">
                      <Phone className="w-3.5 h-3.5 shrink-0 text-pink-400" />
                      <span className="font-semibold truncate">{audioShort} Audio</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-cyan-300">
                      <Video className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                      <span className="font-semibold truncate">{videoShort} Video</span>
                    </div>
                  </div>

                  <Link
                    to={isSignedIn ? "/" : "/auth"}
                    className="w-full py-2.5 rounded-xl text-center text-xs font-bold text-white bg-gradient-to-r from-[#00C2FF] via-[#6366F1] to-[#EC4899] hover:opacity-95 transition-opacity"
                  >
                    {isSignedIn ? "Buy in Coin Store" : "Sign In to Recharge"}
                  </Link>
                </div>
              );
            })}
          </div>
        ) : configError ? (
          <div className="p-6 rounded-3xl bg-[#0b0d1b] border border-white/10 text-center space-y-3">
            <p className="text-xs sm:text-sm text-gray-300">
              Unable to load live recharge packages right now.
            </p>
            <button
              type="button"
              onClick={reloadConfig}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white transition-colors cursor-pointer"
            >
              Retry Loading Pricing
            </button>
          </div>
        ) : !isConfigLoaded ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((slot) => (
              <div
                key={slot}
                className="h-44 rounded-3xl bg-[#0b0d1b] border border-white/10 animate-pulse"
              />
            ))}
          </div>
        ) : null}

        <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-gray-300">
          <div className="flex items-center gap-2.5 text-center sm:text-left">
            <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              All payments are processed securely via Cashfree Payment Gateway (UPI, UPI QR, Cards, NetBanking) with instant digital coin delivery.
            </span>
          </div>
          <Link
            to="/refund-policy"
            className="shrink-0 text-rose-400 hover:text-rose-300 font-semibold underline"
          >
            View Refund &amp; Delivery Policy &rarr;
          </Link>
        </div>
      </section>

      {/* Safety & Legal Compliance Banner */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-6">
        <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-r from-rose-950/40 via-[#120b24] to-violet-950/40 border border-rose-500/30 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-2 text-center md:text-left max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-300 uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" />
              <span>Zero-Tolerance 18+ Safety &amp; Grievance Redressal</span>
            </div>
            <h3 className="text-xl sm:text-2xl font-black text-white">
              Respectful Community &amp; Statutory Protection
            </h3>
            <p className="text-xs sm:text-sm text-gray-300 leading-relaxed">
              RoseSparke strictly prohibits minors, harassment, non-consensual recording, and unlawful activity. Need help or want to file a concern? Our dedicated Grievance Redressal Desk acknowledges complaints within 24 hours under India&apos;s IT Rules 2021.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 shrink-0">
            <Link
              to="/grievance"
              className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white transition-colors"
            >
              Grievance Portal
            </Link>
            <Link
              to="/faq"
              className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white transition-colors"
            >
              Read FAQ
            </Link>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}

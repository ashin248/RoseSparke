import React from "react";
import { Link, useLocation } from "react-router-dom";
import { ShieldCheck, ArrowRight, Sparkles } from "lucide-react";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
import { COMPLIANCE_INFO } from "../../config/compliance";

const NAV_LINKS = [
  { to: "/about", label: "About" },
  { to: "/faq", label: "FAQ" },
  { to: "/refund-policy", label: "Refund Policy" },
  { to: "/contact", label: "Contact" },
];

export default function PublicLayout({ children }) {
  const location = useLocation();
  const { authUser, currentHost, adminSession } = useRoseSparkeStore();
  const pathname = String(location.pathname || "").toLowerCase();

  const isSignedIn = Boolean(authUser?.id && authUser.isBanned !== true);
  const isHostSignedIn = Boolean(currentHost?.id);
  const isAdminSignedIn = Boolean(adminSession?.isAuthenticated);

  const primaryAction = isAdminSignedIn
    ? { to: "/admin/dashboard", label: "Admin" }
    : isHostSignedIn
    ? { to: "/host/dashboard", label: "Host App" }
    : isSignedIn
    ? { to: "/", label: "Open App" }
    : { to: "/auth", label: "Sign In" };

  return (
    <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-[#070712] text-white font-sans selection:bg-rose-500 selection:text-white">
      {/* Ambient Background Glows (contained within mobile frame) */}
      <div className="pointer-events-none absolute -top-24 -left-24 w-64 h-64 rounded-full bg-purple-600/15 blur-[100px]" />
      <div className="pointer-events-none absolute top-1/3 -right-24 w-60 h-60 rounded-full bg-rose-600/12 blur-[100px]" />
      <div className="pointer-events-none absolute -bottom-24 left-1/4 w-64 h-64 rounded-full bg-cyan-600/10 blur-[100px]" />

      {/* Top Mobile Navigation Header */}
      <header className="shrink-0 z-30 w-full bg-[#070714]/95 backdrop-blur-xl border-b border-white/10 pt-safe">
        <div className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2">
          <Link to={primaryAction.to} className="flex items-center gap-2 shrink-0">
            <img
              src="/rosesparke.logoMain.png"
              alt="RoseSparke"
              className="h-7 w-7 object-contain drop-shadow-[0_0_12px_rgba(244,63,94,0.6)]"
            />
            <span className="text-base font-black tracking-tight">
              <span className="text-white">Rose</span>
              <span className="text-rose-500">Sparke</span>
            </span>
          </Link>

          <Link
            to={primaryAction.to}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-gradient-to-r from-rose-600 via-pink-600 to-violet-600 hover:opacity-95 text-[11px] font-bold text-white shadow-lg shadow-rose-950/40 transition-all shrink-0"
          >
            <span>{primaryAction.label}</span>
            <ArrowRight className="w-3 h-3" />
          </Link>
        </div>

        {/* Mobile Quick Navigation Pills */}
        <nav
          aria-label="Public navigation"
          className="border-t border-white/5 px-3 py-2 flex items-center gap-1.5 overflow-x-auto text-[11px] font-semibold text-gray-400"
        >
          {NAV_LINKS.map((item) => {
            const active = pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`whitespace-nowrap px-2.5 py-1 rounded-full transition-colors ${
                  active
                    ? "bg-rose-500/15 text-rose-200 border border-rose-500/35"
                    : "hover:text-white hover:bg-white/5 border border-transparent"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
          {!isHostSignedIn && (
            <Link
              to="/host/login"
              className="whitespace-nowrap px-2.5 py-1 rounded-full text-purple-300 hover:text-white hover:bg-white/5 border border-purple-500/25 transition-colors ml-auto"
            >
              Host Login
            </Link>
          )}
        </nav>
      </header>

      {/* Scrollable Mobile Content + Compliance Footer */}
      <main className="relative z-10 flex-1 min-h-0 w-full overflow-y-auto overscroll-y-contain scroll-smooth">
        <div className="w-full">{children}</div>

        {/* Compact Mobile Compliance Footer */}
        <footer className="border-t border-white/10 bg-[#060611] mt-8 px-4 py-6 pb-safe space-y-5 text-xs">
          {/* Brand */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <img
                src="/rosesparke.logoMain.png"
                alt="RoseSparke"
                className="h-6 w-6 object-contain"
              />
              <span className="text-sm font-black tracking-tight">
                Rose<span className="text-rose-500">Sparke</span>
              </span>
            </div>
            <p className="text-[11px] text-gray-400 leading-relaxed">
              Private, real-time 1-on-1 audio and video social calling platform for consenting adults (18+) in India.
            </p>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-500/10 border border-rose-500/30 text-[10px] font-semibold text-rose-300">
              <ShieldCheck className="w-3 h-3" />
              <span>18+ Adults Only • IT Rules 2021</span>
            </div>
          </div>

          {/* 2-Column Mobile Link Grid */}
          <div className="grid grid-cols-2 gap-4 pt-1">
            <div className="space-y-2">
              <h3 className="text-white font-bold uppercase tracking-wider text-[10px]">
                Platform
              </h3>
              <ul className="space-y-1.5 text-[11px] text-gray-400">
                <li>
                  <Link to="/about" className="hover:text-white transition-colors">
                    About Us
                  </Link>
                </li>
                <li>
                  <Link to="/faq" className="hover:text-white transition-colors">
                    Help &amp; FAQ
                  </Link>
                </li>
                <li>
                  <Link to="/auth" className="hover:text-white transition-colors">
                    Sign In / Register
                  </Link>
                </li>
                <li>
                  <Link to="/host/login" className="hover:text-white transition-colors">
                    Host Portal Login
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <h3 className="text-white font-bold uppercase tracking-wider text-[10px]">
                Legal &amp; Policies
              </h3>
              <ul className="space-y-1.5 text-[11px] text-gray-400">
                <li>
                  <Link to="/terms" className="hover:text-white transition-colors">
                    Terms &amp; Conditions
                  </Link>
                </li>
                <li>
                  <Link to="/privacy" className="hover:text-white transition-colors">
                    Privacy Policy
                  </Link>
                </li>
                <li>
                  <Link to="/refund-policy" className="hover:text-white transition-colors">
                    Refund Policy
                  </Link>
                </li>
                <li>
                  <Link to="/contact" className="hover:text-white transition-colors">
                    Contact Us
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          {/* Support Desk */}
          <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-3 space-y-1.5 text-[11px] text-gray-400">
            <p className="truncate">
              Support:{" "}
              <a
                href={`mailto:${COMPLIANCE_INFO.supportEmail}`}
                className="text-cyan-300 hover:underline font-mono"
              >
                {COMPLIANCE_INFO.supportEmail}
              </a>
            </p>
            <p className="text-[10px] text-gray-500">
              Hours: {COMPLIANCE_INFO.supportHours}
            </p>
            <Link
              to="/contact"
              className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300 font-semibold underline pt-0.5"
            >
              <Sparkles className="w-3 h-3" />
              <span>Contact Us &amp; Office Details</span>
            </Link>
          </div>

          <div className="pt-4 border-t border-white/10 space-y-1 text-center text-[10px] text-gray-500">
            <p>
              &copy; {new Date().getFullYear()} {COMPLIANCE_INFO.brandName}
              {COMPLIANCE_INFO.legalEntityName &&
              COMPLIANCE_INFO.legalEntityName !== COMPLIANCE_INFO.brandName
                ? ` (${COMPLIANCE_INFO.legalEntityName})`
                : ""}
              . All rights reserved.
            </p>
            <p>Payments secured by Cashfree • Governed by the laws of India</p>
          </div>
        </footer>
      </main>
    </div>
  );
}

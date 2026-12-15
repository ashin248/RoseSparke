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
    ? { to: "/admin/dashboard", label: "Admin Panel" }
    : isHostSignedIn
    ? { to: "/host/dashboard", label: "Host Dashboard" }
    : isSignedIn
    ? { to: "/", label: "Open App" }
    : { to: "/auth", label: "Sign In" };

  return (
    <div className="min-h-screen w-full bg-[#050510] text-white flex flex-col justify-between relative overflow-x-hidden font-sans selection:bg-rose-500 selection:text-white">
      {/* Ambient Background Glows */}
      <div className="fixed -top-32 -left-32 w-[480px] h-[480px] rounded-full bg-purple-600/12 blur-[140px] pointer-events-none" />
      <div className="fixed top-1/3 -right-32 w-[420px] h-[420px] rounded-full bg-rose-600/12 blur-[140px] pointer-events-none" />
      <div className="fixed -bottom-32 left-1/4 w-[440px] h-[440px] rounded-full bg-cyan-600/10 blur-[140px] pointer-events-none" />

      {/* Top Public Navigation Header */}
      <header className="sticky top-0 z-40 w-full bg-[#070714]/90 backdrop-blur-xl border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3">
          <Link to={isSignedIn ? "/welcome" : "/"} className="flex items-center gap-2.5 shrink-0">
            <img
              src="/rosesparke.logoMain.png"
              alt="RoseSparke"
              className="h-8 w-8 object-contain drop-shadow-[0_0_12px_rgba(244,63,94,0.6)]"
            />
            <span className="text-lg sm:text-xl font-black tracking-tight">
              <span className="text-white">Rose</span>
              <span className="text-rose-500">Sparke</span>
            </span>
          </Link>

          <nav aria-label="Public navigation" className="hidden md:flex items-center gap-1">
            {NAV_LINKS.map((item) => {
              const active = pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    active
                      ? "bg-white/12 text-white border border-white/15"
                      : "text-gray-300 hover:text-white hover:bg-white/5"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {!isHostSignedIn && (
              <Link
                to="/host/login"
                className="hidden sm:inline-flex items-center px-3.5 py-2 rounded-full border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-gray-200 hover:text-white transition-colors"
              >
                Host Login
              </Link>
            )}
            <Link
              to={primaryAction.to}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-rose-600 via-pink-600 to-violet-600 hover:opacity-95 text-xs font-bold text-white shadow-lg shadow-rose-950/40 transition-all"
            >
              <span>{primaryAction.label}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {/* Mobile Secondary Quick Nav */}
        <div className="md:hidden border-t border-white/5 px-4 py-2 flex items-center justify-center gap-3 overflow-x-auto text-[11px] font-semibold text-gray-400">
          {NAV_LINKS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={`whitespace-nowrap transition-colors ${
                pathname === item.to ? "text-rose-300" : "hover:text-white"
              }`}
            >
              {item.label}
            </Link>
          ))}
          {!isHostSignedIn && (
            <Link to="/host/login" className="whitespace-nowrap text-purple-300 hover:text-white">
              Host Login
            </Link>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 w-full">{children}</main>

      {/* Comprehensive Public & Cashfree Compliance Footer */}
      <footer className="relative z-10 border-t border-white/10 bg-[#060611] mt-16">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 text-xs">
            {/* Brand Column */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <img
                  src="/rosesparke.logoMain.png"
                  alt="RoseSparke"
                  className="h-7 w-7 object-contain"
                />
                <span className="text-base font-black tracking-tight">
                  Rose<span className="text-rose-500">Sparke</span>
                </span>
              </div>
              <p className="text-gray-400 leading-relaxed">
                Private, real-time 1-on-1 audio and video social calling platform for consenting adults (18+) in India.
              </p>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-500/10 border border-rose-500/30 text-[11px] font-semibold text-rose-300">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>18+ Adults Only • IT Rules 2021</span>
              </div>
            </div>

            {/* Platform Links */}
            <div className="space-y-2.5">
              <h3 className="text-white font-bold uppercase tracking-wider text-[11px]">
                Platform
              </h3>
              <ul className="space-y-2 text-gray-400">
                <li>
                  <Link to={isSignedIn ? "/welcome" : "/"} className="hover:text-white transition-colors">
                    Home &amp; Pricing
                  </Link>
                </li>
                <li>
                  <Link to="/about" className="hover:text-white transition-colors">
                    About Us
                  </Link>
                </li>
                <li>
                  <Link to="/faq" className="hover:text-white transition-colors">
                    Help Center &amp; FAQ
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

            {/* Legal & Policies */}
            <div className="space-y-2.5">
              <h3 className="text-white font-bold uppercase tracking-wider text-[11px]">
                Legal &amp; Policies
              </h3>
              <ul className="space-y-2 text-gray-400">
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
                    Refund &amp; Cancellation Policy
                  </Link>
                </li>
                <li>
                  <Link to="/grievance" className="hover:text-white transition-colors">
                    Grievance &amp; Abuse Portal
                  </Link>
                </li>
              </ul>
            </div>

            {/* Support & Compliance Desk */}
            <div className="space-y-2.5">
              <h3 className="text-white font-bold uppercase tracking-wider text-[11px]">
                Support &amp; Compliance
              </h3>
              <div className="space-y-1.5 text-gray-400">
                <p>
                  Support:{" "}
                  <a
                    href={`mailto:${COMPLIANCE_INFO.supportEmail}`}
                    className="text-cyan-300 hover:underline font-mono"
                  >
                    {COMPLIANCE_INFO.supportEmail}
                  </a>
                </p>
                <p>
                  Grievance:{" "}
                  <a
                    href={`mailto:${COMPLIANCE_INFO.grievanceEmail}`}
                    className="text-rose-300 hover:underline font-mono"
                  >
                    {COMPLIANCE_INFO.grievanceEmail}
                  </a>
                </p>
                <p className="text-[11px] text-gray-500">
                  Hours: {COMPLIANCE_INFO.supportHours}
                </p>
                <p className="pt-1">
                  <Link
                    to="/contact"
                    className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300 font-semibold underline"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Contact Us &amp; Office Details</span>
                  </Link>
                </p>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-gray-500">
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
        </div>
      </footer>
    </div>
  );
}

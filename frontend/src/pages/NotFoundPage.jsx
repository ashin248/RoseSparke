import React from "react";
import { Link } from "react-router-dom";
import { Compass, Home, HelpCircle, LogIn } from "lucide-react";
import PublicLayout from "../components/common/PublicLayout";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";

export default function NotFoundPage() {
  const { authUser, currentHost, adminSession } = useRoseSparkeStore();

  const homeTarget = adminSession?.isAuthenticated
    ? "/admin/dashboard"
    : currentHost?.id
    ? "/host/dashboard"
    : "/";
  const homeLabel = adminSession?.isAuthenticated
    ? "Back to Admin Panel"
    : currentHost?.id
    ? "Back to Host Workstation"
    : authUser?.id
    ? "Return to RoseSparke App"
    : "Go to Home Page";

  return (
    <PublicLayout>
      <div className="max-w-lg mx-auto px-4 py-20 sm:py-28 text-center space-y-6">
        <div className="mx-auto w-20 h-20 rounded-3xl bg-rose-500/12 border border-rose-500/35 flex items-center justify-center text-rose-400 shadow-xl shadow-rose-950/30">
          <Compass className="w-10 h-10" />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-mono font-bold uppercase tracking-widest text-rose-400">
            Error 404
          </p>
          <h1 className="text-3xl sm:text-4xl font-black text-white tracking-tight">
            Page Not Found
          </h1>
          <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
            The page you are looking for doesn&apos;t exist or may have been moved. Choose one of the verified destinations below.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <Link
            to={homeTarget}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-gradient-to-r from-rose-600 via-pink-600 to-violet-600 hover:opacity-95 text-xs sm:text-sm font-bold text-white shadow-lg"
          >
            <Home className="w-4 h-4" />
            <span>{homeLabel}</span>
          </Link>

          {!authUser?.id && !currentHost?.id && !adminSession?.isAuthenticated && (
            <Link
              to="/auth"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-white/8 hover:bg-white/12 border border-white/15 text-xs sm:text-sm font-bold text-white"
            >
              <LogIn className="w-4 h-4" />
              <span>Sign In</span>
            </Link>
          )}
        </div>

        <div className="pt-2">
          <Link
            to="/faq"
            className="inline-flex items-center gap-1.5 text-xs text-gray-400 hover:text-white underline"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Visit Help Center &amp; FAQ</span>
          </Link>
        </div>
      </div>
    </PublicLayout>
  );
}

import React from "react";
import { Link } from "react-router-dom";
import { Compass, Home, HelpCircle } from "lucide-react";
import PublicLayout from "../components/common/PublicLayout";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";

export default function NotFoundPage() {
  const { authUser, currentHost, adminSession } = useRoseSparkeStore();

  const homeTarget = adminSession?.isAuthenticated
    ? "/admin/dashboard"
    : currentHost?.id
    ? "/host/dashboard"
    : authUser?.id
    ? "/"
    : "/auth";
  const homeLabel = adminSession?.isAuthenticated
    ? "Back to Admin Panel"
    : currentHost?.id
    ? "Back to Host Workstation"
    : authUser?.id
    ? "Return to RoseSparke App"
    : "Sign In";

  return (
    <PublicLayout>
      <div className="w-full px-4 py-12 text-center space-y-5">
        <div className="mx-auto w-16 h-16 rounded-3xl bg-rose-500/12 border border-rose-500/35 flex items-center justify-center text-rose-400 shadow-xl shadow-rose-950/30">
          <Compass className="w-8 h-8" />
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-mono font-bold uppercase tracking-widest text-rose-400">
            Error 404
          </p>
          <h1 className="text-2xl font-black text-white tracking-tight">
            Page Not Found
          </h1>
          <p className="text-xs text-gray-400 leading-relaxed">
            The page you are looking for doesn&apos;t exist or may have been moved. Choose one of the verified destinations below.
          </p>
        </div>

        <div className="flex flex-col items-center justify-center gap-3 pt-1">
          <Link
            to={homeTarget}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-gradient-to-r from-rose-600 via-pink-600 to-violet-600 hover:opacity-95 text-xs font-bold text-white shadow-lg"
          >
            <Home className="w-4 h-4" />
            <span>{homeLabel}</span>
          </Link>
        </div>

        <div className="pt-1">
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

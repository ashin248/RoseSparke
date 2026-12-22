import React from "react";
import { AlertTriangle, RefreshCw, Home } from "lucide-react";
import MobileFrame from "./MobileFrame";

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("RoseSparke Application Error Boundary Caught:", error, errorInfo);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleGoHome = () => {
    const path = String(window.location?.pathname || "").toLowerCase();
    if (path.startsWith("/admin")) {
      window.location.href = "/admin/dashboard";
    } else if (path.startsWith("/host")) {
      window.location.href = "/host/dashboard";
    } else {
      window.location.href = "/";
    }
  };

  render() {
    if (this.state.hasError) {
      const path = String(window.location?.pathname || "").toLowerCase();
      const isAdminRoute = path === "/admin" || path.startsWith("/admin/");

      const card = (
        <div className="w-full max-w-md bg-[#0b0b18] border border-rose-500/40 rounded-3xl p-6 text-center space-y-4 shadow-2xl shadow-rose-950/40">
          <div className="w-16 h-16 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center mx-auto text-rose-400">
            <AlertTriangle className="w-8 h-8 animate-pulse" />
          </div>

          <div className="space-y-1.5">
            <h2 className="text-xl font-black text-white">Something went wrong</h2>
            <p className="text-xs text-gray-400 leading-relaxed">
              An unexpected interface issue occurred. Your data and account balance are safe.
            </p>
          </div>

          {import.meta.env.DEV && this.state.error?.message && (
            <div className="p-3 rounded-xl bg-black/60 border border-white/10 text-left font-mono text-[11px] text-rose-300 break-all max-h-32 overflow-y-auto">
              {this.state.error.message}
            </div>
          )}

          <div className="pt-2 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={this.handleReload}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-lg active:scale-95 transition-all"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Reload Page</span>
            </button>

            <button
              type="button"
              onClick={this.handleGoHome}
              className="w-full py-3 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-gray-300 hover:text-white font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer transition-all"
            >
              <Home className="w-4 h-4" />
              <span>Go to Home</span>
            </button>
          </div>
        </div>
      );

      if (isAdminRoute) {
        return (
          <div className="min-h-screen bg-[#030308] text-white flex items-center justify-center p-4">
            {card}
          </div>
        );
      }

      return (
        <MobileFrame>
          <div className="flex h-full min-h-0 w-full flex-1 flex-col overflow-y-auto bg-[#070712] text-white p-4">
            <div className="my-auto mx-auto w-full flex justify-center">{card}</div>
          </div>
        </MobileFrame>
      );
    }

    return this.props.children;
  }
}

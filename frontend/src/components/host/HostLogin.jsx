
import React, { useState, useEffect } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import {
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  Eye,
  EyeOff,
  User,
  Monitor,
} from "lucide-react";

import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
import { triggerHaptic } from "../../utils/haptics";
import { playConnectedSound } from "../../utils/soundEffects";

export default function HostLogin() {
  const navigate = useNavigate();
  const location = useLocation();

  const { loginHost, currentHost } = useRoseSparkeStore();
  const hostStatusLower = String(currentHost?.status || "").toLowerCase();
  const isAuthenticatedHost = Boolean(
    currentHost?.id &&
      currentHost?.isApproved !== false &&
      !currentHost?.isSuspended &&
      !currentHost?.isBanned &&
      !currentHost?.isDeleted &&
      currentHost?.isActive !== false &&
      hostStatusLower !== "suspended" &&
      hostStatusLower !== "deleted"
  );

  const redirectPath =
    location.state?.from?.pathname &&
    location.state.from.pathname.startsWith("/host") &&
    !["/host/login", "/host/join"].includes(location.state.from.pathname)
      ? location.state.from.pathname
      : "/host/dashboard";

  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  // Rate-limit cooldown countdown.
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setTimeout(() => {
      setCooldownSeconds((previous) => Math.max(0, previous - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldownSeconds]);

  // Redirect authenticated hosts.
  useEffect(() => {
    if (isAuthenticatedHost) {
      navigate(redirectPath, { replace: true });
    }
  }, [isAuthenticatedHost, navigate, redirectPath]);

  const handleLoginSubmit = async (event) => {
    event.preventDefault();

    if (isLoading || cooldownSeconds > 0) return;

    setError("");

    const cleanPhone = phone.replace(/\D/g, "");
    const cleanPin = pin.trim();

    if (!/^\d{10}$/.test(cleanPhone)) {
      setError("Please enter a valid 10-digit mobile number.");
      triggerHaptic(20);
      return;
    }

    if (cleanPin.length < 4 || cleanPin.length > 12) {
      setError("Please enter a valid PIN or password (4–12 characters).");
      triggerHaptic(20);
      return;
    }

    if (typeof loginHost !== "function") {
      setError("Login service is currently unavailable. Please try again later.");
      return;
    }

    setIsLoading(true);
    triggerHaptic(10);

    try {
      const result = await loginHost(cleanPhone, cleanPin);

      if (result?.success) {
        triggerHaptic([15, 30]);
        playConnectedSound();

        navigate(redirectPath, { replace: true });
        return;
      }

      triggerHaptic([20, 50, 20]);

      const retrySecs =
        Number(result?.retryAfterSeconds) > 0
          ? Math.ceil(Number(result.retryAfterSeconds))
          : result?.status === 429
          ? 60
          : 0;
      if (retrySecs > 0) {
        setCooldownSeconds(retrySecs);
      }

      setError(
        result?.message ||
          "Invalid credentials. Please verify your mobile number and PIN."
      );
    } catch (err) {
      console.error("RoseSparke host login error:", err);

      triggerHaptic([20, 50, 20]);

      const retrySecs =
        Number(err?.retryAfterSeconds) > 0
          ? Math.ceil(Number(err.retryAfterSeconds))
          : err?.status === 429
          ? 60
          : 0;
      if (retrySecs > 0) {
        setCooldownSeconds(retrySecs);
      }

      setError(
        err?.message || "Login failed. Please verify your details and try again."
      );
    } finally {
      setIsLoading(false);
    }
  };

  if (isAuthenticatedHost) {
    return null;
  }

  return (
    <div className="min-h-screen w-full bg-[#050608] text-white flex flex-col justify-between selection:bg-cyan-500 selection:text-white relative overflow-x-hidden font-sans">

      {/* Background Glows */}
      <div className="fixed top-[-10%] left-[20%] w-[450px] h-[450px] rounded-full bg-purple-900/15 blur-[160px] pointer-events-none" />
      <div className="fixed bottom-[-10%] right-[20%] w-[450px] h-[450px] rounded-full bg-cyan-900/15 blur-[160px] pointer-events-none" />

      {/* Header */}
      <header className="w-full px-6 py-4 flex items-center justify-between relative z-20">
        <Link
          to="/"
          className="flex items-center gap-2 text-xs sm:text-sm font-medium text-zinc-400 hover:text-white transition-colors group"
        >
          <ArrowLeft className="w-4 h-4 text-cyan-400 group-hover:-translate-x-0.5 transition-transform" />
          <span>User App</span>
        </Link>

        <div className="flex items-center gap-3">
          <div className="text-[11px] font-mono text-cyan-400 bg-cyan-950/40 px-3 py-1 rounded-full border border-cyan-500/20 flex items-center gap-1.5">
            <Monitor className="w-3.5 h-3.5 text-cyan-400" />
            <span>Workstation</span>
          </div>
        </div>
      </header>

      {/* Main */}
      <main className="flex-1 w-full max-w-[440px] mx-auto px-4 py-8 flex flex-col justify-center relative z-10">

        {/* Login Card */}
        <div className="relative p-[1.5px] rounded-[30px] bg-gradient-to-r from-[#c084fc] via-[#818cf8] to-[#00C2FF] shadow-[0_0_35px_rgba(192,132,252,0.25),0_0_35px_rgba(0,194,255,0.25)]">

          <div className="rounded-[28.5px] bg-[#0c0e14] p-7 sm:p-9 relative overflow-hidden">

            {/* Badge */}
            <div className="flex justify-center mb-6">
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#0d222e]/90 border border-cyan-500/30 text-cyan-400 text-xs font-semibold tracking-wider uppercase shadow-sm">
                <Monitor className="w-4 h-4 text-cyan-400" />
                <span>HOST WORKSTATION PORTAL</span>
              </div>
            </div>

            {/* Heading */}
            <div className="text-center mb-6">
              <h1 className="text-3xl sm:text-4xl font-bold text-white tracking-tight leading-tight">
                Host Sign In
              </h1>

              <p className="text-xs sm:text-sm text-zinc-400 mt-2.5 leading-relaxed max-w-[340px] mx-auto">
                Enter your mobile number and security PIN to access your live workstation dashboard and receive incoming calls.
              </p>
            </div>

            {/* Error */}
            {error && (
              <div
                role="alert"
                aria-live="assertive"
                className="p-3.5 rounded-xl bg-rose-950/80 border border-rose-500/40 text-xs sm:text-sm text-rose-200 flex items-start gap-2.5 mb-4"
              >
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <span>{error}</span>
                  {cooldownSeconds > 0 && (
                    <span className="block mt-1 font-mono text-xs text-rose-300">
                      Try again in {cooldownSeconds}s
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Form */}
            <form
              onSubmit={handleLoginSubmit}
              className="space-y-4"
              noValidate
            >

              {/* Mobile Number */}
              <div className="space-y-2">
                <label
                  htmlFor="host-login-phone"
                  className="block text-sm font-medium text-zinc-300"
                >
                  Registered Mobile Number{" "}
                  <span className="text-pink-500">*</span>
                </label>

                <div className="flex items-center bg-[#12141a] border border-zinc-800/90 rounded-xl overflow-hidden focus-within:border-zinc-600 transition-colors">
                  <div className="flex items-center gap-1.5 px-4 py-3.5 border-r border-zinc-800/90 text-sm font-bold text-white shrink-0 select-none bg-white/[0.02]">
                    <span>🇮🇳</span>
                    <span>+91</span>
                  </div>

                  <input
                    id="host-login-phone"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    required
                    disabled={isLoading}
                    placeholder="Enter 10-digit mobile number"
                    value={phone}
                    onChange={(event) => {
                      let digits = event.target.value.replace(/\D/g, "");
                      if (digits.length > 10 && digits.startsWith("91")) {
                        digits = digits.slice(2);
                      }
                      setPhone(digits.slice(0, 10));

                      if (error) setError("");
                    }}
                    className="w-full bg-transparent text-white placeholder-zinc-500 text-sm sm:text-base outline-none px-4 py-3.5 select-text disabled:opacity-60"
                  />
                </div>
              </div>

              {/* Security PIN */}
              <div className="space-y-2">
                <label
                  htmlFor="host-login-pin"
                  className="block text-sm font-medium text-zinc-300"
                >
                  Security PIN / Password{" "}
                  <span className="text-pink-500">*</span>
                </label>

                <div className="flex items-center bg-[#12141a] border border-zinc-800/90 rounded-xl px-4 py-3.5 focus-within:border-zinc-600 transition-colors">
                  <input
                    id="host-login-pin"
                    type={showPin ? "text" : "password"}
                    maxLength={12}
                    minLength={4}
                    required
                    autoComplete="current-password"
                    disabled={isLoading}
                    placeholder="Enter PIN or password (4–12 chars)"
                    value={pin}
                    onChange={(event) => {
                      setPin(event.target.value);

                      if (error) setError("");
                    }}
                    className="w-full bg-transparent text-white placeholder-zinc-500 text-sm sm:text-base outline-none select-text pr-2 disabled:opacity-60"
                  />

                  <button
                    type="button"
                    onClick={() => setShowPin((previous) => !previous)}
                    className="text-zinc-400 hover:text-white transition-colors cursor-pointer select-none ml-2 shrink-0"
                    aria-label={showPin ? "Hide PIN" : "Show PIN"}
                    aria-pressed={showPin}
                    disabled={isLoading}
                  >
                    {showPin ? (
                      <EyeOff className="w-5 h-5" />
                    ) : (
                      <Eye className="w-5 h-5" />
                    )}
                  </button>
                </div>
              </div>

              {/* Submit */}
              <button
                type="submit"
                disabled={isLoading || cooldownSeconds > 0}
                className="w-full py-4 px-6 rounded-2xl bg-gradient-to-r from-[#00C2FF] via-[#7c3aed] to-[#EC4899] hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2.5 font-semibold text-white text-base shadow-[0_10px_30px_rgba(0,194,255,0.3)] cursor-pointer mt-6 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isLoading ? (
                  <div className="flex items-center gap-2">
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Entering Workstation...</span>
                  </div>
                ) : cooldownSeconds > 0 ? (
                  <span className="font-semibold text-base">
                    Try again in {cooldownSeconds}s
                  </span>
                ) : (
                  <>
                    <User className="w-5 h-5 shrink-0" />
                    <span className="font-semibold text-base">
                      Enter Host Workstation
                    </span>
                    <ArrowRight className="w-5 h-5 shrink-0 ml-0.5" />
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full py-4 text-center text-xs text-zinc-600">
        RoseSparke Host Network • Live Workstation Gateway
      </footer>
    </div>
  );
}

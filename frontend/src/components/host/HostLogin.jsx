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
  KeyRound,
  CheckCircle2,
  Copy,
  Check,
  Mail,
  ShieldCheck,
} from "lucide-react";

import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
import hostApi from "../../services/host/hostApi";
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

  // Sign-in state
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState("");
  const [loginBanner, setLoginBanner] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  // Forgot PIN recovery state: "login" | "forgot_request" | "forgot_otp" | "forgot_ticket"
  const [viewMode, setViewMode] = useState("login");
  const [recoveryPhone, setRecoveryPhone] = useState("");
  const [recoveryNote, setRecoveryNote] = useState("");
  const [recoveryError, setRecoveryError] = useState("");
  const [recoveryInfo, setRecoveryInfo] = useState("");
  const [recoveryMaskedEmail, setRecoveryMaskedEmail] = useState("");
  const [recoveryTicket, setRecoveryTicket] = useState("");
  const [copiedTicket, setCopiedTicket] = useState(false);
  const [recoveryOtp, setRecoveryOtp] = useState("");
  const [resetNewPin, setResetNewPin] = useState("");
  const [resetConfirmPin, setResetConfirmPin] = useState("");
  const [showResetPin, setShowResetPin] = useState(false);
  const [isRecoveryLoading, setIsRecoveryLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Rate-limit cooldown countdown.
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setTimeout(() => {
      setCooldownSeconds((previous) => Math.max(0, previous - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldownSeconds]);

  // OTP resend cooldown countdown.
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => {
      setResendCooldown((previous) => Math.max(0, previous - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  // Redirect authenticated hosts.
  useEffect(() => {
    if (isAuthenticatedHost) {
      navigate(redirectPath, { replace: true });
    }
  }, [isAuthenticatedHost, navigate, redirectPath]);

  const openForgotPinView = () => {
    triggerHaptic(10);
    setRecoveryPhone(phone);
    setRecoveryNote("");
    setRecoveryError("");
    setRecoveryInfo("");
    setRecoveryMaskedEmail("");
    setRecoveryTicket("");
    setRecoveryOtp("");
    setResetNewPin("");
    setResetConfirmPin("");
    setViewMode("forgot_request");
  };

  const backToLoginView = (successMessage = "") => {
    setViewMode("login");
    setRecoveryError("");
    setError("");
    if (successMessage) {
      setLoginBanner(successMessage);
    }
  };

  const handleLoginSubmit = async (event) => {
    event.preventDefault();

    if (isLoading || cooldownSeconds > 0) return;

    setError("");
    setLoginBanner("");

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

  const handleRequestPinRecovery = async (mode = "auto") => {
    if (isRecoveryLoading) return;
    setRecoveryError("");

    const cleanPhone = recoveryPhone.replace(/\D/g, "");
    if (!/^\d{10}$/.test(cleanPhone)) {
      setRecoveryError("Please enter your registered 10-digit mobile number.");
      triggerHaptic(20);
      return;
    }

    setIsRecoveryLoading(true);
    triggerHaptic(10);

    try {
      const res = await hostApi.forgotPin({
        phone: cleanPhone,
        mode,
        note: recoveryNote.trim(),
      });

      if (!res?.success) {
        setRecoveryError(res?.message || "Unable to start PIN recovery. Please try again.");
        triggerHaptic(20);
        return;
      }

      setPhone(cleanPhone);

      if (res.recoveryMode === "otp") {
        setRecoveryMaskedEmail(res.maskedEmail || "your registered recovery email");
        setRecoveryInfo(
          res.message || "Enter the 6-digit code sent to your recovery email to set a new PIN."
        );
        setResendCooldown(60);
        setViewMode("forgot_otp");
      } else {
        setRecoveryTicket(res.ticketNumber || "");
        setRecoveryInfo(
          res.message ||
            "Your PIN recovery request has been logged for Administrator assistance."
        );
        setViewMode("forgot_ticket");
      }
      triggerHaptic([15, 25]);
    } catch (err) {
      setRecoveryError(err?.message || "Unable to connect to recovery service. Please try again.");
      triggerHaptic(20);
    } finally {
      setIsRecoveryLoading(false);
    }
  };

  const handleResetPinSubmit = async (event) => {
    event.preventDefault();
    if (isRecoveryLoading) return;
    setRecoveryError("");

    const cleanPhone = recoveryPhone.replace(/\D/g, "");
    const cleanOtp = recoveryOtp.replace(/\D/g, "");
    const cleanNew = resetNewPin.trim();
    const cleanConfirm = resetConfirmPin.trim();

    if (!/^\d{6}$/.test(cleanOtp)) {
      setRecoveryError("Please enter the 6-digit verification code from your email.");
      triggerHaptic(20);
      return;
    }
    if (cleanNew.length < 4 || cleanNew.length > 12) {
      setRecoveryError("New Security PIN must be between 4 and 12 characters.");
      triggerHaptic(20);
      return;
    }
    if (cleanNew !== cleanConfirm) {
      setRecoveryError("New Security PIN and confirmation do not match.");
      triggerHaptic(20);
      return;
    }

    setIsRecoveryLoading(true);
    triggerHaptic(15);

    try {
      const res = await hostApi.resetPin({
        phone: cleanPhone,
        otp: cleanOtp,
        newPin: cleanNew,
      });

      if (!res?.success) {
        setRecoveryError(res?.message || "Failed to reset PIN. Please verify the code.");
        triggerHaptic(20);
        return;
      }

      setPin("");
      triggerHaptic([15, 30]);
      backToLoginView(
        res.message || "Security PIN reset successfully! Sign in with your new PIN."
      );
    } catch (err) {
      setRecoveryError(err?.message || "Failed to reset PIN. Please try again.");
      triggerHaptic(20);
    } finally {
      setIsRecoveryLoading(false);
    }
  };

  const handleCopyTicket = async () => {
    if (!recoveryTicket) return;
    try {
      await navigator.clipboard.writeText(recoveryTicket);
      setCopiedTicket(true);
      setTimeout(() => setCopiedTicket(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  if (isAuthenticatedHost) {
    return null;
  }

  return (
    <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-[#070712] text-white selection:bg-cyan-500 selection:text-white font-sans">
      {/* Background Glows */}
      <div className="pointer-events-none absolute -top-20 left-8 w-64 h-64 rounded-full bg-purple-900/20 blur-[110px]" />
      <div className="pointer-events-none absolute -bottom-20 right-8 w-64 h-64 rounded-full bg-cyan-900/20 blur-[110px]" />

      {/* Header */}
      <header className="shrink-0 w-full px-4 py-3 pt-safe border-b border-white/10 bg-[#070712]/90 backdrop-blur-xl flex items-center justify-between relative z-20">
        <Link
          to="/"
          className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400 hover:text-white transition-colors group"
        >
          <ArrowLeft className="w-4 h-4 text-cyan-400 group-hover:-translate-x-0.5 transition-transform" />
          <span>User App</span>
        </Link>

        <div className="flex items-center gap-2">
          <div className="text-[11px] font-mono text-cyan-400 bg-cyan-950/40 px-2.5 py-1 rounded-full border border-cyan-500/20 flex items-center gap-1.5">
            <Monitor className="w-3.5 h-3.5 text-cyan-400" />
            <span>Workstation</span>
          </div>
        </div>
      </header>

      {/* Main */}
      <main className="relative z-10 flex min-h-0 flex-1 w-full flex-col overflow-y-auto overscroll-y-contain px-3.5 py-5">
        <div className="my-auto w-full relative p-[1.5px] rounded-[28px] bg-gradient-to-r from-[#c084fc] via-[#818cf8] to-[#00C2FF] shadow-[0_0_30px_rgba(192,132,252,0.22),0_0_30px_rgba(0,194,255,0.22)]">
          <div className="rounded-[26.5px] bg-[#0c0e14] p-5 relative overflow-hidden">
            {/* Badge */}
            <div className="flex justify-center mb-5">
              <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0d222e]/90 border border-cyan-500/30 text-cyan-400 text-[11px] font-semibold tracking-wider uppercase shadow-sm">
                {viewMode === "login" ? (
                  <>
                    <Monitor className="w-3.5 h-3.5 text-cyan-400" />
                    <span>HOST WORKSTATION PORTAL</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                    <span>HOST PIN RECOVERY</span>
                  </>
                )}
              </div>
            </div>

            {viewMode === "login" && (
              <>
                <div className="text-center mb-5">
                  <h1 className="text-2xl font-bold text-white tracking-tight leading-tight">
                    Host Sign In
                  </h1>
                  <p className="text-xs text-zinc-400 mt-2 leading-relaxed max-w-[320px] mx-auto">
                    Enter your mobile number and security PIN to access your live workstation
                    dashboard and receive incoming calls.
                  </p>
                </div>

                {loginBanner && (
                  <div
                    role="status"
                    className="p-3.5 rounded-xl bg-emerald-950/70 border border-emerald-500/40 text-xs sm:text-sm text-emerald-200 flex items-start gap-2.5 mb-4"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{loginBanner}</span>
                  </div>
                )}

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

                <form onSubmit={handleLoginSubmit} className="space-y-4" noValidate>
                  {/* Mobile Number */}
                  <div className="space-y-2">
                    <label
                      htmlFor="host-login-phone"
                      className="block text-sm font-medium text-zinc-300"
                    >
                      Registered Mobile Number <span className="text-pink-500">*</span>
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
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="host-login-pin"
                        className="block text-sm font-medium text-zinc-300"
                      >
                        Security PIN / Password <span className="text-pink-500">*</span>
                      </label>

                      <button
                        type="button"
                        onClick={openForgotPinView}
                        className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 transition-colors cursor-pointer"
                      >
                        Forgot PIN?
                      </button>
                    </div>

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
                        {showPin ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                      </button>
                    </div>
                  </div>

                  {/* Submit */}
                  <button
                    type="submit"
                    disabled={isLoading || cooldownSeconds > 0}
                    className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-[#00C2FF] via-[#7c3aed] to-[#EC4899] hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2 font-semibold text-white text-sm shadow-[0_10px_30px_rgba(0,194,255,0.3)] cursor-pointer mt-5 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isLoading ? (
                      <div className="flex items-center gap-2">
                        <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>Entering Workstation...</span>
                      </div>
                    ) : cooldownSeconds > 0 ? (
                      <span className="font-semibold text-sm">
                        Try again in {cooldownSeconds}s
                      </span>
                    ) : (
                      <>
                        <User className="w-4 h-4 shrink-0" />
                        <span className="font-semibold text-sm">Enter Host Workstation</span>
                        <ArrowRight className="w-4 h-4 shrink-0 ml-0.5" />
                      </>
                    )}
                  </button>
                </form>
              </>
            )}

            {viewMode === "forgot_request" && (
              <div className="space-y-4">
                <div className="text-center">
                  <h1 className="text-2xl font-bold text-white tracking-tight">
                    Recover Security PIN
                  </h1>
                  <p className="text-xs text-zinc-400 mt-2 leading-relaxed">
                    Enter your registered mobile number. If you have a recovery email linked, we
                    will send a 6-digit OTP; otherwise we will log an instant Admin reset ticket.
                  </p>
                </div>

                {recoveryError && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-rose-950/80 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{recoveryError}</span>
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleRequestPinRecovery("auto");
                  }}
                  className="space-y-4"
                >
                  <div className="space-y-1.5">
                    <label
                      htmlFor="host-recovery-phone"
                      className="block text-xs font-semibold text-zinc-300"
                    >
                      Registered Mobile Number <span className="text-pink-500">*</span>
                    </label>
                    <div className="flex items-center bg-[#12141a] border border-zinc-800/90 rounded-xl overflow-hidden focus-within:border-cyan-500/60 transition-colors">
                      <div className="flex items-center gap-1.5 px-3.5 py-3 border-r border-zinc-800/90 text-xs font-bold text-white shrink-0 select-none bg-white/[0.02]">
                        <span>🇮🇳</span>
                        <span>+91</span>
                      </div>
                      <input
                        id="host-recovery-phone"
                        type="tel"
                        inputMode="numeric"
                        required
                        disabled={isRecoveryLoading}
                        placeholder="Enter 10-digit mobile number"
                        value={recoveryPhone}
                        onChange={(e) => {
                          let digits = e.target.value.replace(/\D/g, "");
                          if (digits.length > 10 && digits.startsWith("91")) {
                            digits = digits.slice(2);
                          }
                          setRecoveryPhone(digits.slice(0, 10));
                          if (recoveryError) setRecoveryError("");
                        }}
                        className="w-full bg-transparent text-white placeholder-zinc-500 text-sm outline-none px-3.5 py-3"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="host-recovery-note"
                      className="block text-xs font-semibold text-zinc-300"
                    >
                      Note for Admin (Optional)
                    </label>
                    <input
                      id="host-recovery-note"
                      type="text"
                      maxLength={200}
                      disabled={isRecoveryLoading}
                      placeholder="e.g., Switched device, need temporary PIN"
                      value={recoveryNote}
                      onChange={(e) => setRecoveryNote(e.target.value)}
                      className="w-full bg-[#12141a] border border-zinc-800/90 focus:border-cyan-500/60 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-zinc-500 outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isRecoveryLoading}
                    className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-[#00C2FF] via-[#7c3aed] to-[#EC4899] hover:opacity-95 text-white font-bold text-sm shadow-lg cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isRecoveryLoading ? (
                      <>
                        <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>Starting Recovery...</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Continue PIN Recovery</span>
                      </>
                    )}
                  </button>

                  <div className="flex items-center justify-between pt-1 text-xs">
                    <button
                      type="button"
                      disabled={isRecoveryLoading}
                      onClick={() => backToLoginView()}
                      className="text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to Sign In</span>
                    </button>

                    <button
                      type="button"
                      disabled={isRecoveryLoading}
                      onClick={() => handleRequestPinRecovery("admin_request")}
                      className="text-amber-300 hover:text-amber-200 font-semibold cursor-pointer"
                    >
                      Request Admin Reset
                    </button>
                  </div>
                </form>
              </div>
            )}

            {viewMode === "forgot_otp" && (
              <div className="space-y-4">
                <div className="text-center">
                  <h1 className="text-2xl font-bold text-white tracking-tight">
                    Verify Code &amp; Set New PIN
                  </h1>
                  <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                    Code sent to{" "}
                    <span className="text-cyan-300 font-mono">{recoveryMaskedEmail}</span>. Check
                    your inbox or spam folder (valid 10 min).
                  </p>
                </div>

                {recoveryInfo && (
                  <div className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-[11px] text-cyan-200 flex items-center gap-2">
                    <Mail className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>{recoveryInfo}</span>
                  </div>
                )}

                {recoveryError && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-rose-950/80 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{recoveryError}</span>
                  </div>
                )}

                <form onSubmit={handleResetPinSubmit} className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="host-recovery-otp"
                      className="block text-xs font-semibold text-zinc-300 mb-1"
                    >
                      6-Digit Verification Code *
                    </label>
                    <input
                      id="host-recovery-otp"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      placeholder="Enter 6-digit OTP"
                      value={recoveryOtp}
                      onChange={(e) => {
                        setRecoveryOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
                        if (recoveryError) setRecoveryError("");
                      }}
                      className="w-full bg-[#12141a] border border-zinc-800/90 focus:border-cyan-400 rounded-xl px-4 py-3 text-center text-lg tracking-[0.4em] font-mono text-white placeholder-zinc-600 outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="host-reset-new-pin"
                      className="block text-xs font-semibold text-zinc-300 mb-1"
                    >
                      New Security PIN (4–12 chars) *
                    </label>
                    <div className="flex items-center bg-[#12141a] border border-zinc-800/90 focus-within:border-cyan-400 rounded-xl px-3.5 py-2.5">
                      <input
                        id="host-reset-new-pin"
                        type={showResetPin ? "text" : "password"}
                        minLength={4}
                        maxLength={12}
                        required
                        autoComplete="new-password"
                        placeholder="Enter new PIN"
                        value={resetNewPin}
                        onChange={(e) => setResetNewPin(e.target.value)}
                        className="w-full bg-transparent text-sm text-white placeholder-zinc-500 outline-none font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowResetPin((prev) => !prev)}
                        className="text-zinc-400 hover:text-white ml-2 cursor-pointer"
                        aria-label={showResetPin ? "Hide PIN" : "Show PIN"}
                      >
                        {showResetPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="host-reset-confirm-pin"
                      className="block text-xs font-semibold text-zinc-300 mb-1"
                    >
                      Confirm New PIN *
                    </label>
                    <input
                      id="host-reset-confirm-pin"
                      type={showResetPin ? "text" : "password"}
                      minLength={4}
                      maxLength={12}
                      required
                      autoComplete="new-password"
                      placeholder="Re-enter new PIN"
                      value={resetConfirmPin}
                      onChange={(e) => setResetConfirmPin(e.target.value)}
                      className="w-full bg-[#12141a] border border-zinc-800/90 focus:border-cyan-400 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 outline-none font-mono"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isRecoveryLoading}
                    className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:opacity-95 text-white font-bold text-sm shadow-lg cursor-pointer disabled:opacity-50"
                  >
                    {isRecoveryLoading ? "Updating Security PIN..." : "Update Security PIN"}
                  </button>

                  <div className="flex items-center justify-between pt-1 text-xs">
                    <button
                      type="button"
                      onClick={() => backToLoginView()}
                      className="text-zinc-400 hover:text-white cursor-pointer"
                    >
                      Back to Sign In
                    </button>

                    <button
                      type="button"
                      disabled={resendCooldown > 0 || isRecoveryLoading}
                      onClick={() => handleRequestPinRecovery("auto")}
                      className="text-cyan-400 hover:text-cyan-300 disabled:text-zinc-500 font-semibold cursor-pointer disabled:cursor-not-allowed"
                    >
                      {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend Code"}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {viewMode === "forgot_ticket" && (
              <div className="space-y-4 text-center">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>

                <div className="space-y-1.5">
                  <h1 className="text-xl font-bold text-white">Recovery Request Logged</h1>
                  <p className="text-xs text-zinc-300 leading-relaxed">{recoveryInfo}</p>
                </div>

                {recoveryTicket && (
                  <div className="p-3 rounded-2xl bg-[#12141a] border border-cyan-500/35 flex items-center justify-between gap-2">
                    <div className="text-left min-w-0">
                      <span className="text-[10px] uppercase tracking-wider text-zinc-400 block">
                        Reference Ticket ID
                      </span>
                      <span className="text-sm font-mono font-bold text-cyan-300 block truncate">
                        {recoveryTicket}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyTicket}
                      className="px-3 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {copiedTicket ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                <p className="text-[11px] text-zinc-400">
                  Tip: Once you sign back in, add a private recovery email on your Host Profile
                  page to unlock instant self-service OTP PIN resets.
                </p>

                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => backToLoginView()}
                    className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#00C2FF] via-[#7c3aed] to-[#EC4899] text-white font-bold text-sm cursor-pointer"
                  >
                    Return to Host Sign In
                  </button>
                  <Link
                    to="/contact"
                    className="text-xs text-zinc-400 hover:text-white transition-colors py-1"
                  >
                    Need urgent help? Contact Support
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="shrink-0 relative z-10 w-full border-t border-white/5 bg-[#070712]/90 px-4 py-3 pb-safe text-center text-[11px] text-zinc-500">
        RoseSparke Host Network • Live Workstation Gateway
      </footer>
    </div>
  );
}

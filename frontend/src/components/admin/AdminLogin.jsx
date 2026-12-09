
import React, { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import {
  Shield,
  User,
  Lock,
  Key,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  Check,
  ShieldCheck,
} from "lucide-react";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
import adminApi from "../../services/adminApi";
import {
  clearLegacyAdminCredentials,
  playAdminSuccessSound,
  playAdminErrorSound,
  playAdminStepSound,
  triggerAdminHaptic,
} from "../../utils/adminAuth";

function createServerResponseError(res, fallbackMessage) {
  const err = new Error(res?.message || fallbackMessage);
  err.status = res?.status;
  err.code = res?.code;
  err.retryAfterSeconds = res?.retryAfterSeconds;
  return err;
}

function getCooldownSeconds(error) {
  if (Number(error?.retryAfterSeconds) > 0) {
    return Math.ceil(Number(error.retryAfterSeconds));
  }
  return error?.status === 429 ? 60 : 0;
}

export default function AdminLogin() {
  const { loginAdmin, adminSession } = useRoseSparkeStore();
  const navigate = useNavigate();
  const location = useLocation();

  const fromLocation = location.state?.from;
  const redirectPath =
    fromLocation?.pathname &&
    fromLocation.pathname.startsWith("/admin") &&
    fromLocation.pathname !== "/admin/login"
      ? `${fromLocation.pathname}${fromLocation.search || ""}${fromLocation.hash || ""}`
      : "/admin/dashboard";

  const [mode, setMode] = useState("login");
  const pendingChangeSessionRef = useRef(false);

  useEffect(() => {
    clearLegacyAdminCredentials();
    return () => {
      if (pendingChangeSessionRef.current) {
        pendingChangeSessionRef.current = false;
        adminApi.logout().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    if (adminSession?.isAuthenticated && mode !== "change-password") {
      navigate(redirectPath, { replace: true });
    }
  }, [adminSession?.isAuthenticated, mode, navigate, redirectPath]);

  // Login state
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginSuccess, setLoginSuccess] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setTimeout(() => {
      setCooldownSeconds((previous) => Math.max(0, previous - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cooldownSeconds]);

  // Password change state
  const [changeStep, setChangeStep] = useState(1);
  const [currentPasswordInput, setCurrentPasswordInput] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [newPasswordInput, setNewPasswordInput] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [confirmPasswordInput, setConfirmPasswordInput] = useState("");
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [changeError, setChangeError] = useState("");
  const [changeSuccess, setChangeSuccess] = useState("");
  const [isProcessingChange, setIsProcessingChange] = useState(false);

  const handleLoginSubmit = async (event) => {
    event.preventDefault();

    if (isLoggingIn || loginSuccess || cooldownSeconds > 0) return;

    setLoginError("");

    const cleanUser = username.trim();
    const cleanPass = password;

    if (!cleanUser) {
      setLoginError("Please enter your Admin Username.");
      triggerAdminHaptic("error");
      playAdminErrorSound();
      return;
    }

    if (!cleanPass.trim()) {
      setLoginError("Please enter your Admin Password.");
      triggerAdminHaptic("error");
      playAdminErrorSound();
      return;
    }

    setIsLoggingIn(true);
    triggerAdminHaptic("tap");

    try {
      // Backend authentication is mandatory via store loginAdmin.
      // Do not allow local validation as a fallback.
      const res =
        typeof loginAdmin === "function"
          ? await loginAdmin(cleanUser, cleanPass)
          : { success: false, message: "Admin authentication service unavailable." };

      if (!res || res.success === false) {
        throw createServerResponseError(res, "Invalid administrator credentials.");
      }

      setLoginSuccess(true);
      playAdminSuccessSound();
      triggerAdminHaptic("success");
    } catch (error) {
      console.error("[AdminLogin] Authentication failed:", error);

      const retrySecs = getCooldownSeconds(error);
      if (retrySecs > 0) {
        setCooldownSeconds(retrySecs);
      }

      setLoginError(
        error?.message || "Unable to sign in. Please verify your credentials and try again."
      );

      triggerAdminHaptic("error");
      playAdminErrorSound();
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleVerifyCurrentPassword = async (event) => {
    event.preventDefault();

    if (isProcessingChange || cooldownSeconds > 0) return;

    setChangeError("");

    const cleanUser = username.trim();
    const rawPass = currentPasswordInput;

    if (!cleanUser) {
      setChangeError("Please enter your Admin Username.");
      triggerAdminHaptic("error");
      playAdminErrorSound();
      return;
    }

    if (!rawPass.trim()) {
      setChangeError("Please enter your Current Password.");
      triggerAdminHaptic("error");
      playAdminErrorSound();
      return;
    }

    setIsProcessingChange(true);
    triggerAdminHaptic("tap");

    try {
      const res = await adminApi.login(cleanUser, rawPass);

      if (!res || res.success === false) {
        throw createServerResponseError(res, "Incorrect current password. Please try again.");
      }

      pendingChangeSessionRef.current = true;
      setChangeStep(2);
      playAdminSuccessSound();
      triggerAdminHaptic("success");
    } catch (error) {
      console.error("[AdminLogin] Password verification failed:", error);
      const retrySecs = getCooldownSeconds(error);
      if (retrySecs > 0) {
        setCooldownSeconds(retrySecs);
      }
      setChangeError(error?.message || "Unable to verify the current password.");
      playAdminErrorSound();
      triggerAdminHaptic("error");
    } finally {
      setIsProcessingChange(false);
    }
  };

  const handleUpdateNewPassword = async (event) => {
    event.preventDefault();

    if (isProcessingChange || cooldownSeconds > 0) return;

    setChangeError("");
    setChangeSuccess("");

    const cleanUser = username.trim();
    const rawCurrent = currentPasswordInput;
    const rawNewPass = newPasswordInput;
    const rawConfirmPass = confirmPasswordInput;

    if (!cleanUser) {
      setChangeError("Please enter your Admin Username.");
      triggerAdminHaptic("error");
      playAdminErrorSound();
      return;
    }

    if (!rawNewPass.trim()) {
      setChangeError("Please enter a New Password.");
      triggerAdminHaptic("error");
      playAdminErrorSound();
      return;
    }

    if (rawNewPass.length < 12) {
      setChangeError("Use a password with at least 12 characters.");
      triggerAdminHaptic("error");
      playAdminErrorSound();
      return;
    }

    if (rawNewPass !== rawConfirmPass) {
      setChangeError("New Password and Confirm Password do not match.");
      triggerAdminHaptic("error");
      playAdminErrorSound();
      return;
    }

    setIsProcessingChange(true);
    triggerAdminHaptic("tap");

    try {
      const res = await adminApi.changePassword(rawCurrent, rawNewPass, cleanUser);
      if (!res || res.success === false) {
        throw createServerResponseError(res, "Failed to update password on server.");
      }

      pendingChangeSessionRef.current = false;
      clearLegacyAdminCredentials();
      await adminApi.logout().catch(() => {});

      playAdminSuccessSound();
      triggerAdminHaptic("success");
      setChangeSuccess("Admin password updated successfully!");

      setUsername(cleanUser);
      setPassword("");

      setCurrentPasswordInput("");
      setNewPasswordInput("");
      setConfirmPasswordInput("");
    } catch (error) {
      console.error("[AdminLogin] Password update failed:", error);
      const retrySecs = getCooldownSeconds(error);
      if (retrySecs > 0) {
        setCooldownSeconds(retrySecs);
      }
      setChangeError(error?.message || "Unable to update the password. Please try again.");
      playAdminErrorSound();
      triggerAdminHaptic("error");
    } finally {
      setIsProcessingChange(false);
    }
  };

  const resetChangePasswordState = () => {
    setChangeStep(1);
    setCurrentPasswordInput("");
    setNewPasswordInput("");
    setConfirmPasswordInput("");
    setChangeError("");
    setChangeSuccess("");
    setShowCurrentPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
  };

  const switchToChangePassword = () => {
    triggerAdminHaptic("tap");
    playAdminStepSound();
    resetChangePasswordState();
    setUsername((previous) => previous.trim());
    setMode("change-password");
  };

  const switchToLogin = () => {
    triggerAdminHaptic("tap");
    playAdminStepSound();

    if (pendingChangeSessionRef.current || (changeStep === 2 && !changeSuccess)) {
      pendingChangeSessionRef.current = false;
      adminApi.logout().catch(() => {});
    }

    setLoginError("");
    resetChangePasswordState();
    setMode("login");
  };

  return (
    <div className="min-h-screen w-full bg-[#050608] text-white flex flex-col justify-between selection:bg-cyan-500 selection:text-white relative overflow-x-hidden font-sans">
      {/* Background glows */}
      <div className="fixed top-[-10%] left-[25%] w-[450px] h-[450px] rounded-full bg-purple-900/10 blur-[150px] pointer-events-none" />
      <div className="fixed bottom-[-10%] right-[25%] w-[450px] h-[450px] rounded-full bg-cyan-900/10 blur-[150px] pointer-events-none" />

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
          <Link
            to="/host/login"
            className="text-xs text-zinc-400 hover:text-zinc-200 transition-colors"
          >
            Host Login
          </Link>

          <div className="text-[11px] font-mono text-cyan-400 bg-cyan-950/40 px-3 py-1 rounded-full border border-cyan-500/20 flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5" />
            <span>Admin Gateway</span>
          </div>
        </div>
      </header>

      {/* Main */}
      <main className="flex-1 w-full max-w-[440px] mx-auto px-4 py-8 flex flex-col justify-center relative z-10">
        <div className="relative rounded-[28px] bg-[#0c0e13] border border-white/[0.08] shadow-[0_25px_70px_rgba(0,0,0,0.85)] p-7 sm:p-8 overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-[2.5px] bg-gradient-to-r from-[#9333ea] via-[#6366f1] to-[#22d3ee] shadow-[0_0_12px_rgba(34,211,238,0.5)]" />

          <div className="flex items-center justify-between mb-6">
            <div className="px-3.5 py-1.5 rounded-full bg-[#241738] border border-[#5b248a]/40 text-[#c084fc] text-[11px] font-bold tracking-wider uppercase">
              {mode === "login" ? "ADMIN PORTAL" : "ADMIN SECURITY"}
            </div>
          </div>

          {mode === "login" ? (
            <div className="space-y-6">
              <div>
                <h1 className="text-3xl sm:text-[32px] font-bold text-white tracking-tight leading-tight">
                  Sign In to Admin
                </h1>
                <p className="text-sm text-zinc-400 mt-2 leading-relaxed">
                  Secure access to the RoseSparke Platform administration console.
                </p>
              </div>

              {loginError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-950/80 border border-rose-500/40 text-xs sm:text-sm text-rose-200 flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <span>{loginError}</span>
                    {cooldownSeconds > 0 && (
                      <span className="block mt-1 font-mono text-xs text-rose-300">
                        Try again in {cooldownSeconds}s
                      </span>
                    )}
                  </div>
                </div>
              )}

              {loginSuccess && (
                <div
                  role="status"
                  className="p-3.5 rounded-xl bg-emerald-950/80 border border-emerald-500/40 text-xs sm:text-sm text-emerald-200 flex items-center gap-2.5"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 animate-bounce" />
                  <span>Authentication verified! Redirecting...</span>
                </div>
              )}

              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div className="space-y-2">
                  <label
                    htmlFor="admin-username"
                    className="block text-sm font-medium text-zinc-300"
                  >
                    Username
                  </label>

                  <div className="relative flex items-center bg-[#13151b] border border-zinc-800/90 rounded-xl px-4 py-3.5 focus-within:border-zinc-600 transition-colors">
                    <User className="w-5 h-5 text-zinc-400 shrink-0 mr-3" />

                    <input
                      id="admin-username"
                      type="text"
                      required
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck="false"
                      placeholder="Enter admin username"
                      value={username}
                      disabled={isLoggingIn || loginSuccess}
                      onChange={(event) => {
                        setUsername(event.target.value);
                        if (loginError) setLoginError("");
                      }}
                      className="w-full bg-transparent text-white placeholder-zinc-500 text-sm sm:text-base outline-none select-text disabled:opacity-60"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="admin-password"
                    className="block text-sm font-medium text-zinc-300"
                  >
                    Password
                  </label>

                  <div className="relative flex items-center bg-[#13151b] border border-zinc-800/90 rounded-xl px-4 py-3.5 focus-within:border-zinc-600 transition-colors">
                    <Lock className="w-5 h-5 text-zinc-400 shrink-0 mr-3" />

                    <input
                      id="admin-password"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      placeholder="Enter admin password"
                      value={password}
                      disabled={isLoggingIn || loginSuccess}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        if (loginError) setLoginError("");
                      }}
                      className="w-full bg-transparent text-white placeholder-zinc-500 text-sm sm:text-base outline-none select-text pr-2 disabled:opacity-60"
                    />

                    <button
                      type="button"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword((current) => !current)}
                      className="text-sm font-medium text-[#2dd4bf] hover:text-[#5eead4] transition-colors cursor-pointer select-none ml-2 shrink-0"
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1 pb-1">
                  <button
                    type="button"
                    onClick={switchToChangePassword}
                    disabled={isLoggingIn || loginSuccess}
                    className="flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#f472b6] hover:text-[#fbcfe8] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Lock className="w-4 h-4" />
                    <span>Change Admin Password</span>
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={isLoggingIn || loginSuccess || cooldownSeconds > 0}
                  className="w-full relative py-3.5 px-6 rounded-2xl bg-gradient-to-r from-[#2563eb] via-[#7c3aed] to-[#ec4899] hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center text-white font-semibold text-base shadow-[0_10px_25px_rgba(37,99,235,0.35)] cursor-pointer mt-3 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isLoggingIn ? (
                    <div className="flex items-center gap-2">
                      <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>Signing In...</span>
                    </div>
                  ) : loginSuccess ? (
                    <div className="flex items-center gap-2 text-white">
                      <Check className="w-4 h-4" />
                      <span>Authenticated!</span>
                    </div>
                  ) : cooldownSeconds > 0 ? (
                    <span>Try again in {cooldownSeconds}s</span>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <Lock className="w-4 h-4" />
                        <span>Sign In as Admin</span>
                      </div>
                      <ArrowRight className="w-5 h-5 absolute right-5" />
                    </>
                  )}
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-2xl font-bold text-white tracking-tight">
                    Change Password
                  </h2>
                  <p className="text-xs text-zinc-400 mt-1">
                    {changeStep === 1
                      ? "Step 1 of 2: Verify current password"
                      : "Step 2 of 2: Set new admin password"}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={switchToLogin}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white transition-colors cursor-pointer text-xs flex items-center gap-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
              </div>

              {/* Progress */}
              <div className="flex items-center gap-2">
                <div
                  className={`flex-1 h-1 rounded-full transition-all duration-300 ${
                    changeStep >= 1 ? "bg-cyan-400" : "bg-white/10"
                  }`}
                />
                <div
                  className={`flex-1 h-1 rounded-full transition-all duration-300 ${
                    changeStep === 2
                      ? "bg-gradient-to-r from-cyan-400 to-[#ec4899]"
                      : "bg-white/10"
                  }`}
                />
              </div>

              {changeError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-950/80 border border-rose-500/40 text-xs sm:text-sm text-rose-200 flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <span>{changeError}</span>
                    {cooldownSeconds > 0 && (
                      <span className="block mt-1 font-mono text-xs text-rose-300">
                        Try again in {cooldownSeconds}s
                      </span>
                    )}
                  </div>
                </div>
              )}

              {changeSuccess && (
                <div
                  role="status"
                  className="p-4 rounded-xl bg-emerald-950/80 border border-emerald-500/40 text-xs sm:text-sm text-emerald-200 space-y-2"
                >
                  <div className="flex items-center gap-2 font-bold text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Password Updated Successfully!</span>
                  </div>

                  <p className="text-xs text-emerald-200/90 leading-relaxed">
                    Your updated admin password has been saved.
                  </p>

                  <button
                    type="button"
                    onClick={switchToLogin}
                    className="w-full mt-2 py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-md"
                  >
                    <span>Proceed to Login</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {changeStep === 1 && !changeSuccess && (
                <form
                  onSubmit={handleVerifyCurrentPassword}
                  className="space-y-4"
                >
                  <div className="space-y-2">
                    <label
                      htmlFor="change-admin-username"
                      className="block text-sm font-medium text-zinc-300"
                    >
                      Admin Username
                    </label>

                    <div className="relative flex items-center bg-[#13151b] border border-zinc-800/90 rounded-xl px-4 py-3.5 focus-within:border-zinc-600 transition-colors">
                      <User className="w-5 h-5 text-zinc-400 shrink-0 mr-3" />

                      <input
                        id="change-admin-username"
                        type="text"
                        required
                        autoComplete="username"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck="false"
                        placeholder="Enter admin username"
                        value={username}
                        disabled={isProcessingChange}
                        onChange={(event) => {
                          setUsername(event.target.value);
                          if (changeError) setChangeError("");
                        }}
                        className="w-full bg-transparent text-white placeholder-zinc-500 text-sm sm:text-base outline-none select-text disabled:opacity-60"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="current-admin-password"
                      className="block text-sm font-medium text-zinc-300"
                    >
                      Current Password
                    </label>

                    <div className="relative flex items-center bg-[#13151b] border border-zinc-800/90 rounded-xl px-4 py-3.5 focus-within:border-zinc-600 transition-colors">
                      <Lock className="w-5 h-5 text-zinc-400 shrink-0 mr-3" />

                      <input
                        id="current-admin-password"
                        type={showCurrentPassword ? "text" : "password"}
                        required
                        autoComplete="current-password"
                        placeholder="Enter current password"
                        value={currentPasswordInput}
                        disabled={isProcessingChange}
                        onChange={(event) => {
                          setCurrentPasswordInput(event.target.value);
                          if (changeError) setChangeError("");
                        }}
                        className="w-full bg-transparent text-white placeholder-zinc-500 text-sm sm:text-base outline-none select-text pr-2"
                      />

                      <button
                        type="button"
                        aria-label={
                          showCurrentPassword
                            ? "Hide current password"
                            : "Show current password"
                        }
                        aria-pressed={showCurrentPassword}
                        onClick={() =>
                          setShowCurrentPassword((current) => !current)
                        }
                        className="text-sm font-medium text-[#2dd4bf] hover:text-[#5eead4] transition-colors cursor-pointer select-none ml-2 shrink-0"
                      >
                        {showCurrentPassword ? "Hide" : "Show"}
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={switchToLogin}
                      className="w-1/3 py-3 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-300 hover:text-white transition-all cursor-pointer"
                    >
                      Cancel
                    </button>

                    <button
                      type="submit"
                      disabled={isProcessingChange || cooldownSeconds > 0}
                      className="flex-1 py-3.5 px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:opacity-95 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isProcessingChange ? (
                        <span>Verifying...</span>
                      ) : cooldownSeconds > 0 ? (
                        <span>Try again in {cooldownSeconds}s</span>
                      ) : (
                        <>
                          <ShieldCheck className="w-4 h-4" />
                          <span>Verify Password</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}

              {changeStep === 2 && !changeSuccess && (
                <form
                  onSubmit={handleUpdateNewPassword}
                  className="space-y-4"
                >
                  <div className="space-y-2">
                    <label
                      htmlFor="new-admin-password"
                      className="block text-sm font-medium text-zinc-300"
                    >
                      New Password
                    </label>

                    <div className="relative flex items-center bg-[#13151b] border border-zinc-800/90 rounded-xl px-4 py-3.5 focus-within:border-zinc-600 transition-colors">
                      <Key className="w-5 h-5 text-zinc-400 shrink-0 mr-3" />

                      <input
                        id="new-admin-password"
                        type={showNewPassword ? "text" : "password"}
                        required
                        minLength={12}
                        autoComplete="new-password"
                        placeholder="Enter new password (12+ characters)"
                        value={newPasswordInput}
                        disabled={isProcessingChange}
                        onChange={(event) => {
                          setNewPasswordInput(event.target.value);
                          if (changeError) setChangeError("");
                        }}
                        className="w-full bg-transparent text-white placeholder-zinc-500 text-sm sm:text-base outline-none select-text pr-2"
                      />

                      <button
                        type="button"
                        aria-label={
                          showNewPassword ? "Hide new password" : "Show new password"
                        }
                        aria-pressed={showNewPassword}
                        onClick={() =>
                          setShowNewPassword((current) => !current)
                        }
                        className="text-sm font-medium text-[#2dd4bf] hover:text-[#5eead4] transition-colors cursor-pointer select-none ml-2 shrink-0"
                      >
                        {showNewPassword ? "Hide" : "Show"}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="confirm-admin-password"
                      className="block text-sm font-medium text-zinc-300"
                    >
                      Confirm New Password
                    </label>

                    <div className="relative flex items-center bg-[#13151b] border border-zinc-800/90 rounded-xl px-4 py-3.5 focus-within:border-zinc-600 transition-colors">
                      <Lock className="w-5 h-5 text-zinc-400 shrink-0 mr-3" />

                      <input
                        id="confirm-admin-password"
                        type={showConfirmPassword ? "text" : "password"}
                        required
                        minLength={12}
                        autoComplete="new-password"
                        placeholder="Re-enter new password"
                        value={confirmPasswordInput}
                        disabled={isProcessingChange}
                        onChange={(event) => {
                          setConfirmPasswordInput(event.target.value);
                          if (changeError) setChangeError("");
                        }}
                        className="w-full bg-transparent text-white placeholder-zinc-500 text-sm sm:text-base outline-none select-text pr-2"
                      />

                      <button
                        type="button"
                        aria-label={
                          showConfirmPassword
                            ? "Hide confirmation password"
                            : "Show confirmation password"
                        }
                        aria-pressed={showConfirmPassword}
                        onClick={() =>
                          setShowConfirmPassword((current) => !current)
                        }
                        className="text-sm font-medium text-[#2dd4bf] hover:text-[#5eead4] transition-colors cursor-pointer select-none ml-2 shrink-0"
                      >
                        {showConfirmPassword ? "Hide" : "Show"}
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={switchToLogin}
                      className="w-1/3 py-3 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-300 hover:text-white transition-all cursor-pointer"
                    >
                      Cancel
                    </button>

                    <button
                      type="submit"
                      disabled={isProcessingChange || cooldownSeconds > 0}
                      className="flex-1 py-3.5 px-4 rounded-xl bg-gradient-to-r from-[#2563eb] via-[#7c3aed] to-[#ec4899] hover:opacity-95 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isProcessingChange ? (
                        <span>Updating...</span>
                      ) : cooldownSeconds > 0 ? (
                        <span>Try again in {cooldownSeconds}s</span>
                      ) : (
                        <>
                          <Key className="w-4 h-4" />
                          <span>Update Password</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full py-4 text-center text-xs text-zinc-600">
        RoseSparke Platform Administration
      </footer>
    </div>
  );
}

import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  Settings,
  Lock,
  Eye,
  EyeOff,
  Coins,
  Shield,
  Smartphone,
  Wallet,
  Save,
  Plus,
  Trash2,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  X,
  Star,
} from "lucide-react";
import adminApi from "../../services/adminApi";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
import { triggerHaptic } from "../../utils/haptics";

const MIN_ADMIN_PASSWORD_LENGTH = 12;

export default function AdminSettingsPage() {
  const { reloadConfig, adminSession } = useRoseSparkeStore();

  // Password Change state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState(null);

  // Platform Settings state
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [settingsFeedback, setSettingsFeedback] = useState(null);
  const [defaultsSnapshot, setDefaultsSnapshot] = useState(null);
  const [lastUpdatedMeta, setLastUpdatedMeta] = useState(null);

  const [audioCoinsPerMinute, setAudioCoinsPerMinute] = useState("");
  const [videoCoinsPerMinute, setVideoCoinsPerMinute] = useState("");
  const [mobileOnlyMode, setMobileOnlyMode] = useState(false);
  const [screenProtectionEnabled, setScreenProtectionEnabled] = useState(false);
  const [payoutMinEnabled, setPayoutMinEnabled] = useState(false);
  const [payoutMinAmount, setPayoutMinAmount] = useState("300");
  const [dailyAutoLimitINR, setDailyAutoLimitINR] = useState("");
  const [coinPackages, setCoinPackages] = useState([]);

  const loadSettings = useCallback(async () => {
    setLoadingSettings(true);
    try {
      const res = await adminApi.getPlatformSettings();
      if (res?.success && res.settings) {
        const s = res.settings;
        const d = res.defaults || {};
        setAudioCoinsPerMinute(Number(s.audioCoinsPerMinute ?? d.audioCoinsPerMinute ?? 0));
        setVideoCoinsPerMinute(Number(s.videoCoinsPerMinute ?? d.videoCoinsPerMinute ?? 0));
        setMobileOnlyMode(Boolean(s.mobileOnlyMode));
        setScreenProtectionEnabled(Boolean(s.screenProtectionEnabled));
        setPayoutMinEnabled(Boolean(s.payoutMinEnabled));
        const configuredMin =
          s.configuredPayoutMinAmount !== null && s.configuredPayoutMinAmount !== undefined
            ? Number(s.configuredPayoutMinAmount)
            : s.payoutMinEnabled
            ? Number(s.payoutMinAmount)
            : null;
        setPayoutMinAmount(
          Number.isFinite(configuredMin) && configuredMin >= 1 ? String(Math.floor(configuredMin)) : "300"
        );
        setDailyAutoLimitINR(Number(s.dailyAutoLimitINR ?? d.dailyAutoLimitINR ?? 0));
        setCoinPackages(Array.isArray(s.coinPackages) ? s.coinPackages : []);
        if (res.defaults) setDefaultsSnapshot(res.defaults);
        if (res.updatedAt || res.updatedBy) {
          setLastUpdatedMeta({ updatedAt: res.updatedAt, updatedBy: res.updatedBy });
        }
      } else {
        setSettingsFeedback({
          type: "error",
          text: res?.message || "Failed to load platform settings.",
        });
      }
    } catch (err) {
      setSettingsFeedback({
        type: "error",
        text: err?.message || "Network error loading platform settings.",
      });
    } finally {
      setLoadingSettings(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    if (isChangingPassword) return;
    setPasswordFeedback(null);

    const cur = currentPassword.trim();
    const next = newPassword.trim();
    const conf = confirmPassword.trim();

    if (!cur) {
      setPasswordFeedback({ type: "error", text: "Please enter your current Admin password." });
      return;
    }
    if (next.length < MIN_ADMIN_PASSWORD_LENGTH) {
      setPasswordFeedback({
        type: "error",
        text: `New Admin password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters long.`,
      });
      return;
    }
    if (next !== conf) {
      setPasswordFeedback({ type: "error", text: "New password and confirmation do not match." });
      return;
    }

    setIsChangingPassword(true);
    try {
      const res = await adminApi.changePassword(cur, next, adminSession?.adminName || "");
      if (res?.success) {
        triggerHaptic(15);
        setPasswordFeedback({
          type: "success",
          text: "Admin password updated securely! Your active session token has been refreshed (no logout needed).",
        });
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      } else {
        setPasswordFeedback({
          type: "error",
          text: res?.message || "Unable to change Admin password.",
        });
      }
    } catch (err) {
      setPasswordFeedback({
        type: "error",
        text: err?.message || "Network error updating password.",
      });
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handlePackFieldChange = (index, field, value) => {
    setCoinPackages((prev) =>
      prev.map((pack, i) => {
        if (field === "highlight") {
          return { ...pack, highlight: i === index ? Boolean(value) : false };
        }
        if (i !== index) return pack;
        return { ...pack, [field]: value };
      })
    );
  };

  const handleAddPack = () => {
    if (coinPackages.length >= 12) return;
    const maxId = coinPackages.reduce((m, p) => Math.max(m, Number(p.id) || 0), 0);
    setCoinPackages((prev) => [
      ...prev,
      {
        id: maxId + 1,
        label: `Pack ${maxId + 1}`,
        priceINR: 299,
        coins: 1800,
        highlight: false,
      },
    ]);
  };

  const handleRemovePack = (index) => {
    if (coinPackages.length <= 1) return;
    setCoinPackages((prev) => prev.filter((_, i) => i !== index));
  };

  const handleResetDefaults = () => {
    if (!defaultsSnapshot) return;
    setAudioCoinsPerMinute(defaultsSnapshot.audioCoinsPerMinute);
    setVideoCoinsPerMinute(defaultsSnapshot.videoCoinsPerMinute);
    setMobileOnlyMode(Boolean(defaultsSnapshot.mobileOnlyMode));
    setScreenProtectionEnabled(Boolean(defaultsSnapshot.screenProtectionEnabled));
    setPayoutMinEnabled(Boolean(defaultsSnapshot.payoutMinEnabled));
    setPayoutMinAmount(
      defaultsSnapshot.configuredPayoutMinAmount
        ? String(defaultsSnapshot.configuredPayoutMinAmount)
        : "300"
    );
    setDailyAutoLimitINR(defaultsSnapshot.dailyAutoLimitINR);
    setCoinPackages(defaultsSnapshot.coinPackages || []);
    setSettingsFeedback({
      type: "info",
      text: "Defaults restored in the editor. Click 'Save Platform Settings' to apply live.",
    });
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (isSavingSettings) return;
    setSettingsFeedback(null);

    const payload = {
      audioCoinsPerMinute: Math.round(Number(audioCoinsPerMinute)),
      videoCoinsPerMinute: Math.round(Number(videoCoinsPerMinute)),
      mobileOnlyMode: Boolean(mobileOnlyMode),
      screenProtectionEnabled: Boolean(screenProtectionEnabled),
      payoutMinEnabled: Boolean(payoutMinEnabled),
      payoutMinAmount: payoutMinEnabled ? Math.round(Number(payoutMinAmount)) : null,
      dailyAutoLimitINR: Number(dailyAutoLimitINR),
      coinPackages: coinPackages.map((p, idx) => ({
        id: Number(p.id) || idx + 1,
        label: String(p.label || `Pack ${idx + 1}`).trim(),
        priceINR: Math.round(Number(p.priceINR)),
        coins: Math.round(Number(p.coins)),
        highlight: Boolean(p.highlight),
      })),
    };

    setIsSavingSettings(true);
    try {
      const res = await adminApi.updatePlatformSettings(payload);
      if (res?.success) {
        triggerHaptic(15);
        setSettingsFeedback({
          type: "success",
          text: res.message || "Platform settings saved and applied live!",
        });
        if (res.settings?.coinPackages) {
          setCoinPackages(res.settings.coinPackages);
        }
        setLastUpdatedMeta({ updatedAt: res.updatedAt, updatedBy: res.updatedBy });
        reloadConfig?.();
      } else {
        setSettingsFeedback({
          type: "error",
          text: res?.message || "Failed to save platform settings.",
        });
      }
    } catch (err) {
      setSettingsFeedback({
        type: "error",
        text: err?.message || "Network error saving settings.",
      });
    } finally {
      setIsSavingSettings(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#060612] text-white p-4 sm:p-8 font-sans">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              to="/admin/dashboard"
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white"
              title="Back to Dashboard"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
                <Settings className="w-6 h-6 text-purple-400" />
                <span>Admin Settings &amp; Live Platform Config</span>
              </h1>
              <p className="text-xs text-gray-400 mt-0.5">
                Change Admin password in-place and manage Coin Packs, Call Rates, Mobile-Only Mode, Screen Protection &amp; Payout Caps.
              </p>
            </div>
          </div>

          {lastUpdatedMeta?.updatedAt && (
            <div className="text-[11px] font-mono text-gray-400 bg-white/5 border border-white/10 px-3 py-1.5 rounded-xl">
              Last saved by <span className="text-purple-300">{lastUpdatedMeta.updatedBy || "admin"}</span> •{" "}
              {new Date(lastUpdatedMeta.updatedAt).toLocaleString("en-IN", {
                day: "2-digit",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </div>
          )}
        </div>

        {/* SECTION 1: IN-PANEL ADMIN PASSWORD CHANGE */}
        <section className="p-5 sm:p-6 rounded-3xl bg-[#0c0c1e] border border-amber-500/30 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300">
                <Lock className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-black text-white">Change Administrator Password</h2>
                <p className="text-xs text-gray-400">
                  Minimum {MIN_ADMIN_PASSWORD_LENGTH} characters required. Updates credentials live without logging you out.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowPasswords((v) => !v)}
              className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-gray-300 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showPasswords ? "Hide" : "Show"}</span>
            </button>
          </div>

          {passwordFeedback && (
            <div
              role={passwordFeedback.type === "error" ? "alert" : "status"}
              className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                passwordFeedback.type === "error"
                  ? "bg-rose-950/70 border-rose-500/40 text-rose-200"
                  : "bg-emerald-950/60 border-emerald-500/40 text-emerald-200"
              }`}
            >
              <div className="flex items-center gap-2">
                {passwordFeedback.type === "error" ? (
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                <span>{passwordFeedback.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setPasswordFeedback(null)}
                className="text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <form onSubmit={handlePasswordChange} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">
                Current Password *
              </label>
              <input
                type={showPasswords ? "text" : "password"}
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#050510] border border-white/15 focus:border-amber-400 text-xs sm:text-sm text-white outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">
                New Password (min {MIN_ADMIN_PASSWORD_LENGTH} chars) *
              </label>
              <input
                type={showPasswords ? "text" : "password"}
                required
                minLength={MIN_ADMIN_PASSWORD_LENGTH}
                maxLength={128}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="12+ character strong password"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#050510] border border-white/15 focus:border-amber-400 text-xs sm:text-sm text-white outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">
                Confirm New Password *
              </label>
              <input
                type={showPasswords ? "text" : "password"}
                required
                minLength={MIN_ADMIN_PASSWORD_LENGTH}
                maxLength={128}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#050510] border border-white/15 focus:border-amber-400 text-xs sm:text-sm text-white outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isChangingPassword}
              className="py-2.5 px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs sm:text-sm transition-all cursor-pointer disabled:opacity-50"
            >
              {isChangingPassword ? "Updating..." : "Update Password"}
            </button>
          </form>
        </section>

        {/* SECTION 2 & 3: LIVE PLATFORM SETTINGS */}
        <form onSubmit={handleSaveSettings} className="space-y-6">
          {settingsFeedback && (
            <div
              role={settingsFeedback.type === "error" ? "alert" : "status"}
              className={`p-3.5 rounded-2xl border text-xs sm:text-sm flex items-center justify-between gap-3 ${
                settingsFeedback.type === "error"
                  ? "bg-rose-950/70 border-rose-500/40 text-rose-200"
                  : settingsFeedback.type === "info"
                  ? "bg-cyan-950/60 border-cyan-500/40 text-cyan-200"
                  : "bg-emerald-950/60 border-emerald-500/40 text-emerald-200"
              }`}
            >
              <span>{settingsFeedback.text}</span>
              <button
                type="button"
                onClick={() => setSettingsFeedback(null)}
                className="text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {loadingSettings ? (
            <div className="p-10 text-center rounded-3xl bg-[#0c0c1e] border border-white/10 text-gray-400 text-sm">
              Loading platform settings...
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Guardrails & Protection Toggles */}
                <div className="p-5 sm:p-6 rounded-3xl bg-[#0c0c1e] border border-purple-500/30 space-y-4">
                  <div className="flex items-center gap-2.5">
                    <Shield className="w-5 h-5 text-purple-400" />
                    <h2 className="text-base font-black text-white">App Guardrails &amp; Security</h2>
                  </div>

                  <div className="space-y-3">
                    <label className="p-4 rounded-2xl bg-[#060612] border border-white/10 flex items-center justify-between gap-4 cursor-pointer">
                      <div className="flex items-start gap-3">
                        <Smartphone className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
                        <div>
                          <span className="text-sm font-bold text-white block">Mobile-Only Mode</span>
                          <span className="text-xs text-gray-400">
                            Restricts interactive client calling UI to mobile devices (public legal/info pages remain accessible on desktop).
                          </span>
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={mobileOnlyMode}
                        onChange={(e) => setMobileOnlyMode(e.target.checked)}
                        className="w-5 h-5 accent-purple-500 shrink-0"
                      />
                    </label>

                    <label className="p-4 rounded-2xl bg-[#060612] border border-white/10 flex items-center justify-between gap-4 cursor-pointer">
                      <div className="flex items-start gap-3">
                        <Shield className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                        <div>
                          <span className="text-sm font-bold text-white block">Screen Protection Shield</span>
                          <span className="text-xs text-gray-400">
                            Enables anti-capture blur, print-screen deterrence, and DevTools guard inside active call screens.
                          </span>
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={screenProtectionEnabled}
                        onChange={(e) => setScreenProtectionEnabled(e.target.checked)}
                        className="w-5 h-5 accent-purple-500 shrink-0"
                      />
                    </label>
                  </div>
                </div>

                {/* Call Rates & Payout Limits */}
                <div className="p-5 sm:p-6 rounded-3xl bg-[#0c0c1e] border border-cyan-500/30 space-y-4">
                  <div className="flex items-center gap-2.5">
                    <Wallet className="w-5 h-5 text-cyan-400" />
                    <h2 className="text-base font-black text-white">Call Rates &amp; Payout Limits</h2>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-gray-300 mb-1">
                        Audio Call Rate (Coins / Min)
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={1000}
                        step={1}
                        required
                        value={audioCoinsPerMinute}
                        onChange={(e) => setAudioCoinsPerMinute(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#060612] border border-white/15 focus:border-cyan-400 text-sm text-white font-mono outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-gray-300 mb-1">
                        Video Call Rate (Coins / Min)
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={2000}
                        step={1}
                        required
                        value={videoCoinsPerMinute}
                        onChange={(e) => setVideoCoinsPerMinute(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#060612] border border-white/15 focus:border-cyan-400 text-sm text-white font-mono outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-gray-300 mb-1">
                        Daily Auto-Payout Cap per Host (₹)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={500000}
                        step={1}
                        required
                        value={dailyAutoLimitINR}
                        onChange={(e) => setDailyAutoLimitINR(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#060612] border border-white/15 focus:border-cyan-400 text-sm text-white font-mono outline-none"
                      />
                    </div>

                    <div className="sm:col-span-2 p-4 rounded-2xl bg-[#060612] border border-amber-500/30 space-y-3">
                      <label className="flex items-center justify-between gap-4 cursor-pointer">
                        <div>
                          <span className="text-sm font-bold text-white block">
                            Host Instant Transfer — Min Cash Limit (Optional)
                          </span>
                          <span className="text-xs text-gray-400 block mt-0.5">
                            {payoutMinEnabled
                              ? `Active: Hosts need at least ₹${Math.max(1, Math.round(Number(payoutMinAmount) || 0))} to withdraw.`
                              : "OFF (Default): No minimum limit — Hosts can transfer any earned amount (₹1+) anytime."}
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={payoutMinEnabled}
                          onChange={(e) => setPayoutMinEnabled(e.target.checked)}
                          className="w-5 h-5 accent-amber-500 shrink-0"
                        />
                      </label>

                      {payoutMinEnabled && (
                        <div className="pt-1 space-y-2">
                          <label className="block text-xs font-semibold text-amber-200">
                            Minimum Host Withdrawal Amount (₹ INR)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={50000}
                            step={1}
                            required
                            value={payoutMinAmount}
                            onChange={(e) => setPayoutMinAmount(e.target.value)}
                            placeholder="e.g. 300"
                            className="w-full px-3.5 py-2.5 rounded-xl bg-[#0c0c1e] border border-amber-500/35 focus:border-amber-400 text-sm text-white font-mono outline-none"
                          />
                          <div className="flex flex-wrap gap-1.5">
                            {[50, 100, 200, 300, 500, 1000].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setPayoutMinAmount(String(preset))}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold border cursor-pointer ${
                                  Number(payoutMinAmount) === preset
                                    ? "bg-amber-500/25 border-amber-400 text-amber-200"
                                    : "bg-white/5 hover:bg-white/10 border-white/10 text-gray-300"
                                }`}
                              >
                                ₹{preset}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Coin Packs Manager */}
              <div className="p-5 sm:p-6 rounded-3xl bg-[#0c0c1e] border border-emerald-500/30 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Coins className="w-5 h-5 text-amber-400" />
                    <div>
                      <h2 className="text-base font-black text-white">Coin Recharge Packs</h2>
                      <p className="text-xs text-gray-400">
                        Updates both the public Coin Store pricing cards and backend Cashfree PG checkout verification immediately.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleResetDefaults}
                      className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-gray-300 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset Defaults</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleAddPack}
                      disabled={coinPackages.length >= 12}
                      className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Pack</span>
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse min-w-[680px]">
                    <thead className="text-[11px] font-mono text-gray-400 uppercase border-b border-white/10">
                      <tr>
                        <th className="py-2.5 px-2">ID</th>
                        <th className="py-2.5 px-2">Label</th>
                        <th className="py-2.5 px-2">Price (₹ INR)</th>
                        <th className="py-2.5 px-2">Coins</th>
                        <th className="py-2.5 px-2">Est. Audio / Video</th>
                        <th className="py-2.5 px-2 text-center">Popular</th>
                        <th className="py-2.5 px-2 text-right">Remove</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {coinPackages.map((pack, idx) => {
                        const audioMins = audioCoinsPerMinute > 0 ? (Number(pack.coins || 0) / Number(audioCoinsPerMinute)).toFixed(1) : "0";
                        const videoMins = videoCoinsPerMinute > 0 ? (Number(pack.coins || 0) / Number(videoCoinsPerMinute)).toFixed(1) : "0";
                        return (
                          <tr key={`${pack.id}-${idx}`}>
                            <td className="py-2.5 px-2 font-mono text-gray-400">#{pack.id}</td>
                            <td className="py-2.5 px-2">
                              <input
                                type="text"
                                required
                                maxLength={32}
                                value={pack.label}
                                onChange={(e) => handlePackFieldChange(idx, "label", e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-[#060612] border border-white/15 text-white text-xs outline-none focus:border-emerald-400"
                              />
                            </td>
                            <td className="py-2.5 px-2">
                              <input
                                type="number"
                                min={1}
                                max={100000}
                                required
                                value={pack.priceINR}
                                onChange={(e) => handlePackFieldChange(idx, "priceINR", e.target.value)}
                                className="w-28 px-2.5 py-1.5 rounded-lg bg-[#060612] border border-white/15 text-white font-mono text-xs outline-none focus:border-emerald-400"
                              />
                            </td>
                            <td className="py-2.5 px-2">
                              <input
                                type="number"
                                min={1}
                                max={1000000}
                                required
                                value={pack.coins}
                                onChange={(e) => handlePackFieldChange(idx, "coins", e.target.value)}
                                className="w-28 px-2.5 py-1.5 rounded-lg bg-[#060612] border border-white/15 text-amber-300 font-mono text-xs outline-none focus:border-emerald-400"
                              />
                            </td>
                            <td className="py-2.5 px-2 font-mono text-[11px] text-gray-300">
                              {audioMins}m Audio • {videoMins}m Video
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              <button
                                type="button"
                                onClick={() => handlePackFieldChange(idx, "highlight", !pack.highlight)}
                                className={`p-1.5 rounded-lg border cursor-pointer ${
                                  pack.highlight
                                    ? "bg-amber-500/20 border-amber-400/50 text-amber-300"
                                    : "bg-white/5 border-white/10 text-gray-500 hover:text-gray-300"
                                }`}
                                title="Mark as highlighted Popular pack"
                              >
                                <Star className="w-3.5 h-3.5" />
                              </button>
                            </td>
                            <td className="py-2.5 px-2 text-right">
                              <button
                                type="button"
                                disabled={coinPackages.length <= 1}
                                onClick={() => handleRemovePack(idx)}
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-950/40 text-gray-400 hover:text-rose-400 border border-white/10 disabled:opacity-30 cursor-pointer"
                                title="Remove pack"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="pt-3 border-t border-white/10 flex justify-end">
                  <button
                    type="submit"
                    disabled={isSavingSettings}
                    className="px-6 py-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-slate-950 font-black text-xs sm:text-sm inline-flex items-center gap-2 shadow-lg cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    <span>{isSavingSettings ? "Saving Live Config..." : "Save Platform Settings"}</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}

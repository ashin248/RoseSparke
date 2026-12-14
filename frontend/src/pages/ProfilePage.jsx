import React, { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ShieldCheck,
  Edit3,
  Copy,
  Check,
  Mail,
  Calendar,
  Smartphone,
  Volume2,
  Vibrate,
  Wallet,
  FileText,
  Lock,
  RefreshCw,
  ShieldAlert,
  HelpCircle,
  LogOut,
  Trash2,
  Ban,
  AlertTriangle,
  ChevronRight,
} from "lucide-react";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";
import { DEFAULT_APP_AVATAR } from "../utils/imageUpload";
import {
  isSoundEnabled,
  setSoundEnabled,
  isHapticsEnabled,
  setHapticsEnabled,
} from "../utils/userPreferences";
import { playConnectedSound } from "../utils/soundEffects";
import { triggerHaptic } from "../utils/haptics";
import EditNicknameModal from "../components/EditNicknameModal";
import Toast from "../components/Toast";

export default function ProfilePage() {
  const navigate = useNavigate();
  const {
    authUser,
    userBalance,
    hosts,
    logoutUser,
    unblockHost,
    deleteUserAccount,
  } = useRoseSparkeStore();

  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());
  const [hapticsOn, setHapticsOn] = useState(() => isHapticsEnabled());
  const [copiedId, setCopiedId] = useState(false);
  const [showEditNickname, setShowEditNickname] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [unblockingId, setUnblockingId] = useState("");
  const [toast, setToast] = useState(null);

  const showToast = (message, type = "info") => setToast({ message, type });

  const userName = authUser?.nickname || authUser?.name || "Member";
  const userCode = authUser?.userCode || "";
  const userEmail = authUser?.email || "";
  const isVerified = Boolean(authUser?.emailVerified || authUser?.isVerified);
  const coinBalance = Number(userBalance ?? authUser?.coinBalance ?? 0);

  const joinDateDisplay = useMemo(() => {
    if (!authUser?.createdAt) return "Active Member";
    const d = new Date(authUser.createdAt);
    if (Number.isNaN(d.getTime())) return "Active Member";
    return d.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });
  }, [authUser?.createdAt]);

  const blockedHostIds = useMemo(
    () => (Array.isArray(authUser?.blockedHostIds) ? authUser.blockedHostIds : []),
    [authUser?.blockedHostIds]
  );

  const blockedHostDetails = useMemo(() => {
    const hostMap = new Map(
      (Array.isArray(hosts) ? hosts : []).map((h) => [String(h.id || h._id), h])
    );
    return blockedHostIds.map((hid) => {
      const h = hostMap.get(String(hid));
      return {
        id: String(hid),
        name: h?.name || `Host (${String(hid).slice(-6)})`,
      };
    });
  }, [blockedHostIds, hosts]);

  const handleCopyUserId = async () => {
    if (!userCode) return;
    triggerHaptic(10);
    try {
      await navigator.clipboard?.writeText(userCode);
      setCopiedId(true);
      showToast("User ID copied.", "info");
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      showToast("Unable to copy User ID.", "warning");
    }
  };

  const handleToggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) {
      playConnectedSound();
    }
    showToast(`Sound effects ${next ? "enabled" : "muted"}.`, "info");
  };

  const handleToggleHaptics = () => {
    const next = !hapticsOn;
    setHapticsOn(next);
    setHapticsEnabled(next);
    if (next) {
      triggerHaptic(20);
    }
    showToast(`Haptic feedback ${next ? "enabled" : "disabled"}.`, "info");
  };

  const handleUnblock = async (hostId) => {
    if (!hostId || unblockingId) return;
    triggerHaptic(10);
    setUnblockingId(hostId);
    try {
      const res = await unblockHost?.(hostId);
      if (res?.success) {
        showToast("Host unblocked.", "success");
      } else {
        showToast(res?.message || "Unable to unblock host.", "error");
      }
    } finally {
      setUnblockingId("");
    }
  };

  const handleLogout = async () => {
    triggerHaptic(15);
    await logoutUser?.();
    navigate("/auth", { replace: true });
  };

  const handleConfirmDeleteAccount = async (e) => {
    e.preventDefault();
    if (isDeleting) return;
    if (deleteConfirmInput.trim().toUpperCase() !== "DELETE") {
      setDeleteError('Please type "DELETE" to permanently delete your account.');
      return;
    }

    setDeleteError("");
    setIsDeleting(true);
    try {
      const res = await deleteUserAccount?.({ confirmText: deleteConfirmInput.trim().toUpperCase() });
      if (res?.success) {
        navigate("/auth", { replace: true });
      } else {
        setDeleteError(res?.message || "Unable to delete account right now.");
      }
    } catch (err) {
      setDeleteError(err?.message || "Unable to delete account right now.");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#070712] text-white">
      {/* Header */}
      <header className="z-30 flex shrink-0 items-center justify-between border-b border-white/10 bg-[#070712]/98 px-3.5 py-2.5 pt-safe backdrop-blur-xl">
        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            navigate("/");
          }}
          aria-label="Back to App"
          className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-white/5 text-gray-200 hover:bg-white/10 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <h1 className="text-base font-extrabold tracking-tight text-white">
          Profile &amp; Account
        </h1>

        <Link
          to="/wallet"
          title="Wallet & History"
          className="flex h-9 w-9 items-center justify-center rounded-full border border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
        >
          <Wallet className="h-4 w-4" />
        </Link>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3.5 py-4 space-y-4">
        {/* Identity Card */}
        <section className="rounded-3xl border border-white/10 bg-gradient-to-br from-[#12122a] via-[#0c0d1f] to-[#190c24] p-4 space-y-4 shadow-xl">
          <div className="flex items-center gap-3.5">
            <div className="relative shrink-0">
              <img
                src={DEFAULT_APP_AVATAR}
                alt={userName}
                className="h-14 w-14 rounded-full object-cover ring-2 ring-cyan-400/50"
              />
              <span className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-[#0c0d1f] bg-emerald-400" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate text-lg font-black text-white">{userName}</h2>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(10);
                    setShowEditNickname(true);
                  }}
                  aria-label="Edit Nickname"
                  className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-cyan-500/30 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {isVerified ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                    <ShieldCheck className="h-3 w-3" />
                    Email Verified
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                    Member Account
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Account Details Rows */}
          <div className="space-y-2 rounded-2xl border border-white/10 bg-black/35 p-3 text-xs">
            {userCode && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-gray-400">User ID</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono font-bold text-teal-300">{userCode}</span>
                  <button
                    type="button"
                    onClick={handleCopyUserId}
                    className="cursor-pointer rounded-lg bg-white/8 p-1 text-gray-300 hover:bg-white/15 hover:text-white"
                    aria-label="Copy User ID"
                  >
                    {copiedId ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 border-t border-white/5 pt-2">
              <span className="flex items-center gap-1.5 text-gray-400">
                <Mail className="h-3.5 w-3.5 text-purple-400" />
                Email
              </span>
              <span className="truncate font-medium text-gray-200">{userEmail || "—"}</span>
            </div>

            {authUser?.phone && (
              <div className="flex items-center justify-between gap-2 border-t border-white/5 pt-2">
                <span className="flex items-center gap-1.5 text-gray-400">
                  <Smartphone className="h-3.5 w-3.5 text-cyan-400" />
                  Billing Mobile
                </span>
                <span className="font-mono text-gray-200">
                  +91 ••••••{String(authUser.phone).slice(-4)}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 border-t border-white/5 pt-2">
              <span className="flex items-center gap-1.5 text-gray-400">
                <Calendar className="h-3.5 w-3.5 text-rose-400" />
                Joined
              </span>
              <span className="font-medium text-gray-200">{joinDateDisplay}</span>
            </div>
          </div>
        </section>

        {/* Wallet & Receipts Shortcut */}
        <Link
          to="/wallet"
          className="flex items-center justify-between rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3.5 transition-colors hover:bg-amber-500/15"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-white">Wallet &amp; Recharge History</p>
              <p className="text-[11px] text-amber-200/80">
                Balance: {coinBalance.toLocaleString("en-IN")} coins • Receipts &amp; Spends
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-amber-300" />
        </Link>

        {/* App Preferences (Sound & Haptics) */}
        <section className="rounded-3xl border border-white/10 bg-[#0c0d1c] p-4 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
            Preferences
          </h3>

          <div className="flex items-center justify-between gap-3 py-1">
            <div className="flex items-center gap-2.5">
              <Volume2 className="h-4 w-4 text-cyan-400" />
              <div>
                <p className="text-xs font-bold text-white">Call &amp; Coin Sound Effects</p>
                <p className="text-[10px] text-gray-400">Ring tones, connect chimes, hangup cues</p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={soundOn}
              onClick={handleToggleSound}
              className={`relative h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors ${
                soundOn ? "bg-cyan-500" : "bg-white/15"
              }`}
            >
              <span
                className={`block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  soundOn ? "translate-x-5.5" : "translate-x-0.5"
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-white/5 pt-3">
            <div className="flex items-center gap-2.5">
              <Vibrate className="h-4 w-4 text-purple-400" />
              <div>
                <p className="text-xs font-bold text-white">Haptic Vibration Feedback</p>
                <p className="text-[10px] text-gray-400">Subtle touch vibrations on mobile</p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={hapticsOn}
              onClick={handleToggleHaptics}
              className={`relative h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors ${
                hapticsOn ? "bg-purple-500" : "bg-white/15"
              }`}
            >
              <span
                className={`block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  hapticsOn ? "translate-x-5.5" : "translate-x-0.5"
                }`}
              />
            </button>
          </div>
        </section>

        {/* Blocked Hosts */}
        <section className="rounded-3xl border border-white/10 bg-[#0c0d1c] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gray-400">
              <Ban className="h-3.5 w-3.5 text-rose-400" />
              <span>Blocked Hosts ({blockedHostDetails.length})</span>
            </h3>
          </div>

          {blockedHostDetails.length === 0 ? (
            <p className="text-[11px] text-gray-500">
              You have not blocked any hosts. Blocked hosts are hidden from Discover.
            </p>
          ) : (
            <div className="space-y-2">
              {blockedHostDetails.map((host) => (
                <div
                  key={host.id}
                  className="flex items-center justify-between rounded-xl border border-white/5 bg-black/35 px-3 py-2 text-xs"
                >
                  <span className="truncate font-semibold text-gray-200">{host.name}</span>
                  <button
                    type="button"
                    disabled={unblockingId === host.id}
                    onClick={() => handleUnblock(host.id)}
                    className="cursor-pointer rounded-lg border border-white/15 bg-white/8 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-white/15 disabled:opacity-50"
                  >
                    {unblockingId === host.id ? "Unblocking..." : "Unblock"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Legal & Support Links */}
        <section className="rounded-3xl border border-white/10 bg-[#0c0d1c] overflow-hidden divide-y divide-white/5 text-xs">
          {[
            { to: "/faq", icon: HelpCircle, color: "text-cyan-400", label: "Help Center & FAQ" },
            { to: "/terms", icon: FileText, color: "text-purple-400", label: "Terms & Community Guidelines" },
            { to: "/privacy", icon: Lock, color: "text-emerald-400", label: "Privacy Policy" },
            { to: "/refund-policy", icon: RefreshCw, color: "text-amber-400", label: "Refund & Cancellation Policy" },
            { to: "/grievance", icon: ShieldAlert, color: "text-rose-400", label: "Safety & Grievance Portal" },
            { to: "/contact", icon: Mail, color: "text-sky-400", label: "Contact Support" },
          ].map(({ to, icon: Icon, color, label }) => (
            <Link
              key={to}
              to={to}
              className="flex items-center justify-between px-4 py-3 text-gray-200 transition-colors hover:bg-white/[0.04] hover:text-white"
            >
              <span className="flex items-center gap-2.5 font-medium">
                <Icon className={`h-4 w-4 ${color}`} />
                <span>{label}</span>
              </span>
              <ChevronRight className="h-4 w-4 text-gray-500" />
            </Link>
          ))}
        </section>

        {/* Sign Out & Delete Account (DPDPA 2023) */}
        <section className="space-y-2.5 pb-4">
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/8 py-3 text-xs font-bold text-white transition-colors hover:bg-white/12"
          >
            <LogOut className="h-4 w-4 text-rose-400" />
            <span>Sign Out</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              setDeleteConfirmInput("");
              setDeleteError("");
              setShowDeleteModal(true);
            }}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 py-3 text-xs font-bold text-rose-300 transition-colors hover:bg-rose-500/20"
          >
            <Trash2 className="h-4 w-4" />
            <span>Delete My Account</span>
          </button>
        </section>
      </main>

      {showEditNickname && (
        <EditNicknameModal
          onClose={() => setShowEditNickname(false)}
          onSuccess={(name) => showToast(`Nickname updated to ${name}.`, "success")}
        />
      )}

      {/* DPDPA 2023 Account Deletion Confirmation Modal */}
      {showDeleteModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Delete Account Confirmation"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xl"
        >
          <form
            onSubmit={handleConfirmDeleteAccount}
            className="w-full max-w-sm space-y-4 rounded-3xl border border-rose-500/40 bg-[#0F0F22] p-5 text-white shadow-2xl"
          >
            <div className="flex items-center gap-2.5 text-rose-400">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-rose-500/40 bg-rose-500/15">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-white">Delete Account Permanently</h3>
                <p className="text-[11px] text-rose-300">This action cannot be undone</p>
              </div>
            </div>

            <div className="space-y-1.5 rounded-2xl border border-white/10 bg-black/40 p-3 text-[11px] text-gray-300 leading-relaxed">
              <p>
                • Your profile, nickname, email, mobile number, and blocked list will be permanently erased under India&apos;s DPDPA 2023.
              </p>
              {coinBalance > 0 && (
                <p className="font-semibold text-amber-300">
                  • Remaining wallet balance ({coinBalance.toLocaleString("en-IN")} coins) will be forfeited upon deletion.
                </p>
              )}
              <p className="text-gray-400">
                • Statutory billing/security audit metadata is retained for 180 days as required under IT Rules 2021.
              </p>
            </div>

            {deleteError && (
              <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                {deleteError}
              </p>
            )}

            <div className="space-y-1.5">
              <label htmlFor="confirm-delete-input" className="text-xs font-semibold text-gray-300">
                Type <span className="font-mono text-rose-400">DELETE</span> to confirm
              </label>
              <input
                id="confirm-delete-input"
                type="text"
                value={deleteConfirmInput}
                onChange={(e) => {
                  setDeleteConfirmInput(e.target.value);
                  if (deleteError) setDeleteError("");
                }}
                placeholder="DELETE"
                autoComplete="off"
                className="w-full rounded-xl border border-white/15 bg-black/50 px-3.5 py-2.5 font-mono text-sm text-white placeholder-gray-600 focus:border-rose-500 focus:outline-none"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setShowDeleteModal(false)}
                className="flex-1 cursor-pointer rounded-xl bg-white/10 py-2.5 text-xs font-semibold text-gray-200 hover:bg-white/15 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isDeleting || deleteConfirmInput.trim().toUpperCase() !== "DELETE"}
                className="flex-1 cursor-pointer rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isDeleting ? "Deleting..." : "Delete Forever"}
              </button>
            </div>
          </form>
        </div>
      )}

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}

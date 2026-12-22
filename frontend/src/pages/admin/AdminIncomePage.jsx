import React, { useState, useEffect, useCallback, useRef } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  Calendar,
  RefreshCw,
  Landmark,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  X,
  Edit3,
  Clock,
} from "lucide-react";
import adminApi from "../../services/adminApi";
import socketService from "../../services/socketService";
import { triggerHaptic } from "../../utils/haptics";
import { playAdminStepSound } from "../../utils/adminAuth";
import {
  IFSC_REGEX,
  BANK_ACCOUNT_REGEX,
  UPI_VPA_REGEX,
} from "../../utils/payoutValidation";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function getIstTodayIso() {
  const shifted = new Date(Date.now() + IST_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatINR(value) {
  const num = Number(value);
  const safe = Number.isFinite(num) ? num : 0;
  return `₹${safe.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  if (s === 0) return "0s";
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return rem > 0 ? `${mins}m ${rem}s` : `${mins} min`;
  return `${rem}s`;
}

function formatRelativeTime(timestamp, nowMs) {
  if (!timestamp) return "—";
  const dt = new Date(timestamp);
  if (Number.isNaN(dt.getTime())) return "—";
  const diffSec = Math.max(0, Math.floor((nowMs - dt.getTime()) / 1000));
  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min${diffMin === 1 ? "" : "s"} ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hr${diffHr === 1 ? "" : "s"} ago`;
  return dt.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

function formatExactIst(timestamp) {
  if (!timestamp) return "";
  const dt = new Date(timestamp);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

function formatIsoShortDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatLastUpdated(lastUpdatedAt, nowMs) {
  if (!lastUpdatedAt) return "Syncing...";
  const diffSec = Math.max(0, Math.floor((nowMs - lastUpdatedAt) / 1000));
  if (diffSec < 3) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  return `${diffMin}m ago`;
}

function generateIdempotencyKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `adm_wd_${crypto.randomUUID()}`;
  }
  return `adm_wd_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function TransactionStatusBadge({ status }) {
  const s = String(status || "").toLowerCase();
  if (s === "completed") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
        Completed
      </span>
    );
  }
  if (s === "processing") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
        <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
        Processing
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
      Failed
    </span>
  );
}

export default function AdminIncomePage() {
  // Filter state: 'day' | 'week' | 'month' | 'custom'
  const [dateFilter, setDateFilter] = useState("day");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [draftFrom, setDraftFrom] = useState("");
  const [draftTo, setDraftTo] = useState("");
  const [showCustomPicker, setShowCustomPicker] = useState(false);

  // Live backend financial data
  const [incomeData, setIncomeData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState("");
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [socketLive, setSocketLive] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Instant Admin Bank Withdrawal state
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawAllEnabled, setWithdrawAllEnabled] = useState(false);
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [withdrawStatus, setWithdrawStatus] = useState(null); // { state: 'processing'|'success'|'failed', message, utr?, payoutId? }

  // Linked Bank / UPI Setup Modal state
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [accountMethod, setAccountMethod] = useState("bank");
  const [accountHolderName, setAccountHolderName] = useState("");
  const [bankAccountNumber, setBankAccountNumber] = useState("");
  const [bankIfsc, setBankIfsc] = useState("");
  const [upiIdInput, setUpiIdInput] = useState("");
  const [accountError, setAccountError] = useState("");
  const [isSavingAccount, setIsSavingAccount] = useState(false);

  const fetchSeqRef = useRef(0);
  const latestFetchRef = useRef(null);
  const realtimeDebounceRef = useRef(null);
  const idempotencyKeyRef = useRef("");
  const customPickerRef = useRef(null);

  const istTodayIso = getIstTodayIso();

  const fetchDashboardData = useCallback(
    async ({ silent = false } = {}) => {
      const seq = ++fetchSeqRef.current;
      if (!silent) setIsRefreshing(true);
      try {
        const isCustomActive = dateFilter === "custom" && Boolean(customFrom || customTo);
        const apiFilter = isCustomActive ? "day" : dateFilter;
        const singleDate =
          isCustomActive && customFrom && (!customTo || customTo === customFrom)
            ? customFrom
            : null;
        const range =
          isCustomActive && !singleDate
            ? { from: customFrom || customTo, to: customTo || customFrom }
            : null;

        const res = await adminApi.getIncome(apiFilter, singleDate, range);
        if (seq !== fetchSeqRef.current) return;

        if (res && res.success) {
          setIncomeData(res);
          setFetchError("");
          setLastUpdatedAt(Date.now());
        } else {
          setFetchError(res?.message || "Unable to load live financial metrics.");
        }
      } catch (err) {
        if (seq !== fetchSeqRef.current) return;
        setFetchError(err?.message || "Network error while syncing financial data.");
      } finally {
        if (seq === fetchSeqRef.current) {
          setLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [dateFilter, customFrom, customTo]
  );

  useEffect(() => {
    latestFetchRef.current = fetchDashboardData;
  }, [fetchDashboardData]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  // 1-second clock tick for relative timestamps & "Last updated" indicator
  useEffect(() => {
    const clock = setInterval(() => {
      if (!document.hidden) setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(clock);
  }, []);

  // Close custom date popover on outside click
  useEffect(() => {
    if (!showCustomPicker) return undefined;
    const handleOutside = (event) => {
      if (customPickerRef.current && !customPickerRef.current.contains(event.target)) {
        setShowCustomPicker(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [showCustomPicker]);

  // Real-time Socket.IO listener for live calls, deposits, and payouts
  useEffect(() => {
    const sock = socketService.connect({
      id: "admin_master",
      role: "admin",
      name: "Administrator",
      online: true,
    });

    const syncConnectionState = () => {
      setSocketLive(Boolean(socketService.socket?.connected));
    };
    syncConnectionState();

    const scheduleSilentRefresh = () => {
      if (realtimeDebounceRef.current) {
        clearTimeout(realtimeDebounceRef.current);
      }
      realtimeDebounceRef.current = setTimeout(() => {
        realtimeDebounceRef.current = null;
        latestFetchRef.current?.({ silent: true });
      }, 250);
    };

    const handleIncomeUpdated = () => {
      scheduleSilentRefresh();
    };

    const handlePayoutUpdated = (payload) => {
      if (payload?.recipientType === "admin") {
        const st = String(payload.status || "").toLowerCase();
        if (st === "completed") {
          idempotencyKeyRef.current = "";
          setWithdrawStatus({
            state: "success",
            message: `₹${Number(payload.amount || 0).toLocaleString("en-IN")} transferred to bank successfully.`,
            utr: payload.utr || null,
            payoutId: payload.payoutId || null,
          });
          setWithdrawAmount("");
          setWithdrawAllEnabled(false);
        } else if (["failed", "rejected", "reversed"].includes(st)) {
          idempotencyKeyRef.current = "";
          setWithdrawStatus({
            state: "failed",
            message:
              payload.payout?.failureReason ||
              "Bank transfer failed. Balance has been safely restored.",
            payoutId: payload.payoutId || null,
          });
        } else if (st === "processing") {
          setWithdrawStatus({
            state: "processing",
            message: `Transferring ₹${Number(payload.amount || 0).toLocaleString("en-IN")} via Cashfree Payouts...`,
            payoutId: payload.payoutId || null,
          });
        }
      }
      latestFetchRef.current?.({ silent: true });
    };

    socketService.on("connect", syncConnectionState);
    socketService.on("disconnect", syncConnectionState);
    socketService.on("admin:income-updated", handleIncomeUpdated);
    socketService.on("payout:updated", handlePayoutUpdated);

    // Resilience fallback sync every 15s when visible
    const fallbackPoll = setInterval(() => {
      if (document.hidden) return;
      latestFetchRef.current?.({ silent: true });
    }, 15000);

    return () => {
      clearInterval(fallbackPoll);
      if (realtimeDebounceRef.current) {
        clearTimeout(realtimeDebounceRef.current);
        realtimeDebounceRef.current = null;
      }
      socketService.off("connect", syncConnectionState);
      socketService.off("disconnect", syncConnectionState);
      socketService.off("admin:income-updated", handleIncomeUpdated);
      socketService.off("payout:updated", handlePayoutUpdated);
      void sock;
    };
  }, []);

  // Poll live Cashfree transfer status while an admin withdrawal is actively processing
  const activeAdminPayout = incomeData?.activeAdminPayout || null;
  const activeProcessingPayoutId =
    activeAdminPayout?.status === "processing"
      ? activeAdminPayout.payoutId
      : withdrawStatus?.state === "processing"
      ? withdrawStatus.payoutId
      : null;

  useEffect(() => {
    if (!activeProcessingPayoutId) return undefined;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const res = await adminApi.syncPayoutStatus(activeProcessingPayoutId);
        const st = String(res?.payout?.status || "").toLowerCase();
        if (st === "completed") {
          idempotencyKeyRef.current = "";
          setWithdrawStatus({
            state: "success",
            message: `₹${Number(res.payout.amount || 0).toLocaleString("en-IN")} transferred to bank successfully.`,
            utr: res.payout.utr || null,
            payoutId: res.payout.payoutId,
          });
          setWithdrawAmount("");
          setWithdrawAllEnabled(false);
          latestFetchRef.current?.({ silent: true });
        } else if (["failed", "rejected", "reversed"].includes(st)) {
          idempotencyKeyRef.current = "";
          setWithdrawStatus({
            state: "failed",
            message:
              res.payout.failureReason ||
              "Bank transfer failed. Balance has been safely restored.",
            payoutId: res.payout.payoutId,
          });
          latestFetchRef.current?.({ silent: true });
        }
      } catch {
        // Non-fatal; retry on next tick or socket update
      }
    }, 4000);

    return () => clearInterval(timer);
  }, [activeProcessingPayoutId]);

  // Derived real metrics from backend
  const availableBalance = Number(incomeData?.adminWithdrawableINR ?? 0);
  const withdrawnEarnings = Number(incomeData?.totalAdminWithdrawnINR ?? 0);
  const totalEarnings = Number(incomeData?.totalAdminEarnedINR ?? 0);
  const periodAdminEarnings = Number(incomeData?.ownerTotalIncome ?? 0);
  const hostEarnings = Number(incomeData?.hostTotalIncome ?? 0);
  const userInvest = Number(
    incomeData?.clientDepositGross ?? incomeData?.clientDepositIncome ?? 0
  );
  const rewardAllocated = Number(incomeData?.rewardFundTotal ?? 0);

  const adminTransferMode = incomeData?.adminTransferMode || "imps";
  const estimatedTransferFee = Number(
    incomeData?.estimatedAdminTransferFeeINR ?? (adminTransferMode === "upi" ? 1.18 : 7.08)
  );
  const maxTransferable = Number(
    incomeData?.maxSafeAdminWithdrawINR ??
      Math.max(0, Math.floor(availableBalance - estimatedTransferFee))
  );

  const adminPayoutAccount = incomeData?.adminPayoutAccount || null;
  const hasLinkedDestination = Boolean(
    (adminPayoutAccount?.preferredMethod === "upi" && adminPayoutAccount?.upiId) ||
      adminPayoutAccount?.maskedBankAccount ||
      adminPayoutAccount?.hasBankAccount
  );
  const callTransactions = Array.isArray(incomeData?.callTransactions)
    ? incomeData.callTransactions
    : [];

  // Keep Withdraw All amount synchronized if live balance changes while toggle is ON
  useEffect(() => {
    if (withdrawAllEnabled) {
      setWithdrawAmount(maxTransferable >= 1 ? String(maxTransferable) : "");
    }
  }, [withdrawAllEnabled, maxTransferable]);

  const filterPeriodLabel =
    dateFilter === "custom" && (customFrom || customTo)
      ? customFrom && customTo && customFrom !== customTo
        ? `${formatIsoShortDate(customFrom)} – ${formatIsoShortDate(customTo)}`
        : formatIsoShortDate(customFrom || customTo)
      : dateFilter === "day"
      ? "Today"
      : dateFilter === "week"
      ? "Last 7 Days"
      : "Last 30 Days";

  const customDateButtonLabel =
    dateFilter === "custom" && (customFrom || customTo)
      ? filterPeriodLabel
      : "Custom Date";

  const handleSelectPresetFilter = (key) => {
    triggerHaptic(8);
    setDateFilter(key);
    setShowCustomPicker(false);
  };

  const handleApplyCustomDate = (e) => {
    e.preventDefault();
    if (!draftFrom && !draftTo) {
      setDateFilter("day");
      setCustomFrom("");
      setCustomTo("");
      setShowCustomPicker(false);
      return;
    }
    const start = draftFrom || draftTo;
    const end = draftTo || draftFrom;
    if (start > end) {
      setCustomFrom(end);
      setCustomTo(start);
    } else {
      setCustomFrom(start);
      setCustomTo(end);
    }
    setDateFilter("custom");
    setShowCustomPicker(false);
  };

  const handleClearCustomDate = () => {
    setDraftFrom("");
    setDraftTo("");
    setCustomFrom("");
    setCustomTo("");
    setDateFilter("day");
    setShowCustomPicker(false);
  };

  const handleToggleWithdrawAll = () => {
    if (isWithdrawing || Boolean(activeAdminPayout)) return;
    triggerHaptic(8);
    const next = !withdrawAllEnabled;
    setWithdrawAllEnabled(next);
    idempotencyKeyRef.current = "";
    if (next) {
      setWithdrawAmount(maxTransferable >= 1 ? String(maxTransferable) : "");
    } else {
      setWithdrawAmount("");
    }
    if (withdrawStatus?.state === "failed") {
      setWithdrawStatus(null);
    }
  };

  const handleWithdrawAmountChange = (e) => {
    const raw = e.target.value;
    setWithdrawAmount(raw);
    idempotencyKeyRef.current = "";
    const num = Number(raw);
    setWithdrawAllEnabled(
      maxTransferable >= 1 && Number.isFinite(num) && num === maxTransferable
    );
    if (withdrawStatus?.state === "failed") {
      setWithdrawStatus(null);
    }
  };

  const parsedWithdrawAmount = Number(String(withdrawAmount || "").trim());
  const isTransferBusy = isWithdrawing || Boolean(activeAdminPayout);
  const canSubmitWithdraw =
    !isTransferBusy &&
    hasLinkedDestination &&
    Number.isFinite(parsedWithdrawAmount) &&
    Number.isInteger(parsedWithdrawAmount) &&
    parsedWithdrawAmount >= 1 &&
    parsedWithdrawAmount <= maxTransferable;

  const handleAdminWithdraw = async (e) => {
    e.preventDefault();
    if (isTransferBusy) return;

    if (!hasLinkedDestination) {
      setWithdrawStatus({
        state: "failed",
        message: "Link your settlement bank account or UPI ID before withdrawing.",
      });
      return;
    }

    if (
      !Number.isFinite(parsedWithdrawAmount) ||
      !Number.isInteger(parsedWithdrawAmount) ||
      parsedWithdrawAmount < 1
    ) {
      setWithdrawStatus({
        state: "failed",
        message: "Enter a valid whole-rupee amount of at least ₹1.",
      });
      return;
    }

    if (parsedWithdrawAmount > availableBalance) {
      setWithdrawStatus({
        state: "failed",
        message: `Amount exceeds your available balance (${formatINR(availableBalance)}).`,
      });
      return;
    }

    if (parsedWithdrawAmount > maxTransferable) {
      setWithdrawStatus({
        state: "failed",
        message: `Maximum instant transfer is ₹${maxTransferable.toLocaleString("en-IN")} after Cashfree ${adminTransferMode.toUpperCase()} fee (~₹${estimatedTransferFee.toFixed(2)}).`,
      });
      return;
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = generateIdempotencyKey();
    }
    const requestKey = idempotencyKeyRef.current;

    setIsWithdrawing(true);
    setWithdrawStatus({
      state: "processing",
      message: `Transferring ₹${parsedWithdrawAmount.toLocaleString("en-IN")} to your linked account...`,
    });
    triggerHaptic([12, 24]);

    try {
      const res = await adminApi.withdraw(parsedWithdrawAmount, requestKey);
      const payoutStatus = String(res?.payout?.status || "").toLowerCase();

      if (res?.success && payoutStatus === "completed") {
        idempotencyKeyRef.current = "";
        setWithdrawStatus({
          state: "success",
          message:
            res.message ||
            `₹${parsedWithdrawAmount.toLocaleString("en-IN")} transferred successfully.`,
          utr: res.payout?.utr || null,
          payoutId: res.payout?.payoutId || null,
        });
        setWithdrawAmount("");
        setWithdrawAllEnabled(false);
        await fetchDashboardData({ silent: true });
      } else if (res?.success && payoutStatus === "processing") {
        setWithdrawStatus({
          state: "processing",
          message:
            res.message ||
            `₹${parsedWithdrawAmount.toLocaleString("en-IN")} transfer initiated with Cashfree. Updating live...`,
          payoutId: res.payout?.payoutId || null,
        });
        await fetchDashboardData({ silent: true });
      } else {
        idempotencyKeyRef.current = "";
        setWithdrawStatus({
          state: "failed",
          message: res?.message || "Instant bank transfer failed. Balance was not deducted.",
        });
        await fetchDashboardData({ silent: true });
      }
    } catch (err) {
      setWithdrawStatus({
        state: "failed",
        message: err?.message || "Network error during transfer. Please check status before retrying.",
      });
    } finally {
      setIsWithdrawing(false);
    }
  };

  const openAccountModal = () => {
    setAccountError("");
    setAccountMethod(adminPayoutAccount?.preferredMethod === "upi" ? "upi" : "bank");
    setAccountHolderName(adminPayoutAccount?.accountName || "RoseSparke Admin");
    setBankAccountNumber("");
    setBankIfsc(adminPayoutAccount?.ifsc || "");
    setUpiIdInput(adminPayoutAccount?.upiId || "");
    setShowAccountModal(true);
  };

  const handleSaveAccount = async (e) => {
    e.preventDefault();
    if (isSavingAccount) return;
    setAccountError("");

    const cleanName = accountHolderName.trim() || "RoseSparke Admin";
    const cleanBank = bankAccountNumber.trim();
    const cleanIfsc = bankIfsc.trim().toUpperCase();
    const cleanUpi = upiIdInput.trim();

    if (accountMethod === "bank") {
      if (cleanBank && !BANK_ACCOUNT_REGEX.test(cleanBank)) {
        setAccountError("Bank account number must be 9 to 18 digits.");
        return;
      }
      if (!cleanBank && !adminPayoutAccount?.hasBankAccount) {
        setAccountError("Enter a 9 to 18 digit bank account number.");
        return;
      }
      if (!IFSC_REGEX.test(cleanIfsc)) {
        setAccountError("Enter a valid 11-character IFSC code (e.g., SBIN0001234).");
        return;
      }
    } else if (!UPI_VPA_REGEX.test(cleanUpi)) {
      setAccountError("Enter a valid UPI ID (e.g., admin@okaxis).");
      return;
    }

    const payload = {
      preferredMethod: accountMethod,
      accountName: cleanName,
      ...(accountMethod === "bank"
        ? { ...(cleanBank ? { bankAccount: cleanBank } : {}), ifsc: cleanIfsc }
        : { upiId: cleanUpi }),
    };

    setIsSavingAccount(true);
    try {
      const res = await adminApi.updatePayoutSettings(payload);
      if (res?.success) {
        setShowAccountModal(false);
        await fetchDashboardData({ silent: true });
      } else {
        setAccountError(res?.message || "Failed to save settlement account.");
      }
    } catch (err) {
      setAccountError(err?.message || "Network error saving settlement account.");
    } finally {
      setIsSavingAccount(false);
    }
  };

  const displayedWithdrawStatus =
    withdrawStatus ||
    (activeAdminPayout
      ? {
          state: "processing",
          message: `Transfer of ₹${Number(activeAdminPayout.amount || 0).toLocaleString("en-IN")} is processing with Cashfree...`,
          payoutId: activeAdminPayout.payoutId,
        }
      : null);

  return (
    <div className="min-h-screen w-full bg-[#03060c] text-white font-sans relative overflow-x-hidden p-4 sm:p-6 lg:p-8 selection:bg-cyan-500 selection:text-white">
      {/* Subtle Ambient Glow matching Admin pages */}
      <div className="fixed top-[-10%] left-[-10%] w-[460px] h-[460px] rounded-full bg-cyan-600/[0.04] blur-[140px] pointer-events-none" />
      <div className="fixed bottom-[-10%] right-[-10%] w-[460px] h-[460px] rounded-full bg-emerald-600/[0.04] blur-[140px] pointer-events-none" />

      <div className="max-w-7xl w-full mx-auto relative z-10 space-y-5">
        {/* TOP HEADER & LIVE FILTERS */}
        <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-1">
          <div className="flex items-start sm:items-center gap-3">
            <Link
              to="/admin/dashboard"
              onClick={() => {
                triggerHaptic(8);
                playAdminStepSound();
              }}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-colors mt-0.5 sm:mt-0"
              title="Back to Admin Dashboard"
              aria-label="Back to Admin Dashboard"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>

            <div>
              <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                Admin Dashboard
              </h1>
              <div className="flex items-center gap-2 mt-1">
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                    socketLive
                      ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                      : "bg-amber-500/15 border-amber-500/35 text-amber-300"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      socketLive ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
                    }`}
                  />
                  <span>{socketLive ? "LIVE" : "SYNCING"}</span>
                </span>
                <span className="text-xs text-gray-400">
                  {socketLive ? "Real-time sync active" : "Connecting live stream..."}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Day / Week / Month Segmented Filter */}
            <div
              role="group"
              aria-label="Time period filter"
              className="inline-flex items-center bg-[#070e17] border border-white/10 p-1 rounded-xl text-xs"
            >
              {[
                { key: "day", label: "Day" },
                { key: "week", label: "Week" },
                { key: "month", label: "Month" },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleSelectPresetFilter(opt.key)}
                  className={`px-3.5 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                    dateFilter === opt.key
                      ? "bg-white/12 text-white border border-white/15 shadow-sm"
                      : "text-gray-400 hover:text-white border border-transparent"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Custom Date / Range Picker */}
            <div className="relative" ref={customPickerRef}>
              <button
                type="button"
                onClick={() => {
                  setDraftFrom(customFrom || istTodayIso);
                  setDraftTo(customTo && customTo !== customFrom ? customTo : "");
                  setShowCustomPicker((prev) => !prev);
                }}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                  dateFilter === "custom"
                    ? "bg-cyan-500/15 border-cyan-400/45 text-cyan-200"
                    : "bg-[#070e17] border-white/10 text-gray-300 hover:text-white hover:border-white/20"
                }`}
              >
                <Calendar className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>{customDateButtonLabel}</span>
              </button>

              {showCustomPicker && (
                <form
                  onSubmit={handleApplyCustomDate}
                  className="absolute right-0 mt-2 w-72 rounded-2xl bg-[#070e17] border border-white/15 shadow-2xl p-4 space-y-3 z-40"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white">
                      Custom Date or Range (IST)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCustomPicker(false)}
                      className="text-gray-400 hover:text-white cursor-pointer"
                      aria-label="Close date picker"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-[11px] text-gray-400 mb-1">
                        Date / From
                      </label>
                      <input
                        type="date"
                        value={draftFrom}
                        max={istTodayIso}
                        onChange={(e) => setDraftFrom(e.target.value)}
                        className="w-full rounded-xl bg-[#040911] border border-white/15 focus:border-cyan-400 px-3 py-1.5 text-xs font-mono text-white outline-none [color-scheme:dark]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-gray-400 mb-1">
                        To (optional for range)
                      </label>
                      <input
                        type="date"
                        value={draftTo}
                        min={draftFrom || undefined}
                        max={istTodayIso}
                        onChange={(e) => setDraftTo(e.target.value)}
                        className="w-full rounded-xl bg-[#040911] border border-white/15 focus:border-cyan-400 px-3 py-1.5 text-xs font-mono text-white outline-none [color-scheme:dark]"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleClearCustomDate}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-400 hover:text-white cursor-pointer"
                    >
                      Reset
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Last Updated Status */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic(8);
                fetchDashboardData();
              }}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#070e17] border border-white/10 hover:border-white/20 text-xs text-gray-400 hover:text-gray-200 transition-colors cursor-pointer disabled:opacity-60"
              title={lastUpdatedAt ? `Last synced: ${formatExactIst(lastUpdatedAt)}` : "Sync now"}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-cyan-400 ${isRefreshing ? "animate-spin" : ""}`}
              />
              <span>Last updated: {formatLastUpdated(lastUpdatedAt, nowMs)}</span>
            </button>
          </div>
        </header>

        {/* FETCH ERROR (ONLY WHEN ERROR OCCURS) */}
        {fetchError && (
          <div
            role="alert"
            className="p-3.5 rounded-2xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{fetchError}</span>
            </div>
            <button
              type="button"
              onClick={() => fetchDashboardData()}
              className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-xs font-bold text-rose-100 cursor-pointer shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {/* TOP ROW: EXACTLY 3 SUMMARY BOXES */}
        <section
          aria-label="Financial Summary"
          className="grid grid-cols-1 lg:grid-cols-3 gap-4"
        >
          {/* BOX 1: Earnings & Balance Overview (2 nested sub-boxes) */}
          <div className="rounded-2xl bg-[#070e17] border border-white/10 p-5 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white tracking-tight">
                Earnings &amp; Balance Overview
              </h2>
              <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-400/90">
                Live Wallet
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
              {/* Sub-box 1: Stacked Available Balance + Withdrawn Earnings */}
              <div className="rounded-xl bg-[#040911] border border-white/[0.08] p-3.5 flex flex-col justify-between gap-3">
                <div>
                  <span className="text-xs text-gray-400 block">Available Balance</span>
                  <span className="text-xl font-black text-emerald-400 font-mono tabular-nums tracking-tight mt-1 block">
                    {loading && !incomeData ? "—" : formatINR(availableBalance)}
                  </span>
                </div>

                <div className="border-t border-white/[0.08] pt-3">
                  <span className="text-xs text-gray-400 block">Withdrawn Earnings</span>
                  <span className="text-lg font-bold text-white font-mono tabular-nums tracking-tight mt-0.5 block">
                    {loading && !incomeData ? "—" : formatINR(withdrawnEarnings)}
                  </span>
                </div>
              </div>

              {/* Sub-box 2: Total Earnings */}
              <div className="rounded-xl bg-[#040911] border border-white/[0.08] p-3.5 flex flex-col justify-between gap-3">
                <div>
                  <span className="text-xs text-gray-400 block">Total Earnings</span>
                  <span className="text-xl font-black text-white font-mono tabular-nums tracking-tight mt-1 block">
                    {loading && !incomeData ? "—" : formatINR(totalEarnings)}
                  </span>
                </div>

                <div className="border-t border-white/[0.08] pt-3">
                  <span className="text-[11px] text-gray-400 block">
                    {filterPeriodLabel} Calls
                  </span>
                  <span className="text-sm font-bold text-cyan-300 font-mono tabular-nums mt-0.5 block">
                    {loading && !incomeData ? "—" : formatINR(periodAdminEarnings)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* BOX 2: Host Earnings */}
          <div className="rounded-2xl bg-[#070e17] border border-white/10 p-5 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white tracking-tight">
                Host Earnings
              </h2>
              <span className="text-[10px] font-mono uppercase tracking-wider text-gray-400">
                {filterPeriodLabel}
              </span>
            </div>

            <div className="rounded-xl bg-[#040911] border border-white/[0.08] p-4 flex-1 flex flex-col justify-center">
              <span className="text-xs text-gray-400 block">Total Host Earnings</span>
              <span className="text-2xl sm:text-3xl font-black text-white font-mono tabular-nums tracking-tight mt-1.5 block">
                {loading && !incomeData ? "—" : formatINR(hostEarnings)}
              </span>
              <div className="flex items-center gap-1.5 mt-2 text-xs text-gray-400">
                <span className="w-1.5 h-1.5 rounded-full bg-pink-400" />
                <span>Credited to hosts ({filterPeriodLabel})</span>
              </div>
            </div>
          </div>

          {/* BOX 3: Investments & Rewards (2 nested sub-sections) */}
          <div className="rounded-2xl bg-[#070e17] border border-white/10 p-5 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white tracking-tight">
                Investments &amp; Rewards
              </h2>
              <span className="text-[10px] font-mono uppercase tracking-wider text-gray-400">
                {filterPeriodLabel}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
              <div className="rounded-xl bg-[#040911] border border-white/[0.08] p-3.5 flex flex-col justify-start">
                <span className="text-xs text-gray-400 block">User Invest</span>
                <span className="text-xl font-black text-cyan-300 font-mono tabular-nums tracking-tight mt-1 block">
                  {loading && !incomeData ? "—" : formatINR(userInvest)}
                </span>
              </div>

              <div className="rounded-xl bg-[#040911] border border-white/[0.08] p-3.5 flex flex-col justify-start">
                <span className="text-xs text-gray-400 block">Reward</span>
                <span className="text-xl font-black text-amber-300 font-mono tabular-nums tracking-tight mt-1 block">
                  {loading && !incomeData ? "—" : formatINR(rewardAllocated)}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* BOTTOM SECTION: INSTANT WITHDRAWAL (LEFT) + LIVE CALL TRANSACTIONS (RIGHT) */}
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* BOTTOM SECTION A: Instant Admin Bank Withdrawal */}
          <div className="xl:col-span-5 rounded-2xl bg-[#070e17] border border-white/10 p-5 sm:p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-white tracking-tight">
                Instant Bank Settlement &amp; Withdrawal
              </h2>
              <p className="text-xs text-gray-400 mt-1">
                Transfer Admin Balance to Bank via Cashfree Payouts V2
              </p>
            </div>

            <div>
              <span className="text-xs text-gray-400 block">
                Current Admin Balance Available
              </span>
              <span className="text-2xl sm:text-3xl font-black text-white font-mono tabular-nums tracking-tight mt-1 block">
                {loading && !incomeData ? "—" : formatINR(availableBalance)}
              </span>
            </div>

            {/* Linked Settlement Bank Account */}
            <div className="rounded-xl bg-[#040911] border border-white/10 p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-cyan-300 shrink-0">
                  <Landmark className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] text-gray-400 block">
                    Linked Settlement Account
                  </span>
                  <span className="text-xs font-bold text-white font-mono truncate block select-text">
                    {adminPayoutAccount?.preferredMethod === "upi" &&
                    adminPayoutAccount?.upiId
                      ? `${adminPayoutAccount.accountName || "Admin"} • UPI: ${adminPayoutAccount.upiId}`
                      : adminPayoutAccount?.maskedBankAccount
                      ? `${adminPayoutAccount.accountName || "Admin"} • ${adminPayoutAccount.maskedBankAccount} (${adminPayoutAccount.ifsc})`
                      : "Not Configured"}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={openAccountModal}
                disabled={isTransferBusy}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-cyan-300 hover:text-cyan-200 transition-colors shrink-0 cursor-pointer disabled:opacity-40"
              >
                <Edit3 className="w-3 h-3" />
                <span>{hasLinkedDestination ? "Edit" : "Link"}</span>
              </button>
            </div>

            {/* Withdrawal Input + Withdraw All Toggle + Primary Submit */}
            <form onSubmit={handleAdminWithdraw} className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="relative flex-1">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 font-bold text-sm">
                    ₹
                  </span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={maxTransferable > 0 ? maxTransferable : undefined}
                    step={1}
                    value={withdrawAmount}
                    onChange={handleWithdrawAmountChange}
                    disabled={isTransferBusy || maxTransferable < 1}
                    placeholder="Enter amount"
                    aria-label="Withdrawal amount in INR"
                    className="w-full rounded-xl bg-[#040911] border border-white/15 focus:border-cyan-400 pl-8 pr-3.5 py-2.5 text-sm font-mono text-white placeholder-gray-500 outline-none disabled:opacity-50"
                  />
                </div>

                <label className="inline-flex items-center justify-between sm:justify-start gap-2.5 px-3 py-2 rounded-xl bg-[#040911] border border-white/10 cursor-pointer shrink-0">
                  <span className="text-xs font-medium text-gray-300">
                    Withdraw All
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={withdrawAllEnabled}
                    disabled={isTransferBusy || maxTransferable < 1}
                    onClick={handleToggleWithdrawAll}
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer disabled:opacity-40 ${
                      withdrawAllEnabled ? "bg-emerald-500" : "bg-white/15"
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        withdrawAllEnabled ? "translate-x-4.5" : "translate-x-1"
                      }`}
                    />
                  </button>
                </label>
              </div>

              {availableBalance > 0 && (
                <p className="text-[11px] text-gray-400 font-mono">
                  Max instant transfer:{" "}
                  <span className="text-gray-200 font-semibold">
                    ₹{maxTransferable.toLocaleString("en-IN")}
                  </span>{" "}
                  (est. {adminTransferMode.toUpperCase()} fee ₹{estimatedTransferFee.toFixed(2)})
                </p>
              )}

              <button
                type="submit"
                disabled={!canSubmitWithdraw}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:brightness-105 text-slate-950 font-black text-sm shadow-lg shadow-emerald-950/40 transition-all active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2"
              >
                {isTransferBusy ? (
                  <>
                    <span className="w-4 h-4 border-2 border-slate-950/30 border-t-slate-950 rounded-full animate-spin" />
                    <span>Processing Transfer...</span>
                  </>
                ) : (
                  <span>Withdraw to Bank / Instant Transfer</span>
                )}
              </button>
            </form>

            {/* Inline Status Feedback */}
            <div className="space-y-2.5 pt-1 border-t border-white/[0.08]">
              {displayedWithdrawStatus && (
                <div
                  role={displayedWithdrawStatus.state === "failed" ? "alert" : "status"}
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                    displayedWithdrawStatus.state === "success"
                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
                      : displayedWithdrawStatus.state === "processing"
                      ? "bg-cyan-500/10 border-cyan-500/30 text-cyan-200"
                      : "bg-rose-500/10 border-rose-500/30 text-rose-200"
                  }`}
                >
                  {displayedWithdrawStatus.state === "success" ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : displayedWithdrawStatus.state === "processing" ? (
                    <Clock className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5 animate-pulse" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <span className="font-bold uppercase text-[10px] font-mono tracking-wider block">
                      {displayedWithdrawStatus.state === "success"
                        ? "Success"
                        : displayedWithdrawStatus.state === "processing"
                        ? "Processing"
                        : "Failed"}
                    </span>
                    <p className="leading-relaxed">{displayedWithdrawStatus.message}</p>
                    {displayedWithdrawStatus.utr && (
                      <p className="text-[11px] font-mono text-emerald-300 select-text">
                        UTR: {displayedWithdrawStatus.utr}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2 text-[11px] text-gray-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Secured instant bank transfer active</span>
              </div>
            </div>
          </div>

          {/* BOTTOM SECTION B: Live Activity & Call Transactions Table */}
          <div className="xl:col-span-7 rounded-2xl bg-[#070e17] border border-white/10 overflow-hidden">
            <div className="p-5 sm:px-6 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-white tracking-tight">
                  Live Activity &amp; Call Transactions
                </h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  Real-time user calls, connected hosts, and revenue split breakdown ({filterPeriodLabel})
                </p>
              </div>
              <span className="text-[11px] font-mono text-gray-400 self-start sm:self-center">
                {callTransactions.length} record{callTransactions.length === 1 ? "" : "s"}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.08] bg-[#040911]/80 text-[11px] font-semibold text-gray-400">
                    <th className="py-3 px-4">Call Time &amp; Duration</th>
                    <th className="py-3 px-3">User ID</th>
                    <th className="py-3 px-3">Host ID</th>
                    <th className="py-3 px-3 text-right">User Spent (₹)</th>
                    <th className="py-3 px-3 text-right">Host Share (₹)</th>
                    <th className="py-3 px-3 text-right">Admin Share (₹)</th>
                    <th className="py-3 px-3 text-right">Reward (₹)</th>
                    <th className="py-3 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-xs">
                  {loading && !incomeData ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-gray-500 font-mono">
                        Loading live transactions...
                      </td>
                    </tr>
                  ) : callTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-gray-400">
                        No call transactions recorded for {filterPeriodLabel.toLowerCase()}.
                      </td>
                    </tr>
                  ) : (
                    callTransactions.map((tx) => (
                      <tr
                        key={tx.id}
                        className="hover:bg-white/[0.025] transition-colors"
                      >
                        <td
                          className="py-3.5 px-4 whitespace-nowrap"
                          title={formatExactIst(tx.startTime)}
                        >
                          <span className="text-white font-medium block">
                            {formatRelativeTime(tx.startTime, nowMs)}
                          </span>
                          <span className="text-[11px] text-gray-400 font-mono block">
                            ({formatDuration(tx.durationSeconds)})
                          </span>
                        </td>

                        <td
                          className="py-3.5 px-3 font-mono text-gray-200 whitespace-nowrap select-text"
                          title={tx.rawUserId || tx.userId}
                        >
                          {tx.userId}
                        </td>

                        <td
                          className="py-3.5 px-3 whitespace-nowrap"
                          title={tx.rawHostId || tx.hostId}
                        >
                          <span className="font-mono text-gray-200 block select-text">
                            {tx.hostId}
                          </span>
                          {tx.hostName && (
                            <span className="text-[11px] text-gray-500 block truncate max-w-[110px]">
                              {tx.hostName}
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-3 text-right font-mono font-bold text-white tabular-nums whitespace-nowrap">
                          {formatINR(tx.userSpentINR)}
                        </td>

                        <td className="py-3.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className="text-pink-300 font-semibold block">
                            {formatINR(tx.hostShareINR)}
                          </span>
                          <span className="text-[10px] text-gray-500 block">
                            ({tx.hostSharePct}%)
                          </span>
                        </td>

                        <td className="py-3.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className="text-cyan-300 font-semibold block">
                            {formatINR(tx.adminShareINR)}
                          </span>
                          <span className="text-[10px] text-gray-500 block">
                            ({tx.adminSharePct}%)
                          </span>
                        </td>

                        <td className="py-3.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className="text-amber-300 font-semibold block">
                            {formatINR(tx.rewardINR)}
                          </span>
                          <span className="text-[10px] text-gray-500 block">
                            ({tx.rewardINR > 0 ? `${tx.rewardSharePct}%` : "0%"})
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <TransactionStatusBadge status={tx.status} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>

      {/* MINIMAL LINKED SETTLEMENT ACCOUNT MODAL */}
      {showAccountModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onMouseDown={(event) => {
            if (!isSavingAccount && event.target === event.currentTarget) {
              setShowAccountModal(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-account-modal-title"
            className="max-w-sm w-full bg-[#070e17] border border-white/15 rounded-2xl p-5 shadow-2xl space-y-4 relative"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 id="admin-account-modal-title" className="text-base font-bold text-white">
                Settlement Account
              </h3>
              <button
                type="button"
                disabled={isSavingAccount}
                onClick={() => setShowAccountModal(false)}
                className="p-1 text-gray-400 hover:text-white cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {accountError && (
              <div
                role="alert"
                className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs"
              >
                {accountError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#040911] rounded-xl border border-white/10">
              <button
                type="button"
                onClick={() => setAccountMethod("bank")}
                className={`py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  accountMethod === "bank"
                    ? "bg-white/12 text-white"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                Bank Account
              </button>
              <button
                type="button"
                onClick={() => setAccountMethod("upi")}
                className={`py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  accountMethod === "upi"
                    ? "bg-white/12 text-white"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                UPI ID
              </button>
            </div>

            <form onSubmit={handleSaveAccount} className="space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-gray-300 mb-1">
                  Account Holder Name *
                </label>
                <input
                  type="text"
                  required
                  value={accountHolderName}
                  onChange={(e) => setAccountHolderName(e.target.value)}
                  className="w-full rounded-xl bg-[#040911] border border-white/15 focus:border-cyan-400 px-3 py-2 text-xs text-white outline-none"
                />
              </div>

              {accountMethod === "bank" ? (
                <>
                  <div>
                    <label className="block text-[11px] font-medium text-gray-300 mb-1">
                      Bank Account Number{" "}
                      {adminPayoutAccount?.maskedBankAccount
                        ? `(Current: ${adminPayoutAccount.maskedBankAccount})`
                        : "*"}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder={
                        adminPayoutAccount?.maskedBankAccount
                          ? "Leave blank to keep existing"
                          : "9 to 18 digit account number"
                      }
                      value={bankAccountNumber}
                      onChange={(e) => setBankAccountNumber(e.target.value)}
                      className="w-full rounded-xl bg-[#040911] border border-white/15 focus:border-cyan-400 px-3 py-2 text-xs font-mono text-white placeholder-gray-500 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-gray-300 mb-1">
                      IFSC Code *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={11}
                      placeholder="e.g., SBIN0001234"
                      value={bankIfsc}
                      onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                      className="w-full rounded-xl bg-[#040911] border border-white/15 focus:border-cyan-400 px-3 py-2 text-xs font-mono uppercase text-white placeholder-gray-500 outline-none"
                    />
                  </div>
                </>
              ) : (
                <div>
                  <label className="block text-[11px] font-medium text-gray-300 mb-1">
                    UPI ID *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., admin@okaxis"
                    value={upiIdInput}
                    onChange={(e) => setUpiIdInput(e.target.value)}
                    className="w-full rounded-xl bg-[#040911] border border-white/15 focus:border-cyan-400 px-3 py-2 text-xs font-mono text-white placeholder-gray-500 outline-none"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={isSavingAccount}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 text-slate-950 font-black text-xs cursor-pointer disabled:opacity-40"
              >
                {isSavingAccount ? "Saving..." : "Save Settlement Account"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

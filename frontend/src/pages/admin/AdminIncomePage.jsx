import React, { useState, useEffect, useCallback, useRef } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  DollarSign,
  Users,
  Wallet,
  User,
  UserX,
  Sparkles,
  CreditCard,
  Building2,
  Send,
  Settings,
  PauseCircle,
  PlayCircle,
  Check,
  X,
  AlertTriangle,
  Clock,
  ShieldCheck,
  RefreshCw,
  Download,
  RotateCcw,
  Calendar,
} from "lucide-react";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
import adminApi from "../../services/adminApi";
import socketService from "../../services/socketService";
import { triggerHaptic } from "../../utils/haptics";
import { playAdminStepSound } from "../../utils/adminAuth";
import CallTimingSection from "../../components/admin/CallTimingSection";
import HostMinPayoutControlCard from "../../components/admin/HostMinPayoutControlCard";
import {
  DEFAULT_APP_AVATAR,
  resolveAvatarSrc,
} from "../../utils/imageUpload";
import {
  IFSC_REGEX,
  BANK_ACCOUNT_REGEX,
  UPI_VPA_REGEX,
} from "../../utils/payoutValidation";

const getFiniteNumber = (value, fallback) => {
  if (value === null || value === undefined || value === "") return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
};

const handleAvatarFallback = (event) => {
  const img = event.currentTarget;
  if (img.dataset.fallbackApplied === "true") return;
  img.dataset.fallbackApplied = "true";
  img.src = DEFAULT_APP_AVATAR;
};

const getDepositStatusClasses = (status) => {
  const s = String(status || "").trim().toUpperCase();
  if (s === "PAID" || s === "SUCCESS" || s === "COMPLETED" || s === "SETTLED") {
    return "bg-emerald-500/20 text-emerald-300 border-emerald-500/30";
  }
  if (s === "PENDING" || s === "ACTIVE" || s === "PROCESSING" || s === "INITIATED") {
    return "bg-amber-500/20 text-amber-300 border-amber-500/30";
  }
  return "bg-rose-500/20 text-rose-300 border-rose-500/30";
};

const formatPayoutTimestamp = (value) => {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString([], {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
};

function AdminPayoutStatusBadge({ status, refundedAt }) {
  const s = String(status || "").toLowerCase();
  if (s === "completed") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold border border-emerald-500/30">
        <Check className="w-3 h-3" />
        Transferred
      </span>
    );
  }
  if (s === "processing") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 text-[10px] font-bold border border-cyan-500/30">
        <span className="w-2 h-2 border-2 border-cyan-300 border-t-transparent rounded-full animate-spin" />
        Processing
      </span>
    );
  }
  if (s === "pending") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold border border-amber-500/30">
        <Clock className="w-3 h-3" />
        Review Required
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-bold border border-rose-500/30">
      <X className="w-3 h-3" />
      {s === "reversed" ? "Reversed" : s === "rejected" ? "Rejected" : "Failed"}
      {refundedAt ? " • Refunded" : ""}
    </span>
  );
}

export default function AdminIncomePage() {
  const {
    hosts,
    callPricing,
    payoutMinEnabled: configPayoutMinEnabled,
    payoutMinAmount: configPayoutMinAmount,
  } = useRoseSparkeStore();

  // Tab State: 'my_income' | 'host_income' | 'deposit_income' | 'payouts_ledger'
  const [activeTab, setActiveTab] = useState("my_income");

  // Date Filter: 'today' | 'yesterday' | 'week' | 'month' | 'all' | 'custom'
  const [dateFilter, setDateFilter] = useState("today");
  const [customDate, setCustomDate] = useState("");

  const periodLabel =
    dateFilter === "custom" && customDate
      ? customDate
      : dateFilter === "today"
      ? "Today"
      : dateFilter === "yesterday"
      ? "Yesterday"
      : dateFilter === "week"
      ? "This Week"
      : dateFilter === "month"
      ? "This Month"
      : "All Time";
  const periodLabelLower = periodLabel.toLowerCase();
  const periodLabelUpper = periodLabel.toUpperCase();

  // Live real-time ticker data state
  const [incomeData, setIncomeData] = useState(null);
  const [payoutSettings, setPayoutSettings] = useState(null);
  const [payoutsList, setPayoutsList] = useState([]);
  const [pendingReviewQueue, setPendingReviewQueue] = useState([]);
  const [payoutPage, setPayoutPage] = useState(1);
  const [payoutMeta, setPayoutMeta] = useState({ total: 0, page: 1, totalPages: 1, hasMore: false });
  const [adminHosts, setAdminHosts] = useState([]);
  const [payoutFilter, setPayoutFilter] = useState("all"); // 'all' | 'host' | 'admin'
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState("");
  const [liveLiquidityAlert, setLiveLiquidityAlert] = useState(null);
  const [dismissedAlertKey, setDismissedAlertKey] = useState("");
  const [confirmFinancialAction, setConfirmFinancialAction] = useState(null);

  const coreFetchSeqRef = useRef(0);
  const payoutFetchSeqRef = useRef(0);
  const latestFetchAllRef = useRef(null);

  // Toggle inactive hosts view
  const [showInactiveHosts, setShowInactiveHosts] = useState(false);

  // Admin Withdraw Modal State
  const [showAdminWithdrawModal, setShowAdminWithdrawModal] = useState(false);
  const [adminWithdrawAmount, setAdminWithdrawAmount] = useState("");
  const [adminWithdrawError, setAdminWithdrawError] = useState("");
  const [adminWithdrawSuccess, setAdminWithdrawSuccess] = useState("");
  const [isWithdrawingAdmin, setIsWithdrawingAdmin] = useState(false);

  // Admin Payout Settings Modal State
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [settingsMethod, setSettingsMethod] = useState("bank");
  const [settingsAccountName, setSettingsAccountName] = useState("");
  const [settingsBankAccount, setSettingsBankAccount] = useState("");
  const [settingsIfsc, setSettingsIfsc] = useState("");
  const [settingsUpiId, setSettingsUpiId] = useState("");
  const [settingsError, setSettingsError] = useState("");
  const [settingsSuccess, setSettingsSuccess] = useState("");
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  // Action feedback for payout queue triggers, settlement fee sync & pause toggle
  const [payoutActionBusyId, setPayoutActionBusyId] = useState(null);
  const [payoutActionMessage, setPayoutActionMessage] = useState(null);
  const [isTogglingPause, setIsTogglingPause] = useState(false);
  const [isReconcilingFees, setIsReconcilingFees] = useState(false);
  const [isSyncingProcessing, setIsSyncingProcessing] = useState(false);
  const [exportingCsvSlug, setExportingCsvSlug] = useState("");

  // Manual UTR Completion Modal State
  const [manualUtrPayout, setManualUtrPayout] = useState(null);
  const [manualUtrValue, setManualUtrValue] = useState("");
  const [manualUtrNotes, setManualUtrNotes] = useState("");
  const [manualUtrError, setManualUtrError] = useState("");

  const fetchCoreFinancialData = useCallback(async () => {
    const seq = ++coreFetchSeqRef.current;
    try {
      const effectiveFilter = dateFilter === "custom" ? "today" : dateFilter;
      const effectiveDate = dateFilter === "custom" && customDate ? customDate : null;
      const [incRes, settingsRes, ladiesRes, pendingRevRes] = await Promise.all([
        adminApi.getIncome(effectiveFilter, effectiveDate).catch(() => null),
        adminApi.getPayoutSettings().catch(() => null),
        adminApi.getLadies().catch(() => null),
        adminApi.getPayouts({ status: "pending", limit: 50 }).catch(() => null),
      ]);

      if (seq !== coreFetchSeqRef.current) return;

      if (incRes && incRes.success) {
        setIncomeData(incRes);
        setFetchError("");
      } else {
        setFetchError(
          incRes?.message ||
            "Unable to refresh live income metrics. Displayed values may be stale."
        );
      }

      if (settingsRes && settingsRes.success) {
        setPayoutSettings(settingsRes);
      }
      if (ladiesRes && ladiesRes.success && Array.isArray(ladiesRes.ladies)) {
        setAdminHosts(ladiesRes.ladies);
      }
      if (pendingRevRes && pendingRevRes.success && Array.isArray(pendingRevRes.payouts)) {
        setPendingReviewQueue(
          pendingRevRes.payouts.filter((p) => p.status === "pending" && p.requiresAdminReview)
        );
      }
    } catch (err) {
      if (seq !== coreFetchSeqRef.current) return;
      console.error("[AdminIncome] Error fetching financial data:", err);
      setFetchError(
        err?.message ||
          "Network error while refreshing financial data. Displayed values may be stale."
      );
    } finally {
      if (seq === coreFetchSeqRef.current) {
        setLoading(false);
      }
    }
  }, [dateFilter, customDate]);

  const fetchPayoutsOnly = useCallback(async () => {
    const seq = ++payoutFetchSeqRef.current;
    try {
      const payoutParams = {
        page: payoutPage,
        limit: 25,
        ...(payoutFilter !== "all" ? { recipientType: payoutFilter } : {}),
      };
      const payoutsRes = await adminApi.getPayouts(payoutParams).catch(() => null);
      if (seq !== payoutFetchSeqRef.current) return;

      if (payoutsRes && payoutsRes.success && Array.isArray(payoutsRes.payouts)) {
        setPayoutsList(payoutsRes.payouts);
        setPayoutMeta({
          total: Number(payoutsRes.total ?? payoutsRes.payouts.length) || 0,
          page: Number(payoutsRes.page ?? payoutPage) || 1,
          totalPages: Number(payoutsRes.totalPages ?? 1) || 1,
          hasMore: Boolean(payoutsRes.hasMore),
        });
      }
    } catch (err) {
      if (seq !== payoutFetchSeqRef.current) return;
      console.error("[AdminIncome] Error fetching payouts:", err);
    }
  }, [payoutPage, payoutFilter]);

  const fetchAllFinancialData = useCallback(async () => {
    await Promise.all([fetchCoreFinancialData(), fetchPayoutsOnly()]);
  }, [fetchCoreFinancialData, fetchPayoutsOnly]);

  useEffect(() => {
    latestFetchAllRef.current = fetchAllFinancialData;
  }, [fetchAllFinancialData]);

  useEffect(() => {
    fetchCoreFinancialData();
  }, [fetchCoreFinancialData]);

  useEffect(() => {
    fetchPayoutsOnly();
  }, [fetchPayoutsOnly]);

  useEffect(() => {
    const pollInterval = setInterval(() => {
      if (document.hidden) return;
      latestFetchAllRef.current?.();
    }, 15000);

    return () => {
      clearInterval(pollInterval);
    };
  }, []);

  // Real-time Socket.IO subscription for payout:updated & liquidity/financial alerts
  useEffect(() => {
    socketService.connect({
      id: "admin_master",
      role: "admin",
      name: "Administrator",
      online: true,
    });

    const handlePayoutUpdated = () => {
      latestFetchAllRef.current?.();
    };
    const handleLiquidityAlert = (alertData) => {
      if (alertData?.active) {
        setLiveLiquidityAlert(alertData);
        setDismissedAlertKey("");
      }
      latestFetchAllRef.current?.();
    };
    const handleFinancialAlert = (alertData) => {
      if (alertData?.message || alertData?.reason) {
        setPayoutActionMessage({
          type: "warning",
          text: alertData.message || `Financial Alert: ${alertData.reason}`,
        });
      }
      latestFetchAllRef.current?.();
    };

    socketService.on("payout:updated", handlePayoutUpdated);
    socketService.on("payout:liquidity-alert", handleLiquidityAlert);
    socketService.on("admin:financial-alert", handleFinancialAlert);
    return () => {
      socketService.off("payout:updated", handlePayoutUpdated);
      socketService.off("payout:liquidity-alert", handleLiquidityAlert);
      socketService.off("admin:financial-alert", handleFinancialAlert);
    };
  }, []);

  const activeHostsList = incomeData?.activeHostsToday || [];
  const inactiveHostsList = incomeData?.inactiveHostsToday || [];

  const liveOwnerTotal = Number(incomeData?.ownerTotalIncome ?? 0);
  const liveHostTotal = Number(incomeData?.hostTotalIncome ?? 0);
  const clientDepositGross = Number(
    incomeData?.clientDepositGross ?? incomeData?.clientDepositIncome ?? 0
  );
  const clientDepositNet = Number(incomeData?.clientDepositNet ?? 0);
  const liveRewardFundTotal = Number(incomeData?.rewardFundTotal ?? 0);
  const liveRewardFundAvailable = Number(
    incomeData?.rewardFundAvailable ?? liveRewardFundTotal ?? 0
  );
  const liveCashfreeFeesTotal = Number(
    incomeData?.cashfreeFeesActual ?? incomeData?.cashfreeFeesTotal ?? 0
  );
  const unspentWalletLiability = Number(
    incomeData?.unspentUserWalletLiabilityINR ?? 0
  );

  // Part 3: Authoritative Backend Admin Withdrawal Metrics
  const adminWithdrawableINR = Number(incomeData?.adminWithdrawableINR ?? 0);
  const adminTransferMode = incomeData?.adminTransferMode || (
    (payoutSettings?.adminPayoutAccount ?? incomeData?.adminPayoutAccount)?.preferredMethod === "upi"
      ? "upi"
      : "imps"
  );
  const estimatedAdminTransferFeeINR = Number(
    incomeData?.estimatedAdminTransferFeeINR ?? (adminTransferMode === "upi" ? 1.18 : 7.08)
  );
  const maxSafeAdminWithdrawINR = Number(
    incomeData?.maxSafeAdminWithdrawINR ??
      Math.max(0, Math.floor(adminWithdrawableINR - estimatedAdminTransferFeeINR))
  );
  const settlementVarianceINR = Number(incomeData?.settlementVarianceINR ?? 0);
  const unrecoveredRefundsINR = Number(incomeData?.unrecoveredRefundsINR ?? 0);
  const rawLiquidityAlert = incomeData?.payoutLiquidityAlert?.active
    ? incomeData.payoutLiquidityAlert
    : liveLiquidityAlert?.active
    ? liveLiquidityAlert
    : null;
  const liquidityAlertKey = rawLiquidityAlert
    ? `${rawLiquidityAlert.triggeredAt || rawLiquidityAlert.updatedAt || rawLiquidityAlert.timestamp || ""}:${rawLiquidityAlert.message || "low_liquidity"}`
    : "";
  const activeLiquidityAlert =
    rawLiquidityAlert && liquidityAlertKey !== dismissedAlertKey
      ? rawLiquidityAlert
      : null;

  const platformPct = getFiniteNumber(callPricing?.platformPercentage, 25);
  const rewardAdminPct = getFiniteNumber(callPricing?.rewardAdminPercentage, 40);
  const providerPct = getFiniteNumber(callPricing?.providerPercentage, 70);
  const rewardHostPct = getFiniteNumber(callPricing?.rewardHostPercentage, 60);
  const rewardsPct = getFiniteNumber(callPricing?.rewardsPercentage, 5);
  const cashfreePct = getFiniteNumber(
    callPricing?.cashfreeFeePercentage ?? callPricing?.cashfreePercentage,
    2.5
  );
  const coinToRupeeRatio = getFiniteNumber(callPricing?.coinToRupeeRatio, 840 / 5400);
  const videoCoinsPerMin = getFiniteNumber(callPricing?.videoCoinsPerMinute, 90);
  const audioCoinsPerMin = getFiniteNumber(callPricing?.audioCoinsPerMinute, 50);

  const hostDirectoryList = adminHosts.length > 0 ? adminHosts : hosts || [];
  const totalAdminEarnedINR = Number(incomeData?.totalAdminEarnedINR ?? 0);
  const totalAdminWithdrawnINR = Number(incomeData?.totalAdminWithdrawnINR ?? 0);
  const totalAdminPendingWithdrawINR = Number(
    incomeData?.totalAdminPendingWithdrawINR ?? 0
  );
  const totalPayoutFeesINR = Number(incomeData?.totalPayoutFeesINR ?? 0);
  const periodPayoutFeesINR =
    dateFilter === "all"
      ? Number(incomeData?.periodPayoutFeesINR ?? totalPayoutFeesINR ?? 0)
      : Number(incomeData?.periodPayoutFeesINR ?? 0);
  const periodHostWithdrawnINR =
    dateFilter === "all"
      ? Number(incomeData?.periodHostWithdrawnINR ?? incomeData?.totalHostWithdrawnINR ?? 0)
      : Number(incomeData?.periodHostWithdrawnINR ?? 0);
  const unreconciledOrdersCount = Number(incomeData?.unreconciledOrdersCount ?? 0);
  const hostPayoutMinEnabled = Boolean(
    payoutSettings?.payoutMinEnabled ??
      incomeData?.payoutMinEnabled ??
      configPayoutMinEnabled ??
      false
  );
  const hostConfiguredPayoutMinAmount =
    payoutSettings?.configuredPayoutMinAmount ??
    incomeData?.configuredPayoutMinAmount ??
    (hostPayoutMinEnabled
      ? Number(incomeData?.payoutMinAmount ?? payoutSettings?.payoutMinAmount ?? configPayoutMinAmount ?? 0) || null
      : null);
  const adminMinWithdraw = 1;

  const adminPayoutAccount =
    payoutSettings?.adminPayoutAccount ?? incomeData?.adminPayoutAccount ?? null;
  const hasAdminDestination = Boolean(
    (adminPayoutAccount?.preferredMethod === "upi" && adminPayoutAccount?.upiId) ||
      adminPayoutAccount?.maskedBankAccount ||
      adminPayoutAccount?.hasBankAccount
  );
  const autoPayoutsPaused = Boolean(
    payoutSettings?.autoPayoutsPaused ?? incomeData?.autoPayoutsPaused ?? false
  );

  const pendingReviewPayouts =
    pendingReviewQueue.length > 0
      ? pendingReviewQueue
      : payoutsList.filter((p) => p.status === "pending" && p.requiresAdminReview);
  const pendingReviewCount = Number(
    incomeData?.pendingReviewPayoutsCount ?? pendingReviewPayouts.length ?? 0
  );

  const filteredPayouts = payoutsList.filter((p) => {
    if (payoutFilter === "host") return p.recipientType !== "admin";
    if (payoutFilter === "admin") return p.recipientType === "admin";
    return true;
  });

  const openSettingsModal = () => {
    setSettingsError("");
    setSettingsSuccess("");
    setSettingsMethod(adminPayoutAccount?.preferredMethod === "upi" ? "upi" : "bank");
    setSettingsAccountName(adminPayoutAccount?.accountName || "RoseSparke Admin");
    setSettingsBankAccount("");
    setSettingsIfsc(adminPayoutAccount?.ifsc || "");
    setSettingsUpiId(adminPayoutAccount?.upiId || "");
    setShowSettingsModal(true);
  };

  const handleAdminWithdrawSubmit = async (e) => {
    e.preventDefault();
    if (isWithdrawingAdmin) return;
    setAdminWithdrawError("");
    setAdminWithdrawSuccess("");

    if (!hasAdminDestination) {
      setAdminWithdrawError(
        "Please configure your Admin bank account or UPI destination before withdrawing."
      );
      return;
    }

    const amt = Number(String(adminWithdrawAmount || "").trim());
    const maxWithdrawable = maxSafeAdminWithdrawINR;

    if (!Number.isFinite(amt) || !Number.isInteger(amt) || amt < adminMinWithdraw) {
      setAdminWithdrawError(
        `Enter a whole rupee amount of at least ₹${adminMinWithdraw}.`
      );
      return;
    }
    if (amt > maxWithdrawable) {
      setAdminWithdrawError(
        `Maximum safe withdrawal after ~₹${estimatedAdminTransferFeeINR.toFixed(2)} ${adminTransferMode.toUpperCase()} fee is ₹${maxWithdrawable} (Balance: ₹${adminWithdrawableINR.toFixed(2)}).`
      );
      return;
    }

    setIsWithdrawingAdmin(true);
    triggerHaptic([15, 30]);
    try {
      const res = await adminApi.withdraw(amt);
      if (res?.success) {
        const utrText = res.payout?.utr ? ` (UTR: ${res.payout.utr})` : "";
        setAdminWithdrawSuccess(
          `${res.message || `₹${amt} transferred successfully!`}${utrText}`
        );
        setAdminWithdrawAmount("");
        await fetchAllFinancialData();
      } else {
        setAdminWithdrawError(res?.message || "Failed to execute Admin withdrawal.");
        await fetchAllFinancialData();
      }
    } catch (err) {
      setAdminWithdrawError(err?.message || "Network error during Admin withdrawal.");
    } finally {
      setIsWithdrawingAdmin(false);
    }
  };

  const handleSaveAdminSettings = async (e) => {
    e.preventDefault();
    if (isSavingSettings) return;
    setSettingsError("");
    setSettingsSuccess("");

    const cleanName = settingsAccountName.trim() || "RoseSparke Admin";
    const cleanBank = settingsBankAccount.trim();
    const cleanIfsc = settingsIfsc.trim().toUpperCase();
    const cleanUpi = settingsUpiId.trim();

    if (settingsMethod === "bank") {
      if (cleanBank && !BANK_ACCOUNT_REGEX.test(cleanBank)) {
        setSettingsError("Bank account number must be 9 to 18 digits.");
        return;
      }
      if (!cleanBank && !adminPayoutAccount?.hasBankAccount) {
        setSettingsError("Please enter a 9 to 18 digit bank account number.");
        return;
      }
      if (!IFSC_REGEX.test(cleanIfsc)) {
        setSettingsError("Please enter a valid 11-character IFSC code.");
        return;
      }
    } else if (!UPI_VPA_REGEX.test(cleanUpi)) {
      setSettingsError("Please enter a valid UPI ID (e.g., admin@okaxis).");
      return;
    }

    const payload = {
      preferredMethod: settingsMethod,
      accountName: cleanName,
      ...(settingsMethod === "bank"
        ? {
            ...(cleanBank ? { bankAccount: cleanBank } : {}),
            ifsc: cleanIfsc,
          }
        : { upiId: cleanUpi }),
    };

    setIsSavingSettings(true);
    try {
      const res = await adminApi.updatePayoutSettings(payload);
      if (res?.success) {
        setSettingsSuccess("Admin payout settings saved securely.");
        setSettingsBankAccount("");
        await fetchAllFinancialData();
      } else {
        setSettingsError(res?.message || "Failed to update Admin payout settings.");
      }
    } catch (err) {
      setSettingsError(err?.message || "Failed to update Admin payout settings.");
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleReconcileSettlements = async () => {
    if (isReconcilingFees) return;
    setIsReconcilingFees(true);
    triggerHaptic(15);
    try {
      const res = await adminApi.reconcileSettlements(50);
      const syncedCount = res?.reconciledCount ?? res?.reconciled ?? 0;
      const pendingCount = res?.pendingCount ?? res?.pending ?? 0;
      setPayoutActionMessage({
        type: res?.success ? "success" : "error",
        text: res?.success
          ? `Cashfree fee sync complete: ${syncedCount} reconciled, ${pendingCount} awaiting settlement.`
          : res?.message || "Failed to sync Cashfree settlement fees.",
      });
      await fetchAllFinancialData();
    } catch (err) {
      setPayoutActionMessage({
        type: "error",
        text: err?.message || "Error syncing Cashfree settlement fees.",
      });
    } finally {
      setIsReconcilingFees(false);
    }
  };

  const executeToggleAutoPayoutsPause = async () => {
    if (isTogglingPause) return;
    setIsTogglingPause(true);
    triggerHaptic(15);
    try {
      const nextPaused = !autoPayoutsPaused;
      const res = await adminApi.updatePayoutSettings({
        autoPayoutsPaused: nextPaused,
        autoPayoutsPausedReason: nextPaused
          ? "Paused by Administrator from Financial Command"
          : "",
      });
      if (res?.success) {
        setPayoutActionMessage({
          type: nextPaused ? "warning" : "success",
          text: nextPaused
            ? "Emergency Pause Enabled: Host withdrawals now require Admin review."
            : "Automatic Instant Host Payouts resumed.",
        });
        await fetchAllFinancialData();
      } else {
        setPayoutActionMessage({
          type: "error",
          text: res?.message || "Failed to update automatic payout pause state.",
        });
      }
    } catch (err) {
      setPayoutActionMessage({
        type: "error",
        text: err?.message || "Network error updating automatic payout settings.",
      });
    } finally {
      setIsTogglingPause(false);
    }
  };

  const handleToggleAutoPayoutsPause = () => {
    if (isTogglingPause) return;
    triggerHaptic(12);
    setConfirmFinancialAction({
      type: "togglePause",
      nextPaused: !autoPayoutsPaused,
    });
  };

  const executeTriggerPendingPayout = async (payoutId) => {
    if (payoutActionBusyId) return;
    setPayoutActionBusyId(payoutId);
    setPayoutActionMessage(null);
    try {
      const res = await adminApi.triggerPayout(payoutId);
      setPayoutActionMessage({
        type: res?.success ? "success" : "error",
        text:
          res?.message ||
          (res?.success ? "Payout transfer initiated." : "Failed to trigger payout."),
      });
      await fetchAllFinancialData();
    } catch (err) {
      setPayoutActionMessage({
        type: "error",
        text: err?.message || "Error triggering payout transfer.",
      });
    } finally {
      setPayoutActionBusyId(null);
    }
  };

  const executeRejectPendingPayout = async (payoutId) => {
    if (payoutActionBusyId) return;
    setPayoutActionBusyId(payoutId);
    setPayoutActionMessage(null);
    try {
      const res = await adminApi.updatePayoutStatus(
        payoutId,
        "rejected",
        "Rejected by Administrator"
      );
      setPayoutActionMessage({
        type: res?.success ? "success" : "error",
        text: res?.success
          ? "Payout rejected and exact amount refunded to Host wallet."
          : res?.message || "Failed to reject payout.",
      });
      await fetchAllFinancialData();
    } catch (err) {
      setPayoutActionMessage({
        type: "error",
        text: err?.message || "Error rejecting payout.",
      });
    } finally {
      setPayoutActionBusyId(null);
    }
  };

  const executeRetryFailedPayout = async (payoutId) => {
    if (payoutActionBusyId) return;
    setPayoutActionBusyId(payoutId);
    setPayoutActionMessage(null);
    try {
      const res = await adminApi.retryPayout(payoutId, "Retried by Administrator");
      setPayoutActionMessage({
        type: res?.success ? "success" : "error",
        text:
          res?.message ||
          (res?.success ? "Retry payout transfer initiated." : "Failed to retry payout."),
      });
      await fetchAllFinancialData();
    } catch (err) {
      setPayoutActionMessage({
        type: "error",
        text: err?.message || "Error retrying failed payout.",
      });
    } finally {
      setPayoutActionBusyId(null);
    }
  };

  const executeReverseCompletedPayout = async (payoutId) => {
    if (payoutActionBusyId) return;
    setPayoutActionBusyId(payoutId);
    setPayoutActionMessage(null);
    try {
      const res = await adminApi.updatePayoutStatus(
        payoutId,
        "reversed",
        "Reversed by Administrator — funds restored to recipient balance"
      );
      setPayoutActionMessage({
        type: res?.success ? "success" : "error",
        text: res?.success
          ? "Completed payout reversed and exact amount restored to recipient wallet."
          : res?.message || "Failed to reverse payout.",
      });
      await fetchAllFinancialData();
    } catch (err) {
      setPayoutActionMessage({
        type: "error",
        text: err?.message || "Error reversing payout.",
      });
    } finally {
      setPayoutActionBusyId(null);
    }
  };

  const handleManualUtrSubmit = async (e) => {
    e.preventDefault();
    if (!manualUtrPayout || payoutActionBusyId) return;
    const cleanUtr = manualUtrValue.trim();
    if (cleanUtr.length < 4) {
      setManualUtrError("Please enter a valid bank UTR / Reference ID (at least 4 characters).");
      return;
    }
    setManualUtrError("");
    setPayoutActionBusyId(manualUtrPayout.payoutId);
    try {
      const res = await adminApi.updatePayoutStatus(
        manualUtrPayout.payoutId,
        "completed",
        manualUtrNotes.trim() || `Manual bank settlement UTR ${cleanUtr}`,
        cleanUtr
      );
      if (res?.success) {
        setPayoutActionMessage({
          type: "success",
          text: `Payout ${manualUtrPayout.payoutId} marked completed with UTR ${cleanUtr}.`,
        });
        setManualUtrPayout(null);
        setManualUtrValue("");
        setManualUtrNotes("");
        await fetchAllFinancialData();
      } else {
        setManualUtrError(res?.message || "Failed to complete payout manually.");
      }
    } catch (err) {
      setManualUtrError(err?.message || "Error completing payout manually.");
    } finally {
      setPayoutActionBusyId(null);
    }
  };

  const handleDownloadCsv = async (slug, filename) => {
    if (exportingCsvSlug) return;
    setExportingCsvSlug(slug);
    setPayoutActionMessage(null);
    try {
      const res = await adminApi.downloadCsvExport(slug, {}, filename);
      if (res?.success) {
        setPayoutActionMessage({
          type: "success",
          text: `Exported ${res.filename || filename}.`,
        });
      } else {
        setPayoutActionMessage({
          type: "error",
          text: res?.message || "CSV export failed.",
        });
      }
    } catch (err) {
      setPayoutActionMessage({
        type: "error",
        text: err?.message || "CSV export failed.",
      });
    } finally {
      setExportingCsvSlug("");
    }
  };

  const handleConfirmFinancialAction = async () => {
    if (!confirmFinancialAction) return;
    const action = confirmFinancialAction;
    setConfirmFinancialAction(null);

    if (action.type === "togglePause") {
      await executeToggleAutoPayoutsPause();
    } else if (action.type === "approvePayout") {
      await executeTriggerPendingPayout(action.payout.payoutId);
    } else if (action.type === "rejectPayout") {
      await executeRejectPendingPayout(action.payout.payoutId);
    } else if (action.type === "retryPayout") {
      await executeRetryFailedPayout(action.payout.payoutId);
    } else if (action.type === "reversePayout") {
      await executeReverseCompletedPayout(action.payout.payoutId);
    }
  };

  const handleSyncSinglePayout = async (payoutId) => {
    if (payoutActionBusyId) return;
    setPayoutActionBusyId(payoutId);
    setPayoutActionMessage(null);
    try {
      const res = await adminApi.syncPayoutStatus(payoutId);
      setPayoutActionMessage({
        type: res?.success ? "success" : "error",
        text: res?.message || "Live Cashfree transfer status checked.",
      });
      await fetchAllFinancialData();
    } catch (err) {
      setPayoutActionMessage({
        type: "error",
        text: err?.message || "Error syncing payout status with Cashfree.",
      });
    } finally {
      setPayoutActionBusyId(null);
    }
  };

  const handleSyncAllProcessingPayouts = async () => {
    if (isSyncingProcessing) return;
    setIsSyncingProcessing(true);
    setPayoutActionMessage(null);
    triggerHaptic(15);
    try {
      const res = await adminApi.syncProcessingPayouts(0, 30);
      setPayoutActionMessage({
        type: res?.success ? "success" : "error",
        text: res?.skipped
          ? "Cashfree Payouts live credentials are not configured."
          : res?.success
          ? `Synced ${res.checked || 0} processing transfer(s): ${res.completed || 0} completed, ${res.refunded || 0} refunded, ${res.stillProcessing || 0} still processing.`
          : res?.message || "Failed to sync processing payouts.",
      });
      await fetchAllFinancialData();
    } catch (err) {
      setPayoutActionMessage({
        type: "error",
        text: err?.message || "Error syncing processing payouts.",
      });
    } finally {
      setIsSyncingProcessing(false);
    }
  };

  const maxAdminWithdrawable = maxSafeAdminWithdrawINR;

  return (
    <div className="min-h-screen w-full bg-[#03060c] text-white flex flex-col justify-start selection:bg-cyan-500 selection:text-white font-sans relative overflow-x-hidden p-3 sm:p-6 lg:p-8">
      {/* Subtle Ambient Glow */}
      <div className="fixed top-[-10%] left-[-10%] w-[500px] h-[500px] rounded-full bg-cyan-600/5 blur-[150px] pointer-events-none" />
      <div className="fixed bottom-[-10%] right-[-10%] w-[500px] h-[500px] rounded-full bg-emerald-600/5 blur-[150px] pointer-events-none" />

      {/* Main Container */}
      <div className="max-w-7xl w-full mx-auto relative z-10 space-y-5">
        {/* TOP HEADER */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              to="/admin/dashboard"
              onClick={() => {
                triggerHaptic(10);
                playAdminStepSound();
              }}
              className="text-gray-300 hover:text-white transition-colors cursor-pointer"
              title="Back to Dashboard"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>

            <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
              RoseSparke Financial Command
            </h1>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-emerald-500/40 bg-emerald-950/30 text-emerald-400 text-xs font-mono font-bold">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  loading ? "bg-amber-400 animate-spin" : "bg-emerald-400 animate-pulse"
                }`}
              />
              <span>{loading && !incomeData ? "LOADING..." : "LIVE SYNC"}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {unreconciledOrdersCount > 0 && (
              <button
                type="button"
                onClick={handleReconcileSettlements}
                disabled={isReconcilingFees}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                title="Fetch exact Cashfree commission & GST from Cashfree Settlements API"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isReconcilingFees ? "animate-spin" : ""}`} />
                <span>
                  {isReconcilingFees
                    ? "Syncing Fees..."
                    : `Sync Cashfree Fees (${unreconciledOrdersCount})`}
                </span>
              </button>
            )}

            {/* Emergency Auto-Payout Pause Toggle */}
            <button
              type="button"
              onClick={handleToggleAutoPayoutsPause}
              disabled={isTogglingPause}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                autoPayoutsPaused
                  ? "bg-rose-500/15 border-rose-500/40 text-rose-300 hover:bg-rose-500/25"
                  : "bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20"
              }`}
              title="Toggle Automatic Instant Host Withdrawals"
            >
              {autoPayoutsPaused ? (
                <>
                  <PlayCircle className="w-4 h-4" />
                  <span>Auto-Payouts PAUSED</span>
                </>
              ) : (
                <>
                  <PauseCircle className="w-4 h-4" />
                  <span>Auto-Payouts ACTIVE</span>
                </>
              )}
            </button>

            {/* Date Filters Bar */}
            <div className="flex flex-wrap items-center gap-1 bg-[#070e17] p-1 rounded-xl border border-[#1b2636] text-xs">
              {[
                { key: "today", label: "Today" },
                { key: "yesterday", label: "Yesterday" },
                { key: "week", label: "This Week" },
                { key: "month", label: "This Month" },
                { key: "all", label: "All Time" },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    triggerHaptic(10);
                    setDateFilter(opt.key);
                  }}
                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                    dateFilter === opt.key
                      ? "bg-[#0284c7] text-white shadow-sm font-bold"
                      : "text-gray-400 hover:text-white font-medium"
                  }`}
                >
                  {opt.label}
                </button>
              ))}

              <label
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                  dateFilter === "custom" && customDate
                    ? "bg-cyan-500/20 border-cyan-400/50 text-cyan-200"
                    : "bg-[#040911] border-white/10 text-gray-300"
                }`}
                title="Pick custom IST date"
              >
                <Calendar className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <input
                  type="date"
                  aria-label="Custom IST date filter"
                  value={customDate}
                  max={new Date().toISOString().slice(0, 10)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomDate(val);
                    if (val) {
                      setDateFilter("custom");
                    } else if (dateFilter === "custom") {
                      setDateFilter("today");
                    }
                  }}
                  className="bg-transparent text-[11px] font-mono text-white outline-none cursor-pointer [color-scheme:dark]"
                />
              </label>
            </div>
          </div>
        </div>

        {/* FETCH ERROR BANNER */}
        {fetchError && (
          <div
            role="alert"
            className="p-3.5 rounded-2xl bg-rose-950/70 border border-rose-500/50 text-rose-200 text-xs font-semibold flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{fetchError}</span>
            </div>
            <button
              type="button"
              onClick={() => fetchAllFinancialData()}
              className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-[11px] font-bold text-rose-100 shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* GLOBAL ACTION FEEDBACK BANNER */}
        {payoutActionMessage && (
          <div
            role={payoutActionMessage.type === "error" ? "alert" : "status"}
            className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
              payoutActionMessage.type === "success"
                ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                : payoutActionMessage.type === "warning"
                ? "bg-amber-500/15 border-amber-500/30 text-amber-300"
                : "bg-rose-500/15 border-rose-500/30 text-rose-300"
            }`}
          >
            <span>{payoutActionMessage.text}</span>
            <button
              type="button"
              onClick={() => setPayoutActionMessage(null)}
              aria-label="Dismiss message"
              className="text-white/70 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* LOW LIQUIDITY ALERT BANNER */}
        {activeLiquidityAlert && (
          <div className="p-4 rounded-2xl bg-rose-950/60 border border-rose-500/60 text-rose-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg shadow-rose-950/50">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5 animate-pulse" />
              <div className="text-xs space-y-0.5">
                <span className="font-black uppercase tracking-wider text-rose-300 block">
                  Cashfree Payouts Low Liquidity Alert
                </span>
                <p className="text-rose-100/90">
                  {activeLiquidityAlert.message ||
                    "Your Cashfree Payouts recharge account has insufficient balance for instant transfers. Please top up Cashfree Payouts."}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setLiveLiquidityAlert(null);
                setDismissedAlertKey(liquidityAlertKey);
              }}
              className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-[11px] font-bold text-rose-200 self-end sm:self-center shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* TOP HERO METRIC CARDS + ADMIN INSTANT WITHDRAWAL PANEL */}
        <div className="space-y-3.5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
            {/* Big Left Card: Admin Platform Revenue + Instant Bank Withdrawal */}
            <div className="md:col-span-12 lg:col-span-6 rounded-2xl bg-[#04131a] border border-cyan-500/35 p-5 sm:p-6 shadow-[0_0_35px_rgba(6,182,212,0.12)] flex flex-col justify-between gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 rounded-full border-2 border-cyan-400 bg-[#052630] flex items-center justify-center text-cyan-400 shadow-[0_0_20px_rgba(6,182,212,0.4)] shrink-0">
                    <DollarSign className="w-7 h-7 stroke-[2.5]" />
                  </div>

                  <div>
                    <span className="text-[11px] font-black uppercase tracking-wider text-gray-200 font-mono block">
                      ADMIN PLATFORM REVENUE ({platformPct}% PAID / {rewardAdminPct}% REWARD)
                    </span>

                    <div className="text-3xl sm:text-4xl font-black text-white font-sans tracking-tight mt-0.5">
                      ₹{liveOwnerTotal.toFixed(2)}
                    </div>

                    <div className="text-xs font-bold text-emerald-400 flex items-center gap-1.5 mt-0.5">
                      <span>↑ Period Commission ({periodLabelLower})</span>
                    </div>
                  </div>
                </div>

                <div className="bg-black/35 border border-cyan-500/25 rounded-xl px-4 py-2.5 text-left sm:text-right shrink-0">
                  <span className="text-[10px] font-mono uppercase text-cyan-300 font-bold block">
                    Admin Withdrawable Balance
                  </span>
                  <span className="text-2xl font-black text-emerald-400 font-mono block">
                    ₹{adminWithdrawableINR.toFixed(2)}
                  </span>
                  <span className="text-[10px] text-gray-400 font-mono block">
                    Earned ₹{totalAdminEarnedINR.toFixed(2)} • Withdrawn ₹
                    {totalAdminWithdrawnINR.toFixed(2)}
                  </span>
                </div>
              </div>

              {/* Admin Bank Account & Instant Withdraw Controls */}
              <div className="pt-3 border-t border-cyan-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-300 shrink-0">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] text-gray-400 font-mono uppercase block">
                      Admin Settlement Destination
                    </span>
                    <span className="text-xs font-bold text-white font-mono truncate block">
                      {adminPayoutAccount?.preferredMethod === "upi" &&
                      adminPayoutAccount?.upiId
                        ? `UPI: ${adminPayoutAccount.upiId}`
                        : adminPayoutAccount?.maskedBankAccount
                        ? `${adminPayoutAccount.maskedBankAccount} (${adminPayoutAccount.ifsc})`
                        : "Not Configured"}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={openSettingsModal}
                    className="px-3 py-2 rounded-xl bg-[#071a24] border border-cyan-500/30 hover:border-cyan-400 text-xs font-bold text-cyan-200 flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>Edit Bank / UPI</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(15);
                      setAdminWithdrawError("");
                      setAdminWithdrawSuccess("");
                      setShowAdminWithdrawModal(true);
                    }}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-600 hover:to-cyan-600 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-lg shadow-emerald-950/50 transition-all cursor-pointer active:scale-95"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {adminTransferMode === "upi"
                        ? "Withdraw to UPI"
                        : "Withdraw to Bank"}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* Middle Card: Host Payout Pool */}
            <div className="md:col-span-6 lg:col-span-3 rounded-2xl bg-[#070e17] border border-[#1b2636] p-5 flex flex-col justify-between">
              <div className="flex items-center gap-2 text-xs text-gray-300 font-medium">
                <div className="w-6 h-6 rounded-lg bg-cyan-500/10 flex items-center justify-center text-cyan-400">
                  <Users className="w-3.5 h-3.5" />
                </div>
                <span className="font-semibold">
                  Host Pool ({providerPct}% Paid / {rewardHostPct}% Reward)
                </span>
              </div>

              <div className="mt-3">
                <span className="text-3xl font-black text-white font-sans block">
                  ₹{liveHostTotal.toFixed(2)}
                </span>
                <span className="text-xs text-gray-400 mt-1 block">
                  Net call settlement share ({periodLabelLower})
                </span>
                <span className="text-[11px] text-pink-300 font-mono mt-1 block">
                  Host Cashouts ({periodLabelLower}): ₹{periodHostWithdrawnINR.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Right Card: Client Deposits & Bank Settlement */}
            <div className="md:col-span-6 lg:col-span-3 rounded-2xl bg-[#070e17] border border-[#1b2636] p-5 flex flex-col justify-between">
              <div className="flex items-center gap-2 text-xs text-gray-300 font-medium">
                <div className="w-6 h-6 rounded-lg bg-cyan-500/10 flex items-center justify-center text-cyan-400">
                  <Wallet className="w-3.5 h-3.5" />
                </div>
                <span className="font-semibold">Gross / Net Deposits</span>
              </div>

              <div className="mt-3">
                <span className="text-3xl font-black text-white font-sans block">
                  ₹{clientDepositGross.toFixed(2)}
                </span>
                <span className="text-xs text-emerald-400 font-mono mt-1 block">
                  Net Bank Settlement: ₹{clientDepositNet.toFixed(2)}
                </span>
                <span className="text-[11px] text-amber-300 font-mono mt-1 block">
                  Payout Fees ({periodLabelLower}): ₹{periodPayoutFeesINR.toFixed(2)}
                </span>
              </div>
            </div>
          </div>

          {/* Compact 3-Column Cashflow Reconciliation Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="rounded-2xl bg-[#070e17] border border-[#1b2636] px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-xs font-bold text-gray-200 block">
                    Reward Fund ({rewardsPct}% Paid Net Only)
                  </span>
                  <span className="text-[11px] text-gray-400 block">
                    Available: ₹{liveRewardFundAvailable.toFixed(2)} • 0% loop on reward spend
                  </span>
                </div>
              </div>
              <span className="text-lg font-black text-amber-300 font-mono shrink-0">
                ₹{liveRewardFundTotal.toFixed(2)}
              </span>
            </div>

            <div className="rounded-2xl bg-[#070e17] border border-[#1b2636] px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-xs font-bold text-gray-200 block">
                    Cashfree PG + Payout Fees ({periodLabel})
                  </span>
                  <span className="text-[11px] text-gray-400 block">
                    PG: ₹{liveCashfreeFeesTotal.toFixed(2)} • Payouts: ₹
                    {periodPayoutFeesINR.toFixed(2)}
                  </span>
                </div>
              </div>
              <span className="text-lg font-black text-cyan-300 font-mono shrink-0">
                ₹{(liveCashfreeFeesTotal + periodPayoutFeesINR).toFixed(2)}
              </span>
            </div>

            <div className="rounded-2xl bg-[#070e17] border border-[#1b2636] px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
                  <Wallet className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-xs font-bold text-gray-200 block">
                    Unspent Wallet Liability
                  </span>
                  <span className="text-[11px] text-gray-400 block">
                    Admin Pending: ₹{totalAdminPendingWithdrawINR.toFixed(2)}
                    {settlementVarianceINR !== 0
                      ? ` • Fee Var: ₹${settlementVarianceINR.toFixed(2)}`
                      : ""}
                    {unrecoveredRefundsINR > 0
                      ? ` • Unrec. Refunds: ₹${unrecoveredRefundsINR.toFixed(2)}`
                      : ""}
                  </span>
                </div>
              </div>
              <span className="text-lg font-black text-emerald-300 font-mono shrink-0">
                ₹{unspentWalletLiability.toFixed(2)}
              </span>
            </div>
          </div>
        </div>

        {/* SECTION SWITCHER TABS (4 CARDS) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(12);
              setActiveTab("my_income");
            }}
            className={`p-4 rounded-2xl border-2 transition-all cursor-pointer text-left flex flex-col justify-center ${
              activeTab === "my_income"
                ? "bg-[#05151c] border-cyan-400 shadow-[0_0_25px_rgba(6,182,212,0.2)] text-white"
                : "bg-[#070e17] border-[#182332] hover:border-gray-700 text-gray-400"
            }`}
          >
            <span
              className={`text-[11px] font-mono uppercase font-black tracking-wider ${
                activeTab === "my_income" ? "text-cyan-400" : "text-gray-400"
              }`}
            >
              SECTION 1
            </span>
            <h3 className="text-base font-black text-white mt-1">My Income</h3>
            <span
              className={`text-xs font-medium mt-0.5 ${
                activeTab === "my_income" ? "text-cyan-400" : "text-gray-400"
              }`}
            >
              (Admin Share)
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(12);
              setActiveTab("host_income");
            }}
            className={`p-4 rounded-2xl border-2 transition-all cursor-pointer text-left flex flex-col justify-center ${
              activeTab === "host_income"
                ? "bg-[#05151c] border-cyan-400 shadow-[0_0_25px_rgba(6,182,212,0.2)] text-white"
                : "bg-[#070e17] border-[#182332] hover:border-gray-700 text-gray-400"
            }`}
          >
            <span
              className={`text-[11px] font-mono uppercase font-black tracking-wider ${
                activeTab === "host_income" ? "text-cyan-400" : "text-gray-400"
              }`}
            >
              SECTION 2
            </span>
            <h3 className="text-base font-black text-white mt-1">
              Service Host (Lady) Income
            </h3>
            <span
              className={`text-xs font-medium mt-0.5 ${
                activeTab === "host_income" ? "text-cyan-400" : "text-gray-400"
              }`}
            >
              (Host Pool)
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(12);
              setActiveTab("deposit_income");
            }}
            className={`p-4 rounded-2xl border-2 transition-all cursor-pointer text-left flex flex-col justify-center ${
              activeTab === "deposit_income"
                ? "bg-[#05151c] border-cyan-400 shadow-[0_0_25px_rgba(6,182,212,0.2)] text-white"
                : "bg-[#070e17] border-[#182332] hover:border-gray-700 text-gray-400"
            }`}
          >
            <span
              className={`text-[11px] font-mono uppercase font-black tracking-wider ${
                activeTab === "deposit_income" ? "text-cyan-400" : "text-gray-400"
              }`}
            >
              SECTION 3
            </span>
            <h3 className="text-base font-black text-white mt-1">
              Client Deposit Income
            </h3>
            <span className="text-xs font-medium mt-0.5 text-gray-400">
              (Cashfree PG Orders)
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(12);
              setActiveTab("payouts_ledger");
            }}
            className={`p-4 rounded-2xl border-2 transition-all cursor-pointer text-left flex flex-col justify-center relative ${
              activeTab === "payouts_ledger"
                ? "bg-[#05151c] border-emerald-400 shadow-[0_0_25px_rgba(16,185,129,0.2)] text-white"
                : "bg-[#070e17] border-[#182332] hover:border-gray-700 text-gray-400"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-[11px] font-mono uppercase font-black tracking-wider ${
                  activeTab === "payouts_ledger" ? "text-emerald-400" : "text-gray-400"
                }`}
              >
                SECTION 4
              </span>
              {pendingReviewCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black">
                  {pendingReviewCount} REVIEW
                </span>
              )}
            </div>
            <h3 className="text-base font-black text-white mt-1">
              Payouts &amp; Instant Transfers
            </h3>
            <span
              className={`text-xs font-medium mt-0.5 ${
                activeTab === "payouts_ledger" ? "text-emerald-400" : "text-gray-400"
              }`}
            >
              (Cashfree Payouts V2)
            </span>
          </button>
        </div>

        {/* TAB 1: MY INCOME */}
        {activeTab === "my_income" && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-xs font-black text-white uppercase tracking-wider font-mono flex items-center gap-1.5">
                  <span>REGISTERED HOSTS</span>
                  <span className="text-cyan-400">•</span>
                  <span>ACTIVE CALLS &amp; EARNINGS ({periodLabelUpper})</span>
                </h3>

                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-emerald-500/40 bg-emerald-950/20 text-emerald-400 text-xs font-mono font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>
                    {activeHostsList.length} ACTIVE • {periodLabelUpper}
                  </span>
                </span>
              </div>

              <button
                type="button"
                onClick={() => setShowInactiveHosts((prev) => !prev)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#08101a] border border-[#1b2636] hover:border-gray-600 text-xs font-medium text-gray-300 hover:text-white transition-all cursor-pointer self-start sm:self-auto"
              >
                <User className="w-4 h-4 text-gray-400" />
                <span>
                  {showInactiveHosts
                    ? "Hide Inactive Hosts"
                    : `Show Inactive Hosts (${inactiveHostsList.length})`}
                </span>
              </button>
            </div>

            {activeHostsList.length === 0 && (
              <div className="rounded-2xl bg-[#050b13] border border-[#14202e] p-12 text-center flex flex-col items-center justify-center min-h-[220px]">
                <div className="w-16 h-16 rounded-full bg-[#0f1724] border border-[#1c283a] flex items-center justify-center text-gray-500 mb-3.5">
                  <UserX className="w-8 h-8 text-gray-500" />
                </div>
                <h4 className="text-sm font-bold text-gray-200 mb-1">
                  No active hosts served calls ({periodLabelLower}).
                </h4>
                <p className="text-xs text-gray-400 max-w-lg leading-relaxed">
                  When service ladies are on calls, their live earnings and your admin
                  commission share will appear here in real-time.
                </p>
              </div>
            )}

            {activeHostsList.length > 0 && (
              <div className="space-y-3">
                {activeHostsList.map((host) => {
                  const liveCoinsThisHost = Number(
                    host.liveCoins ?? host.coinsEarnedToday ?? 0
                  );
                  const grossRupees = liveCoinsThisHost * coinToRupeeRatio;
                  const netRupees = grossRupees * (1 - cashfreePct / 100);
                  const liveHostCash = Number(
                    host.hostEarnings !== undefined
                      ? host.hostEarnings
                      : netRupees * (providerPct / 100)
                  );
                  const liveOwnerCash = Number(
                    host.ownerEarnings !== undefined
                      ? host.ownerEarnings
                      : netRupees * (platformPct / 100)
                  );

                  return (
                    <div
                      key={host.hostId}
                      className="p-4 sm:p-5 rounded-2xl bg-[#070e17] border border-[#182332] hover:border-cyan-500/40 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="flex items-center gap-3">
                        <div className="relative shrink-0">
                          <img
                            src={resolveAvatarSrc(host.avatar || host.image)}
                            onError={handleAvatarFallback}
                            alt={host.name || "Host"}
                            className="w-12 h-12 rounded-2xl object-cover border border-white/20"
                          />
                          <span
                            className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-[#03060c] ${
                              host.status === "online"
                                ? "bg-emerald-500 animate-pulse"
                                : host.status === "busy"
                                ? "bg-amber-500"
                                : "bg-gray-500"
                            }`}
                          />
                        </div>

                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-base font-bold text-white">{host.name}</h4>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border ${
                                host.status === "online"
                                  ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/30"
                                  : host.status === "busy"
                                  ? "bg-amber-500/20 text-amber-400 border-amber-500/30"
                                  : "bg-gray-800 text-gray-400 border-gray-700"
                              }`}
                            >
                              {host.status}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-xs text-gray-400 font-mono mt-0.5">
                            <span>ID: {host.hostId}</span>
                            <span>•</span>
                            <span>
                              Rates: {videoCoinsPerMin}c/min Video •{" "}
                              {audioCoinsPerMin}c/min Audio
                            </span>
                            <span>•</span>
                            <span className="text-cyan-400">
                              {host.callCount || 0} calls ({periodLabelLower})
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 bg-black/40 p-3 rounded-xl border border-white/5">
                        <div>
                          <span className="text-[10px] text-gray-400 block font-mono">
                            Live Call Coins
                          </span>
                          <span className="text-sm font-black text-amber-400 font-mono flex items-center gap-1">
                            🪙 {liveCoinsThisHost} coins
                          </span>
                        </div>

                        <div className="h-6 w-px bg-white/10 hidden sm:block" />

                        <div>
                          <span className="text-[10px] text-pink-400 block font-mono">
                            Host Share
                          </span>
                          <span className="text-sm font-black text-pink-300 font-mono">
                            ₹{liveHostCash.toFixed(2)}
                          </span>
                        </div>

                        <div className="h-6 w-px bg-white/10 hidden sm:block" />

                        <div>
                          <span className="text-[10px] text-cyan-400 block font-mono">
                            Admin Share
                          </span>
                          <span className="text-base font-black text-cyan-300 font-mono">
                            ₹{liveOwnerCash.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {showInactiveHosts && (
              <div className="mt-6 pt-4 border-t border-[#1b2636] space-y-3">
                <h4 className="text-xs font-mono uppercase font-bold text-gray-400 flex items-center gap-2">
                  <span>Inactive Hosts ({periodLabel}) / Newly Registered Hosts</span>
                  <span className="px-2 py-0.5 rounded-full bg-white/10 text-gray-300 text-[10px]">
                    {inactiveHostsList.length} Hosts
                  </span>
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {inactiveHostsList.map((host) => (
                    <div
                      key={host.hostId}
                      className="p-3.5 rounded-xl bg-[#070e17] border border-[#1b2636] flex items-center justify-between gap-3 opacity-75 hover:opacity-100 transition-opacity"
                    >
                      <div className="flex items-center gap-3">
                        <img
                          src={resolveAvatarSrc(host.avatar || host.image)}
                          onError={handleAvatarFallback}
                          alt={host.name || "Host"}
                          className="w-10 h-10 rounded-xl object-cover grayscale"
                        />
                        <div>
                          <h5 className="text-xs font-bold text-white">{host.name}</h5>
                          <span className="text-[10px] text-gray-400 font-mono">
                            ID: {host.hostId} • Status: {host.status}
                          </span>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono text-gray-500">
                        No calls ({periodLabelLower})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: HOST INCOME */}
        {activeTab === "host_income" && (
          <div className="space-y-4">
            <div className="p-4 sm:p-5 rounded-2xl bg-[#070e17] border border-[#182332] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Hosts Payout Directory
                </h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  Host call earnings ({providerPct}% of Net Settlement) with automatic instant payouts.
                </p>
              </div>
              <span className="text-xl font-black text-pink-400 font-mono">
                Total: ₹{liveHostTotal.toFixed(2)}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {!hostDirectoryList || hostDirectoryList.length === 0 ? (
                <div className="col-span-full rounded-2xl bg-[#050b13] border border-[#14202e] p-12 text-center flex flex-col items-center justify-center min-h-[200px]">
                  <UserX className="w-8 h-8 text-gray-500 mb-2" />
                  <h4 className="text-sm font-bold text-gray-200 mb-1">
                    No registered hosts found in payout ledger
                  </h4>
                  <p className="text-xs text-gray-400">
                    Host earnings will automatically accumulate here once calls are initiated.
                  </p>
                </div>
              ) : (
                hostDirectoryList.map((host) => {
                  const hasBankLinked = Boolean(
                    host.bankDetails?.accountNumber || host.bankAccount
                  );
                  const hasPayoutLinked = Boolean(host.upiId || hasBankLinked);
                  const hostTotalEarned = Number(
                    host.earningsTotal ?? host.totalEarned ?? 0
                  );

                  return (
                    <div
                      key={host._id || host.id || host.hostId}
                      className="p-4 rounded-2xl bg-[#070e17] border border-[#182332] space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <img
                            src={resolveAvatarSrc(host.image || host.avatar)}
                            onError={handleAvatarFallback}
                            alt={host.name || "Host"}
                            className="w-11 h-11 rounded-xl object-cover"
                          />
                          <div>
                            <h4 className="text-sm font-bold text-white">{host.name}</h4>
                            <span className="text-xs text-gray-400 font-mono">
                              {!(host.preferredPayoutMethod === "upi" && host.upiId) &&
                              hasBankLinked
                                ? `Bank: ••••${String(
                                    host.bankDetails?.accountNumber || host.bankAccount
                                  ).slice(-4)} (${host.bankDetails?.ifsc || host.ifsc || ""})`
                                : host.upiId
                                ? `UPI: ${host.upiId}`
                                : "Payout Method Not Linked"}
                            </span>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-pink-500/20 text-pink-300 font-mono text-xs font-bold border border-pink-500/30">
                          ₹{Number(host.earningsPending ?? host.walletBalance ?? 0).toFixed(2)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-xs text-gray-400 border-t border-white/5 pt-2.5 font-mono">
                        <span>Total Earned: ₹{hostTotalEarned.toFixed(2)}</span>
                        <span>
                          {videoCoinsPerMin}c/m Video •{" "}
                          {audioCoinsPerMin}c/m Audio
                        </span>
                        <span
                          className={`font-semibold font-sans ${
                            !hasPayoutLinked
                              ? "text-gray-400"
                              : autoPayoutsPaused
                              ? "text-amber-400"
                              : "text-emerald-400"
                          }`}
                        >
                          {!hasPayoutLinked
                            ? "Not Linked"
                            : autoPayoutsPaused
                            ? "Payouts Paused"
                            : "Auto-Payout Ready"}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB 3: CLIENT DEPOSIT INCOME */}
        {activeTab === "deposit_income" && (
          <div className="space-y-4">
            <div className="p-4 sm:p-5 rounded-2xl bg-[#070e17] border border-[#182332] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white">Client Coin Recharge Inflow</h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  Gross deposits, Cashfree PG fees, and Net Bank Settlement via Cashfree Checkout.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={Boolean(exportingCsvSlug)}
                  onClick={() => handleDownloadCsv("gst-orders", "rosesparke-gst-orders.csv")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{exportingCsvSlug === "gst-orders" ? "Exporting..." : "GST Orders CSV"}</span>
                </button>
                <Link
                  to="/admin/orders"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-200 text-xs font-bold"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>All Orders &amp; Refunds →</span>
                </Link>
                <div className="text-right font-mono pl-2">
                  <span className="text-xl font-black text-emerald-400 block">
                    Gross: ₹{clientDepositGross.toFixed(2)}
                  </span>
                  <span className="text-xs text-cyan-300 block">
                    Net: ₹{clientDepositNet.toFixed(2)}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-[#070e17] border border-[#182332] overflow-hidden">
              <div className="p-4 border-b border-white/10 font-mono text-xs font-bold text-gray-400 grid grid-cols-5">
                <span>ORDER / USER</span>
                <span>PACK</span>
                <span>GROSS / FEE</span>
                <span>NET BANK</span>
                <span className="text-right">STATUS</span>
              </div>
              <div className="divide-y divide-white/5">
                {(incomeData?.depositTransactions || []).length === 0 ? (
                  <div className="p-8 text-center text-gray-500 font-mono text-xs">
                    No client deposit orders processed yet.
                  </div>
                ) : (
                  (incomeData?.depositTransactions || []).map((item) => (
                    <div
                      key={item.id}
                      className="p-4 text-xs font-mono grid grid-cols-5 items-center gap-2"
                    >
                      <div>
                        <span className="text-white font-bold block truncate">{item.user}</span>
                        <span className="text-[10px] text-gray-500 block truncate">{item.id}</span>
                      </div>
                      <span className="text-gray-300">{item.pack}</span>
                      <div>
                        <span className="text-white font-bold block">{item.amount}</span>
                        <span className="text-[10px] text-cyan-400">
                          Fee: ₹{Number(item.gatewayFeeINR || 0).toFixed(2)}
                        </span>
                      </div>
                      <span className="text-emerald-400 font-bold">
                        {item.netAmountINR != null && Number.isFinite(Number(item.netAmountINR))
                          ? `₹${Number(item.netAmountINR).toFixed(2)}`
                          : "Pending"}
                      </span>
                      <span className="text-right">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${getDepositStatusClasses(
                            item.status
                          )}`}
                        >
                          {item.status || "UNKNOWN"}
                        </span>
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: PAYOUTS & INSTANT TRANSFERS */}
        {activeTab === "payouts_ledger" && (
          <div className="space-y-4">

            {/* Dedicated Admin Control: Host Min Cash · Instant Transfer */}
            <HostMinPayoutControlCard
              initialEnabled={hostPayoutMinEnabled}
              initialAmount={hostConfiguredPayoutMinAmount}
              onSaved={() => {
                fetchCoreFinancialData();
              }}
            />

            {/* Pending Admin Review Queue */}
            {pendingReviewPayouts.length > 0 && (
              <div className="rounded-2xl bg-[#130d05] border border-amber-500/40 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-amber-300 font-mono">
                      Pending Admin Review Queue ({pendingReviewPayouts.length})
                    </h3>
                  </div>
                  <span className="text-[11px] text-amber-200/80">
                    Triggered by daily auto-limit or emergency pause
                  </span>
                </div>

                <div className="space-y-2">
                  {pendingReviewPayouts.map((p) => (
                    <div
                      key={p.payoutId}
                      className="p-3 rounded-xl bg-black/40 border border-amber-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-black text-white">
                            {p.hostName} — ₹{Number(p.amount || 0).toFixed(2)}
                          </span>
                          <AdminPayoutStatusBadge status={p.status} refundedAt={p.refundedAt} />
                        </div>
                        <span className="text-[11px] text-gray-400 font-mono block">
                          {p.paymentMethod} • {p.reviewReason || "Admin Review Required"}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={payoutActionBusyId === p.payoutId}
                          onClick={() =>
                            setConfirmFinancialAction({
                              type: "approvePayout",
                              payout: p,
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs cursor-pointer disabled:opacity-50"
                        >
                          {payoutActionBusyId === p.payoutId
                            ? "Processing..."
                            : "Approve & Transfer"}
                        </button>
                        <button
                          type="button"
                          disabled={payoutActionBusyId === p.payoutId}
                          onClick={() =>
                            setConfirmFinancialAction({
                              type: "rejectPayout",
                              payout: p,
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 font-bold text-xs cursor-pointer disabled:opacity-50"
                        >
                          Reject &amp; Refund
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Ledger Header & Filter */}
            <div className="p-4 sm:p-5 rounded-2xl bg-[#070e17] border border-[#182332] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Cashfree Payouts V2 Transfer Ledger
                </h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  Real-time instant withdrawals for Hosts (0% fee deducted) and Admin bank settlements.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                <button
                  type="button"
                  disabled={Boolean(exportingCsvSlug)}
                  onClick={() => handleDownloadCsv("payouts", "rosesparke-payouts.csv")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                  title="Export Host & Admin Payouts CSV"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{exportingCsvSlug === "payouts" ? "Exporting..." : "Payouts CSV"}</span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(exportingCsvSlug)}
                  onClick={() => handleDownloadCsv("tds-report", "rosesparke-tds-report.csv")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/35 text-violet-200 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                  title="Export Host TDS Summary CSV (Sec 194J/194O)"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{exportingCsvSlug === "tds-report" ? "Exporting..." : "TDS Report CSV"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleSyncAllProcessingPayouts}
                  disabled={isSyncingProcessing}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                  title="Check live status of stuck processing payouts with Cashfree Payouts V2"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingProcessing ? "animate-spin" : ""}`} />
                  <span>{isSyncingProcessing ? "Syncing..." : "Sync Processing"}</span>
                </button>

                <div className="flex items-center bg-[#040911] p-1 rounded-xl border border-[#1b2636] text-xs">
                  {[
                    { key: "all", label: "All Transfers" },
                    { key: "host", label: "Hosts" },
                    { key: "admin", label: "Admin" },
                  ].map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => {
                        setPayoutFilter(opt.key);
                        setPayoutPage(1);
                      }}
                      className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                        payoutFilter === opt.key
                          ? "bg-emerald-500 text-slate-950"
                          : "text-gray-400 hover:text-white"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Payouts Table */}
            <div className="rounded-2xl bg-[#070e17] border border-[#182332] overflow-x-auto">
              <div className="min-w-[680px]">
                <div className="p-4 border-b border-white/10 font-mono text-xs font-bold text-gray-400 grid grid-cols-6 gap-2">
                  <span>RECIPIENT</span>
                  <span>DESTINATION</span>
                  <span>AMOUNT</span>
                  <span>ADMIN FEE</span>
                  <span>UTR / REF</span>
                  <span className="text-right">STATUS</span>
                </div>
                <div className="divide-y divide-white/5">
                  {filteredPayouts.length === 0 ? (
                    <div className="p-8 text-center text-gray-500 font-mono text-xs">
                      No instant payout transfers recorded yet.
                    </div>
                  ) : (
                    filteredPayouts.map((p) => (
                      <div
                        key={p.payoutId || p._id}
                        className="p-4 text-xs font-mono grid grid-cols-6 items-center gap-2"
                      >
                        <div>
                          <span className="text-white font-bold block truncate">
                            {p.hostName || (p.recipientType === "admin" ? "Admin" : "Host")}
                          </span>
                          <span className="text-[10px] text-cyan-400 uppercase">
                            {p.recipientType || "host"} • {p.payoutId}
                          </span>
                        </div>
                        <span className="text-gray-300 truncate">{p.paymentMethod}</span>
                        <span className="text-white font-black">
                          ₹{Number(p.amount || 0).toFixed(2)}
                        </span>
                        <span className="text-amber-300">
                          ₹{Number(p.payoutFeeINR || 0).toFixed(2)}
                        </span>
                        <div className="truncate">
                          <span className="text-gray-200 block truncate">
                            {p.utr || "—"}
                          </span>
                          <span className="text-[10px] text-gray-500 block">
                            {formatPayoutTimestamp(p.createdAt)}
                          </span>
                        </div>
                        <div className="text-right space-y-1">
                          <div>
                            <AdminPayoutStatusBadge status={p.status} refundedAt={p.refundedAt} />
                          </div>
                          <div className="flex items-center justify-end gap-1 flex-wrap">
                            {p.status === "processing" && !p.isDevSandbox && (
                              <button
                                type="button"
                                disabled={payoutActionBusyId === p.payoutId}
                                onClick={() => handleSyncSinglePayout(p.payoutId)}
                                className="px-2 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-[10px] font-bold text-cyan-200 cursor-pointer disabled:opacity-50"
                              >
                                {payoutActionBusyId === p.payoutId ? "Checking..." : "Live Sync"}
                              </button>
                            )}
                            {p.status === "pending" && (
                              <button
                                type="button"
                                disabled={payoutActionBusyId === p.payoutId}
                                onClick={() =>
                                  setConfirmFinancialAction({
                                    type: "approvePayout",
                                    payout: p,
                                  })
                                }
                                className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-[10px] font-bold text-emerald-200 cursor-pointer disabled:opacity-50"
                              >
                                Trigger
                              </button>
                            )}
                            {(p.status === "pending" || p.status === "processing") && (
                              <button
                                type="button"
                                disabled={payoutActionBusyId === p.payoutId}
                                onClick={() => {
                                  setManualUtrPayout(p);
                                  setManualUtrValue(p.utr || "");
                                  setManualUtrNotes("");
                                  setManualUtrError("");
                                }}
                                className="px-2 py-0.5 rounded bg-violet-500/20 hover:bg-violet-500/30 border border-violet-500/40 text-[10px] font-bold text-violet-200 cursor-pointer disabled:opacity-50"
                                title="Manually record bank UTR and mark payout completed"
                              >
                                Manual UTR
                              </button>
                            )}
                            {p.status === "failed" && (
                              <button
                                type="button"
                                disabled={payoutActionBusyId === p.payoutId}
                                onClick={() =>
                                  setConfirmFinancialAction({
                                    type: "retryPayout",
                                    payout: p,
                                  })
                                }
                                className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-[10px] font-bold text-amber-200 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                title="Create a fresh Cashfree transfer retrying this failed payout"
                              >
                                <RefreshCw className="w-2.5 h-2.5" />
                                <span>Retry</span>
                              </button>
                            )}
                            {p.status === "completed" && (
                              <button
                                type="button"
                                disabled={payoutActionBusyId === p.payoutId}
                                onClick={() =>
                                  setConfirmFinancialAction({
                                    type: "reversePayout",
                                    payout: p,
                                  })
                                }
                                className="px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-[10px] font-bold text-rose-300 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                title="Reverse completed payout and restore recipient balance"
                              >
                                <RotateCcw className="w-2.5 h-2.5" />
                                <span>Reverse</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
              {payoutMeta.totalPages > 1 && (
                <div className="p-3.5 border-t border-white/10 flex items-center justify-between text-xs font-mono text-gray-400">
                  <span>
                    Page {payoutMeta.page} of {payoutMeta.totalPages} ({payoutMeta.total} total transfers)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={payoutPage <= 1}
                      onClick={() => setPayoutPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-white disabled:opacity-40 cursor-pointer"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={!payoutMeta.hasMore && payoutPage >= payoutMeta.totalPages}
                      onClick={() => setPayoutPage((p) => p + 1)}
                      className="px-3 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-white disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ADMIN INSTANT WITHDRAWAL MODAL */}
      {showAdminWithdrawModal && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onMouseDown={(event) => {
            if (!isWithdrawingAdmin && event.target === event.currentTarget) {
              setShowAdminWithdrawModal(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-withdraw-title"
            className="max-w-sm w-full bg-[#070e17] border border-emerald-500/40 rounded-3xl p-5 shadow-2xl relative space-y-4"
          >
            <button
              type="button"
              disabled={isWithdrawingAdmin}
              onClick={() => setShowAdminWithdrawModal(false)}
              aria-label="Close withdrawal modal"
              className="absolute top-4 right-4 w-7 h-7 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white disabled:opacity-50 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2.5 pr-7">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 flex items-center justify-center">
                <Send className="w-4 h-4" />
              </div>
              <div>
                <h3 id="admin-withdraw-title" className="text-base font-black text-white">
                  Withdraw Admin Earnings
                </h3>
                <p className="text-[11px] text-gray-400">
                  {adminTransferMode === "upi"
                    ? "Instant Cashfree Payouts V2 UPI Transfer"
                    : "Instant Cashfree Payouts V2 Bank Transfer"}
                </p>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-[#040911] border border-white/10 space-y-1">
              <span className="text-[10px] text-gray-400 uppercase font-mono block">
                Destination Account
              </span>
              <div className="flex items-center justify-between gap-2 text-xs font-mono">
                <span className="text-white font-bold truncate">
                  {adminPayoutAccount?.preferredMethod === "upi" && adminPayoutAccount?.upiId
                    ? adminPayoutAccount.upiId
                    : adminPayoutAccount?.maskedBankAccount
                    ? `${adminPayoutAccount.maskedBankAccount} (${adminPayoutAccount.ifsc})`
                    : "Not Configured"}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowAdminWithdrawModal(false);
                    openSettingsModal();
                  }}
                  className="text-cyan-400 underline font-bold shrink-0"
                >
                  Edit
                </button>
              </div>
            </div>

            {adminWithdrawError && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{adminWithdrawError}</span>
              </div>
            )}

            {adminWithdrawSuccess && (
              <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>{adminWithdrawSuccess}</span>
              </div>
            )}

            <form onSubmit={handleAdminWithdrawSubmit} className="space-y-3">
              <div>
                <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                  Amount (in ₹, min ₹{adminMinWithdraw}) *
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 font-bold text-sm">
                    ₹
                  </span>
                  <input
                    type="number"
                    min={adminMinWithdraw}
                    max={maxAdminWithdrawable}
                    step="1"
                    placeholder={`Enter amount (min ₹${adminMinWithdraw})`}
                    value={adminWithdrawAmount}
                    onChange={(e) => {
                      setAdminWithdrawAmount(e.target.value);
                      setAdminWithdrawError("");
                    }}
                    disabled={isWithdrawingAdmin}
                    required
                    className="w-full bg-[#040911] border border-white/15 focus:border-emerald-400 rounded-xl pl-8 pr-3 py-2 text-sm text-white placeholder-gray-500 outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                {[100, 500, 1000]
                  .filter((v, i, arr) => v >= adminMinWithdraw && v <= maxAdminWithdrawable && arr.indexOf(v) === i)
                  .map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setAdminWithdrawAmount(String(val))}
                      className="flex-1 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold text-gray-300 border border-white/10"
                    >
                      ₹{val}
                    </button>
                  ))}
                <button
                  type="button"
                  disabled={maxAdminWithdrawable < adminMinWithdraw}
                  onClick={() => setAdminWithdrawAmount(String(maxAdminWithdrawable))}
                  className="flex-1 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-xs font-bold text-emerald-300 border border-emerald-500/40 disabled:opacity-40"
                >
                  Max
                </button>
              </div>

              <div className="text-[11px] text-gray-400 space-y-1">
                <div className="flex items-center justify-between">
                  <span>Available Ledger Balance:</span>
                  <span className="font-bold text-emerald-400 font-mono">
                    ₹{adminWithdrawableINR.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Max Safe Withdraw ({adminTransferMode.toUpperCase()}):</span>
                  <span className="font-bold text-cyan-300 font-mono">
                    ₹{maxAdminWithdrawable} (est. fee ₹{estimatedAdminTransferFeeINR.toFixed(2)})
                  </span>
                </div>
              </div>
              <p className="text-[10px] text-gray-500">
                Note: Cashfree {adminTransferMode.toUpperCase()} transfer fee (~₹
                {estimatedAdminTransferFeeINR.toFixed(2)}) is reserved automatically from your available balance.
              </p>

              <button
                type="submit"
                disabled={
                  isWithdrawingAdmin ||
                  !hasAdminDestination ||
                  maxAdminWithdrawable < adminMinWithdraw
                }
                className="w-full py-2.5 rounded-full bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-600 hover:to-cyan-600 text-slate-950 font-black text-xs shadow-lg active:scale-95 transition-all disabled:opacity-40 cursor-pointer"
              >
                {isWithdrawingAdmin
                  ? "Transferring..."
                  : adminTransferMode === "upi"
                  ? "Confirm UPI Transfer"
                  : "Confirm Bank Transfer"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ADMIN PAYOUT SETTINGS MODAL */}
      {showSettingsModal && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onMouseDown={(event) => {
            if (!isSavingSettings && event.target === event.currentTarget) {
              setShowSettingsModal(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-settings-title"
            className="max-w-sm w-full bg-[#070e17] border border-cyan-500/40 rounded-3xl p-5 shadow-2xl relative space-y-4"
          >
            <button
              type="button"
              disabled={isSavingSettings}
              onClick={() => setShowSettingsModal(false)}
              aria-label="Close payout settings"
              className="absolute top-4 right-4 w-7 h-7 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white disabled:opacity-50 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div>
              <h3 id="admin-settings-title" className="text-base font-black text-white">
                Admin Payout Settings
              </h3>
              <p className="text-[11px] text-gray-400">
                Configure bank account or UPI ID for Admin settlements.
              </p>
            </div>

            {settingsError && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{settingsError}</span>
              </div>
            )}

            {settingsSuccess && (
              <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                <span>{settingsSuccess}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 p-1 bg-white/5 rounded-2xl border border-white/10">
              <button
                type="button"
                onClick={() => setSettingsMethod("bank")}
                className={`py-1.5 rounded-xl text-xs font-bold ${
                  settingsMethod === "bank"
                    ? "bg-cyan-600 text-white"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                Bank Account
              </button>
              <button
                type="button"
                onClick={() => setSettingsMethod("upi")}
                className={`py-1.5 rounded-xl text-xs font-bold ${
                  settingsMethod === "upi"
                    ? "bg-cyan-600 text-white"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                UPI ID
              </button>
            </div>

            <form onSubmit={handleSaveAdminSettings} className="space-y-3">
              <div>
                <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                  Account Holder Name *
                </label>
                <input
                  type="text"
                  value={settingsAccountName}
                  onChange={(e) => setSettingsAccountName(e.target.value)}
                  required
                  className="w-full bg-[#040911] border border-white/15 focus:border-cyan-400 rounded-xl px-3 py-2 text-xs text-white outline-none"
                />
              </div>

              {settingsMethod === "bank" ? (
                <>
                  <div>
                    <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                      Bank Account Number{" "}
                      {adminPayoutAccount?.maskedBankAccount
                        ? `(Current: ${adminPayoutAccount.maskedBankAccount})`
                        : "*"}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder={
                        adminPayoutAccount?.maskedBankAccount
                          ? "Leave blank to keep existing"
                          : "Enter 9-18 digit account number"
                      }
                      value={settingsBankAccount}
                      onChange={(e) => setSettingsBankAccount(e.target.value)}
                      autoComplete="off"
                      className="w-full bg-[#040911] border border-white/15 focus:border-cyan-400 rounded-xl px-3 py-2 text-xs text-white placeholder-gray-500 outline-none font-mono"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                      Bank IFSC Code *
                    </label>
                    <input
                      type="text"
                      maxLength={11}
                      placeholder="e.g., SBIN0001234"
                      value={settingsIfsc}
                      onChange={(e) => setSettingsIfsc(e.target.value.toUpperCase())}
                      required
                      className="w-full bg-[#040911] border border-white/15 focus:border-cyan-400 rounded-xl px-3 py-2 text-xs text-white placeholder-gray-500 outline-none font-mono uppercase"
                    />
                  </div>
                </>
              ) : (
                <div>
                  <label className="text-[11px] font-semibold text-gray-300 block mb-1">
                    UPI ID *
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., admin@okaxis"
                    value={settingsUpiId}
                    onChange={(e) => setSettingsUpiId(e.target.value)}
                    required
                    className="w-full bg-[#040911] border border-white/15 focus:border-cyan-400 rounded-xl px-3 py-2 text-xs text-white placeholder-gray-500 outline-none"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={isSavingSettings}
                className="w-full py-2.5 rounded-full bg-gradient-to-r from-cyan-500 to-emerald-500 text-slate-950 font-black text-xs shadow-lg active:scale-95 transition-all disabled:opacity-40"
              >
                {isSavingSettings ? "Saving..." : "Save Admin Payout Settings"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* FINANCIAL ACTION CONFIRMATION MODAL */}
      {confirmFinancialAction && (
        <div
          className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setConfirmFinancialAction(null);
            }
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="financial-confirm-title"
            className="max-w-md w-full bg-[#070e17] border border-amber-500/40 rounded-3xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
              <h3 id="financial-confirm-title" className="text-base font-black text-white">
                {confirmFinancialAction.type === "approvePayout"
                  ? "Confirm Real-Money Payout Transfer"
                  : confirmFinancialAction.type === "rejectPayout"
                  ? "Confirm Reject & Refund Payout"
                  : confirmFinancialAction.type === "retryPayout"
                  ? "Confirm Retry Failed Payout"
                  : confirmFinancialAction.type === "reversePayout"
                  ? "Confirm Payout Reversal"
                  : confirmFinancialAction.nextPaused
                  ? "Pause All Automatic Host Payouts?"
                  : "Resume Automatic Host Payouts?"}
              </h3>
            </div>

            <p className="text-xs sm:text-sm text-gray-300 leading-relaxed">
              {confirmFinancialAction.type === "approvePayout" ? (
                <>
                  Initiate an immediate Cashfree transfer of{" "}
                  <span className="font-mono font-bold text-emerald-300">
                    ₹{Number(confirmFinancialAction.payout?.amount || 0).toFixed(2)}
                  </span>{" "}
                  to <span className="font-bold text-white">{confirmFinancialAction.payout?.hostName}</span>{" "}
                  via <span className="font-mono">{confirmFinancialAction.payout?.paymentMethod}</span>? This cannot be undone once settled.
                </>
              ) : confirmFinancialAction.type === "rejectPayout" ? (
                <>
                  Reject payout request{" "}
                  <span className="font-mono text-white">{confirmFinancialAction.payout?.payoutId}</span> and
                  refund{" "}
                  <span className="font-mono font-bold text-amber-300">
                    ₹{Number(confirmFinancialAction.payout?.amount || 0).toFixed(2)}
                  </span>{" "}
                  back to <span className="font-bold text-white">{confirmFinancialAction.payout?.hostName}</span>&apos;s
                  wallet?
                </>
              ) : confirmFinancialAction.type === "retryPayout" ? (
                <>
                  Retry failed payout{" "}
                  <span className="font-mono text-white">{confirmFinancialAction.payout?.payoutId}</span>{" "}
                  for{" "}
                  <span className="font-mono font-bold text-amber-300">
                    ₹{Number(confirmFinancialAction.payout?.amount || 0).toFixed(2)}
                  </span>{" "}
                  to <span className="font-bold text-white">{confirmFinancialAction.payout?.hostName}</span>?
                  A fresh Cashfree transfer ID will be created and the refunded balance will be re-debited atomically.
                </>
              ) : confirmFinancialAction.type === "reversePayout" ? (
                <>
                  Mark completed payout{" "}
                  <span className="font-mono text-white">{confirmFinancialAction.payout?.payoutId}</span>{" "}
                  (<span className="font-mono font-bold text-rose-300">₹{Number(confirmFinancialAction.payout?.amount || 0).toFixed(2)}</span>)
                  as REVERSED? This restores the exact amount to the recipient&apos;s balance and updates the Platform Ledger. Only use this if the bank returned the funds.
                </>
              ) : confirmFinancialAction.nextPaused ? (
                "Enabling Emergency Pause will halt instant host payouts and queue all new withdrawal requests for manual Admin review."
              ) : (
                "Resuming Automatic Payouts will immediately allow eligible host withdrawals to transfer automatically via Cashfree Payouts V2."
              )}
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmFinancialAction(null)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-gray-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmFinancialAction}
                className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${
                  confirmFinancialAction.type === "approvePayout" ||
                  confirmFinancialAction.type === "retryPayout"
                    ? "bg-emerald-500 hover:bg-emerald-600 text-slate-950"
                    : confirmFinancialAction.type === "rejectPayout" ||
                      confirmFinancialAction.type === "reversePayout"
                    ? "bg-rose-600 hover:bg-rose-500 text-white"
                    : confirmFinancialAction.nextPaused
                    ? "bg-rose-600 hover:bg-rose-500 text-white"
                    : "bg-emerald-500 hover:bg-emerald-600 text-slate-950"
                }`}
              >
                {confirmFinancialAction.type === "approvePayout"
                  ? "Yes, Approve & Transfer"
                  : confirmFinancialAction.type === "rejectPayout"
                  ? "Yes, Reject & Refund"
                  : confirmFinancialAction.type === "retryPayout"
                  ? "Yes, Retry Transfer"
                  : confirmFinancialAction.type === "reversePayout"
                  ? "Yes, Reverse Payout"
                  : confirmFinancialAction.nextPaused
                  ? "Yes, Pause Payouts"
                  : "Yes, Resume Payouts"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MANUAL UTR COMPLETION MODAL */}
      {manualUtrPayout && (
        <div
          className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onMouseDown={(event) => {
            if (!payoutActionBusyId && event.target === event.currentTarget) {
              setManualUtrPayout(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="manual-utr-title"
            className="max-w-md w-full bg-[#070e17] border border-violet-500/40 rounded-3xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 id="manual-utr-title" className="text-base font-black text-white">
                Manual UTR Payout Completion
              </h3>
              <button
                type="button"
                onClick={() => setManualUtrPayout(null)}
                className="p-1 text-gray-400 hover:text-white cursor-pointer"
                aria-label="Close manual UTR modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-gray-300 leading-relaxed">
              Mark payout <span className="font-mono text-white">{manualUtrPayout.payoutId}</span> (
              <span className="font-mono font-bold text-emerald-300">
                ₹{Number(manualUtrPayout.amount || 0).toFixed(2)}
              </span>{" "}
              to <span className="font-bold text-white">{manualUtrPayout.hostName}</span>) as{" "}
              <span className="text-emerald-300 font-bold">COMPLETED</span> using a verified bank UTR.
            </p>

            {manualUtrError && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs">
                {manualUtrError}
              </div>
            )}

            <form onSubmit={handleManualUtrSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  Bank UTR / Transaction Reference *
                </label>
                <input
                  type="text"
                  required
                  minLength={4}
                  maxLength={64}
                  placeholder="e.g., 428917391042"
                  value={manualUtrValue}
                  onChange={(e) => setManualUtrValue(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#040911] border border-white/15 focus:border-violet-400 text-sm text-white font-mono outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">
                  Admin Notes (Optional)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  placeholder="e.g., Settled manually via NEFT/IMPS"
                  value={manualUtrNotes}
                  onChange={(e) => setManualUtrNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#040911] border border-white/15 focus:border-violet-400 text-xs text-white outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setManualUtrPayout(null)}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-gray-200 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(payoutActionBusyId)}
                  className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                >
                  {payoutActionBusyId ? "Saving..." : "Mark Completed"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Official Call Timing & Revenue Breakdown Benchmarks */}
      <div className="mt-8">
        <CallTimingSection />
      </div>

      {/* Footer */}
      <footer className="mt-8 py-4 border-t border-white/5 text-center text-xs text-gray-500">
        RoseSparke Real-Time Income Architecture • Paid Net Split ({providerPct}% Host •{" "}
        {platformPct}% Admin •{" "}
        {rewardsPct}% Rewards after Exact Cashfree PG Fees) • Reward Spend Split ({rewardHostPct}% Host • {rewardAdminPct}% Admin • 0% Loop) • Per-Second Billing
      </footer>
    </div>
  );
}

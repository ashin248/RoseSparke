/**
 * RoseSparke Host Payouts Hook
 * Handles backend-authoritative instant withdrawals, real-time Socket.IO payout updates,
 * payout history synchronization, and bank/UPI payment method configurations.
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { triggerHaptic } from "../../utils/haptics";
import { playCoinPurchaseSound } from "../../utils/soundEffects";
import hostApi from "../../services/host/hostApi";
import hostSocket from "../../services/host/hostSocket";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";
import {
  IFSC_REGEX,
  BANK_ACCOUNT_REGEX,
  UPI_VPA_REGEX,
} from "../../utils/payoutValidation";

const formatPayoutForCard = (p) => {
  if (!p) return null;
  return {
    id: p.payoutId || p._id || p.id,
    payoutId: p.payoutId || p._id || p.id,
    amount: p.amount,
    method: p.paymentMethod || "UPI",
    status: p.status || "pending",
    utr: p.utr || null,
    failureReason: p.failureReason || null,
    requiresAdminReview: Boolean(p.requiresAdminReview),
    reviewReason: p.reviewReason || null,
    refundedAt: p.refundedAt || null,
    isDevSandbox: Boolean(p.isDevSandbox),
    createdAt: p.createdAt || null,
    time: p.createdAt
      ? new Date(p.createdAt).toLocaleString([], {
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "Just now",
  };
};

export function useHostPayouts({
  activeHost,
  hostWithdraw,
  updateHostProfile,
  syncHostBalance,
  setCurrentHost,
} = {}) {
  const storeConfig = useRoseSparkeStore();
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawMethod, setWithdrawMethod] = useState("bank");
  const [withdrawError, setWithdrawError] = useState("");
  const [isSubmittingPayout, setIsSubmittingPayout] = useState(false);
  const [activePayoutRequest, setActivePayoutRequest] = useState(null);
  const [payoutHistory, setPayoutHistory] = useState([]);
  const [payoutMinAmount, setPayoutMinAmount] = useState(() => Number(storeConfig?.payoutMinAmount) || 0);
  const [dailyAutoLimitINR, setDailyAutoLimitINR] = useState(() => Number(storeConfig?.dailyAutoLimitINR) || 0);
  const [todayWithdrawnINR, setTodayWithdrawnINR] = useState(0);
  const [autoPayoutsPaused, setAutoPayoutsPaused] = useState(false);
  const [autoPayoutsPausedReason, setAutoPayoutsPausedReason] = useState("");
  const [isLoadingPayouts, setIsLoadingPayouts] = useState(false);
  const [isUnlinkingPayout, setIsUnlinkingPayout] = useState(false);

  const [showEditPayoutModal, setShowEditPayoutModal] = useState(false);
  const [payoutFormMethod, setPayoutFormMethod] = useState("upi");
  const [editGpayNumber, setEditGpayNumber] = useState("");
  const [editBankAccount, setEditBankAccount] = useState("");
  const [editIfsc, setEditIfsc] = useState("");
  const [editAccountName, setEditAccountName] = useState("");
  const [payoutSaveSuccess, setPayoutSaveSuccess] = useState(false);
  const [payoutSaveError, setPayoutSaveError] = useState("");
  const [isSavingPayout, setIsSavingPayout] = useState(false);

  const isSubmittingPayoutRef = useRef(false);
  const isSavingPayoutRef = useRef(false);
  const saveModalTimeoutRef = useRef(null);
  const activeHostRef = useRef(activeHost);
  activeHostRef.current = activeHost;
  const syncHostBalanceRef = useRef(syncHostBalance);
  syncHostBalanceRef.current = syncHostBalance;
  const setCurrentHostRef = useRef(setCurrentHost);
  setCurrentHostRef.current = setCurrentHost;
  const prevShowEditModalRef = useRef(false);
  const prevHostIdRef = useRef(null);

  useEffect(() => {
    return () => {
      if (saveModalTimeoutRef.current) {
        clearTimeout(saveModalTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!showEditPayoutModal && saveModalTimeoutRef.current) {
      clearTimeout(saveModalTimeoutRef.current);
      saveModalTimeoutRef.current = null;
    }
  }, [showEditPayoutModal]);

  useEffect(() => {
      if (Number(storeConfig?.payoutMinAmount) > 0) {
        setPayoutMinAmount(Number(storeConfig.payoutMinAmount));
      }
      if (
        storeConfig?.dailyAutoLimitINR !== undefined &&
        storeConfig?.dailyAutoLimitINR !== null &&
        Number.isFinite(Number(storeConfig.dailyAutoLimitINR))
      ) {
        setDailyAutoLimitINR(Number(storeConfig.dailyAutoLimitINR));
      }
  }, [storeConfig?.payoutMinAmount, storeConfig?.dailyAutoLimitINR]);

  // Load Host payout history (and optionally live Cashfree sync + balance/profile refresh)
  const refreshHostPayouts = useCallback(
    async (hostId, { includeDashboard = false, sync = false } = {}) => {
      if (!hostId) return;
      setIsLoadingPayouts(true);
      try {
        const [payoutsRes, dashRes] = await Promise.all([
          hostApi.getPayouts(hostId, { sync }).catch(() => null),
          includeDashboard
            ? hostApi.getHostDashboard(hostId).catch(() => null)
            : Promise.resolve(null),
        ]);

        if (payoutsRes?.success && Array.isArray(payoutsRes.payouts)) {
          const formatted = payoutsRes.payouts.map(formatPayoutForCard).filter(Boolean);
          setPayoutHistory(formatted);
          setActivePayoutRequest(formatted.length > 0 ? formatted[0] : null);
          if (typeof payoutsRes.walletBalance === "number") {
            syncHostBalanceRef.current?.(hostId, payoutsRes.walletBalance);
          }
          if (Number.isFinite(Number(payoutsRes.payoutMinAmount))) {
            setPayoutMinAmount(Number(payoutsRes.payoutMinAmount));
          }
          if (Number.isFinite(Number(payoutsRes.dailyAutoLimitINR))) {
            setDailyAutoLimitINR(Number(payoutsRes.dailyAutoLimitINR));
          }
          if (Number.isFinite(Number(payoutsRes.todayWithdrawnINR))) {
            setTodayWithdrawnINR(Number(payoutsRes.todayWithdrawnINR));
          }
          setAutoPayoutsPaused(Boolean(payoutsRes.autoPayoutsPaused));
          setAutoPayoutsPausedReason(String(payoutsRes.autoPayoutsPausedReason || ""));
          if (payoutsRes.preferredPayoutMethod !== undefined) {
            setCurrentHostRef.current?.((prev) =>
              prev && String(prev.id) === String(hostId)
                ? { ...prev, preferredPayoutMethod: payoutsRes.preferredPayoutMethod }
                : prev
            );
          }
        }

      if (dashRes?.success && dashRes.host) {
        if (typeof dashRes.host.walletBalance === "number") {
          syncHostBalanceRef.current?.(hostId, dashRes.host.walletBalance);
        }
        setCurrentHostRef.current?.((prev) =>
          prev && String(prev.id) === String(hostId)
            ? {
                ...prev,
                phone: dashRes.host.phone ?? prev.phone,
                upiId: dashRes.host.upiId ?? prev.upiId,
                gpayNumber: dashRes.host.gpayNumber ?? prev.gpayNumber,
                bankAccount: dashRes.host.bankAccount ?? prev.bankAccount,
                bankAccountLast4: dashRes.host.bankAccountLast4 ?? prev.bankAccountLast4,
                bankAccountName: dashRes.host.bankAccountName ?? prev.bankAccountName,
                ifsc: dashRes.host.ifsc ?? prev.ifsc,
                preferredPayoutMethod:
                  dashRes.host.preferredPayoutMethod ??
                  payoutsRes?.preferredPayoutMethod ??
                  prev.preferredPayoutMethod ??
                  "",
              }
            : prev
        );
        if (Number.isFinite(Number(dashRes.payoutMinAmount))) {
          setPayoutMinAmount(Number(dashRes.payoutMinAmount));
        }
      }
    } finally {
      setIsLoadingPayouts(false);
    }
  }, []);

  useEffect(() => {
    const hostId = activeHost?.id;
    if (!hostId) {
      setPayoutHistory([]);
      setActivePayoutRequest(null);
      return;
    }

    refreshHostPayouts(hostId);

    const unsubPayout = hostSocket.subscribePayoutUpdated((data) => {
      if (!data) return;
      const evtHostId = data.hostId ? String(data.hostId) : null;
      if (evtHostId && evtHostId !== String(hostId)) return;

      if (typeof data.remainingBalance === "number") {
        syncHostBalanceRef.current?.(hostId, data.remainingBalance);
      }

      if (data.payout) {
        const card = formatPayoutForCard(data.payout);
        if (card) {
          setActivePayoutRequest(card);
          setPayoutHistory((prev) => [
            card,
            ...prev.filter((item) => item.payoutId !== card.payoutId),
          ]);
        }
      }
    });

    return () => {
      unsubPayout();
    };
  }, [activeHost?.id, refreshHostPayouts]);

  // Initialize chosen withdrawal destination whenever withdraw modal opens
  useEffect(() => {
    if (!showWithdrawModal || !activeHostRef.current) return;
    const host = activeHostRef.current;
    const hasBank = Boolean(String(host.bankAccount || "").trim());
    const hasUpi = Boolean(
      String(
        host.upiId ||
          (UPI_VPA_REGEX.test(String(host.gpayNumber || "").trim()) ? host.gpayNumber : "")
      ).trim()
    );
    if (host.preferredPayoutMethod === "upi" && hasUpi) {
      setWithdrawMethod("upi");
    } else if (host.preferredPayoutMethod === "bank" && hasBank) {
      setWithdrawMethod("bank");
    } else if (hasBank) {
      setWithdrawMethod("bank");
    } else if (hasUpi) {
      setWithdrawMethod("upi");
    }
  }, [showWithdrawModal]);

  // Sync payout form inputs only when the edit modal opens or activeHost.id changes
  useEffect(() => {
    const currentHostId = activeHostRef.current?.id || null;
    const modalOpened = showEditPayoutModal && !prevShowEditModalRef.current;
    const hostChanged = currentHostId !== prevHostIdRef.current;

    if ((modalOpened || (showEditPayoutModal && hostChanged)) && activeHostRef.current) {
      const host = activeHostRef.current;
      const savedUpi = host.upiId || (UPI_VPA_REGEX.test(String(host.gpayNumber || "")) ? host.gpayNumber : "");
      setEditGpayNumber(savedUpi || "");
      // Never pre-fill plaintext account numbers in DOM inputs; leave blank unless replacing
      setEditBankAccount("");
      setEditIfsc(host.ifsc || "");
      setEditAccountName(host.bankAccountName || host.bankDetails?.accountName || host.name || "");
      const prefMethod =
        host.preferredPayoutMethod === "upi" || host.preferredPayoutMethod === "bank"
          ? host.preferredPayoutMethod
          : String(host.bankAccount || "").trim()
          ? "bank"
          : "upi";
      setPayoutFormMethod(prefMethod);
      setPayoutSaveError("");
      setPayoutSaveSuccess(false);
    }

    prevShowEditModalRef.current = showEditPayoutModal;
    prevHostIdRef.current = currentHostId;
  }, [showEditPayoutModal, activeHost?.id]);

  // Request Payout Submit
  const handleRequestPayoutSubmit = useCallback(
    async (e) => {
      if (e) e.preventDefault();
      if (isSubmittingPayoutRef.current) return;

      setWithdrawError("");

      const bankAccount = String(activeHost?.bankAccount || "").trim();
      const upiVpa = String(
        activeHost?.upiId ||
          (UPI_VPA_REGEX.test(String(activeHost?.gpayNumber || ""))
            ? activeHost.gpayNumber
            : "")
      ).trim();

      if (!bankAccount && !upiVpa) {
        setWithdrawError(
          "Please link your Bank Account + IFSC or a valid UPI ID (e.g., name@okaxis) before withdrawing."
        );
        triggerHaptic(20);
        return;
      }

      const trimmedAmount = String(withdrawAmount ?? "").trim();
      const requestedNum = Number(trimmedAmount);
      const balance = Number(activeHost?.walletBalance) || 0;

      if (!trimmedAmount || !Number.isFinite(requestedNum) || requestedNum <= 0) {
        setWithdrawError("Please enter a valid amount to request.");
        triggerHaptic(20);
        return;
      }

      if (!Number.isInteger(requestedNum)) {
        setWithdrawError("Please enter a whole rupee amount.");
        triggerHaptic(20);
        return;
      }

      if (payoutMinAmount > 0 && requestedNum < payoutMinAmount) {
        setWithdrawError(`Minimum withdrawal amount is ₹${payoutMinAmount}.`);
        triggerHaptic(20);
        return;
      }

      if (requestedNum > balance) {
        setWithdrawError(`Amount exceeds available balance of ₹${balance.toFixed(2)}.`);
        triggerHaptic(20);
        return;
      }

      if (!hostWithdraw || !activeHost?.id) {
        setWithdrawError("Withdrawal service unavailable. Please try again.");
        return;
      }

      triggerHaptic([20, 40]);
      // Respect host's selected withdrawal method (Bank vs UPI) when both are linked
      let methodEnum;
      if (withdrawMethod === "upi" && upiVpa) {
        methodEnum = "upi";
      } else if (withdrawMethod === "bank" && bankAccount) {
        methodEnum = "bank";
      } else {
        const preferUpi = activeHost?.preferredPayoutMethod === "upi" && Boolean(upiVpa);
        methodEnum = !preferUpi && bankAccount ? "bank" : "upi";
      }

      isSubmittingPayoutRef.current = true;
      setIsSubmittingPayout(true);

      try {
        const res = await hostWithdraw(activeHost.id, requestedNum, methodEnum);

        if (res?.payout) {
          const card = formatPayoutForCard(res.payout);
          if (card) {
            setActivePayoutRequest(card);
            setPayoutHistory((prev) => [
              card,
              ...prev.filter((item) => item.payoutId !== card.payoutId),
            ]);
          }
        }

        if (res?.success) {
          playCoinPurchaseSound();
          setShowWithdrawModal(false);
          setWithdrawAmount("");
          refreshHostPayouts(activeHost.id, { includeDashboard: true });
        } else {
          setWithdrawError(res?.message || "Failed to process withdrawal request.");
        }
      } catch (err) {
        setWithdrawError(err?.message || "Failed to process withdrawal request.");
      } finally {
        isSubmittingPayoutRef.current = false;
        setIsSubmittingPayout(false);
      }
    },
    [withdrawAmount, withdrawMethod, activeHost, hostWithdraw, payoutMinAmount, refreshHostPayouts]
  );

  // Unlink a saved Bank Account or UPI ID
  const handleUnlinkPayoutMethod = useCallback(
    async (method) => {
      if (!updateHostProfile || !activeHost?.id || isUnlinkingPayout) {
        return { success: false, message: "Unable to update payout details right now." };
      }
      const target = method === "bank" ? "bank" : "upi";
      triggerHaptic(15);
      setPayoutSaveError("");
      setPayoutSaveSuccess(false);
      setIsUnlinkingPayout(true);
      try {
        const res = await updateHostProfile(
          activeHost.id,
          target === "bank" ? { unlinkBank: true } : { unlinkUpi: true }
        );
        if (res?.success === false) {
          setPayoutSaveError(res.message || `Failed to unlink ${target.toUpperCase()} details.`);
          return res;
        }
        if (target === "bank") {
          setEditBankAccount("");
          setEditIfsc("");
          setEditAccountName(activeHost?.name || "");
        } else {
          setEditGpayNumber("");
        }
        setPayoutSaveSuccess(true);
        if (saveModalTimeoutRef.current) clearTimeout(saveModalTimeoutRef.current);
        saveModalTimeoutRef.current = setTimeout(() => {
          setPayoutSaveSuccess(false);
          saveModalTimeoutRef.current = null;
        }, 1800);
        return { success: true };
      } catch (err) {
        const msg = err?.message || `Failed to unlink ${target.toUpperCase()} details.`;
        setPayoutSaveError(msg);
        return { success: false, message: msg };
      } finally {
        setIsUnlinkingPayout(false);
      }
    },
    [activeHost?.id, activeHost?.name, updateHostProfile, isUnlinkingPayout]
  );

  // Save Updated Payout Details
  const handleSavePayoutDetails = useCallback(
    async (e) => {
      if (e) e.preventDefault();
      if (isSavingPayoutRef.current) return;

      triggerHaptic(15);
      setPayoutSaveError("");
      setPayoutSaveSuccess(false);

      if (!updateHostProfile || !activeHost?.id) {
        setPayoutSaveError("Unable to save payout details right now. Please try again.");
        return;
      }

      let payload;
      if (payoutFormMethod === "upi") {
        const cleanUpi = editGpayNumber.trim();
        if (!UPI_VPA_REGEX.test(cleanUpi)) {
          setPayoutSaveError("Please enter a valid UPI ID (e.g., yourname@okicici or mobile@ybl).");
          triggerHaptic(20);
          return;
        }
        // Preserve any saved bank account while setting UPI as the preferred destination
        payload = {
          upiId: cleanUpi,
          gpayNumber: cleanUpi,
          preferredPayoutMethod: "upi",
        };
      } else {
        const cleanAccount = editBankAccount.trim();
        const hasSavedBankAccount = Boolean(String(activeHost?.bankAccount || "").trim());
        const cleanIfsc = editIfsc.trim().toUpperCase();
        const cleanAccountName = editAccountName.trim() || activeHost?.name || "Host";

        if (cleanAccount) {
          if (!BANK_ACCOUNT_REGEX.test(cleanAccount)) {
            setPayoutSaveError("Bank account number must be 9 to 18 digits.");
            triggerHaptic(20);
            return;
          }
        } else if (!hasSavedBankAccount) {
          setPayoutSaveError("Bank account number must be 9 to 18 digits.");
          triggerHaptic(20);
          return;
        }
        if (!IFSC_REGEX.test(cleanIfsc)) {
          setPayoutSaveError("Please enter a valid 11-character bank IFSC code (e.g., SBIN0001234).");
          triggerHaptic(20);
          return;
        }
        // Preserve any saved UPI ID and allow editing holder name / IFSC without re-entering masked account number
        payload = {
          ...(cleanAccount ? { bankAccount: cleanAccount } : {}),
          ifsc: cleanIfsc,
          bankAccountName: cleanAccountName,
          preferredPayoutMethod: "bank",
        };
      }

      isSavingPayoutRef.current = true;
      setIsSavingPayout(true);

      try {
        const res = await updateHostProfile(activeHost.id, payload);
        if (res?.success === false) {
          setPayoutSaveError(res.message || "Failed to save payout details. Please try again.");
          return;
        }

        setPayoutSaveSuccess(true);
        if (saveModalTimeoutRef.current) {
          clearTimeout(saveModalTimeoutRef.current);
        }
        saveModalTimeoutRef.current = setTimeout(() => {
          setPayoutSaveSuccess(false);
          setShowEditPayoutModal(false);
          saveModalTimeoutRef.current = null;
        }, 1200);
      } catch (err) {
        setPayoutSaveError(err?.message || "Failed to save payout details. Please try again.");
      } finally {
        isSavingPayoutRef.current = false;
        setIsSavingPayout(false);
      }
    },
    [
      payoutFormMethod,
      editGpayNumber,
      editBankAccount,
      editIfsc,
      editAccountName,
      activeHost?.id,
      activeHost?.name,
      activeHost?.bankAccount,
      updateHostProfile,
    ]
  );

  return {
    showWithdrawModal,
    setShowWithdrawModal,
    withdrawAmount,
    setWithdrawAmount,
    withdrawMethod,
    setWithdrawMethod,
    withdrawError,
    setWithdrawError,
    isSubmittingPayout,
    isUnlinkingPayout,
    activePayoutRequest,
    setActivePayoutRequest,
    payoutHistory,
    payoutMinAmount,
    dailyAutoLimitINR,
    todayWithdrawnINR,
    autoPayoutsPaused,
    autoPayoutsPausedReason,
    isLoadingPayouts,
    refreshHostPayouts,
    showEditPayoutModal,
    setShowEditPayoutModal,
    payoutFormMethod,
    setPayoutFormMethod,
    editGpayNumber,
    setEditGpayNumber,
    editBankAccount,
    setEditBankAccount,
    editIfsc,
    setEditIfsc,
    editAccountName,
    setEditAccountName,
    payoutSaveSuccess,
    payoutSaveError,
    setPayoutSaveError,
    isSavingPayout,
    handleRequestPayoutSubmit,
    handleSavePayoutDetails,
    handleUnlinkPayoutMethod,
  };
}

export default useHostPayouts;

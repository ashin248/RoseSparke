/**
 * RoseSparke Host Payouts Hook
 * Zero-typing Cashfree Reverse Penny Drop (UPI Intent) verification + 1-Click Full-Balance Instant Withdrawal.
 * Includes live Socket.IO synchronization (`payout:updated`, `payout:bank-linked`),
 * visibility-aware polling when returning from GPay/PhonePe, and payout history sync.
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { triggerHaptic } from "../../utils/haptics";
import { playCoinPurchaseSound } from "../../utils/soundEffects";
import hostApi from "../../services/host/hostApi";
import hostSocket from "../../services/host/hostSocket";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";

const POLL_INTERVAL_MS = 2500;
const MAX_POLL_DURATION_MS = 10 * 60 * 1000; // 10 minutes (Cashfree RPD validity)

const formatPayoutForCard = (p) => {
  if (!p) return null;
  return {
    id: p.payoutId || p._id || p.id,
    payoutId: p.payoutId || p._id || p.id,
    amount: p.amount,
    method: p.paymentMethod || "UPI",
    transferMode: p.transferMode || "upi",
    status: p.status || "pending",
    gatewayStatusCode: p.gatewayStatusCode || null,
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

const isMobileUserAgent = () => {
  if (typeof navigator === "undefined") return false;
  return /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || "");
};

export function useHostPayouts({
  activeHost,
  syncHostBalance,
  setCurrentHost,
} = {}) {
  const storeConfig = useRoseSparkeStore();

  // Bottom Sheet & History State
  const [showWalletSheet, setShowWalletSheet] = useState(false);
  const [isChangingAccount, setIsChangingAccount] = useState(false);
  const [activePayoutRequest, setActivePayoutRequest] = useState(null);
  const [payoutHistory, setPayoutHistory] = useState([]);
  const [payoutMinEnabled, setPayoutMinEnabled] = useState(
    () => Boolean(storeConfig?.payoutMinEnabled)
  );
  const [payoutMinAmount, setPayoutMinAmount] = useState(() => {
    const num = Number(storeConfig?.payoutMinAmount);
    return Number.isFinite(num) && num >= 1 ? Math.floor(num) : 1;
  });
  const [isLoadingPayouts, setIsLoadingPayouts] = useState(false);

  // Reverse Penny Drop (UPI Intent) Bank Linking State
  const [linkStatus, setLinkStatus] = useState("idle"); // idle | creating | awaiting_upi | polling | verified | failed | expired
  const [linkIntent, setLinkIntent] = useState(null);
  const [linkError, setLinkError] = useState("");

  // 1-Click Full-Balance Instant Withdrawal State
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState("");
  const [withdrawFeedback, setWithdrawFeedback] = useState(null);

  const isWithdrawingRef = useRef(false);
  const isCreatingIntentRef = useRef(false);
  const isCheckingStatusRef = useRef(false);
  const pollTimerRef = useRef(null);
  const payoutPollTimerRef = useRef(null);
  const payoutPollCountRef = useRef(0);
  const pollStartedAtRef = useRef(0);
  const pollErrorCountRef = useRef(0);
  const activeRefIdRef = useRef("");
  const activePayoutIdRef = useRef("");

  const activeHostRef = useRef(activeHost);
  activeHostRef.current = activeHost;
  const syncHostBalanceRef = useRef(syncHostBalance);
  syncHostBalanceRef.current = syncHostBalance;
  const setCurrentHostRef = useRef(setCurrentHost);
  setCurrentHostRef.current = setCurrentHost;

  const isLinked = Boolean(
    String(activeHost?.upiId || "").trim() ||
      String(activeHost?.maskedBankAccount || "").trim() ||
      String(activeHost?.bankAccountLast4 || "").trim() ||
      String(activeHost?.bankAccount || "").trim()
  );

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const stopPayoutPolling = useCallback(() => {
    if (payoutPollTimerRef.current) {
      clearInterval(payoutPollTimerRef.current);
      payoutPollTimerRef.current = null;
    }
    payoutPollCountRef.current = 0;
  }, []);

  useEffect(() => {
    return () => {
      stopPolling();
      stopPayoutPolling();
    };
  }, [stopPolling, stopPayoutPolling]);

  useEffect(() => {
    setPayoutMinEnabled(Boolean(storeConfig?.payoutMinEnabled));
    const num = Number(storeConfig?.payoutMinAmount);
    if (Number.isFinite(num) && num >= 1) {
      setPayoutMinAmount(Math.floor(num));
    } else if (!storeConfig?.payoutMinEnabled) {
      setPayoutMinAmount(1);
    }
  }, [storeConfig?.payoutMinEnabled, storeConfig?.payoutMinAmount]);

  // Apply verified payoutAccount onto currentHost cleanly
  const hydrateHostPayoutAccount = useCallback((hostId, payoutAccount) => {
    if (!hostId || !payoutAccount) return;
    setCurrentHostRef.current?.((prev) =>
      prev && String(prev.id) === String(hostId)
        ? {
            ...prev,
            accountHolderName: payoutAccount.accountHolderName ?? prev.accountHolderName,
            bankAccountName: payoutAccount.accountHolderName ?? prev.bankAccountName,
            upiId: payoutAccount.upiId ?? prev.upiId,
            bankAccountLast4: payoutAccount.bankAccountLast4 ?? prev.bankAccountLast4,
            maskedBankAccount: payoutAccount.maskedBankAccount ?? prev.maskedBankAccount,
            bankAccount: payoutAccount.maskedBankAccount || prev.bankAccount || "",
            ifsc: payoutAccount.ifsc ?? prev.ifsc,
            preferredPayoutMethod:
              payoutAccount.preferredPayoutMethod ?? prev.preferredPayoutMethod,
            payoutVerified: Boolean(payoutAccount.verified || payoutAccount.isLinked),
            payoutVerifiedAt: payoutAccount.verifiedAt ?? prev.payoutVerifiedAt,
          }
        : prev
    );
  }, []);

  // Load Host payout history (and optionally sync live Cashfree statuses + dashboard balance)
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
          const latest = formatted.length > 0 ? formatted[0] : null;
          setActivePayoutRequest(latest);
          if (typeof payoutsRes.walletBalance === "number") {
            syncHostBalanceRef.current?.(hostId, payoutsRes.walletBalance);
          }
          if (
            latest &&
            activePayoutIdRef.current &&
            latest.payoutId === activePayoutIdRef.current
          ) {
            const latestSt = String(latest.status || "").toLowerCase();
            if (latestSt === "completed") {
              playCoinPurchaseSound();
              setWithdrawFeedback({
                status: "completed",
                amount: latest.amount,
                utr: latest.utr,
                message: "Money credited directly to your bank account.",
              });
              setWithdrawError("");
            } else if (["failed", "rejected", "reversed"].includes(latestSt)) {
              setWithdrawFeedback({
                status: "failed",
                amount: latest.amount,
                gatewayStatusCode: latest.gatewayStatusCode || null,
                message:
                  latest.failureReason ||
                  "Transfer was rejected and the full amount was safely refunded to your wallet.",
              });
            }
          }
          if (typeof payoutsRes.payoutMinEnabled === "boolean") {
            setPayoutMinEnabled(payoutsRes.payoutMinEnabled);
          }
          if (Number.isFinite(Number(payoutsRes.payoutMinAmount)) && Number(payoutsRes.payoutMinAmount) >= 1) {
            setPayoutMinAmount(Math.floor(Number(payoutsRes.payoutMinAmount)));
          }
          if (payoutsRes.payoutAccount) {
            hydrateHostPayoutAccount(hostId, payoutsRes.payoutAccount);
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
                  bankAccount: dashRes.host.bankAccount ?? prev.bankAccount,
                  bankAccountLast4: dashRes.host.bankAccountLast4 ?? prev.bankAccountLast4,
                  maskedBankAccount: dashRes.host.maskedBankAccount ?? prev.maskedBankAccount,
                  bankAccountName: dashRes.host.bankAccountName ?? prev.bankAccountName,
                  accountHolderName: dashRes.host.accountHolderName ?? prev.accountHolderName,
                  ifsc: dashRes.host.ifsc ?? prev.ifsc,
                  payoutVerified: dashRes.host.payoutVerified ?? prev.payoutVerified,
                  payoutVerifiedAt: dashRes.host.payoutVerifiedAt ?? prev.payoutVerifiedAt,
                  preferredPayoutMethod:
                    dashRes.host.preferredPayoutMethod ?? prev.preferredPayoutMethod ?? "",
                }
              : prev
          );
          if (typeof dashRes.payoutMinEnabled === "boolean") {
            setPayoutMinEnabled(dashRes.payoutMinEnabled);
          }
          if (Number.isFinite(Number(dashRes.payoutMinAmount)) && Number(dashRes.payoutMinAmount) >= 1) {
            setPayoutMinAmount(Math.floor(Number(dashRes.payoutMinAmount)));
          }
        }
      } finally {
        setIsLoadingPayouts(false);
      }
    },
    [hydrateHostPayoutAccount]
  );

  // Socket.IO Real-Time Subscriptions for Payouts & Reverse Penny Drop Bank Verification
  useEffect(() => {
    const hostId = activeHost?.id;
    if (!hostId) {
      setPayoutHistory([]);
      setActivePayoutRequest(null);
      return undefined;
    }

    refreshHostPayouts(hostId, { sync: true });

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

          // Live transition inside the open Bottom Sheet (Processing -> Credited / Failed)
          if (
            !activePayoutIdRef.current ||
            activePayoutIdRef.current === card.payoutId
          ) {
            const st = String(card.status || "").toLowerCase();
            if (st === "completed") {
              playCoinPurchaseSound();
              setWithdrawFeedback({
                status: "completed",
                amount: card.amount,
                utr: card.utr,
                message: "Money credited directly to your bank account.",
              });
              setWithdrawError("");
            } else if (st === "processing") {
              setWithdrawFeedback({
                status: "processing",
                amount: card.amount,
                utr: card.utr,
                message: "Transfer in flight — usually credits in seconds.",
              });
            } else if (["failed", "rejected", "reversed"].includes(st)) {
              setWithdrawFeedback({
                status: "failed",
                amount: card.amount,
                message:
                  card.failureReason ||
                  "Transfer failed and amount was safely refunded to your wallet.",
              });
            }
          }
        }
      }
    });

    const unsubBankLinked = hostSocket.subscribeBankLinked((data) => {
      if (!data) return;
      const evtHostId = data.hostId ? String(data.hostId) : null;
      if (evtHostId && evtHostId !== String(hostId)) return;

      if (data.payoutAccount) {
        stopPolling();
        activeRefIdRef.current = "";
        hydrateHostPayoutAccount(hostId, data.payoutAccount);
        setLinkStatus("verified");
        setLinkIntent(null);
        setLinkError("");
        setIsChangingAccount(false);
        playCoinPurchaseSound();
      }
    });

    const unsubBankFailed = hostSocket.subscribeBankLinkFailed((data) => {
      if (!data) return;
      const evtHostId = data.hostId ? String(data.hostId) : null;
      if (evtHostId && evtHostId !== String(hostId)) return;

      stopPolling();
      activeRefIdRef.current = "";
      setLinkStatus(data.status === "expired" ? "expired" : "failed");
      setLinkError(data.reason || "UPI ₹1 verification failed. Please try again.");
    });

    const unsubPlatformConfig = hostSocket.subscribePlatformConfigUpdated((data) => {
      if (!data) return;
      if (typeof data.payoutMinEnabled === "boolean") {
        setPayoutMinEnabled(data.payoutMinEnabled);
      }
      if (Number.isFinite(Number(data.payoutMinAmount)) && Number(data.payoutMinAmount) >= 1) {
        setPayoutMinAmount(Math.floor(Number(data.payoutMinAmount)));
      }
    });

    return () => {
      unsubPayout();
      unsubBankLinked();
      unsubBankFailed();
      unsubPlatformConfig();
    };
  }, [activeHost?.id, refreshHostPayouts, hydrateHostPayoutAccount, stopPolling]);

  // Live Cashfree status poller while a transfer is in 'processing' state
  const activePayoutStatus = String(activePayoutRequest?.status || "").toLowerCase();
  const activePayoutId = activePayoutRequest?.payoutId || "";

  useEffect(() => {
    const hostId = activeHost?.id;
    if (!hostId || activePayoutStatus !== "processing") {
      stopPayoutPolling();
      return undefined;
    }

    payoutPollCountRef.current = 0;
    payoutPollTimerRef.current = setInterval(() => {
      payoutPollCountRef.current += 1;
      if (payoutPollCountRef.current > 20) {
        stopPayoutPolling();
        return;
      }
      refreshHostPayouts(hostId, { includeDashboard: true, sync: true });
    }, 3000);

    return () => {
      stopPayoutPolling();
    };
  }, [activeHost?.id, activePayoutStatus, activePayoutId, refreshHostPayouts, stopPayoutPolling]);

  // Poll Reverse Penny Drop Status
  const checkLinkStatusNow = useCallback(
    async (refIdOverride = "", options = {}) => {
      const targetRef = String(refIdOverride || activeRefIdRef.current || linkIntent?.refId || "").trim();
      const hostId = activeHostRef.current?.id;
      if (!targetRef || !hostId || isCheckingStatusRef.current) return null;

      isCheckingStatusRef.current = true;
      try {
        const res = await hostApi.getBankLinkStatus(targetRef, options);
        if (!res?.success) {
          pollErrorCountRef.current += 1;
          if (pollErrorCountRef.current >= 3) {
            stopPolling();
            setLinkError(
              res?.message ||
                "Unable to check verification status right now. Tap 'Check Status' to retry."
            );
          }
          return res;
        }

        pollErrorCountRef.current = 0;
        setLinkError("");

        const st = String(res.status || "").toLowerCase();
        if (st === "verified" && res.payoutAccount) {
          stopPolling();
          activeRefIdRef.current = "";
          hydrateHostPayoutAccount(hostId, res.payoutAccount);
          setLinkStatus("verified");
          setLinkIntent(null);
          setLinkError("");
          setIsChangingAccount(false);
          playCoinPurchaseSound();
          triggerHaptic([20, 40]);
          return res;
        }

        if (st === "failed" || st === "expired") {
          stopPolling();
          activeRefIdRef.current = "";
          setLinkStatus(st);
          setLinkError(
            res.failureReason ||
              (st === "expired"
                ? "Verification link expired. Tap again to link."
                : "Bank verification failed. Please try again.")
          );
          return res;
        }

        if (
          pollStartedAtRef.current > 0 &&
          Date.now() - pollStartedAtRef.current > MAX_POLL_DURATION_MS
        ) {
          stopPolling();
          setLinkStatus("expired");
          setLinkError("Verification timed out. Tap again to link.");
        }

        return res;
      } catch {
        return null;
      } finally {
        isCheckingStatusRef.current = false;
      }
    },
    [linkIntent?.refId, stopPolling, hydrateHostPayoutAccount]
  );

  // Immediately re-check verification status when host switches back from GPay / PhonePe
  useEffect(() => {
    if (linkStatus !== "awaiting_upi" && linkStatus !== "polling") return undefined;

    const handleResumeCheck = () => {
      if (document.visibilityState === "visible" && activeRefIdRef.current) {
        checkLinkStatusNow(activeRefIdRef.current);
      }
    };
    const handleWindowFocus = () => {
      if (activeRefIdRef.current) {
        checkLinkStatusNow(activeRefIdRef.current);
      }
    };

    document.addEventListener("visibilitychange", handleResumeCheck);
    window.addEventListener("focus", handleWindowFocus);
    return () => {
      document.removeEventListener("visibilitychange", handleResumeCheck);
      window.removeEventListener("focus", handleWindowFocus);
    };
  }, [linkStatus, checkLinkStatusNow]);

  // Endpoint 1: Create Reverse Penny Drop Intent + Launch Mobile UPI App + Start Polling
  const startBankLink = useCallback(async () => {
    if (isCreatingIntentRef.current) return;
    stopPolling();
    setLinkError("");
    setLinkStatus("creating");
    isCreatingIntentRef.current = true;

    try {
      const res = await hostApi.createBankLinkIntent();
      if (!res?.success || !res.refId) {
        setLinkStatus("failed");
        setLinkError(res?.message || "Unable to start bank verification. Please try again.");
        return;
      }

      const intentPayload = {
        refId: res.refId,
        verificationId: res.verificationId,
        upiLink: res.upiLink || "",
        gpayLink: res.gpayLink || "",
        phonepeLink: res.phonepeLink || "",
        paytmLink: res.paytmLink || "",
        bhimLink: res.bhimLink || "",
        qrCode: res.qrCode || null,
        expiresAt: res.expiresAt || null,
        isDevSandbox: Boolean(res.isDevSandbox),
      };

      activeRefIdRef.current = res.refId;
      pollStartedAtRef.current = Date.now();
      pollErrorCountRef.current = 0;
      setLinkIntent(intentPayload);
      setLinkStatus("awaiting_upi");

      // Open UPI Intent deep link directly on mobile devices
      const launchUri = intentPayload.upiLink || intentPayload.gpayLink || intentPayload.phonepeLink;
      if (launchUri && !intentPayload.isDevSandbox && isMobileUserAgent()) {
        try {
          window.location.href = launchUri;
        } catch {
          // User can tap explicit GPay / PhonePe / Any UPI buttons inside the sheet
        }
      }

      pollTimerRef.current = setInterval(() => {
        checkLinkStatusNow(res.refId);
      }, POLL_INTERVAL_MS);
    } catch (err) {
      setLinkStatus("failed");
      setLinkError(err?.message || "Unable to start bank verification. Please try again.");
    } finally {
      isCreatingIntentRef.current = false;
    }
  }, [stopPolling, checkLinkStatusNow]);

  const simulateDevVerify = useCallback(async () => {
    const refId = activeRefIdRef.current || linkIntent?.refId;
    if (!refId || !linkIntent?.isDevSandbox) return;
    await checkLinkStatusNow(refId, { simulate: "success" });
  }, [linkIntent, checkLinkStatusNow]);

  const cancelLinking = useCallback(() => {
    stopPolling();
    activeRefIdRef.current = "";
    setLinkStatus("idle");
    setLinkIntent(null);
    setLinkError("");
  }, [stopPolling]);

  // Endpoint 3: 1-Click Instant Full-Balance Withdrawal (UPI default + automatic IMPS fallback)
  const handleWithdrawAll = useCallback(async () => {
    const host = activeHostRef.current;
    if (!host?.id || isWithdrawingRef.current) return;

    const fullWholeBalance = Math.floor(Math.max(0, Number(host.walletBalance ?? host.earningsPending ?? 0)));
    const effectiveMin =
      payoutMinEnabled && Number.isFinite(Number(payoutMinAmount)) && Number(payoutMinAmount) >= 1
        ? Math.floor(Number(payoutMinAmount))
        : 1;
    if (fullWholeBalance < effectiveMin) {
      setWithdrawError(
        payoutMinEnabled && effectiveMin > 1
          ? `Minimum withdrawal amount is ₹${effectiveMin}.`
          : "You need at least ₹1 in available balance to withdraw."
      );
      triggerHaptic(20);
      return;
    }

    isWithdrawingRef.current = true;
    setIsWithdrawing(true);
    setWithdrawError("");
    activePayoutIdRef.current = "";
    setWithdrawFeedback({
      status: "processing",
      amount: fullWholeBalance,
      message: "Sending directly to your bank account...",
    });

    try {
      const res = await hostApi.withdrawAllBalance();

      if (typeof res?.remainingBalance === "number") {
        syncHostBalanceRef.current?.(host.id, res.remainingBalance);
      }

      if (res?.payout) {
        const card = formatPayoutForCard(res.payout);
        if (card) {
          activePayoutIdRef.current = card.payoutId;
          setActivePayoutRequest(card);
          setPayoutHistory((prev) => [
            card,
            ...prev.filter((item) => item.payoutId !== card.payoutId),
          ]);
        }
      }

      if (res?.success) {
        playCoinPurchaseSound();
        const payoutStatus = String(res.payout?.status || "").toLowerCase();
        setWithdrawFeedback({
          status:
            payoutStatus === "completed"
              ? "completed"
              : res.requiresAdminReview || payoutStatus === "pending"
              ? "pending"
              : "processing",
          amount: res.payout?.amount ?? fullWholeBalance,
          utr: res.payout?.utr || null,
          transferMode: res.transferMode || res.payout?.transferMode || "upi",
          fallbackUsed: Boolean(res.fallbackUsed),
          message:
            res.message ||
            (payoutStatus === "completed"
              ? "Credited instantly to your bank account."
              : "Transfer initiated — usually credits in seconds."),
        });
        refreshHostPayouts(host.id, { includeDashboard: true });
      } else {
        setWithdrawFeedback(null);
        setWithdrawError(res?.message || "Withdrawal failed. Your balance is safe.");
      }
    } catch (err) {
      setWithdrawFeedback(null);
      setWithdrawError(err?.message || "Withdrawal failed. Please try again.");
    } finally {
      isWithdrawingRef.current = false;
      setIsWithdrawing(false);
    }
  }, [payoutMinEnabled, payoutMinAmount, refreshHostPayouts]);

  const openWalletSheet = useCallback(
    ({ changeAccount = false } = {}) => {
      triggerHaptic(12);
      setWithdrawError("");
      setLinkError("");
      setIsChangingAccount(Boolean(changeAccount));
      setShowWalletSheet(true);
      if (activeHostRef.current?.id) {
        refreshHostPayouts(activeHostRef.current.id, { includeDashboard: true, sync: true });
      }
    },
    [refreshHostPayouts]
  );

  const closeWalletSheet = useCallback(() => {
    if (isWithdrawingRef.current) return;
    setShowWalletSheet(false);
    setIsChangingAccount(false);
    setWithdrawError("");
    if (linkStatus !== "awaiting_upi" && linkStatus !== "polling") {
      setLinkError("");
      setLinkStatus("idle");
    }
  }, [linkStatus]);

  const clearWithdrawFeedback = useCallback(() => {
    setWithdrawFeedback(null);
    setWithdrawError("");
  }, []);

  return {
    showWalletSheet,
    setShowWalletSheet,
    openWalletSheet,
    closeWalletSheet,
    isLinked,
    isChangingAccount,
    setIsChangingAccount,
    linkStatus,
    linkIntent,
    linkError,
    startBankLink,
    checkLinkStatusNow,
    simulateDevVerify,
    cancelLinking,
    isWithdrawing,
    withdrawError,
    withdrawFeedback,
    clearWithdrawFeedback,
    handleWithdrawAll,
    activePayoutRequest,
    payoutHistory,
    payoutMinEnabled,
    payoutMinAmount,
    isLoadingPayouts,
    refreshHostPayouts,
  };
}

export default useHostPayouts;

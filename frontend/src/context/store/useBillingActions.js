import { useCallback } from "react";
import hostApi from "../../services/hostApi";

/**
 * Custom hook for Server-Synchronized Wallet Balances, Withdrawals, and Call Transaction UI records.
 */
export function useBillingActions({
  hostsRef,
  currentHostRef,
  setHosts,
  setCurrentHost,
  setPayoutLogs,
  userBalanceRef,
  setUserBalance,
  setClients,
  setCallTransactions,
  authUser,
  payoutMinAmount = 0,
}) {
  // 1. Authoritative Host balance sync (from backend API or Socket.IO payout:updated)
  const syncHostBalance = useCallback(
    (hostId, newBalance) => {
      const parsed = Number(newBalance);
      if (!hostId || !Number.isFinite(parsed) || parsed < 0) return;
      const safeBalance = Number(parsed.toFixed(2));
      setHosts((prev) =>
        prev.map((h) =>
          String(h.id) === String(hostId)
            ? { ...h, walletBalance: safeBalance, earningsPending: safeBalance }
            : h
        )
      );
      setCurrentHost((prev) =>
        prev && String(prev.id) === String(hostId)
          ? { ...prev, walletBalance: safeBalance, earningsPending: safeBalance }
          : prev
      );
    },
    [setHosts, setCurrentHost]
  );

  // 2. Host Cashout / Instant Withdraw (100% Backend-Authoritative Cashfree Payouts V2)
  const hostWithdraw = useCallback(
    async (hostId, amount, paymentMethod = "UPI") => {
      const numericAmount = Number(amount);
      const minAmt = Number(payoutMinAmount) || 0;
      if (
        !Number.isFinite(numericAmount) ||
        !Number.isInteger(numericAmount) ||
        numericAmount <= 0 ||
        (minAmt > 0 && numericAmount < minAmt)
      ) {
        return {
          success: false,
          message:
            minAmt > 0
              ? `Minimum withdrawal amount is ₹${minAmt} (whole rupees only).`
              : "Please enter a valid positive whole-rupee withdrawal amount.",
        };
      }

      if (!hostId) {
        return { success: false, message: "Please log in with a valid Host account." };
      }

      const activeHostRecord =
        currentHostRef?.current && String(currentHostRef.current.id) === String(hostId)
          ? currentHostRef.current
          : hostsRef.current.find((h) => String(h.id) === String(hostId));
      const hasKnownBalance =
        activeHostRecord &&
        (activeHostRecord.walletBalance !== undefined ||
          activeHostRecord.earningsPending !== undefined);
      const currentBalance = hasKnownBalance
        ? Number(activeHostRecord.walletBalance ?? activeHostRecord.earningsPending) || 0
        : null;
      if (currentBalance !== null && currentBalance < numericAmount) {
        return {
          success: false,
          message: `Insufficient host balance. Current: ₹${currentBalance.toFixed(2)}`,
        };
      }

      let backendRes;
      try {
        backendRes = await hostApi.requestWithdrawal(hostId, {
          amount: numericAmount,
          paymentMethod,
        });
      } catch (err) {
        return {
          success: false,
          status: err?.status,
          code: err?.code,
          retryAfterSeconds: err?.retryAfterSeconds,
          message: err?.message || "Failed to submit withdrawal request to server.",
        };
      }

      if (typeof backendRes?.remainingBalance === "number") {
        syncHostBalance(hostId, backendRes.remainingBalance);
      }

      if (!backendRes || !backendRes.success) {
        return {
          success: false,
          status: backendRes?.status,
          code: backendRes?.code,
          retryAfterSeconds: backendRes?.retryAfterSeconds,
          refunded: Boolean(backendRes?.refunded),
          payout: backendRes?.payout || null,
          remainingBalance: backendRes?.remainingBalance,
          message: backendRes?.message || "Withdrawal request failed on server.",
        };
      }

      const serverPayout = backendRes.payout;
      if (serverPayout) {
        setPayoutLogs((prev) => [
          serverPayout,
          ...prev.filter((p) => p.payoutId !== serverPayout.payoutId),
        ]);
      }

      return {
        success: true,
        message: backendRes.message || `₹${numericAmount} payout processed.`,
        payout: serverPayout,
        remainingBalance: backendRes.remainingBalance,
        requiresAdminReview: Boolean(backendRes.requiresAdminReview),
      };
    },
    [hostsRef, currentHostRef, syncHostBalance, setPayoutLogs, payoutMinAmount]
  );

  // 3. Authoritative balance sync (from backend API or Socket.IO event)
  const syncUserBalance = useCallback(
    (newBalance) => {
      const parsed = Number(newBalance);
      if (!Number.isFinite(parsed) || parsed < 0) return;
      const safeBalance = Math.round(parsed);
      userBalanceRef.current = safeBalance;
      setUserBalance(safeBalance);
      if (authUser?.id) {
        const authIdStr = String(authUser.id);
        setClients((prev) =>
          prev.map((c) =>
            String(c.id) === authIdStr ? { ...c, coinBalance: safeBalance } : c
          )
        );
      }
    },
    [authUser?.id, userBalanceRef, setUserBalance, setClients]
  );

  // 4. Record Call Transaction Display Receipt (from server-settled values only, immutable)
  const recordCallTransaction = useCallback(
    (tx) => {
      const durationSec = Number(tx.durationSeconds) || 0;

      const record = {
        id: tx.id || `call_tx_${Date.now()}`,
        callId: tx.callId || `call_${Date.now()}`,
        callerId: tx.callerId || "",
        callerName: tx.callerName || "Caller",
        hostId: tx.hostId,
        hostName: tx.hostName || "Host",
        callType: tx.callType === "video" ? "video" : "audio",
        duration: tx.duration || "00:00",
        durationSeconds: durationSec,
        totalBilledRupees: Number(tx.totalBilledRupees) || 0,
        hostEarningsRupees: Number(tx.hostEarningsRupees) || 0,
        adminCommissionRupees: Number(tx.adminCommissionRupees) || 0,
        rewardFundRupees: Number(tx.rewardFundRupees ?? tx.rewardsRupees ?? 0) || 0,
        cashfreeFeeRupees: Number(tx.cashfreeFeeRupees ?? tx.gatewayRupees ?? 0) || 0,
        timestamp: tx.timestamp || new Date().toISOString(),
      };

      setCallTransactions((prev) => {
        const list = prev || [];
        if (list.some((item) => item.callId && item.callId === record.callId)) {
          return list;
        }
        return [record, ...list];
      });

      return record;
    },
    [setCallTransactions]
  );

  return {
    syncHostBalance,
    hostWithdraw,
    setUserBalance: syncUserBalance,
    recordCallTransaction,
  };
}

export default useBillingActions;

import { useCallback } from "react";
import hostApi from "../../services/hostApi";
import adminApi from "../../services/adminApi";

/**
 * Custom hook for Server-Synchronized Wallet Balances, Withdrawals, and Call Transaction UI records.
 */
export function useBillingActions({
  hostsRef,
  setHosts,
  setCurrentHost,
  setPayoutLogs,
  setAdminEarnings,
  setRewardFund,
  setCashfreeFees,
  userBalanceRef,
  setUserBalance,
  setClients,
  setCallTransactions,
  authUser,
  payoutMinAmount = 0,
}) {
  // 1. Add Host Earnings (exact INR amount credited to host wallet)
  const addHostEarnings = useCallback(
    (hostId, amountInRupees) => {
      const amt = Number(amountInRupees) || 0;
      if (amt <= 0) return;

      setHosts((prev) =>
        prev.map((h) => {
          if (String(h.id) === String(hostId)) {
            return {
              ...h,
              walletBalance: Number(((h.walletBalance || 0) + amt).toFixed(2)),
            };
          }
          return h;
        })
      );

      setCurrentHost((prev) => {
        if (prev && String(prev.id) === String(hostId)) {
          return {
            ...prev,
            walletBalance: Number(((prev.walletBalance || 0) + amt).toFixed(2)),
          };
        }
        return prev;
      });
    },
    [setHosts, setCurrentHost]
  );

  // 1b. Authoritative Host balance sync (from backend API or Socket.IO payout:updated)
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
      const amt = Math.round(Number(amount) || 0);
      const minAmt = Number(payoutMinAmount) || 0;
      if (!Number.isFinite(Number(amount)) || amt <= 0 || (minAmt > 0 && amt < minAmt)) {
        return {
          success: false,
          message: minAmt > 0
            ? `Minimum withdrawal amount is ₹${minAmt} (whole rupees).`
            : "Please enter a valid positive withdrawal amount.",
        };
      }

      const host = hostsRef.current.find((h) => String(h.id) === String(hostId));
      const currentBalance = host ? Number(host.walletBalance) || 0 : 0;
      if (host && currentBalance < amt) {
        return {
          success: false,
          message: `Insufficient host balance. Current: ₹${currentBalance.toFixed(2)}`,
        };
      }

      if (!hostId) {
        return { success: false, message: "Please log in with a valid Host account." };
      }

      let backendRes;
      try {
        backendRes = await hostApi.requestWithdrawal(hostId, {
          amount: amt,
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
        setPayoutLogs((prev) => [serverPayout, ...prev.filter((p) => p.payoutId !== serverPayout.payoutId)]);
      }

      return {
        success: true,
        message: backendRes.message || `₹${amt} payout processed.`,
        payout: serverPayout,
        remainingBalance: backendRes.remainingBalance,
        requiresAdminReview: Boolean(backendRes.requiresAdminReview),
      };
    },
    [hostsRef, syncHostBalance, setPayoutLogs, payoutMinAmount]
  );

  // 3. Add Admin Platform Commission (exact INR amount credited to admin earnings)
  const addAdminEarnings = useCallback(
    (amountInRupees) => {
      const amt = Number(amountInRupees) || 0;
      if (amt <= 0) return;
      setAdminEarnings((prev) => Number(((prev || 0) + amt).toFixed(2)));
    },
    [setAdminEarnings]
  );

  // 4. Admin Platform Commission Instant Bank Cashout (100% Backend-Authoritative)
  const adminWithdraw = useCallback(
    async (amount) => {
      const amt = Math.round(Number(amount) || 0);
      const minAmt = Number(payoutMinAmount) || 0;
      if (!Number.isFinite(Number(amount)) || amt <= 0 || (minAmt > 0 && amt < minAmt)) {
        return {
          success: false,
          message: minAmt > 0
            ? `Minimum withdrawal amount is ₹${minAmt} (whole rupees).`
            : "Please enter a valid positive withdrawal amount.",
        };
      }

      try {
        const res = await adminApi.withdraw(amt);
        if (!res || !res.success) {
          return {
            success: false,
            status: res?.status,
            code: res?.code,
            retryAfterSeconds: res?.retryAfterSeconds,
            refunded: Boolean(res?.refunded),
            message: res?.message || "Admin withdrawal failed on server.",
            payout: res?.payout || null,
            adminWithdrawableINR: res?.adminWithdrawableINR,
          };
        }

        if (typeof res.adminWithdrawableINR === "number") {
          setAdminEarnings(res.adminWithdrawableINR);
        }
        if (res.payout) {
          setPayoutLogs((prev) => [
            res.payout,
            ...prev.filter((p) => p.payoutId !== res.payout.payoutId),
          ]);
        }

        return {
          success: true,
          message: res.message || `Successfully transferred ₹${amt} to Admin bank account.`,
          payout: res.payout,
          adminWithdrawableINR: res.adminWithdrawableINR,
        };
      } catch (err) {
        return {
          success: false,
          status: err?.status,
          code: err?.code,
          retryAfterSeconds: err?.retryAfterSeconds,
          message: err?.message || "Failed to execute Admin withdrawal.",
        };
      }
    },
    [setAdminEarnings, setPayoutLogs, payoutMinAmount]
  );

  // 5. Add Reward Fund (Scratch card reward pool in INR)
  const addRewardFund = useCallback(
    (amountInRupees) => {
      const amt = Number(amountInRupees) || 0;
      if (amt <= 0) return;
      setRewardFund((prev) => Number(((prev || 0) + amt).toFixed(2)));
    },
    [setRewardFund]
  );

  // 6. Add Cashfree Payment Gateway Fees (PG fees in INR)
  const addCashfreeFees = useCallback(
    (amountInRupees) => {
      const amt = Number(amountInRupees) || 0;
      if (amt <= 0) return;
      setCashfreeFees((prev) => Number(((prev || 0) + amt).toFixed(2)));
    },
    [setCashfreeFees]
  );

  // 7. Server-authoritative billing placeholders (no client-side balance fabrication)
  const deductUserCoins = useCallback(() => {}, []);

  const addUserCoins = useCallback(() => {}, []);

  // 8b. Authoritative balance sync (from backend API or Socket.IO event)
  const syncUserBalance = useCallback(
    (newBalance) => {
      const parsed = Number(newBalance);
      if (!Number.isFinite(parsed) || parsed < 0) return;
      const safeBalance = Math.round(parsed);
      userBalanceRef.current = safeBalance;
      setUserBalance(safeBalance);
      setClients((prev) =>
        prev.map((c) =>
          c.id === (authUser?.id || "user")
            ? { ...c, coinBalance: safeBalance }
            : c
        )
      );
    },
    [authUser, userBalanceRef, setUserBalance, setClients]
  );

  const processCallBilling = useCallback(
    () => ({
      success: false,
      message: "Call settlement is enforced on the backend server.",
      spent: 0,
      hostShare: 0,
      adminShare: 0,
      rewardFundShare: 0,
      rewardShare: 0,
      cashfreeFeeShare: 0,
      cashfreeShare: 0,
      inrValue: 0,
    }),
    []
  );

  const deductCallMinute = useCallback(
    () => ({
      success: false,
      message: "Per-minute call billing is enforced on the backend server.",
      insufficientBalance: false,
      coinsDeducted: 0,
      inrValue: 0,
      hostEarnings: 0,
      adminCommission: 0,
      platformEarnings: 0,
      rewardsAmount: 0,
      rewardFundAmount: 0,
      cashfreeFeeAmount: 0,
      cashfreeAmount: 0,
      remainingBalance: userBalanceRef.current,
    }),
    [userBalanceRef]
  );

  // 10. Record Call Transaction Display Receipt (from server-settled values only)
  const recordCallTransaction = useCallback(
    (tx) => {
      const durationSec = Number(tx.durationSeconds) || 0;

      const record = {
        id: tx.id || `call_tx_${Date.now()}`,
        callId: tx.callId || `call_${Date.now()}`,
        callerId: tx.callerId || "user",
        callerName: tx.callerName || "Caller",
        hostId: tx.hostId,
        hostName: tx.hostName || "Host",
        callType: tx.callType || "video",
        duration: tx.duration || "00:00",
        durationSeconds: durationSec,
        totalBilledRupees: Number(tx.totalBilledRupees) || 0,
        hostEarningsRupees: Number(tx.hostEarningsRupees) || 0,
        adminCommissionRupees: Number(tx.adminCommissionRupees) || 0,
        rewardFundRupees: Number(tx.rewardFundRupees ?? tx.rewardsRupees ?? 0) || 0,
        cashfreeFeeRupees: Number(tx.cashfreeFeeRupees ?? tx.gatewayRupees ?? 0) || 0,
        timestamp: tx.timestamp || new Date().toISOString(),
      };

      setCallTransactions((prev) => [record, ...(prev || [])]);

      // Wire up to host's active shift
      if (record.hostId) {
        setHosts((prev) =>
          prev.map((h) => {
            if (String(h.id) === String(record.hostId)) {
              const shifts = Array.isArray(h.shifts) ? [...h.shifts] : [];
              const todayStr = `Today — ${new Date().toLocaleDateString("en-GB", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}`;
              let todayShift = shifts.find((s) => s.date === todayStr);
              const callEntry = {
                id: record.id,
                clientId: record.callerId,
                clientName: record.callerName,
                clientAvatar: record.callerAvatar || "",
                callType: record.callType,
                startTime: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                endTime: "Just now",
                duration: record.duration,
                totalBilled: record.totalBilledRupees,
                hostEarnings: record.hostEarningsRupees,
                status: "completed",
              };

              if (todayShift) {
                todayShift.calls = [callEntry, ...(todayShift.calls || [])];
                todayShift.shiftEarnings = (todayShift.shiftEarnings || 0) + record.hostEarningsRupees;
              } else {
                shifts.unshift({
                  id: `shift_${h.id}_live_${Date.now()}`,
                  date: todayStr,
                  onlineTime: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                  offlineTime: "Active Now",
                  duration: "Active",
                  shiftEarnings: record.hostEarningsRupees,
                  calls: [callEntry],
                });
              }
              return { ...h, shifts };
            }
            return h;
          })
        );
      }

      return record;
    },
    [setCallTransactions, setHosts]
  );

  return {
    addHostEarnings,
    syncHostBalance,
    hostWithdraw,
    addAdminEarnings,
    adminWithdraw,
    addRewardFund,
    addCashfreeFees,
    deductUserCoins,
    addUserCoins,
    setUserBalance: syncUserBalance,
    processCallBilling,
    deductCallMinute,
    recordCallTransaction,
  };
}

export default useBillingActions;

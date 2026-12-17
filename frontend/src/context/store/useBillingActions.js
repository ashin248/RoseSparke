import { useCallback } from "react";

/**
 * Custom hook for Server-Synchronized Wallet Balances and Call Transaction UI records.
 */
export function useBillingActions({
  setHosts,
  setCurrentHost,
  userBalanceRef,
  setUserBalance,
  setClients,
  setCallTransactions,
  authUser,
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

  // 2. Authoritative balance sync (from backend API or Socket.IO event)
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
    setUserBalance: syncUserBalance,
    recordCallTransaction,
  };
}

export default useBillingActions;

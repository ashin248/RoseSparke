import { useState, useCallback } from "react";
import { useRoseSparkeStore } from "../../../../context/RoseSparkeStore";
import {
  playAdminStepSound,
  playAdminSuccessSound,
  playAdminErrorSound,
  triggerAdminHaptic,
} from "../../../../utils/adminAuth";

function notifyActionFailure(showNotification, message) {
  triggerAdminHaptic("error");
  playAdminErrorSound();
  showNotification?.(message, "error");
}

export function useReportModeration(showNotification, onAfterAction) {
  const {
    banUser,
    unbanUser,
    freezeUserWallet,
    unfreezeUserWallet,
    resolveReport,
    dismissReport,
    warnReport,
  } = useRoseSparkeStore();

  const [pendingAction, setPendingAction] = useState(null);
  const [isModerating, setIsModerating] = useState(false);

  const requestAction = useCallback((type, report, e, onSuccess) => {
    if (e) e.stopPropagation();
    if (!report || isModerating) return;
    triggerAdminHaptic("tap");
    setPendingAction({ type, report, onSuccess });
  }, [isModerating]);

  const handleBanUser = useCallback(
    (report, e, onSuccess) => requestAction("ban", report, e, onSuccess),
    [requestAction]
  );

  const handleUnbanUser = useCallback(
    (report, e, onSuccess) => requestAction("unban", report, e, onSuccess),
    [requestAction]
  );

  const handleFreezeWallet = useCallback(
    (report, e, onSuccess) => requestAction("freeze", report, e, onSuccess),
    [requestAction]
  );

  const handleUnfreezeWallet = useCallback(
    (report, e, onSuccess) => requestAction("unfreeze", report, e, onSuccess),
    [requestAction]
  );

  const handleResolveReport = useCallback(
    (report, e, onSuccess) => requestAction("resolve", report, e, onSuccess),
    [requestAction]
  );

  const handleDismissReport = useCallback(
    (report, e, onSuccess) => requestAction("dismiss", report, e, onSuccess),
    [requestAction]
  );

  const handleWarnReport = useCallback(
    (report, e, onSuccess) => requestAction("warn", report, e, onSuccess),
    [requestAction]
  );

  const cancelPendingAction = useCallback(() => {
    if (isModerating) return;
    setPendingAction(null);
  }, [isModerating]);

  const confirmPendingAction = useCallback(async () => {
    if (!pendingAction?.report || isModerating) return false;

    const { type, report, onSuccess } = pendingAction;
    setIsModerating(true);

    try {
      let res = null;
      if (type === "ban") {
        res = await banUser(
          report.userId,
          report.reason || "Severe Misconduct Policy Violation"
        );
        if (res?.success === false) {
          throw new Error(res?.message || res?.error || "Failed to ban user.");
        }
        triggerAdminHaptic("error");
        playAdminStepSound();
        showNotification?.(
          `Permanent Ban executed for ${report.userName} (${report.userCode || report.userId}).`,
          "success"
        );
      } else if (type === "unban") {
        res = await unbanUser(report.userId);
        if (res?.success === false) {
          throw new Error(res?.message || res?.error || "Failed to unban user.");
        }
        triggerAdminHaptic("tap");
        playAdminSuccessSound();
        showNotification?.(
          `User ${report.userName} (${report.userCode || report.userId}) has been unbanned.`,
          "success"
        );
      } else if (type === "freeze") {
        res = await freezeUserWallet(report.userId);
        if (res?.success === false) {
          throw new Error(res?.message || res?.error || "Failed to freeze wallet.");
        }
        triggerAdminHaptic("tap");
        playAdminStepSound();
        showNotification?.(
          `Wallet frozen: locked ${Number(res?.confiscatedCoins ?? 0).toLocaleString()} coins for ${report.userName}.`,
          "success"
        );
      } else if (type === "unfreeze") {
        res = await unfreezeUserWallet(report.userId);
        if (res?.success === false) {
          throw new Error(res?.message || res?.error || "Failed to unfreeze wallet.");
        }
        triggerAdminHaptic("tap");
        playAdminSuccessSound();
        showNotification?.(
          `Wallet for ${report.userName} has been unfrozen.`,
          "success"
        );
      } else if (type === "resolve") {
        res = await resolveReport(report.id);
        if (res?.success === false) {
          throw new Error(res?.message || res?.error || "Failed to resolve report.");
        }
        triggerAdminHaptic("success");
        playAdminSuccessSound();
        showNotification?.(
          `Incident report #${report.id} marked as resolved.`,
          "success"
        );
      } else if (type === "dismiss") {
        res = await dismissReport(report.id);
        if (res?.success === false) {
          throw new Error(res?.message || res?.error || "Failed to dismiss report.");
        }
        triggerAdminHaptic("tap");
        playAdminSuccessSound();
        showNotification?.(
          `Report #${report.id} dismissed and excluded from 3-strike auto-ban count.`,
          "success"
        );
      } else if (type === "warn") {
        res = await warnReport(report.id, "Official Warning Issued by Moderator");
        if (res?.success === false) {
          throw new Error(res?.message || res?.error || "Failed to issue warning.");
        }
        triggerAdminHaptic("tap");
        playAdminStepSound();
        showNotification?.(
          `Official warning issued for report #${report.id} (+1 strike recorded).`,
          "success"
        );
      }

      setPendingAction(null);
      if (typeof onAfterAction === "function") {
        onAfterAction();
      }
      if (typeof onSuccess === "function") {
        onSuccess();
      }
      return true;
    } catch (err) {
      notifyActionFailure(
        showNotification,
        err?.message || "Moderation action failed."
      );
      setPendingAction(null);
      return false;
    } finally {
      setIsModerating(false);
    }
  }, [
    pendingAction,
    isModerating,
    banUser,
    unbanUser,
    freezeUserWallet,
    unfreezeUserWallet,
    resolveReport,
    dismissReport,
    warnReport,
    showNotification,
    onAfterAction,
  ]);

  return {
    pendingAction,
    isModerating,
    cancelPendingAction,
    confirmPendingAction,
    handleBanUser,
    handleUnbanUser,
    handleFreezeWallet,
    handleUnfreezeWallet,
    handleResolveReport,
    handleDismissReport,
    handleWarnReport,
  };
}

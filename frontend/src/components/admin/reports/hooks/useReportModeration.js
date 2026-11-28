import { useCallback } from "react";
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
  showNotification?.(message);
}

export function useReportModeration(showNotification) {
  const {
    banUser,
    unbanUser,
    freezeUserWallet,
    unfreezeUserWallet,
    resolveReport,
  } = useRoseSparkeStore();

  // Moderate: One-Click Permanent Ban
  const handleBanUser = useCallback(
    async (report, e) => {
      if (e) e.stopPropagation();

      try {
        const res = await banUser(
          report.userId,
          report.reason || "Severe Misconduct Policy Violation"
        );
        if (res?.success === false) {
          notifyActionFailure(
            showNotification,
            res?.message || res?.error || "Action failed"
          );
          return;
        }
        triggerAdminHaptic("error");
        playAdminStepSound();
        showNotification?.(
          `🚨 Permanent Ban Executed: User ${report.userName} (${report.userId}) flagged, session invalidated & future logins disallowed.`
        );
      } catch (err) {
        notifyActionFailure(
          showNotification,
          `Failed to ban user: ${err?.message || "Unknown error"}`
        );
      }
    },
    [banUser, showNotification]
  );

  // Moderate: Unban User (Pardon / False Alarm)
  const handleUnbanUser = useCallback(
    async (report, e) => {
      if (e) e.stopPropagation();

      try {
        const res = await unbanUser(report.userId);
        if (res?.success === false) {
          notifyActionFailure(
            showNotification,
            res?.message || res?.error || "Action failed"
          );
          return;
        }
        triggerAdminHaptic("tap");
        playAdminSuccessSound();
        showNotification?.(
          `✓ User ${report.userName} (${report.userId}) has been unbanned.`
        );
      } catch (err) {
        notifyActionFailure(
          showNotification,
          `Failed to unban user: ${err?.message || "Unknown error"}`
        );
      }
    },
    [unbanUser, showNotification]
  );

  // Moderate: Freeze Coins / Wallet
  const handleFreezeWallet = useCallback(
    async (report, e) => {
      if (e) e.stopPropagation();

      try {
        const res = await freezeUserWallet(report.userId);
        if (res?.success === false) {
          notifyActionFailure(
            showNotification,
            res?.message || res?.error || "Action failed"
          );
          return;
        }
        triggerAdminHaptic("tap");
        playAdminStepSound();
        showNotification?.(
          `🧊 Wallet Frozen: Confiscated/Locked ${res?.confiscatedCoins ?? 0} Coins for User ${report.userName}.`
        );
      } catch (err) {
        notifyActionFailure(
          showNotification,
          `Failed to freeze wallet: ${err?.message || "Unknown error"}`
        );
      }
    },
    [freezeUserWallet, showNotification]
  );

  // Moderate: Unfreeze Coins / Wallet
  const handleUnfreezeWallet = useCallback(
    async (report, e) => {
      if (e) e.stopPropagation();

      try {
        const res = await unfreezeUserWallet(report.userId);
        if (res?.success === false) {
          notifyActionFailure(
            showNotification,
            res?.message || res?.error || "Action failed"
          );
          return;
        }
        triggerAdminHaptic("tap");
        playAdminSuccessSound();
        showNotification?.(`✓ Wallet for ${report.userName} has been unfrozen.`);
      } catch (err) {
        notifyActionFailure(
          showNotification,
          `Failed to unfreeze wallet: ${err?.message || "Unknown error"}`
        );
      }
    },
    [unfreezeUserWallet, showNotification]
  );

  // Moderate: Dismiss / Mark Resolved
  const handleResolveReport = useCallback(
    async (report, e) => {
      if (e) e.stopPropagation();

      try {
        const res = await resolveReport(report.id);
        if (res?.success === false) {
          notifyActionFailure(
            showNotification,
            res?.message || res?.error || "Action failed"
          );
          return;
        }
        triggerAdminHaptic("success");
        playAdminSuccessSound();
        showNotification?.(`✓ Incident report #${report.id} marked as resolved.`);
      } catch (err) {
        notifyActionFailure(
          showNotification,
          `Failed to resolve report: ${err?.message || "Unknown error"}`
        );
      }
    },
    [resolveReport, showNotification]
  );

  return {
    handleBanUser,
    handleUnbanUser,
    handleFreezeWallet,
    handleUnfreezeWallet,
    handleResolveReport,
  };
}

import { Router } from "express";
import {
  getAdminLoginStatus,
  adminLogin,
  adminLogout,
  adminChangePassword,
  getMetrics,
  getDashboard,
  getIncome,
  getRegisterLadyInfo,
  registerLady,
  getHostInvites,
  revokeHostInvite,
  deleteHostInvite,
  getLadies,
  updateLady,
  deleteLady,
  getClients,
  updateClientCoins,
  banClient,
  freezeClientWallet,
  unfreezeClientWallet,
  deleteClient,
  getClientIdentity,
  getReports,
  resolveReport,
  warnReport,
  getUserAuditTrail,
  getAdminPayouts,
  syncAdminPayoutStatus,
  syncAllProcessingPayouts,
  updatePayoutStatus,
  getAdminPayoutSettings,
  updateAdminPayoutSettingsController,
  adminWithdraw,
  triggerAdminPayout,
} from "../controllers/adminController.js";
import { requireAdmin } from "../middlewares/adminMiddleware.js";
import {
  adminLoginLimiter,
  financialActionLimiter,
} from "../middlewares/rateLimiter.js";

const router = Router();

// 1. Admin Authentication Routes (Public Login & Logout, Protected Password Reset)
router.get("/login", getAdminLoginStatus);
router.post("/login", adminLoginLimiter, adminLogin);
router.post("/logout", adminLogout);
router.post("/change-password", requireAdmin, financialActionLimiter, adminChangePassword);

// 2. Admin Overview & Metrics (Protected by requireAdmin)
router.get("/dashboard", requireAdmin, getDashboard);
router.get("/metrics", requireAdmin, getMetrics);
router.get("/", requireAdmin, getDashboard);

// 3. Platform Financial, Admin Payouts & Income Breakdown (Protected by requireAdmin)
router.get("/income", requireAdmin, getIncome);
router.get("/payout-settings", requireAdmin, getAdminPayoutSettings);
router.put("/payout-settings", requireAdmin, updateAdminPayoutSettingsController);
router.post("/withdraw", requireAdmin, financialActionLimiter, adminWithdraw);

// 4. Host & Admin Payout Moderation & Instant Trigger (Protected by requireAdmin)
router.get("/payouts", requireAdmin, getAdminPayouts);
router.post("/payouts/sync-processing", requireAdmin, financialActionLimiter, syncAllProcessingPayouts);
router.post("/payouts/:payoutId/sync", requireAdmin, financialActionLimiter, syncAdminPayoutStatus);
router.post("/payouts/:payoutId/trigger", requireAdmin, financialActionLimiter, triggerAdminPayout);
router.put("/payouts/:payoutId", requireAdmin, updatePayoutStatus);

// 5. Host Onboarding / Lady Registration (Protected by requireAdmin)
router.get("/register-lady", requireAdmin, getRegisterLadyInfo);
router.post("/register-lady", requireAdmin, registerLady);
router.get("/invites", requireAdmin, getHostInvites);
router.put("/invites/:inviteId/revoke", requireAdmin, revokeHostInvite);
router.delete("/invites/:inviteId", requireAdmin, deleteHostInvite);

// 6. Host / Ladies Management (Aliases for /ladies and /ladies-list, Protected by requireAdmin)
router.get("/ladies", requireAdmin, getLadies);
router.get("/ladies-list", requireAdmin, getLadies);
router.put("/ladies/:hostId", requireAdmin, updateLady);
router.delete("/ladies/:hostId", requireAdmin, deleteLady);
router.delete("/hosts/:hostId", requireAdmin, deleteLady);

// 7. Client User Management (Aliases for /clients and /clients-list, Protected by requireAdmin)
router.get("/clients", requireAdmin, getClients);
router.get("/clients-list", requireAdmin, getClients);
router.put("/clients/:userId/coins", requireAdmin, updateClientCoins);
router.put("/clients/:userId/ban", requireAdmin, banClient);
router.put("/clients/:userId/freeze", requireAdmin, freezeClientWallet);
router.put("/clients/:userId/unfreeze", requireAdmin, unfreezeClientWallet);
router.delete("/clients/:userId", requireAdmin, deleteClient);
router.get("/clients/:userId/identity", requireAdmin, getClientIdentity);
router.get("/user-id/:userId/identity", requireAdmin, getClientIdentity);
router.get("/clients/:userId/audit-trail", requireAdmin, getUserAuditTrail);

// 8. Abuse Reports & Moderation (Protected by requireAdmin)
router.get("/reports", requireAdmin, getReports);
router.put("/reports/:reportId", requireAdmin, resolveReport);
router.put("/reports/:reportId/warn", requireAdmin, warnReport);

export default router;

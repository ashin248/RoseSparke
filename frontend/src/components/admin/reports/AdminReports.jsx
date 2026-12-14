import React, { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Scale, ChevronLeft, ChevronRight } from "lucide-react";
import ReportsHeader from "./components/ReportsHeader";
import ReportsStats from "./components/ReportsStats";
import ReportsSearch from "./components/ReportsSearch";
import ReportsFilters from "./components/ReportsFilters";
import ReportsEmptyState from "./components/ReportsEmptyState";
import ReportsTable from "./components/ReportsTable";
import ReportsCards from "./components/ReportsCards";
import IncidentDetailsModal from "./components/IncidentDetailsModal";
import DossierModal from "./components/DossierModal";
import { useReports } from "./hooks/useReports";
import { useReportFilters } from "./hooks/useReportFilters";
import { useReportModeration } from "./hooks/useReportModeration";
import { useDossier } from "./hooks/useDossier";

function getModerationConfirmCopy(action) {
  const userName = action?.report?.userName || "this user";
  const userId = action?.report?.userCode || action?.report?.userId || "";
  switch (action?.type) {
    case "ban":
      return {
        title: "Confirm Permanent Ban",
        body: `Permanently ban ${userName} (${userId})? Their active session will be revoked and future logins blocked.`,
        confirmLabel: "Yes, Ban User",
        confirmClass: "bg-rose-600 hover:bg-rose-500 text-white",
      };
    case "unban":
      return {
        title: "Confirm Unban User",
        body: `Lift the ban and restore account access for ${userName} (${userId})?`,
        confirmLabel: "Yes, Unban User",
        confirmClass: "bg-emerald-600 hover:bg-emerald-500 text-white",
      };
    case "freeze":
      return {
        title: "Confirm Freeze Wallet",
        body: `Freeze and lock the coin balance for ${userName} (${userId})?`,
        confirmLabel: "Yes, Freeze Wallet",
        confirmClass: "bg-cyan-600 hover:bg-cyan-500 text-white",
      };
    case "unfreeze":
      return {
        title: "Confirm Unfreeze Wallet",
        body: `Restore and unfreeze the coin wallet for ${userName} (${userId})?`,
        confirmLabel: "Yes, Unfreeze Wallet",
        confirmClass: "bg-emerald-600 hover:bg-emerald-500 text-white",
      };
    case "warn":
      return {
        title: "Confirm Official Warning",
        body: `Issue an official moderation warning for report #${action?.report?.id} against ${userName}? This adds +1 strike to the user's moderation record and marks the report as warned.`,
        confirmLabel: "Yes, Issue Warning",
        confirmClass: "bg-amber-500 hover:bg-amber-400 text-slate-950",
      };
    case "dismiss":
      return {
        title: "Confirm Dismiss False Report",
        body: `Dismiss report #${action?.report?.id} against ${userName}? It will be marked as dismissed and excluded from the 3-strike auto-ban count.`,
        confirmLabel: "Yes, Dismiss Report",
        confirmClass: "bg-slate-600 hover:bg-slate-500 text-white",
      };
    case "resolve":
    default:
      return {
        title: "Confirm Resolve Incident",
        body: `Mark incident report #${action?.report?.id} against ${userName} as resolved?`,
        confirmLabel: "Yes, Mark Resolved",
        confirmClass: "bg-emerald-600 hover:bg-emerald-500 text-white",
      };
  }
}

export default function AdminReports() {
  const reports = useReports();
  const filters = useReportFilters(reports.allReports, reports.getClientData);
  const moderation = useReportModeration(reports.showNotification, reports.refreshReports);
  const dossier = useDossier();

  const [inspectIncidentId, setInspectIncidentId] = useState(null);

  const inspectIncident = useMemo(() => {
    if (inspectIncidentId == null) return null;
    return (
      reports.allReports.find(
        (r) => String(r.id) === String(inspectIncidentId)
      ) || null
    );
  }, [reports.allReports, inspectIncidentId]);

  const confirmCopy = moderation.pendingAction
    ? getModerationConfirmCopy(moderation.pendingAction)
    : null;

  return (
    <div className="min-h-[100dvh] w-full bg-[#070712] text-white flex flex-col justify-between selection:bg-rose-500 selection:text-white relative overflow-x-hidden font-sans">
      {/* Background Ambient Glows */}
      <div className="fixed top-[-10%] left-[-10%] w-[500px] h-[500px] rounded-full bg-rose-600/12 blur-[140px] pointer-events-none" />
      <div className="fixed bottom-[-10%] right-[-10%] w-[500px] h-[500px] rounded-full bg-purple-600/10 blur-[150px] pointer-events-none" />
      <div className="fixed top-[40%] right-[10%] w-[350px] h-[350px] rounded-full bg-pink-600/10 blur-[130px] pointer-events-none" />

      {/* Top Header */}
      <ReportsHeader
        pendingCount={reports.pendingCount}
        notice={reports.notice}
        onDismissNotice={reports.dismissNotification}
        onSignOut={reports.handleSignOut}
      />

      {/* Main Content Area */}
      <main className="max-w-7xl w-full mx-auto p-4 sm:p-8 space-y-6 sm:space-y-8 flex-1 relative z-10">
        {/* 1. QUICK METRICS OVERVIEW */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-violet-950/30 border border-violet-500/30">
          <div className="flex items-center gap-2.5 text-xs text-violet-200">
            <Scale className="w-4 h-4 text-violet-400 shrink-0" />
            <span>
              Public IT Rules 2021 grievances also have a dedicated SLA Queue with 24h/15d tracking &amp; direct email replies.
            </span>
          </div>
          <Link
            to="/admin/grievances"
            className="px-3.5 py-1.5 rounded-xl bg-violet-600/30 hover:bg-violet-600/45 border border-violet-400/40 text-violet-100 text-xs font-bold shrink-0 transition-all"
          >
            Open Dedicated Grievance Queue →
          </Link>
        </div>

        <ReportsStats
          totalCount={reports.allReports.length}
          pendingCount={reports.pendingCount}
          bannedCount={reports.bannedCount}
          frozenCount={reports.frozenCount}
          statusFilter={filters.statusFilter}
          onSelectFilter={filters.setStatusFilter}
        />

        {/* 2. SEARCH & FILTER CONTROLS */}
        <div className="p-4 sm:p-5 rounded-3xl bg-[#0b0b1a]/95 backdrop-blur-xl border border-white/10 space-y-4 shadow-xl">
          <ReportsSearch
            searchTerm={filters.searchTerm}
            setSearchTerm={filters.setSearchTerm}
            viewMode={filters.viewMode}
            setViewMode={filters.setViewMode}
          />

          <ReportsFilters
            totalCount={reports.allReports.length}
            pendingCount={reports.pendingCount}
            bannedCount={reports.bannedCount}
            frozenCount={reports.frozenCount}
            resolvedCount={reports.resolvedCount}
            dismissedCount={reports.dismissedCount}
            grievanceCount={reports.grievanceCount}
            statusFilter={filters.statusFilter}
            setStatusFilter={filters.setStatusFilter}
            reasonFilter={filters.reasonFilter}
            setReasonFilter={filters.setReasonFilter}
          />
        </div>

        {/* 3. ABUSE REPORTS FEED (TABLE OR CARDS VIEW) */}
        {filters.filteredReports.length === 0 ? (
          <ReportsEmptyState
            isLoading={reports.isLoadingReports && reports.allReports.length === 0}
            hasActiveFilters={filters.hasActiveFilters}
            onClearFilters={filters.clearFilters}
          />
        ) : filters.viewMode === "table" ? (
          <ReportsTable
            reports={filters.filteredReports}
            getClientData={reports.getClientData}
            isLoadingDossier={dossier.isLoadingDossier}
            isModerating={moderation.isModerating}
            onBanUser={moderation.handleBanUser}
            onUnbanUser={moderation.handleUnbanUser}
            onFreezeWallet={moderation.handleFreezeWallet}
            onUnfreezeWallet={moderation.handleUnfreezeWallet}
            onResolveReport={moderation.handleResolveReport}
            onDismissReport={moderation.handleDismissReport}
            onWarnReport={moderation.handleWarnReport}
            onExportDossier={dossier.handleExportDossier}
            onInspectIncident={(report) => setInspectIncidentId(report?.id ?? null)}
          />
        ) : (
          <ReportsCards
            reports={filters.filteredReports}
            getClientData={reports.getClientData}
            isLoadingDossier={dossier.isLoadingDossier}
            isModerating={moderation.isModerating}
            onBanUser={moderation.handleBanUser}
            onUnbanUser={moderation.handleUnbanUser}
            onFreezeWallet={moderation.handleFreezeWallet}
            onUnfreezeWallet={moderation.handleUnfreezeWallet}
            onResolveReport={moderation.handleResolveReport}
            onDismissReport={moderation.handleDismissReport}
            onWarnReport={moderation.handleWarnReport}
            onExportDossier={dossier.handleExportDossier}
            onInspectIncident={(report) => setInspectIncidentId(report?.id ?? null)}
          />
        )}

        {/* SERVER-SIDE PAGINATION */}
        {reports.pagination.total > reports.pagination.limit && (
          <div className="p-4 rounded-2xl bg-[#0b0b1a]/95 border border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs font-mono text-gray-300">
            <span>
              Page {reports.pagination.page} of {reports.pagination.totalPages} ({reports.pagination.total.toLocaleString()} total reports)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={reports.page <= 1 || reports.isLoadingReports}
                onClick={() => reports.setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={!reports.pagination.hasMore || reports.isLoadingReports}
                onClick={() => reports.setPage((p) => p + 1)}
                className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </main>

      {/* DETAILED FORENSIC INCIDENT MODAL */}
      <IncidentDetailsModal
        inspectIncident={inspectIncident}
        client={inspectIncident ? reports.getClientData(inspectIncident.userId) : null}
        isLoadingDossier={dossier.isLoadingDossier}
        isModerating={moderation.isModerating}
        onClose={() => setInspectIncidentId(null)}
        onBanUser={moderation.handleBanUser}
        onUnbanUser={moderation.handleUnbanUser}
        onFreezeWallet={moderation.handleFreezeWallet}
        onUnfreezeWallet={moderation.handleUnfreezeWallet}
        onResolveReport={moderation.handleResolveReport}
        onDismissReport={moderation.handleDismissReport}
        onWarnReport={moderation.handleWarnReport}
        onExportDossier={dossier.handleExportDossier}
      />

      {/* LAW ENFORCEMENT COMPLIANCE AUDIT DOSSIER MODAL */}
      <DossierModal
        dossierData={dossier.dossierData}
        dossierError={dossier.dossierError}
        onClose={dossier.closeDossier}
      />

      {/* MODERATION ACTION CONFIRMATION MODAL */}
      {moderation.pendingAction && confirmCopy && (
        <div
          className="fixed inset-0 z-[60] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onMouseDown={(event) => {
            if (!moderation.isModerating && event.target === event.currentTarget) {
              moderation.cancelPendingAction();
            }
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="moderation-confirm-title"
            className="max-w-md w-full rounded-3xl bg-[#0c0c1e] border border-rose-500/40 p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
              <h3 id="moderation-confirm-title" className="text-base font-black text-white">
                {confirmCopy.title}
              </h3>
            </div>

            <p className="text-xs sm:text-sm text-gray-300 leading-relaxed">
              {confirmCopy.body}
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={moderation.isModerating}
                onClick={moderation.cancelPendingAction}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-gray-200 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={moderation.isModerating}
                onClick={moderation.confirmPendingAction}
                className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer disabled:opacity-50 ${confirmCopy.confirmClass}`}
              >
                {moderation.isModerating ? "Processing..." : confirmCopy.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="p-4 sm:p-6 border-t border-white/10 text-center text-xs text-gray-500">
        RoseSparke Administrative Command Center • Safety &amp; Trust Incident Response Division
      </footer>
    </div>
  );
}

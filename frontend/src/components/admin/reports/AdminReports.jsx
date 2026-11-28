import React, { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { Shield, Lock } from "lucide-react";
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

export default function AdminReports() {
  const reports = useReports();
  const filters = useReportFilters(reports.allReports);
  const moderation = useReportModeration(reports.showNotification);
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

  const isAuthenticated = reports.adminSession?.isAuthenticated === true;

  if (!isAuthenticated) {
    return (
      <div className="min-h-[100dvh] w-full bg-[#070712] text-white flex flex-col justify-center items-center px-4 relative overflow-hidden font-sans">
        <div className="fixed top-[-10%] left-[-10%] w-[400px] h-[400px] rounded-full bg-rose-600/10 blur-[100px] pointer-events-none" />
        <div className="w-full max-w-md p-8 rounded-3xl bg-[#0F0F22]/90 backdrop-blur-2xl border border-white/10 shadow-[0_15px_50px_rgba(0,0,0,0.7)] text-center relative z-10">
          <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400">
            <Lock className="w-8 h-8" />
          </div>
          <h2 className="text-2xl font-black text-white">Admin Authorization Required</h2>
          <p className="text-xs text-gray-400 mt-2">
            Please log in with your administrative credentials to access Incident Moderation.
          </p>
          <div className="mt-6 space-y-3">
            <Link
              to="/admin/login"
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-rose-600 to-red-600 text-white font-extrabold text-sm flex items-center justify-center gap-2"
            >
              <Shield className="w-4 h-4" />
              <span>Go to Admin Login</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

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
        onSignOut={reports.handleSignOut}
      />

      {/* Main Content Area */}
      <main className="max-w-7xl w-full mx-auto p-4 sm:p-8 space-y-6 sm:space-y-8 flex-1 relative z-10">
        {/* 1. QUICK METRICS OVERVIEW */}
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
            statusFilter={filters.statusFilter}
            setStatusFilter={filters.setStatusFilter}
            reasonFilter={filters.reasonFilter}
            setReasonFilter={filters.setReasonFilter}
          />
        </div>

        {/* 3. ABUSE REPORTS FEED (TABLE OR CARDS VIEW) */}
        {filters.filteredReports.length === 0 ? (
          <ReportsEmptyState />
        ) : filters.viewMode === "table" ? (
          <ReportsTable
            reports={filters.filteredReports}
            getClientData={reports.getClientData}
            isLoadingDossier={dossier.isLoadingDossier}
            onBanUser={moderation.handleBanUser}
            onUnbanUser={moderation.handleUnbanUser}
            onFreezeWallet={moderation.handleFreezeWallet}
            onUnfreezeWallet={moderation.handleUnfreezeWallet}
            onResolveReport={moderation.handleResolveReport}
            onExportDossier={dossier.handleExportDossier}
            onInspectIncident={(report) => setInspectIncidentId(report?.id ?? null)}
          />
        ) : (
          <ReportsCards
            reports={filters.filteredReports}
            getClientData={reports.getClientData}
            isLoadingDossier={dossier.isLoadingDossier}
            onBanUser={moderation.handleBanUser}
            onUnbanUser={moderation.handleUnbanUser}
            onFreezeWallet={moderation.handleFreezeWallet}
            onUnfreezeWallet={moderation.handleUnfreezeWallet}
            onResolveReport={moderation.handleResolveReport}
            onExportDossier={dossier.handleExportDossier}
            onInspectIncident={(report) => setInspectIncidentId(report?.id ?? null)}
          />
        )}
      </main>

      {/* DETAILED FORENSIC INCIDENT MODAL */}
      <IncidentDetailsModal
        inspectIncident={inspectIncident}
        client={inspectIncident ? reports.getClientData(inspectIncident.userId) : null}
        isLoadingDossier={dossier.isLoadingDossier}
        onClose={() => setInspectIncidentId(null)}
        onBanUser={moderation.handleBanUser}
        onUnbanUser={moderation.handleUnbanUser}
        onFreezeWallet={moderation.handleFreezeWallet}
        onUnfreezeWallet={moderation.handleUnfreezeWallet}
        onResolveReport={moderation.handleResolveReport}
        onExportDossier={dossier.handleExportDossier}
      />

      {/* LAW ENFORCEMENT COMPLIANCE AUDIT DOSSIER MODAL */}
      <DossierModal
        dossierData={dossier.dossierData}
        dossierError={dossier.dossierError}
        onClose={dossier.closeDossier}
      />

      {/* Footer */}
      <footer className="p-4 sm:p-6 border-t border-white/10 text-center text-xs text-gray-500">
        RoseSparke Administrative Command Center • Safety &amp; Trust Incident Response Division
      </footer>
    </div>
  );
}

import React from "react";
import ReportsTableRow from "./ReportsTableRow";

export default function ReportsTable({
  reports,
  getClientData,
  isLoadingDossier,
  isModerating,
  onBanUser,
  onUnbanUser,
  onFreezeWallet,
  onUnfreezeWallet,
  onResolveReport,
  onDismissReport,
  onWarnReport,
  onExportDossier,
  onInspectIncident,
}) {
  return (
    <div className="rounded-3xl bg-[#0b0b1a]/95 backdrop-blur-xl border border-white/10 overflow-hidden shadow-2xl">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          {/* Table Header */}
          <thead className="bg-[#05050f]/80 text-[11px] font-mono text-gray-400 uppercase tracking-wider border-b border-white/10">
            <tr>
              <th className="py-3.5 px-4">Status &amp; Priority</th>
              <th className="py-3.5 px-4">Reporter / Complainant</th>
              <th className="py-3.5 px-4">Reported Party / Account</th>
              <th className="py-3.5 px-4">Incident Meta &amp; Source</th>
              <th className="py-3.5 px-4">Violation Reason &amp; Notes</th>
              <th className="py-3.5 px-4 text-right">Moderation Actions</th>
            </tr>
          </thead>

          {/* Table Body */}
          <tbody className="divide-y divide-white/5">
            {reports.map((report) => (
              <ReportsTableRow
                key={report.id}
                report={report}
                client={getClientData(report.userId)}
                isLoadingDossier={isLoadingDossier}
                isModerating={isModerating}
                onBanUser={onBanUser}
                onUnbanUser={onUnbanUser}
                onFreezeWallet={onFreezeWallet}
                onUnfreezeWallet={onUnfreezeWallet}
                onResolveReport={onResolveReport}
                onDismissReport={onDismissReport}
                onWarnReport={onWarnReport}
                onExportDossier={onExportDossier}
                onInspectIncident={onInspectIncident}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

import React from "react";
import ReportCard from "./ReportCard";

export default function ReportsCards({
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
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
      {reports.map((report) => (
        <ReportCard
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
    </div>
  );
}

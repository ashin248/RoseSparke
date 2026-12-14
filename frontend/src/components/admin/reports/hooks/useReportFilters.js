import { useState, useMemo, useCallback } from "react";
import { getEffectiveReportStatus, isPublicGrievance } from "../utils/reportFormatters";

const KNOWN_REASON_KEYWORDS = [
  "nudity",
  "sexual",
  "abusive",
  "harassment",
  "underage",
  "fraud",
  "scam",
];

export function useReportFilters(reports = [], getClientData = null) {
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [reasonFilter, setReasonFilter] = useState("all");
  const [viewMode, setViewMode] = useState("table");

  const clearFilters = useCallback(() => {
    setSearchTerm("");
    setStatusFilter("all");
    setReasonFilter("all");
  }, []);

  const hasActiveFilters =
    Boolean(searchTerm.trim()) ||
    statusFilter !== "all" ||
    reasonFilter !== "all";

  const filteredReports = useMemo(() => {
    const query = String(searchTerm ?? "").trim().toLowerCase();
    const normalizedReasonFilter = String(reasonFilter ?? "").toLowerCase();

    return (reports || []).filter((r) => {
      const client =
        typeof getClientData === "function" ? getClientData(r.userId) : null;
      const st = getEffectiveReportStatus(r, client);

      // 1. Status / Source Filter (aligned with effective row/card state)
      if (statusFilter === "pending" && !st.isPending) return false;
      if (statusFilter === "banned" && !st.isBanned) return false;
      if (statusFilter === "frozen" && !st.isFrozen) return false;
      if (statusFilter === "resolved" && !st.isResolved) return false;
      if (statusFilter === "dismissed" && !st.isDismissed) return false;
      if (statusFilter === "grievance" && !isPublicGrievance(r)) return false;

      // 2. Reason Filter
      if (reasonFilter !== "all") {
        const combinedReason = `${r.reasonTag ?? ""} ${r.reason ?? ""}`.toLowerCase();
        if (normalizedReasonFilter === "other") {
          const matchesKnown = KNOWN_REASON_KEYWORDS.some((kw) =>
            combinedReason.includes(kw)
          );
          if (matchesKnown && !combinedReason.includes("other")) return false;
        } else if (!combinedReason.includes(normalizedReasonFilter)) {
          return false;
        }
      }

      // 3. Search Query
      if (query) {
        const matchesUser =
          String(r.id ?? "").toLowerCase().includes(query) ||
          String(r.userName ?? "").toLowerCase().includes(query) ||
          String(r.userCode ?? "").toLowerCase().includes(query) ||
          String(r.userId ?? "").toLowerCase().includes(query) ||
          String(r.userPhone ?? "").toLowerCase().includes(query);
        const matchesHost =
          String(r.hostName ?? "").toLowerCase().includes(query) ||
          String(r.reporterName ?? "").toLowerCase().includes(query) ||
          String(r.complainantName ?? "").toLowerCase().includes(query) ||
          String(r.complainantEmail ?? "").toLowerCase().includes(query) ||
          String(r.complainantPhone ?? "").toLowerCase().includes(query) ||
          String(r.ticketNumber ?? "").toLowerCase().includes(query);
        const matchesReason =
          String(r.reasonTag ?? "").toLowerCase().includes(query) ||
          String(r.incidentType ?? "").toLowerCase().includes(query) ||
          String(r.reason ?? "").toLowerCase().includes(query) ||
          String(r.notes ?? "").toLowerCase().includes(query);
        if (!matchesUser && !matchesHost && !matchesReason) return false;
      }

      return true;
    });
  }, [reports, getClientData, statusFilter, reasonFilter, searchTerm]);

  return {
    searchTerm,
    setSearchTerm,
    statusFilter,
    setStatusFilter,
    reasonFilter,
    setReasonFilter,
    viewMode,
    setViewMode,
    filteredReports,
    hasActiveFilters,
    clearFilters,
  };
}

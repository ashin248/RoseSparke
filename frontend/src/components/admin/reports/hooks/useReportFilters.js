import { useState, useMemo } from "react";

export function useReportFilters(reports = []) {
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [reasonFilter, setReasonFilter] = useState("all");
  const [viewMode, setViewMode] = useState("table");

  const filteredReports = useMemo(() => {
    const query = String(searchTerm ?? "").trim().toLowerCase();
    const normalizedReasonFilter = String(reasonFilter ?? "").toLowerCase();

    return (reports || []).filter((r) => {
      // 1. Status Filter
      if (statusFilter === "pending" && r.status !== "pending") return false;
      if (statusFilter === "banned" && r.status !== "banned") return false;
      if (statusFilter === "frozen" && r.status !== "frozen") return false;
      if (
        statusFilter === "resolved" &&
        r.status !== "resolved" &&
        r.status !== "dismissed"
      ) {
        return false;
      }

      // 2. Reason Filter
      if (reasonFilter !== "all") {
        const tag = String(r.reasonTag ?? "").toLowerCase();
        if (!tag.includes(normalizedReasonFilter)) return false;
      }

      // 3. Search Query
      if (query) {
        const matchesUser =
          String(r.userName ?? "").toLowerCase().includes(query) ||
          String(r.userId ?? "").toLowerCase().includes(query) ||
          String(r.userPhone ?? "").toLowerCase().includes(query) ||
          String(r.userEmail ?? "").toLowerCase().includes(query);
        const matchesHost = String(r.hostName ?? "").toLowerCase().includes(query);
        const matchesReason =
          String(r.reason ?? "").toLowerCase().includes(query) ||
          String(r.notes ?? "").toLowerCase().includes(query);
        if (!matchesUser && !matchesHost && !matchesReason) return false;
      }

      return true;
    });
  }, [reports, statusFilter, reasonFilter, searchTerm]);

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
  };
}

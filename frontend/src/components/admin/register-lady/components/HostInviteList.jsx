import React from "react";
import {
  Eye,
  Check,
  Link2,
  MoreVertical,
  MessageCircle,
  Copy,
  Ban,
  Trash2,
} from "lucide-react";
import { formatValidityLabel } from "../../../../utils/inviteCrypto";
import { formatDateTime } from "../utils/hostFormatters";

export default function HostInviteList({
  isLoading,
  totalCount,
  trackingFilter,
  setTrackingFilter,
  searchQuery,
  setSearchQuery,
  filteredInvites,
  copiedRowId,
  activeMenuId,
  setActiveMenuId,
  menuRef,
  onInspectInvite,
  onCopyRowLink,
  onDispatchRowWhatsApp,
  onRevokeInvite,
  onDeleteInvite,
}) {
  return (
    <div className="rounded-3xl bg-[#070714] border border-[#3b1d60] shadow-[0_0_50px_rgba(59,29,96,0.25)] p-6 sm:p-8 space-y-5">
      {/* Header & Filter Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <h2 className="text-lg font-bold text-white">Recent Host Invitations</h2>
          <span className="px-2.5 py-0.5 rounded-full bg-[#201035] border border-purple-500/30 text-purple-300 text-xs font-bold">
            {totalCount} Total
          </span>
        </div>

        {/* Filter Pills */}
        <div className="flex flex-wrap items-center gap-1">
          {[
            { id: "all", label: "All" },
            { id: "pending", label: "Pending" },
            { id: "used", label: "Used" },
            { id: "expired", label: "Expired" },
            { id: "revoked", label: "Revoked" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setTrackingFilter(f.id)}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                trackingFilter === f.id
                  ? "border border-pink-500/50 bg-pink-950/30 text-pink-300 shadow-sm"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <input
          type="text"
          placeholder="Search invitations..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full bg-[#0b0b17] border border-[#23233b] rounded-xl px-4 py-3 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-purple-500 transition-colors"
        />
      </div>

      {/* Table of Invitations */}
      <div className="overflow-x-auto pb-20">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-[#23233b] text-gray-400 text-[11px] font-bold uppercase tracking-wider">
              <th className="py-3 px-3">HOST / NOTE</th>
              <th className="py-3 px-3">ISSUED TIME</th>
              <th className="py-3 px-3">VALIDITY</th>
              <th className="py-3 px-3">STATUS</th>
              <th className="py-3 px-3 text-right">ACTIONS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1e1e32]">
            {isLoading && totalCount === 0 ? (
              <tr>
                <td colSpan="5" className="py-8 text-center text-gray-400 text-xs">
                  Loading host invitations...
                </td>
              </tr>
            ) : filteredInvites.length === 0 ? (
              <tr>
                <td colSpan="5" className="py-8 text-center text-gray-500 text-xs">
                  {totalCount === 0
                    ? "No host invitations created yet."
                    : "No invitations match your current filter or search query."}
                </td>
              </tr>
            ) : (
              filteredInvites.map((inv, rowIndex) => {
                const isCopied = copiedRowId === inv.id;
                const isPending = (inv.computedStatus || inv.status) === "pending";
                const initialLetter = (
                  inv.nameNote?.trim()?.charAt(0) ||
                  "H"
                ).toUpperCase();
                const createdDates = formatDateTime(inv.createdAt);
                const expiresDates = formatDateTime(inv.expiresAt);
                const usedDates = formatDateTime(inv.usedAt);
                const openUpward =
                  filteredInvites.length > 2 &&
                  rowIndex >= filteredInvites.length - 2;

                return (
                  <tr key={inv.id} className="hover:bg-white/[0.02] transition-colors">
                    {/* Provider & Note */}
                    <td className="py-3.5 px-3">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-purple-600 to-indigo-600 flex items-center justify-center text-white font-bold text-xs shrink-0 shadow">
                          {initialLetter}
                        </div>
                        <div>
                          <div className="font-bold text-white tracking-wide">{inv.phone}</div>
                          <div className="text-[11px] text-gray-400 mt-0.5">
                            {inv.nameNote || "Host Onboarding"}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Issued Time */}
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <div className="text-white font-medium">{createdDates.date}</div>
                      <div className="text-[11px] text-gray-400">{createdDates.time}</div>
                    </td>

                    {/* Validity */}
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <div className="text-white font-medium">
                        {(inv.computedStatus || inv.status) === "used"
                          ? "Used"
                          : formatValidityLabel(inv.validity)}
                      </div>
                      <div className="text-[11px] text-gray-400">
                        {(inv.computedStatus || inv.status) === "used"
                          ? `Used on: ${usedDates.date} ${usedDates.time}`
                          : `Expires: ${expiresDates.date} ${expiresDates.time}`}
                      </div>
                    </td>

                    {/* Status Pill */}
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      {inv.computedStatus === "pending" && (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#251706] border border-amber-500/30 text-amber-400 font-semibold text-xs">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                          <span>Pending</span>
                        </span>
                      )}
                      {inv.computedStatus === "used" && (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#072412] border border-emerald-500/30 text-emerald-400 font-semibold text-xs">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                          <span>Used</span>
                        </span>
                      )}
                      {inv.computedStatus === "expired" && (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#250810] border border-rose-500/30 text-rose-400 font-semibold text-xs">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                          <span>Expired</span>
                        </span>
                      )}
                      {inv.computedStatus === "revoked" && (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#181820] border border-gray-600 text-gray-400 font-semibold text-xs">
                          <span>Revoked</span>
                        </span>
                      )}
                    </td>

                    {/* Actions Column: Eye, Copy, More Menu */}
                    <td className="py-3.5 px-3 text-right whitespace-nowrap">
                      <div
                        ref={activeMenuId === inv.id ? menuRef : null}
                        className="inline-flex items-center gap-1 relative"
                      >
                        {/* Eye icon to view details */}
                        <button
                          type="button"
                          onClick={() => onInspectInvite(inv)}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                          title="View details"
                          aria-label="View invitation details"
                        >
                          <Eye className="w-4 h-4" />
                        </button>

                        {/* Copy Link icon */}
                        <button
                          type="button"
                          disabled={!isPending}
                          onClick={() => onCopyRowLink(inv)}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-pink-300 hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                          title={
                            !isPending
                              ? "Only active pending invites can be copied"
                              : isCopied
                              ? "Copied!"
                              : "Copy Link"
                          }
                          aria-label="Copy invite link"
                        >
                          {isCopied ? (
                            <Check className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <Link2 className="w-4 h-4" />
                          )}
                        </button>

                        {/* More menu icon */}
                        <button
                          type="button"
                          onClick={() =>
                            setActiveMenuId(activeMenuId === inv.id ? null : inv.id)
                          }
                          className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                          title="More options"
                          aria-label="More invitation actions"
                          aria-expanded={activeMenuId === inv.id}
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {/* Dropdown Menu */}
                        {activeMenuId === inv.id && (
                          <div
                            className={`absolute right-0 ${
                              openUpward ? "bottom-8" : "top-8"
                            } z-50 w-44 rounded-xl bg-[#0f0f22] border border-white/15 p-1.5 shadow-2xl text-left`}
                          >
                            {isPending && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDispatchRowWhatsApp(inv);
                                    setActiveMenuId(null);
                                  }}
                                  className="w-full px-3 py-2 rounded-lg text-xs font-semibold text-emerald-400 hover:bg-white/10 flex items-center gap-2 cursor-pointer"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>Send WhatsApp</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    onCopyRowLink(inv);
                                    setActiveMenuId(null);
                                  }}
                                  className="w-full px-3 py-2 rounded-lg text-xs font-semibold text-gray-300 hover:bg-white/10 flex items-center gap-2 cursor-pointer"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copy URL</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => onRevokeInvite(inv)}
                                  className="w-full px-3 py-2 rounded-lg text-xs font-semibold text-rose-400 hover:bg-white/10 flex items-center gap-2 cursor-pointer"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                  <span>Revoke Token</span>
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              onClick={() => onDeleteInvite(inv)}
                              className="w-full px-3 py-2 rounded-lg text-xs font-semibold text-gray-400 hover:text-white hover:bg-white/10 flex items-center gap-2 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete Record</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

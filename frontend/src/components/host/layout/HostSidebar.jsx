
import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  PhoneCall,
  Wallet,
  Clock,
  Building2,
  ShieldAlert,
  User,
  Settings,
  LogOut,
} from "lucide-react";

import { DEFAULT_APP_AVATAR } from "../../../utils/imageUpload";
import { triggerHaptic } from "../../../utils/haptics";

/**
 * RoseSparke Host Sidebar Component
 *
 * Desktop and tablet navigation for:
 * Workstation, Financials, Call History, Payouts,
 * Profile, Safety, and Settings.
 */
export function HostSidebar({
  activeHost,
  activeHostAvatar,
  activeSection,
  onSwitchSection,
  onLogout,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const isOnline = Boolean(activeHost?.online ?? activeHost?.isOnline ?? false);

  const navItems = [
    {
      id: "calls",
      label: "Call Workstation",
      icon: PhoneCall,
      path: "/host/dashboard",
    },
    {
      id: "about",
      label: "Financial Overview",
      icon: Wallet,
      path: "/host/dashboard",
    },
    {
      id: "history",
      label: "Call History",
      icon: Clock,
      path: "/host/history",
    },
    {
      id: "payouts",
      label: "Payouts & Bank",
      icon: Building2,
      path: "/host/payouts",
    },
    {
      id: "profile",
      label: "Host Profile",
      icon: User,
      path: "/host/profile",
    },
    {
      id: "safety",
      label: "Safety & Blocks",
      icon: ShieldAlert,
      path: "/host/safety",
    },
    {
      id: "settings",
      label: "Settings",
      icon: Settings,
      path: "/host/settings",
    },
  ];

  const handleNavigation = (item) => {
    triggerHaptic(10);

    if (item.id === "calls" || item.id === "about") {
      onSwitchSection?.(item.id);
      if (location.pathname !== item.path) {
        navigate(item.path);
      }
      return;
    }

    if (location.pathname !== item.path) {
      navigate(item.path);
    }
  };

  const handleLogout = () => {
    triggerHaptic(10);
    onLogout?.();
  };

  const isNavItemSelected = (item) => {
    if (item.id === "calls" || item.id === "about") {
      return (
        location.pathname === item.path &&
        activeSection === item.id
      );
    }

    return location.pathname === item.path;
  };

  return (
    <aside className="hidden h-full w-64 flex-col justify-between border-r border-white/10 bg-[#090a18] p-4 md:flex">
      <div className="space-y-6">
        {/* Brand and host identity */}
        <div className="flex items-center gap-3 px-2">
          <div className="relative shrink-0">
            <img
              src={activeHostAvatar || DEFAULT_APP_AVATAR}
              alt={activeHost?.name || "Host"}
              className="h-10 w-10 rounded-full object-cover ring-2 ring-fuchsia-500/60"
              onError={(event) => {
                const image = event.currentTarget;

                if (image.dataset.fallbackApplied === "true") {
                  return;
                }

                image.dataset.fallbackApplied = "true";
                image.src = DEFAULT_APP_AVATAR;
              }}
            />

            <span
              aria-label={isOnline ? "Online" : "Offline"}
              className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-[#090a18] ${
                isOnline
                  ? "animate-pulse bg-emerald-400"
                  : "bg-zinc-500"
              }`}
            />
          </div>

          <div className="min-w-0">
            <h3 className="truncate text-sm font-extrabold text-white">
              {activeHost?.name || "Host"}
            </h3>

            <span className="flex items-center gap-1 font-mono text-[11px] text-gray-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              <span>RoseSparke Host</span>
            </span>
          </div>
        </div>

        {/* Navigation links */}
        <nav
          className="space-y-1"
          aria-label="Host navigation"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isSelected = isNavItemSelected(item);

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigation(item)}
                aria-current={isSelected ? "page" : undefined}
                aria-label={item.label}
                className={`flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all ${
                  isSelected
                    ? "border-purple-500/40 bg-purple-600/20 text-purple-200 shadow-sm"
                    : "border-transparent text-gray-400 hover:bg-white/5 hover:text-white"
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${
                    isSelected
                      ? "text-purple-400"
                      : "text-gray-400"
                  }`}
                  aria-hidden="true"
                />

                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Logout button */}
      {onLogout && (
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-bold text-rose-300 transition-all hover:bg-rose-500/20"
        >
          <LogOut
            className="h-4 w-4 text-rose-400"
            aria-hidden="true"
          />

          <span>Logout</span>
        </button>
      )}
    </aside>
  );
}

export default HostSidebar;

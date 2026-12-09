
import React from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useRoseSparkeStore } from "../../context/RoseSparkeStore";

function AuthLoadingScreen() {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#070712]">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-violet-500/20 border-t-violet-500" />
    </div>
  );
}

export default function ProtectedRoute({ children }) {
  const { authUser, isAuthLoading } = useRoseSparkeStore();
  const location = useLocation();

  if (isAuthLoading) {
    return <AuthLoadingScreen />;
  }

  if (!authUser || authUser.isBanned === true) {
    return (
      <Navigate
        to="/auth"
        state={{ from: location }}
        replace
      />
    );
  }

  return children;
}

export function AdminRoute({ children }) {
  const { adminSession, isAdminAuthLoading } = useRoseSparkeStore();
  const location = useLocation();

  if (isAdminAuthLoading) {
    return <AuthLoadingScreen />;
  }

  if (adminSession?.isAuthenticated !== true) {
    return (
      <Navigate
        to="/admin/login"
        state={{ from: location }}
        replace
      />
    );
  }

  return children;
}

export function HostRoute({ children }) {
  const { currentHost, isHostAuthLoading } = useRoseSparkeStore();
  const location = useLocation();

  if (isHostAuthLoading) {
    return <AuthLoadingScreen />;
  }

  if (
    !currentHost?.id ||
    currentHost.isApproved === false ||
    currentHost.isSuspended === true ||
    currentHost.isBanned === true ||
    currentHost.isDeleted === true ||
    currentHost.isActive === false ||
    currentHost.status === "suspended" ||
    currentHost.status === "deleted"
  ) {
    return (
      <Navigate
        to="/host/login"
        state={{ from: location }}
        replace
      />
    );
  }

  return children;
}

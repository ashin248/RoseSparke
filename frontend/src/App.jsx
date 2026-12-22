import React, { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate, Outlet } from "react-router-dom";

import { RoseSparkeProvider } from "./context/RoseSparkeStore";

import ProtectedRoute, {
  AdminRoute,
  HostRoute,
} from "./components/auth/ProtectedRoute";

import ErrorBoundary from "./components/common/ErrorBoundary";
import SecurityShield from "./components/common/SecurityShield";
import MobileOnlyGuard from "./components/common/MobileOnlyGuard";
import MobileFrame from "./components/common/MobileFrame";

const RoseSparkeFrontend = lazy(() => import("./RoseSparkeFrontend"));
const WalletPage = lazy(() => import("./pages/WalletPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));

const HostLogin = lazy(() => import("./components/host/HostLogin"));
const HostWorkspaceLayout = lazy(() =>
  import("./components/host/layout/HostWorkspaceLayout")
);
const HostDashboard = lazy(() => import("./pages/host/HostDashboard"));
const HostJoin = lazy(() => import("./components/host/HostJoin"));

const HostCallHistory = lazy(() => import("./pages/host/HostCallHistory"));
const HostPayouts = lazy(() => import("./pages/host/HostPayouts"));
const HostProfile = lazy(() => import("./pages/host/HostProfile"));
const HostSettings = lazy(() => import("./pages/host/HostSettings"));
const HostSafety = lazy(() => import("./pages/host/HostSafety"));

const AdminLogin = lazy(() => import("./components/admin/AdminLogin"));
const AdminDashboard = lazy(() => import("./components/admin/AdminDashboard"));
const AdminRegisterLady = lazy(() =>
  import("./components/admin/register-lady/AdminRegisterLady")
);
const AdminLadiesList = lazy(() => import("./components/admin/AdminLadiesList"));
const AdminClientsList = lazy(() => import("./components/admin/AdminClientsList"));
const AdminReports = lazy(() => import("./components/admin/reports/AdminReports"));
const AdminIncomePage = lazy(() => import("./pages/admin/AdminIncomePage"));
const AdminOrdersPage = lazy(() => import("./pages/admin/AdminOrdersPage"));
const AdminSettingsPage = lazy(() => import("./pages/admin/AdminSettingsPage"));
const AdminAuditLogsPage = lazy(() => import("./pages/admin/AdminAuditLogsPage"));
const AdminLiveCallsPage = lazy(() => import("./pages/admin/AdminLiveCallsPage"));

const AuthPage = lazy(() => import("./components/auth/AuthPage"));
const AboutPage = lazy(() => import("./pages/AboutPage"));
const ContactPage = lazy(() => import("./pages/ContactPage"));
const RefundPolicyPage = lazy(() => import("./pages/RefundPolicyPage"));
const FaqPage = lazy(() => import("./pages/FaqPage"));
const NotFoundPage = lazy(() => import("./pages/NotFoundPage"));
const TermsPage = lazy(() => import("./pages/TermsPage"));

const isAdminPath = () => {
  if (typeof window === "undefined") return false;
  const path = String(window.location?.pathname || "").toLowerCase();
  return path === "/admin" || path.startsWith("/admin/");
};

const FrameLoader = () => (
  <div className="flex h-full w-full flex-1 items-center justify-center bg-[#070712]">
    <div className="h-8 w-8 animate-spin rounded-full border-2 border-violet-500/20 border-t-violet-500" />
  </div>
);

const PageLoader = () =>
  isAdminPath() ? (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#030308]">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-violet-500/20 border-t-violet-500" />
    </div>
  ) : (
    <MobileFrame>
      <FrameLoader />
    </MobileFrame>
  );

const MobileFrameOutlet = () => (
  <MobileFrame>
    <Suspense fallback={<FrameLoader />}>
      <Outlet />
    </Suspense>
  </MobileFrame>
);

export default function App() {
  return (
    <ErrorBoundary>
      <RoseSparkeProvider>
        <SecurityShield>
          <BrowserRouter>
            <MobileOnlyGuard>
              <Suspense fallback={<PageLoader />}>
                <Routes>
                  {/* Admin Control Panel Routes (Full Desktop/Responsive Layout — Excluded from Mobile Frame) */}
                  <Route
                    path="/admin"
                    element={<Navigate to="/admin/dashboard" replace />}
                  />

                  <Route path="/admin/login" element={<AdminLogin />} />

                  <Route
                    path="/admin/dashboard"
                    element={
                      <AdminRoute>
                        <AdminDashboard />
                      </AdminRoute>
                    }
                  />

                  <Route
                    path="/admin/register-lady"
                    element={
                      <AdminRoute>
                        <AdminRegisterLady />
                      </AdminRoute>
                    }
                  />

                  <Route
                    path="/admin/ladies-list"
                    element={
                      <AdminRoute>
                        <AdminLadiesList />
                      </AdminRoute>
                    }
                  />

                  <Route
                    path="/admin/clients-list"
                    element={
                      <AdminRoute>
                        <AdminClientsList />
                      </AdminRoute>
                    }
                  />

                  <Route
                    path="/admin/reports"
                    element={
                      <AdminRoute>
                        <AdminReports />
                      </AdminRoute>
                    }
                  />

                  <Route
                    path="/admin/income"
                    element={
                      <AdminRoute>
                        <AdminIncomePage />
                      </AdminRoute>
                    }
                  />

                  <Route
                    path="/admin/orders"
                    element={
                      <AdminRoute>
                        <AdminOrdersPage />
                      </AdminRoute>
                    }
                  />

                  <Route
                    path="/admin/settings"
                    element={
                      <AdminRoute>
                        <AdminSettingsPage />
                      </AdminRoute>
                    }
                  />

                  <Route
                    path="/admin/audit-logs"
                    element={
                      <AdminRoute>
                        <AdminAuditLogsPage />
                      </AdminRoute>
                    }
                  />

                  <Route
                    path="/admin/live-calls"
                    element={
                      <AdminRoute>
                        <AdminLiveCallsPage />
                      </AdminRoute>
                    }
                  />

                  {/* All Non-Admin Routes: User Section, Host Section, Auth, Public & Legal Pages in Canonical Mobile Frame */}
                  <Route element={<MobileFrameOutlet />}>
                    <Route path="/auth" element={<AuthPage />} />
                    <Route path="/login" element={<Navigate to="/auth" replace />} />
                    <Route path="/register" element={<AuthPage />} />

                    {/* Public Informational, Support & Statutory Legal Pages */}
                    <Route path="/about" element={<AboutPage />} />
                    <Route path="/contact" element={<ContactPage />} />
                    <Route path="/refund-policy" element={<RefundPolicyPage />} />
                    <Route path="/faq" element={<FaqPage />} />
                    <Route path="/help" element={<Navigate to="/faq" replace />} />
                    <Route path="/terms" element={<TermsPage />} />
                    <Route path="/privacy" element={<TermsPage />} />

                    {/* User Section */}
                    <Route
                      path="/"
                      element={
                        <ProtectedRoute>
                          <RoseSparkeFrontend />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/app"
                      element={
                        <ProtectedRoute>
                          <RoseSparkeFrontend />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/wallet"
                      element={
                        <ProtectedRoute>
                          <WalletPage />
                        </ProtectedRoute>
                      }
                    />
                    <Route
                      path="/profile"
                      element={
                        <ProtectedRoute>
                          <ProfilePage />
                        </ProtectedRoute>
                      }
                    />

                    {/* Host Section (Login, Invite Onboarding, and Full Persistent Workstation) */}
                    <Route path="/host/login" element={<HostLogin />} />
                    <Route path="/host/join" element={<HostJoin />} />

                    <Route
                      path="/host"
                      element={
                        <HostRoute>
                          <div className="flex h-full min-h-0 flex-col select-none">
                            <HostWorkspaceLayout />
                          </div>
                        </HostRoute>
                      }
                    >
                      <Route
                        index
                        element={<Navigate to="/host/dashboard" replace />}
                      />
                      <Route path="dashboard" element={<HostDashboard />} />
                      <Route path="history" element={<HostCallHistory />} />
                      <Route path="payouts" element={<HostPayouts />} />
                      <Route path="profile" element={<HostProfile />} />
                      <Route path="settings" element={<HostSettings />} />
                      <Route path="safety" element={<HostSafety />} />
                    </Route>

                    <Route path="*" element={<NotFoundPage />} />
                  </Route>
                </Routes>
              </Suspense>
            </MobileOnlyGuard>
          </BrowserRouter>
        </SecurityShield>
      </RoseSparkeProvider>
    </ErrorBoundary>
  );
}


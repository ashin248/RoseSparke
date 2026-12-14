import React, { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";

import { RoseSparkeProvider, useRoseSparkeStore } from "./context/RoseSparkeStore";

import ProtectedRoute, {
  AdminRoute,
  HostRoute,
} from "./components/auth/ProtectedRoute";

import ErrorBoundary from "./components/common/ErrorBoundary";
import SecurityShield from "./components/common/SecurityShield";
import MobileOnlyGuard from "./components/common/MobileOnlyGuard";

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
const AdminGrievancesPage = lazy(() => import("./pages/admin/AdminGrievancesPage"));
const AdminSettingsPage = lazy(() => import("./pages/admin/AdminSettingsPage"));
const AdminAuditLogsPage = lazy(() => import("./pages/admin/AdminAuditLogsPage"));
const AdminLiveCallsPage = lazy(() => import("./pages/admin/AdminLiveCallsPage"));

const AuthPage = lazy(() => import("./components/auth/AuthPage"));
const LandingPage = lazy(() => import("./pages/LandingPage"));
const AboutPage = lazy(() => import("./pages/AboutPage"));
const ContactPage = lazy(() => import("./pages/ContactPage"));
const RefundPolicyPage = lazy(() => import("./pages/RefundPolicyPage"));
const FaqPage = lazy(() => import("./pages/FaqPage"));
const NotFoundPage = lazy(() => import("./pages/NotFoundPage"));
const GrievancePage = lazy(() => import("./pages/GrievancePage"));
const TermsPage = lazy(() => import("./pages/TermsPage"));

const PageLoader = () => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#030308]">
    <div className="h-8 w-8 animate-spin rounded-full border-2 border-violet-500/20 border-t-violet-500" />
  </div>
);

const AppLayout = ({ children }) => (
  <div className="fixed inset-0 flex w-full flex-col overflow-hidden bg-[#030308] sm:static sm:min-h-screen sm:items-center sm:justify-center sm:p-4">
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#070712] sm:h-[880px] sm:max-h-[95vh] sm:max-w-[430px] sm:rounded-3xl sm:border sm:border-white/10 sm:shadow-2xl">
      {children}
    </div>
  </div>
);

const RootEntry = () => {
  const { authUser, isAuthLoading } = useRoseSparkeStore();

  if (isAuthLoading) {
    return <PageLoader />;
  }

  if (authUser?.isBanned === true) {
    return <Navigate to="/auth" replace />;
  }

  if (authUser) {
    return (
      <AppLayout>
        <RoseSparkeFrontend />
      </AppLayout>
    );
  }

  return <LandingPage />;
};

export default function App() {
  return (
    <ErrorBoundary>
      <RoseSparkeProvider>
        <SecurityShield>
          <BrowserRouter>
            <MobileOnlyGuard>
              <Suspense fallback={<PageLoader />}>
                <Routes>
                  <Route path="/auth" element={<AuthPage />} />
                  <Route path="/login" element={<Navigate to="/auth" replace />} />
                  <Route path="/register" element={<AuthPage />} />

                  {/* Public Informational, Support & Statutory Legal Pages */}
                  <Route path="/welcome" element={<LandingPage />} />
                  <Route path="/about" element={<AboutPage />} />
                  <Route path="/contact" element={<ContactPage />} />
                  <Route path="/refund-policy" element={<RefundPolicyPage />} />
                  <Route path="/faq" element={<FaqPage />} />
                  <Route path="/help" element={<Navigate to="/faq" replace />} />
                  <Route path="/grievance" element={<GrievancePage />} />
                  <Route path="/report-abuse" element={<GrievancePage />} />
                  <Route path="/terms" element={<TermsPage />} />
                  <Route path="/privacy" element={<TermsPage />} />

                  {/* Root Entry: Public Landing Page for guests; Client App for signed-in users */}
                  <Route path="/" element={<RootEntry />} />
                  <Route
                    path="/app"
                    element={
                      <ProtectedRoute>
                        <AppLayout>
                          <RoseSparkeFrontend />
                        </AppLayout>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/wallet"
                    element={
                      <ProtectedRoute>
                        <AppLayout>
                          <WalletPage />
                        </AppLayout>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/profile"
                    element={
                      <ProtectedRoute>
                        <AppLayout>
                          <ProfilePage />
                        </AppLayout>
                      </ProtectedRoute>
                    }
                  />

                  <Route path="/host/login" element={<HostLogin />} />
                  <Route path="/host/join" element={<HostJoin />} />

                  <Route
                    path="/host"
                    element={
                      <HostRoute>
                        <AppLayout>
                          <div className="flex h-full flex-col select-none">
                            <HostWorkspaceLayout />
                          </div>
                        </AppLayout>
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
                    path="/admin/grievances"
                    element={
                      <AdminRoute>
                        <AdminGrievancesPage />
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

                  <Route path="*" element={<NotFoundPage />} />
                </Routes>
              </Suspense>
            </MobileOnlyGuard>
          </BrowserRouter>
        </SecurityShield>
      </RoseSparkeProvider>
    </ErrorBoundary>
  );
}


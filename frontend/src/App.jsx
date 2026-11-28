import React, { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";

import { RoseSparkeProvider } from "./context/RoseSparkeStore";

import ProtectedRoute, {
  AdminRoute,
  HostRoute,
} from "./components/auth/ProtectedRoute";

import ErrorBoundary from "./components/common/ErrorBoundary";
import SecurityShield from "./components/common/SecurityShield";
import MobileOnlyGuard from "./components/common/MobileOnlyGuard";

const RoseSparkeFrontend = lazy(() => import("./RoseSparkeFrontend"));

const HostLogin = lazy(() => import("./components/host/HostLogin"));
const HostDashboard = lazy(() => import("./components/host/HostDashboard"));
const HostJoin = lazy(() => import("./components/host/HostJoin"));

const HostOverview = lazy(() => import("./pages/host/HostOverview"));
const HostCalls = lazy(() => import("./pages/host/HostCalls"));
const HostCallHistory = lazy(() => import("./pages/host/HostCallHistory"));
const HostEarnings = lazy(() => import("./pages/host/HostEarnings"));
const HostPayouts = lazy(() => import("./pages/host/HostPayouts"));
const HostProfile = lazy(() => import("./pages/host/HostProfile"));
const HostSettings = lazy(() => import("./pages/host/HostSettings"));
const HostSafety = lazy(() => import("./pages/host/HostSafety"));

const AdminLogin = lazy(() => import("./components/admin/AdminLogin"));
const AdminDashboard = lazy(() => import("./components/admin/AdminDashboard"));
const AdminRegisterLady = lazy(() => import("./components/admin/AdminRegisterLady"));
const AdminLadiesList = lazy(() => import("./components/admin/AdminLadiesList"));
const AdminClientsList = lazy(() => import("./components/admin/AdminClientsList"));
const AdminReports = lazy(() => import("./components/admin/AdminReports"));
const AdminIncomePage = lazy(() => import("./pages/admin/AdminIncomePage"));

const AuthPage = lazy(() => import("./components/auth/AuthPage"));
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

                  <Route path="/grievance" element={<GrievancePage />} />
                  <Route path="/report-abuse" element={<GrievancePage />} />
                  <Route path="/terms" element={<TermsPage />} />
                  <Route path="/privacy" element={<TermsPage />} />

                  <Route
                    path="/"
                    element={
                      <ProtectedRoute>
                        <AppLayout>
                          <RoseSparkeFrontend />
                        </AppLayout>
                      </ProtectedRoute>
                    }
                  />

                  <Route
                    path="/host"
                    element={<Navigate to="/host/dashboard" replace />}
                  />

                  <Route path="/host/login" element={<HostLogin />} />
                  <Route path="/host/join" element={<HostJoin />} />

                  <Route
                    path="/host/dashboard"
                    element={
                      <HostRoute>
                        <AppLayout>
                          <div className="flex h-full flex-col select-none">
                            <HostDashboard />
                          </div>
                        </AppLayout>
                      </HostRoute>
                    }
                  />

                  <Route
                    path="/host/overview"
                    element={
                      <HostRoute>
                        <AppLayout>
                          <div className="flex h-full flex-col select-none">
                            <HostOverview />
                          </div>
                        </AppLayout>
                      </HostRoute>
                    }
                  />

                  <Route
                    path="/host/calls"
                    element={
                      <HostRoute>
                        <AppLayout>
                          <div className="flex h-full flex-col select-none">
                            <HostCalls />
                          </div>
                        </AppLayout>
                      </HostRoute>
                    }
                  />

                  <Route
                    path="/host/history"
                    element={
                      <HostRoute>
                        <AppLayout>
                          <div className="flex h-full flex-col select-none">
                            <HostCallHistory />
                          </div>
                        </AppLayout>
                      </HostRoute>
                    }
                  />

                  <Route
                    path="/host/earnings"
                    element={
                      <HostRoute>
                        <AppLayout>
                          <div className="flex h-full flex-col select-none">
                            <HostEarnings />
                          </div>
                        </AppLayout>
                      </HostRoute>
                    }
                  />

                  <Route
                    path="/host/payouts"
                    element={
                      <HostRoute>
                        <AppLayout>
                          <div className="flex h-full flex-col select-none">
                            <HostPayouts />
                          </div>
                        </AppLayout>
                      </HostRoute>
                    }
                  />

                  <Route
                    path="/host/profile"
                    element={
                      <HostRoute>
                        <AppLayout>
                          <div className="flex h-full flex-col select-none">
                            <HostProfile />
                          </div>
                        </AppLayout>
                      </HostRoute>
                    }
                  />

                  <Route
                    path="/host/settings"
                    element={
                      <HostRoute>
                        <AppLayout>
                          <div className="flex h-full flex-col select-none">
                            <HostSettings />
                          </div>
                        </AppLayout>
                      </HostRoute>
                    }
                  />

                  <Route
                    path="/host/safety"
                    element={
                      <HostRoute>
                        <AppLayout>
                          <div className="flex h-full flex-col select-none">
                            <HostSafety />
                          </div>
                        </AppLayout>
                      </HostRoute>
                    }
                  />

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
                    path="*"
                    element={<Navigate to="/" replace />}
                  />
                </Routes>
              </Suspense>
            </MobileOnlyGuard>
          </BrowserRouter>
        </SecurityShield>
      </RoseSparkeProvider>
    </ErrorBoundary>
  );
}


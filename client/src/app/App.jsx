import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import AuthProvider from './providers/AuthProvider.jsx';
import WorkspaceProvider from '../features/workspaces/context/WorkspaceProvider.jsx';
import ProtectedRoute from '../routes/guards/ProtectedRoute.jsx';
import GuestRoute from '../routes/guards/GuestRoute.jsx';
import AppShell from '../components/layout/AppShell.jsx';
import ErrorBoundary from '../components/ui/ErrorBoundary.jsx';
import Loading from '../components/ui/Loading.jsx';

const DashboardPage = lazy(() => import('../routes/DashboardPage.jsx'));
const ProjectsPage = lazy(() => import('../features/projects/pages/ProjectsPage.jsx'));
const ProjectDetailPage = lazy(
  () => import('../features/projects/pages/ProjectDetailPage.jsx')
);
const MyTasksPage = lazy(() => import('../routes/MyTasksPage.jsx'));
const SettingsPage = lazy(() => import('../routes/SettingsPage.jsx'));
const NotFoundPage = lazy(() => import('../routes/NotFoundPage.jsx'));
const LoginPage = lazy(() => import('../features/auth/pages/LoginPage.jsx'));
const RegisterPage = lazy(() => import('../features/auth/pages/RegisterPage.jsx'));
const ForgotPasswordPage = lazy(
  () => import('../features/auth/pages/ForgotPasswordPage.jsx')
);
const ResetPasswordPage = lazy(
  () => import('../features/auth/pages/ResetPasswordPage.jsx')
);
const InvitationAcceptPage = lazy(
  () => import('../features/workspaces/pages/InvitationAcceptPage.jsx')
);

const RouteFallback = () => (
  <div
    role="status"
    className="flex min-h-[240px] w-full items-center justify-center p-8 text-text-muted gap-2"
  >
    <Loading aria-hidden="true" />
    <span className="text-xs">Loading...</span>
  </div>
);

export const App = () => {
  return (
    <ErrorBoundary>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AuthProvider>
          <WorkspaceProvider>
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                {/* Public guest-only authentication routes */}
                <Route element={<GuestRoute />}>
                  <Route path="login" element={<LoginPage />} />
                  <Route path="register" element={<RegisterPage />} />
                  <Route path="forgot-password" element={<ForgotPasswordPage />} />
                </Route>

                {/* Password reset route (accessible even when already authenticated) */}
                <Route element={<GuestRoute allowAuthenticated={true} />}>
                  <Route path="reset-password" element={<ResetPasswordPage />} />
                </Route>

                {/* Workspace invitation response route (accessible both authenticated & guest) */}
                <Route path="invitations" element={<InvitationAcceptPage />} />

                {/* Protected dashboard and workspace routes */}
                <Route element={<ProtectedRoute />}>
                  <Route path="/" element={<AppShell />}>
                    <Route index element={<DashboardPage />} />
                    <Route path="projects" element={<ProjectsPage />} />
                    <Route path="projects/:projectId" element={<ProjectDetailPage />} />
                    <Route path="my-tasks" element={<MyTasksPage />} />
                    <Route path="settings" element={<SettingsPage />} />
                  </Route>
                </Route>

                {/* Public 404 fallback */}
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </WorkspaceProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
};

export default App;

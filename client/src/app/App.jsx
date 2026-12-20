import React from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import AuthProvider from './providers/AuthProvider.jsx';
import WorkspaceProvider from '../features/workspaces/context/WorkspaceProvider.jsx';
import ProtectedRoute from '../routes/guards/ProtectedRoute.jsx';
import GuestRoute from '../routes/guards/GuestRoute.jsx';
import AppShell from '../components/layout/AppShell.jsx';
import DashboardPage from '../routes/DashboardPage.jsx';
import ProjectsPage from '../routes/ProjectsPage.jsx';
import ProjectDetailPage from '../features/projects/pages/ProjectDetailPage.jsx';
import MyTasksPage from '../routes/MyTasksPage.jsx';
import SettingsPage from '../routes/SettingsPage.jsx';
import NotFoundPage from '../routes/NotFoundPage.jsx';

import LoginPage from '../features/auth/pages/LoginPage.jsx';
import RegisterPage from '../features/auth/pages/RegisterPage.jsx';
import ForgotPasswordPage from '../features/auth/pages/ForgotPasswordPage.jsx';
import ResetPasswordPage from '../features/auth/pages/ResetPasswordPage.jsx';
import InvitationAcceptPage from '../features/workspaces/pages/InvitationAcceptPage.jsx';

export const App = () => {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AuthProvider>
        <WorkspaceProvider>
          <Routes>
            {/* Public guest-only authentication routes */}
            <Route element={<GuestRoute />}>
              <Route path="login" element={<LoginPage />} />
              <Route path="register" element={<RegisterPage />} />
              <Route path="forgot-password" element={<ForgotPasswordPage />} />
            </Route>

            {/* Password reset route (must be accessible even when already authenticated) */}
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
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Route>
          </Routes>
        </WorkspaceProvider>
      </AuthProvider>
    </BrowserRouter>
  );
};

export default App;

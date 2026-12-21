import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../features/auth/hooks/useAuth.js';
import Loading from '../../components/ui/Loading.jsx';
import { getSafeRedirectTarget } from '../../lib/security/safeRedirect.js';

/**
 * Route guard that restricts unauthenticated visitor pages (Login, Register).
 * Automatically redirects already signed-in users to their intended destination or dashboard.
 */
export const GuestRoute = ({ allowAuthenticated = false }) => {
  const { isAuthenticated, isInitializing } = useAuth();
  const location = useLocation();

  if (isInitializing) {
    return (
      <div
        role="status"
        className="flex h-screen w-full flex-col items-center justify-center bg-background text-text-primary gap-3"
        aria-label="Loading authentication"
      >
        <Loading aria-hidden="true" />
        <span className="text-sm text-text-muted">Checking authentication...</span>
      </div>
    );
  }

  if (isAuthenticated && !allowAuthenticated) {
    const safeDestination = getSafeRedirectTarget(location.state?.from);
    return <Navigate to={safeDestination} replace />;
  }

  return <Outlet />;
};

export default GuestRoute;

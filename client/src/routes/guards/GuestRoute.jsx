import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../features/auth/hooks/useAuth.js';
import Loading from '../../components/ui/Loading.jsx';

/**
 * Route guard that restricts unauthenticated visitor pages (Login, Register).
 * Automatically redirects already signed-in users to their intended destination or dashboard.
 *
 * Security: Validates redirect targets strictly to prevent Open Redirect attacks.
 * Invariant: Password recovery routes can bypass redirection via allowAuthenticated prop.
 */
export const GuestRoute = ({ allowAuthenticated = false }) => {
  const { isAuthenticated, isInitializing } = useAuth();
  const location = useLocation();

  if (isInitializing) {
    return (
      <div
        className="flex h-screen w-screen flex-col items-center justify-center bg-background text-text-primary gap-3"
        aria-label="Loading authentication"
      >
        <Loading />
        <span className="text-sm text-text-muted">Checking authentication...</span>
      </div>
    );
  }

  if (isAuthenticated && !allowAuthenticated) {
    // Determine target location from router state
    const rawTarget = location.state?.from?.pathname;

    // Strict Open-Redirect Protection: Target MUST be an absolute path starting with a single '/'
    let safeDestination = '/';
    if (
      typeof rawTarget === 'string' &&
      rawTarget.startsWith('/') &&
      !rawTarget.startsWith('//') &&
      !rawTarget.includes('\\')
    ) {
      safeDestination = rawTarget;
    }

    return <Navigate to={safeDestination} replace />;
  }

  return <Outlet />;
};

export default GuestRoute;

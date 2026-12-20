import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../features/auth/hooks/useAuth.js';
import Loading from '../../components/ui/Loading.jsx';
import Button from '../../components/ui/Button.jsx';
import Card, {
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '../../components/ui/Card.jsx';
import { WifiOff } from 'lucide-react';

/**
 * Route guard that requires active user authentication.
 * Displays accessible loading state during startup initialization,
 * a recoverable network error screen if backend is offline,
 * and securely redirects unauthenticated users to /login preserving destination.
 */
export const ProtectedRoute = () => {
  const { isAuthenticated, isInitializing, isRecoverableError, restoreSession } =
    useAuth();
  const location = useLocation();

  if (isInitializing) {
    return (
      <div
        className="flex h-screen w-screen flex-col items-center justify-center bg-background text-text-primary gap-3"
        aria-label="Loading application session"
      >
        <Loading />
        <span className="text-sm text-text-muted">Restoring your session...</span>
      </div>
    );
  }

  if (isRecoverableError) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background p-4">
        <Card className="max-w-md w-full border-border-subtle bg-surface">
          <CardHeader className="text-center">
            <div className="mx-auto w-12 h-12 rounded-full bg-accent/10 border border-accent/20 flex items-center justify-center text-accent mb-2">
              <WifiOff className="w-6 h-6" aria-hidden="true" />
            </div>
            <CardTitle>Connection Issue</CardTitle>
            <CardDescription>
              Unable to communicate with the TaskFlow authentication service. Please check
              your network connection.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center pt-2">
            <Button variant="primary" onClick={() => restoreSession()}>
              Retry Connection
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!isAuthenticated) {
    // Preserve current path safely in location state
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <Outlet />;
};

export default ProtectedRoute;

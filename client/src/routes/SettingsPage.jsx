import React, { useState, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import Card, {
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '../components/ui/Card.jsx';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import ChangePasswordForm from '../features/auth/components/ChangePasswordForm.jsx';
import WorkspaceSettingsTabs from '../features/workspaces/components/WorkspaceSettingsTabs.jsx';
import { AuthContext } from '../app/providers/AuthProvider.jsx';
import { useWorkspace } from '../features/workspaces/hooks/useWorkspace.js';
import { Shield, Smartphone, Building2 } from 'lucide-react';

export const SettingsPage = () => {
  const auth = useContext(AuthContext);
  const { activeWorkspace } = useWorkspace();
  const navigate = useNavigate();

  const [isLoggingOutAll, setIsLoggingOutAll] = useState(false);

  const handleLogoutAll = async () => {
    if (!auth?.logoutAll) return;
    setIsLoggingOutAll(true);
    try {
      await auth.logoutAll();
    } catch {
      // Local state is cleared by AuthProvider, but server revocation could not be confirmed
      navigate('/login', {
        state: {
          warning:
            'Your local session has been closed, but revocation on other devices could not be confirmed due to a network error. Please sign in again when connectivity is restored.',
        },
        replace: true,
      });
    } finally {
      setIsLoggingOutAll(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="pb-2 border-b border-border-subtle">
        <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-text-primary">
          Settings
        </h2>
        <p className="text-xs sm:text-sm text-text-muted mt-1">
          Workspace configurations, account security, and session lifecycle.
        </p>
      </div>

      {/* Account Security Section */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-accent" aria-hidden="true" />
              <CardTitle>Account Security</CardTitle>
            </div>
            <Badge variant="neutral">Argon2id Protected</Badge>
          </div>
          <CardDescription>
            Change your password or terminate all active sessions across devices.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div>
            <h3 className="text-sm font-semibold text-text-primary mb-3">
              Change Password
            </h3>
            <ChangePasswordForm />
          </div>

          <div className="pt-6 border-t border-border-subtle">
            <h3 className="text-sm font-semibold text-text-primary mb-1">
              Active Sessions & Devices
            </h3>
            <p className="text-xs text-text-muted mb-4 max-w-xl leading-relaxed">
              If you suspect unauthorized access or lost a device, you can revoke all
              sessions across all browsers and devices immediately. You will need to sign
              in again.
            </p>
            <Button
              type="button"
              variant="danger"
              icon={Smartphone}
              isLoading={isLoggingOutAll}
              disabled={isLoggingOutAll}
              onClick={handleLogoutAll}
            >
              Sign out all devices
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Workspace Administration Section */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Building2 className="w-5 h-5 text-accent" aria-hidden="true" />
              <CardTitle>Workspace Administration</CardTitle>
            </div>
            {activeWorkspace?.role && (
              <Badge variant="default" className="uppercase font-semibold text-[10px]">
                {activeWorkspace.role}
              </Badge>
            )}
          </div>
          <CardDescription>
            Manage workspace identity, membership roster, invitations, and administrative
            lifecycle.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <WorkspaceSettingsTabs />
        </CardContent>
      </Card>
    </div>
  );
};

export default SettingsPage;

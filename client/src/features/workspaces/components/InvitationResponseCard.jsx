import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Mail,
  CheckCircle2,
  XCircle,
  AlertCircle,
  AlertTriangle,
  LogIn,
  UserPlus,
} from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { workspaceApi } from '../api/workspaceApi.js';
import { pendingInvitationStore } from '../security/pendingInvitationStore.js';
import { useWorkspace } from '../hooks/useWorkspace.js';
import { ApiError } from '../../../lib/api/apiError.js';

export const InvitationResponseCard = ({
  isAuthenticated,
  user,
  initialToken = null,
}) => {
  const navigate = useNavigate();
  const { loadWorkspaces } = useWorkspace();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [outcome, setOutcome] = useState(null); // { type: 'accepted' | 'declined', message: string, workspace?: Object }
  const navTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (navTimerRef.current) {
        clearTimeout(navTimerRef.current);
      }
    };
  }, []);

  const token = initialToken || pendingInvitationStore.getToken();
  const hasToken = Boolean(token);

  const handleAccept = async () => {
    if (!token) return;

    setIsSubmitting(true);
    setError(null);

    try {
      const result = await workspaceApi.acceptInvitation(token);
      pendingInvitationStore.clearToken();

      setOutcome({
        type: 'accepted',
        message: `You have successfully joined ${result.workspace?.name || 'the workspace'}!`,
        workspace: result.workspace,
      });

      // Reload workspaces and select the accepted workspace
      if (result.workspace?.id) {
        await loadWorkspaces(result.workspace.id);
      }

      navTimerRef.current = setTimeout(() => {
        navigate('/', { replace: true });
      }, 1500);
    } catch (err) {
      const apiErr = ApiError.fromError(err);

      if (apiErr.code === 'EMAIL_MISMATCH' || apiErr.status === 403) {
        setError(
          `This invitation was sent to a different email address than your signed-in account (${user?.email}). Please sign out and sign in with the email that received the invitation.`
        );
      } else if (apiErr.code === 'INVITATION_EXPIRED') {
        setError(
          'This workspace invitation has expired. Please request a new invitation from the workspace administrator.'
        );
      } else if (apiErr.code === 'INVITATION_ALREADY_RESOLVED') {
        setError('This invitation has already been accepted or declined.');
      } else if (apiErr.code === 'ALREADY_MEMBER' || apiErr.status === 409) {
        setError('You are already an active member of this workspace.');
      } else if (apiErr.code === 'INVITATION_NOT_FOUND' || apiErr.status === 404) {
        setError('The invitation token is invalid or no longer exists.');
      } else {
        setError(apiErr.message || 'Failed to accept invitation. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDecline = async () => {
    if (!token) return;

    setIsSubmitting(true);
    setError(null);

    try {
      await workspaceApi.declineInvitation(token);
      pendingInvitationStore.clearToken();

      setOutcome({
        type: 'declined',
        message: 'You have declined the workspace invitation.',
      });
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      setError(apiErr.message || 'Failed to decline invitation.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Outcome screen
  if (outcome) {
    const isAccepted = outcome.type === 'accepted';
    return (
      <div className="p-8 rounded-xl bg-surface border border-border-subtle shadow-xl text-center space-y-4 max-w-md w-full">
        <div
          className={`w-12 h-12 rounded-xl mx-auto flex items-center justify-center ${
            isAccepted
              ? 'bg-emerald-950/40 border border-emerald-800/40 text-emerald-400'
              : 'bg-surface-elevated border border-border-subtle text-text-muted'
          }`}
        >
          {isAccepted ? (
            <CheckCircle2 className="w-6 h-6" />
          ) : (
            <XCircle className="w-6 h-6" />
          )}
        </div>
        <h2 className="text-lg font-bold text-text-primary tracking-tight">
          {isAccepted ? 'Invitation Accepted' : 'Invitation Declined'}
        </h2>
        <p className="text-xs text-text-muted leading-relaxed">{outcome.message}</p>
        <div className="pt-2">
          <Button
            variant="primary"
            onClick={() => navigate('/', { replace: true })}
            className="w-full"
          >
            Go to Dashboard
          </Button>
        </div>
      </div>
    );
  }

  // Fallback if no token in memory
  if (!hasToken) {
    return (
      <div className="p-8 rounded-xl bg-surface border border-border-subtle shadow-xl text-center space-y-4 max-w-md w-full">
        <div className="w-12 h-12 rounded-xl bg-amber-950/40 border border-amber-800/40 flex items-center justify-center text-amber-400 mx-auto">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-text-primary tracking-tight">
          No Invitation Token Found
        </h2>
        <p className="text-xs text-text-muted leading-relaxed">
          If you refreshed the browser or clicked an incomplete link, the invitation token
          may have been cleared from memory.
        </p>
        <p className="text-xs text-text-muted leading-relaxed">
          Please click the invitation link directly from your email to reopen it.
        </p>
        <div className="pt-2">
          <Button variant="outline" onClick={() => navigate('/')} className="w-full">
            Return to TaskFlow
          </Button>
        </div>
      </div>
    );
  }

  // Unauthenticated recipient card
  if (!isAuthenticated) {
    return (
      <div className="p-8 rounded-xl bg-surface border border-border-subtle shadow-xl space-y-6 max-w-md w-full">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-accent/20 border border-accent/40 flex items-center justify-center text-accent mx-auto">
            <Mail className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-text-primary tracking-tight">
            Workspace Invitation
          </h2>
          <p className="text-xs text-text-muted leading-relaxed">
            You have received an invitation to join a workspace on TaskFlow. Please sign
            in or create an account with the invited email address to continue.
          </p>
        </div>

        <div className="p-3 rounded-lg bg-surface-elevated/40 border border-border-subtle text-xs text-text-muted text-center">
          Your invitation token has been safely preserved in temporary memory for this
          session.
        </div>

        <div className="space-y-3 pt-2">
          <Button
            variant="primary"
            icon={LogIn}
            onClick={() =>
              navigate('/login', {
                state: { from: { pathname: '/invitations' } },
              })
            }
            className="w-full justify-center"
          >
            Sign In to Accept
          </Button>
          <Button
            variant="outline"
            icon={UserPlus}
            onClick={() =>
              navigate('/register', {
                state: { from: { pathname: '/invitations' } },
              })
            }
            className="w-full justify-center"
          >
            Create New Account
          </Button>
        </div>
      </div>
    );
  }

  // Authenticated recipient card
  return (
    <div className="p-8 rounded-xl bg-surface border border-border-subtle shadow-xl space-y-6 max-w-md w-full">
      <div className="text-center space-y-2">
        <div className="w-12 h-12 rounded-xl bg-accent/20 border border-accent/40 flex items-center justify-center text-accent mx-auto">
          <Mail className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-text-primary tracking-tight">
          Join Workspace
        </h2>
        <p className="text-xs text-text-muted">
          You have an invitation pending for your account.
        </p>
      </div>

      <div className="p-3 rounded-lg bg-surface-elevated/40 border border-border-subtle text-xs flex items-center justify-between">
        <span className="text-text-muted">Signed in as:</span>
        <span className="font-semibold text-text-primary">{user?.email}</span>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 flex items-start gap-2.5 text-xs text-red-300"
        >
          <AlertCircle
            className="w-4 h-4 shrink-0 text-red-400 mt-0.5"
            aria-hidden="true"
          />
          <span className="leading-relaxed">{error}</span>
        </div>
      )}

      <div className="space-y-3 pt-2">
        <Button
          type="button"
          variant="primary"
          icon={CheckCircle2}
          isLoading={isSubmitting}
          disabled={isSubmitting}
          onClick={handleAccept}
          className="w-full justify-center"
        >
          Accept Invitation
        </Button>
        <Button
          type="button"
          variant="ghost"
          icon={XCircle}
          disabled={isSubmitting}
          onClick={handleDecline}
          className="w-full justify-center text-text-muted hover:text-red-400"
        >
          Decline Invitation
        </Button>
      </div>
    </div>
  );
};

export default InvitationResponseCard;

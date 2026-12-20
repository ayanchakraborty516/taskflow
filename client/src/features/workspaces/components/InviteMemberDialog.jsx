import React, { useState, useEffect, useRef } from 'react';
import { X, UserPlus, AlertCircle, Check, AlertTriangle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import Input from '../../../components/ui/Input.jsx';
import { workspaceApi } from '../api/workspaceApi.js';
import { useWorkspace } from '../hooks/useWorkspace.js';
import { getAllowedInviteRoles } from '../validation/workspacePolicy.js';
import { ApiError } from '../../../lib/api/apiError.js';

export const InviteMemberDialog = ({
  isOpen,
  onClose,
  onSuccess,
  workspaceId: propWorkspaceId,
}) => {
  const { activeWorkspaceId, currentUserRole } = useWorkspace();
  const workspaceId = propWorkspaceId || activeWorkspaceId;

  const [email, setEmail] = useState('');
  const [role, setRole] = useState('MEMBER');
  const [emailError, setEmailError] = useState(null);
  const [generalError, setGeneralError] = useState(null);
  const [feedback, setFeedback] = useState(null); // { type: 'success' | 'warning', message: string }
  const [isSubmitting, setIsSubmitting] = useState(false);

  const emailInputRef = useRef(null);
  const allowedRoles = getAllowedInviteRoles(currentUserRole);

  useEffect(() => {
    if (isOpen) {
      setEmail('');
      setRole(allowedRoles.includes('MEMBER') ? 'MEMBER' : allowedRoles[0] || 'VIEWER');
      setEmailError(null);
      setGeneralError(null);
      setFeedback(null);
      setIsSubmitting(false);

      setTimeout(() => {
        emailInputRef.current?.focus();
      }, 50);
    }
  }, [isOpen, currentUserRole]);

  useEffect(() => {
    const handleKeyDown = e => {
      if (e.key === 'Escape' && isOpen && !isSubmitting) {
        onClose();
      }
    };

    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const validateEmailFormat = val => {
    const trimmed = (val || '').trim();
    if (!trimmed) {
      return 'Email address is required';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      return 'Invalid email address format';
    }
    return null;
  };

  const handleSubmit = async e => {
    e.preventDefault();
    setGeneralError(null);
    setFeedback(null);

    const err = validateEmailFormat(email);
    if (err) {
      setEmailError(err);
      return;
    }

    setIsSubmitting(true);

    try {
      const result = await workspaceApi.inviteMember(workspaceId, {
        email: email.trim().toLowerCase(),
        role,
      });

      if (result.emailDelivered) {
        setFeedback({
          type: 'success',
          message: `Invitation created and email sent to ${email.trim()}.`,
        });
      } else {
        setFeedback({
          type: 'warning',
          message: `Invitation created for ${email.trim()}, but email delivery could not be confirmed (mail service unconfigured). The invitation is pending.`,
        });
      }

      if (onSuccess) {
        onSuccess(result);
      }

      // Auto-close after brief delay if email delivered, or allow user to read warning
      if (result.emailDelivered) {
        setTimeout(() => {
          onClose();
        }, 1500);
      }
    } catch (err) {
      const apiErr = ApiError.fromError(err);

      if (apiErr.code === 'ALREADY_MEMBER' || apiErr.status === 409) {
        if (apiErr.code === 'INVITATION_ALREADY_EXISTS') {
          setEmailError('An active invitation for this email address already exists.');
        } else {
          setEmailError('This user is already an active member of this workspace.');
        }
      } else if (apiErr.code === 'INSUFFICIENT_PERMISSIONS' || apiErr.status === 403) {
        setGeneralError(
          apiErr.message || 'You do not have permission to invite members with this role.'
        );
      } else if (apiErr.code === 'RATE_LIMIT_EXCEEDED' || apiErr.status === 429) {
        setGeneralError(
          'Too many invitation requests. Please wait a few minutes before trying again.'
        );
      } else {
        setGeneralError(
          apiErr.message || 'Failed to issue workspace invitation. Please try again.'
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="invite-member-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-sm transition-opacity"
        onClick={() => {
          if (!isSubmitting) onClose();
        }}
        aria-hidden="true"
      />

      <div className="relative w-full max-w-md bg-surface border border-border-subtle rounded-xl shadow-2xl p-6 z-10 space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-accent/20 border border-accent/40 flex items-center justify-center text-accent">
              <UserPlus className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="invite-member-dialog-title"
                className="text-base font-semibold text-text-primary tracking-tight"
              >
                Invite Member
              </h2>
              <p className="text-xs text-text-muted">
                Send an invitation to collaborate in this workspace.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors disabled:opacity-50"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {generalError && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 flex items-start gap-2.5 text-xs text-red-300"
          >
            <AlertCircle
              className="w-4 h-4 shrink-0 text-red-400 mt-0.5"
              aria-hidden="true"
            />
            <span>{generalError}</span>
          </div>
        )}

        {feedback && (
          <div
            role="status"
            className={`p-3 rounded-lg border flex items-start gap-2.5 text-xs ${
              feedback.type === 'success'
                ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-300'
                : 'bg-amber-950/40 border-amber-800/60 text-amber-300'
            }`}
          >
            {feedback.type === 'success' ? (
              <Check
                className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5"
                aria-hidden="true"
              />
            ) : (
              <AlertTriangle
                className="w-4 h-4 shrink-0 text-amber-400 mt-0.5"
                aria-hidden="true"
              />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <Input
            ref={emailInputRef}
            id="invite-email"
            name="email"
            type="email"
            label="Email Address"
            required
            placeholder="colleague@example.com"
            value={email}
            onChange={e => {
              setEmail(e.target.value);
              if (emailError) setEmailError(null);
            }}
            error={emailError}
            disabled={isSubmitting}
            hint="The recipient will receive an invitation to join this workspace."
          />

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="invite-role"
              className="text-xs font-medium text-text-primary"
            >
              Workspace Role <span className="text-accent">*</span>
            </label>
            <select
              id="invite-role"
              name="role"
              value={role}
              onChange={e => setRole(e.target.value)}
              disabled={isSubmitting || allowedRoles.length <= 1}
              className="w-full bg-surface-elevated text-text-primary text-sm rounded-lg border border-border-subtle py-2 px-3 focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-50"
            >
              {allowedRoles.map(r => (
                <option key={r} value={r}>
                  {r === 'ADMIN'
                    ? 'Admin (can manage members & projects)'
                    : r === 'MEMBER'
                      ? 'Member (standard project collaborator)'
                      : 'Viewer (read-only project observer)'}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-border-subtle">
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              icon={UserPlus}
              isLoading={isSubmitting}
              disabled={isSubmitting}
            >
              Send Invitation
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default InviteMemberDialog;

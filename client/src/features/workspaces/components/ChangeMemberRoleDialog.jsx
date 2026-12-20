import React, { useState, useEffect } from 'react';
import { X, ShieldAlert, Check } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { workspaceApi } from '../api/workspaceApi.js';
import { useWorkspace } from '../hooks/useWorkspace.js';
import { getAllowedTargetRoles } from '../validation/workspacePolicy.js';
import { ApiError } from '../../../lib/api/apiError.js';

export const ChangeMemberRoleDialog = ({
  isOpen,
  onClose,
  onSuccess,
  member,
  workspaceId: propWorkspaceId,
}) => {
  const { activeWorkspaceId, currentUserRole } = useWorkspace();
  const workspaceId = propWorkspaceId || activeWorkspaceId;

  const [selectedRole, setSelectedRole] = useState('');
  const [error, setError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const allowedRoles = getAllowedTargetRoles(currentUserRole, member?.role);

  useEffect(() => {
    if (isOpen && member) {
      setSelectedRole(allowedRoles[0] || 'MEMBER');
      setError(null);
      setIsSubmitting(false);
    }
  }, [isOpen, member, currentUserRole]);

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

  if (!isOpen || !member) return null;

  const handleSubmit = async e => {
    e.preventDefault();
    if (!selectedRole || selectedRole === member.role) return;

    setIsSubmitting(true);
    setError(null);

    try {
      const updated = await workspaceApi.updateMemberRole(
        workspaceId,
        member.userId,
        selectedRole
      );

      if (onSuccess) {
        onSuccess(updated);
      }
      onClose();
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      setError(apiErr.message || 'Failed to update member role.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-role-dialog-title"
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
              <ShieldAlert className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="change-role-dialog-title"
                className="text-base font-semibold text-text-primary tracking-tight"
              >
                Change Member Role
              </h2>
              <p className="text-xs text-text-muted">
                Modify workspace permissions for {member.displayName || member.email}.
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

        {error && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-300"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="p-3 rounded-lg bg-surface-elevated/40 border border-border-subtle text-xs space-y-1">
            <div className="text-text-muted">
              Current Role:{' '}
              <span className="font-semibold text-text-primary">{member.role}</span>
            </div>
            <div className="text-text-muted">
              Member:{' '}
              <span className="font-medium text-text-primary">
                {member.displayName || member.email}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-text-primary">
              Select New Role <span className="text-accent">*</span>
            </label>
            <div className="space-y-2">
              {allowedRoles.map(r => (
                <label
                  key={r}
                  className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                    selectedRole === r
                      ? 'border-accent bg-accent/10'
                      : 'border-border-subtle bg-surface hover:bg-surface-elevated/40'
                  }`}
                >
                  <input
                    type="radio"
                    name="targetRole"
                    value={r}
                    checked={selectedRole === r}
                    onChange={() => setSelectedRole(r)}
                    disabled={isSubmitting}
                    className="mt-0.5 text-accent focus:ring-accent"
                  />
                  <div className="flex flex-col text-xs">
                    <span className="font-semibold text-text-primary">{r}</span>
                    <span className="text-text-muted">
                      {r === 'ADMIN'
                        ? 'Can invite members, manage member roles, and edit workspace metadata.'
                        : r === 'MEMBER'
                          ? 'Standard collaborator with project and task contribution rights.'
                          : 'Read-only access to view projects and tasks.'}
                    </span>
                  </div>
                </label>
              ))}
            </div>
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
              icon={Check}
              isLoading={isSubmitting}
              disabled={isSubmitting || selectedRole === member.role || !selectedRole}
            >
              Save Role
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ChangeMemberRoleDialog;

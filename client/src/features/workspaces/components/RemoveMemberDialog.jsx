import React, { useState, useEffect } from 'react';
import { X, UserMinus, AlertTriangle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { workspaceApi } from '../api/workspaceApi.js';
import { useWorkspace } from '../hooks/useWorkspace.js';
import { ApiError } from '../../../lib/api/apiError.js';

export const RemoveMemberDialog = ({
  isOpen,
  onClose,
  onSuccess,
  member,
  workspaceId: propWorkspaceId,
  workspaceName: propWorkspaceName,
}) => {
  const { activeWorkspaceId, activeWorkspace } = useWorkspace();
  const workspaceId = propWorkspaceId || activeWorkspaceId;
  const workspaceName = propWorkspaceName || activeWorkspace?.name || 'this workspace';

  const [error, setError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setError(null);
      setIsSubmitting(false);
    }
  }, [isOpen]);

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

  const handleRemove = async () => {
    setIsSubmitting(true);
    setError(null);

    try {
      await workspaceApi.removeMember(workspaceId, member.userId);

      if (onSuccess) {
        onSuccess(member.userId);
      }
      onClose();
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      setError(apiErr.message || 'Failed to remove member from workspace.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="remove-member-dialog-title"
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
            <div className="w-8 h-8 rounded-lg bg-red-950/40 border border-red-800/60 flex items-center justify-center text-red-400">
              <UserMinus className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="remove-member-dialog-title"
                className="text-base font-semibold text-text-primary tracking-tight"
              >
                Remove Member
              </h2>
              <p className="text-xs text-text-muted">
                Revoke workspace membership and access.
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

        <div className="space-y-3 text-xs text-text-muted leading-relaxed">
          <p>
            Are you sure you want to remove{' '}
            <strong className="text-text-primary">
              {member.displayName || member.email}
            </strong>{' '}
            from <strong className="text-text-primary">{workspaceName}</strong>?
          </p>

          <div className="p-3 rounded-lg bg-amber-950/30 border border-amber-800/40 text-amber-300 flex items-start gap-2.5">
            <AlertTriangle
              className="w-4 h-4 shrink-0 text-amber-400 mt-0.5"
              aria-hidden="true"
            />
            <span>
              This user will immediately lose access to this workspace and its projects.
              Their historical authored tasks and comments will be preserved.
            </span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-3 border-t border-border-subtle">
          <Button type="button" variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            icon={UserMinus}
            isLoading={isSubmitting}
            disabled={isSubmitting}
            onClick={handleRemove}
          >
            Remove Member
          </Button>
        </div>
      </div>
    </div>
  );
};

export default RemoveMemberDialog;

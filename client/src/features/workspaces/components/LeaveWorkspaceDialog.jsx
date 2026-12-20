import React, { useState, useEffect } from 'react';
import { X, LogOut, AlertTriangle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { useWorkspace } from '../hooks/useWorkspace.js';
import { ApiError } from '../../../lib/api/apiError.js';

export const LeaveWorkspaceDialog = ({
  isOpen,
  onClose,
  onSuccess,
  workspaceId: propWorkspaceId,
  workspaceName: propWorkspaceName,
}) => {
  const { activeWorkspaceId, activeWorkspace, currentUserRole, leaveWorkspace } =
    useWorkspace();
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

  if (!isOpen) return null;

  const isOwner = currentUserRole === 'OWNER';

  const handleLeave = async () => {
    setIsSubmitting(true);
    setError(null);

    try {
      await leaveWorkspace(workspaceId);

      if (onSuccess) {
        onSuccess();
      }
      onClose();
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      if (
        apiErr.code === 'LAST_OWNER_CANNOT_LEAVE' ||
        apiErr.message?.includes('last owner')
      ) {
        setError(
          'You are the last owner of this workspace. You must transfer ownership to another member before leaving.'
        );
      } else {
        setError(apiErr.message || 'Failed to leave workspace.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="leave-workspace-dialog-title"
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
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="leave-workspace-dialog-title"
                className="text-base font-semibold text-text-primary tracking-tight"
              >
                Leave Workspace
              </h2>
              <p className="text-xs text-text-muted">
                Relinquish membership in {workspaceName}.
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
            Are you sure you want to leave{' '}
            <strong className="text-text-primary">{workspaceName}</strong>?
          </p>

          {isOwner && (
            <div className="p-3 rounded-lg bg-amber-950/30 border border-amber-800/40 text-amber-300 flex items-start gap-2.5">
              <AlertTriangle
                className="w-4 h-4 shrink-0 text-amber-400 mt-0.5"
                aria-hidden="true"
              />
              <span>
                <strong>Owner Notice:</strong> If you are the sole owner, the system will
                prevent you from leaving until you transfer ownership to another member.
              </span>
            </div>
          )}

          <p>
            You will lose access to all projects, tasks, and data in this workspace. Your
            historical contributions (such as authored tasks and comments) will remain
            intact.
          </p>
        </div>

        <div className="flex items-center justify-end gap-3 pt-3 border-t border-border-subtle">
          <Button type="button" variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            icon={LogOut}
            isLoading={isSubmitting}
            disabled={isSubmitting}
            onClick={handleLeave}
          >
            Leave Workspace
          </Button>
        </div>
      </div>
    </div>
  );
};

export default LeaveWorkspaceDialog;

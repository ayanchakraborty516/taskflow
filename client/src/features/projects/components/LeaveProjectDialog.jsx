import React, { useState, useEffect } from 'react';
import { X, LogOut, AlertTriangle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { projectApi } from '../api/projectApi.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';
import { ApiError } from '../../../lib/api/apiError.js';

export const LeaveProjectDialog = ({
  isOpen,
  onClose,
  onSuccess,
  project,
  isLastLead = false,
}) => {
  const { activeWorkspaceId } = useWorkspace();
  const [error, setError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = e => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen || !project) return null;

  const handleLeave = async () => {
    if (isLastLead) {
      setError(
        'You are the sole Project Lead. Appoint another Lead before leaving, or have a Workspace Administrator reassign leadership.'
      );
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      await projectApi.leaveProject(activeWorkspaceId, project.id);

      if (onSuccess) {
        onSuccess();
      }
      onClose();
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      setError(apiErr.message || 'Failed to leave project.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="leave-project-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-sm transition-opacity"
        onClick={() => {
          if (!isSubmitting) onClose();
        }}
        aria-hidden="true"
      />

      <div className="relative w-full max-w-md bg-surface border border-border-subtle rounded-xl shadow-2xl p-6 z-10 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-950/40 border border-amber-800/60 flex items-center justify-center text-amber-400">
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="leave-project-title"
                className="text-base font-semibold text-text-primary tracking-tight"
              >
                Leave Project
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Relinquish membership in {project.name}.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="text-text-muted hover:text-text-primary p-1 rounded-lg hover:bg-surface-elevated transition-colors disabled:opacity-50"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-400 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {isLastLead ? (
          <div
            role="alert"
            className="p-3 rounded-lg bg-amber-950/40 border border-amber-800/60 text-xs text-amber-300 space-y-1.5"
          >
            <p className="font-semibold text-amber-200">
              Cannot Leave: Sole Project Lead
            </p>
            <p>
              You are currently the only Lead for this project. To maintain project
              accountability, you must assign another Lead before leaving, or have a
              Workspace Administrator reassign project roles.
            </p>
          </div>
        ) : (
          <p className="text-xs text-text-muted leading-relaxed">
            Are you sure you want to leave{' '}
            <span className="font-semibold text-text-primary">{project.name}</span>? You
            will lose access to its tasks, discussions, and board until re-invited.
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border-subtle">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            size="sm"
            onClick={handleLeave}
            isLoading={isSubmitting}
            disabled={isSubmitting || isLastLead}
          >
            Leave Project
          </Button>
        </div>
      </div>
    </div>
  );
};

export default LeaveProjectDialog;

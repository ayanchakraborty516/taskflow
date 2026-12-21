import React, { useState, useEffect } from 'react';
import { X, UserMinus, AlertTriangle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { projectApi } from '../api/projectApi.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';
import { ApiError } from '../../../lib/api/apiError.js';
import { ProjectMemberRoles } from '../validation/projectPolicy.js';

export const RemoveProjectMemberDialog = ({
  isOpen,
  onClose,
  onSuccess,
  project,
  member,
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

  if (!isOpen || !member) return null;

  const memberName = member.user?.displayName || member.displayName || 'this member';

  const handleRemove = async () => {
    if (isLastLead && member.role === ProjectMemberRoles.LEAD) {
      setError(
        'Cannot remove the only Project Lead. Appoint another Lead before removing this member.'
      );
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      await projectApi.removeProjectMember(activeWorkspaceId, project.id, member.userId);

      if (onSuccess) {
        onSuccess(member.userId);
      }
      onClose();
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      setError(apiErr.message || 'Failed to remove member.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="remove-member-title"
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
            <div className="w-8 h-8 rounded-lg bg-red-950/40 border border-red-800/60 flex items-center justify-center text-red-400">
              <UserMinus className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="remove-member-title"
                className="text-base font-semibold text-text-primary tracking-tight"
              >
                Remove Project Member
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Revoke project access for {memberName}.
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

        <p className="text-xs text-text-muted leading-relaxed">
          Are you sure you want to remove{' '}
          <span className="font-semibold text-text-primary">{memberName}</span> from{' '}
          <span className="font-semibold text-text-primary">{project?.name}</span>? They
          will lose access to tasks, comments, and project settings.
        </p>

        {isLastLead && member.role === ProjectMemberRoles.LEAD && (
          <div className="p-3 rounded-lg bg-amber-950/40 border border-amber-800/60 text-xs text-amber-300">
            Warning: This user is the only active Lead for this project.
          </div>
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
            onClick={handleRemove}
            isLoading={isSubmitting}
            disabled={isSubmitting}
          >
            Remove Member
          </Button>
        </div>
      </div>
    </div>
  );
};

export default RemoveProjectMemberDialog;

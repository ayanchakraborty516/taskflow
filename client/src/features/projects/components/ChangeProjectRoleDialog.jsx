import React, { useState, useEffect } from 'react';
import { X, ShieldAlert, AlertTriangle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { projectApi } from '../api/projectApi.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';
import { ApiError } from '../../../lib/api/apiError.js';
import {
  ProjectMemberRoles,
  getAllowedProjectMemberRoles,
} from '../validation/projectPolicy.js';

export const ChangeProjectRoleDialog = ({
  isOpen,
  onClose,
  onSuccess,
  project,
  member,
  isLastLead = false,
}) => {
  const { activeWorkspaceId } = useWorkspace();

  const [selectedRole, setSelectedRole] = useState(member?.role || 'CONTRIBUTOR');
  const [error, setError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen && member) {
      setSelectedRole(member.role || 'CONTRIBUTOR');
      setError(null);
      setIsSubmitting(false);
    }
  }, [isOpen, member]);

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

  const isDemotingLastLead =
    isLastLead &&
    member.role === ProjectMemberRoles.LEAD &&
    selectedRole !== ProjectMemberRoles.LEAD;

  const handleSubmit = async e => {
    e.preventDefault();
    if (!selectedRole || selectedRole === member.role) {
      onClose();
      return;
    }

    if (isDemotingLastLead) {
      setError(
        'Cannot demote the sole Project Lead. Appoint another Lead before demoting this member.'
      );
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const updated = await projectApi.updateProjectMemberRole(
        activeWorkspaceId,
        project.id,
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
      aria-labelledby="change-project-role-title"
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
                id="change-project-role-title"
                className="text-base font-semibold text-text-primary tracking-tight"
              >
                Change Member Role
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Update permissions for{' '}
                {member.user?.displayName || member.displayName || 'user'}.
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

        {isDemotingLastLead && (
          <div className="p-3 rounded-lg bg-amber-950/40 border border-amber-800/60 text-xs text-amber-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <span>
              This user is the only Lead in this project. Demoting them will leave the
              project without a Lead.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            {getAllowedProjectMemberRoles().map(role => {
              const isSelected = selectedRole === role;
              return (
                <label
                  key={role}
                  className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-accent bg-accent/10'
                      : 'border-border-subtle bg-surface-elevated/40 hover:bg-surface-elevated'
                  }`}
                >
                  <span className="text-xs font-semibold text-text-primary">{role}</span>
                  <input
                    type="radio"
                    name="project-member-role"
                    value={role}
                    checked={isSelected}
                    onChange={() => setSelectedRole(role)}
                    className="text-accent focus:ring-accent"
                  />
                </label>
              );
            })}
          </div>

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
              type="submit"
              variant="primary"
              size="sm"
              isLoading={isSubmitting}
              disabled={isSubmitting || selectedRole === member.role}
            >
              Update Role
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ChangeProjectRoleDialog;

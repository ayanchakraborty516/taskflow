import React, { useState, useEffect } from 'react';
import { X, UserPlus, AlertCircle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { workspaceApi } from '../../workspaces/api/workspaceApi.js';
import { projectApi } from '../api/projectApi.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';
import { ApiError } from '../../../lib/api/apiError.js';
import {
  ProjectMemberRoles,
  getAllowedProjectMemberRoles,
} from '../validation/projectPolicy.js';

export const AddProjectMemberDialog = ({
  isOpen,
  onClose,
  onSuccess,
  project,
  existingMembers = [],
}) => {
  const { activeWorkspaceId } = useWorkspace();

  const [workspaceMembers, setWorkspaceMembers] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedRole, setSelectedRole] = useState(ProjectMemberRoles.CONTRIBUTOR);
  const [isLoadingEligible, setIsLoadingEligible] = useState(true);
  const [error, setError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Fetch all workspace members and filter out those already in project
  useEffect(() => {
    let isCancelled = false;

    const fetchWorkspaceMembers = async () => {
      if (!isOpen || !activeWorkspaceId) return;

      setIsLoadingEligible(true);
      setError(null);

      try {
        const fetched = await workspaceApi.getWorkspaceMembers(activeWorkspaceId);
        if (isCancelled) return;

        const existingUserIds = new Set(existingMembers.map(m => m.userId));
        const eligible = (Array.isArray(fetched) ? fetched : []).filter(
          m => !existingUserIds.has(m.userId)
        );

        setWorkspaceMembers(eligible);
        if (eligible.length > 0) {
          setSelectedUserId(eligible[0].userId);
        }
      } catch (err) {
        if (isCancelled) return;
        const apiErr = ApiError.fromError(err);
        setError(apiErr.message || 'Failed to load workspace members.');
      } finally {
        if (!isCancelled) {
          setIsLoadingEligible(false);
        }
      }
    };

    fetchWorkspaceMembers();

    return () => {
      isCancelled = true;
    };
  }, [isOpen, activeWorkspaceId, existingMembers]);

  // Handle ESC key press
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

  if (!isOpen || !project) return null;

  const handleSubmit = async e => {
    e.preventDefault();
    if (!selectedUserId) {
      setError('Please select a member to add.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const added = await projectApi.addProjectMember(activeWorkspaceId, project.id, {
        userId: selectedUserId,
        role: selectedRole,
      });

      if (onSuccess) {
        onSuccess(added);
      }
      onClose();
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      setError(apiErr.message || 'Failed to add project member.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-project-member-title"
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
                id="add-project-member-title"
                className="text-base font-semibold text-text-primary tracking-tight"
              >
                Add Member to Project
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Invite an existing workspace colleague into {project.name}.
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
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {isLoadingEligible ? (
          <div className="py-8 text-center text-xs text-text-muted">
            Loading eligible workspace members...
          </div>
        ) : workspaceMembers.length === 0 ? (
          <div className="py-6 text-center text-xs text-text-muted">
            All workspace members are already assigned to this project.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Member Selection */}
            <div>
              <label
                htmlFor="select-member-dropdown"
                className="block text-xs font-medium text-text-primary mb-1.5"
              >
                Select Workspace Member
              </label>
              <select
                id="select-member-dropdown"
                value={selectedUserId}
                onChange={e => setSelectedUserId(e.target.value)}
                disabled={isSubmitting}
                className="w-full px-3 py-2 text-xs bg-surface-elevated border border-border-subtle rounded-lg text-text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent"
              >
                {workspaceMembers.map(m => (
                  <option key={m.userId} value={m.userId}>
                    {m.displayName} ({m.email})
                  </option>
                ))}
              </select>
            </div>

            {/* Role Selection */}
            <div>
              <label className="block text-xs font-medium text-text-primary mb-1.5">
                Assign Project Role
              </label>
              <div className="grid grid-cols-3 gap-2">
                {getAllowedProjectMemberRoles().map(role => {
                  const isSelected = selectedRole === role;
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => setSelectedRole(role)}
                      className={`py-2 px-2 text-xs rounded-lg border text-center font-medium transition-all ${
                        isSelected
                          ? 'border-accent bg-accent/15 text-accent-light shadow-sm'
                          : 'border-border-subtle bg-surface-elevated/40 text-text-muted hover:text-text-primary hover:bg-surface-elevated'
                      }`}
                    >
                      {role}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-text-muted mt-1.5">
                {selectedRole === ProjectMemberRoles.LEAD
                  ? 'Leads can manage tasks, change project status, and add/remove members.'
                  : selectedRole === ProjectMemberRoles.CONTRIBUTOR
                    ? 'Contributors can create, edit, and complete tasks.'
                    : 'Viewers have read-only access to tasks and project details.'}
              </p>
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
                disabled={isSubmitting || !selectedUserId}
              >
                Add Member
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default AddProjectMemberDialog;

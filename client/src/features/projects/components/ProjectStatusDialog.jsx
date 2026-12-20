import React, { useState, useEffect } from 'react';
import { X, RefreshCw, AlertTriangle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';
import { projectApi } from '../api/projectApi.js';
import { ApiError } from '../../../lib/api/apiError.js';

const STATUS_DESCRIPTIONS = {
  ACTIVE:
    'Active projects allow creating, updating, and reordering tasks. Normal team workflow is active.',
  COMPLETED: 'Marks the project as finished. Milestones and deliveries are complete.',
  ARCHIVED:
    'Archived projects are hidden from default project lists. Tasks cannot be altered while archived.',
};

export const ProjectStatusDialog = ({ isOpen, onClose, onSuccess, project }) => {
  const { activeWorkspaceId } = useWorkspace();

  const [selectedStatus, setSelectedStatus] = useState(project?.status || 'ACTIVE');
  const [error, setError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen && project) {
      setSelectedStatus(project.status || 'ACTIVE');
      setError(null);
      setIsSubmitting(false);
    }
  }, [isOpen, project]);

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
    if (selectedStatus === project.status) {
      onClose();
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const updated = await projectApi.updateProjectStatus(
        activeWorkspaceId,
        project.id,
        selectedStatus
      );

      if (onSuccess) {
        onSuccess(updated);
      }
      onClose();
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      setError(apiErr.message || 'Failed to update project status.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-status-title"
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
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="project-status-title"
                className="text-base font-semibold text-text-primary tracking-tight"
              >
                Change Project Status
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Update lifecycle state for {project.name}.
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

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            {['ACTIVE', 'COMPLETED', 'ARCHIVED'].map(status => {
              const isSelected = selectedStatus === status;
              return (
                <label
                  key={status}
                  className={`flex flex-col p-3 rounded-lg border cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-accent bg-accent/10'
                      : 'border-border-subtle bg-surface-elevated/40 hover:bg-surface-elevated'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-text-primary">
                      {status}
                    </span>
                    <input
                      type="radio"
                      name="project-status"
                      value={status}
                      checked={isSelected}
                      onChange={() => setSelectedStatus(status)}
                      className="text-accent focus:ring-accent"
                    />
                  </div>
                  <p className="text-[11px] text-text-muted mt-1 leading-normal">
                    {STATUS_DESCRIPTIONS[status]}
                  </p>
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
              disabled={isSubmitting || selectedStatus === project.status}
            >
              Update Status
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ProjectStatusDialog;

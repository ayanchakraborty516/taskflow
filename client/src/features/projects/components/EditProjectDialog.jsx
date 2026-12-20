import React, { useState, useEffect, useRef } from 'react';
import { X, Edit3, AlertCircle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import Input from '../../../components/ui/Input.jsx';
import { validateUpdateProjectForm } from '../validation/projectValidation.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';
import { projectApi } from '../api/projectApi.js';
import { ApiError } from '../../../lib/api/apiError.js';

export const EditProjectDialog = ({ isOpen, onClose, onSuccess, project }) => {
  const { activeWorkspaceId } = useWorkspace();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState({});
  const [generalError, setGeneralError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const nameInputRef = useRef(null);

  useEffect(() => {
    if (isOpen && project) {
      setName(project.name || '');
      setDescription(project.description || '');
      setErrors({});
      setGeneralError(null);
      setIsSubmitting(false);

      setTimeout(() => {
        nameInputRef.current?.focus();
      }, 50);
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
    setGeneralError(null);

    const validation = validateUpdateProjectForm({ name, description });
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setIsSubmitting(true);
    try {
      const updated = await projectApi.updateProject(activeWorkspaceId, project.id, {
        name,
        description,
      });

      if (onSuccess) {
        onSuccess(updated);
      }
      onClose();
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      setGeneralError(apiErr.message || 'Failed to update project metadata.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-project-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-sm transition-opacity"
        onClick={() => {
          if (!isSubmitting) onClose();
        }}
        aria-hidden="true"
      />

      <div className="relative w-full max-w-lg bg-surface border border-border-subtle rounded-xl shadow-2xl p-6 z-10 space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-accent/20 border border-accent/40 flex items-center justify-center text-accent">
              <Edit3 className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="edit-project-title"
                className="text-base font-semibold text-text-primary tracking-tight"
              >
                Edit Project Details
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Update name and description. Key remains immutable.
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

        {generalError && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-400 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{generalError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Read-only Key Display */}
          <div>
            <label className="block text-xs font-medium text-text-muted mb-1.5">
              Project Key (Immutable)
            </label>
            <div className="px-3 py-2 bg-surface-elevated/40 border border-border-subtle rounded-lg text-xs font-mono font-bold text-accent-light inline-block">
              {project.key}
            </div>
          </div>

          <Input
            ref={nameInputRef}
            label="Project Name"
            name="name"
            value={name}
            onChange={e => {
              setName(e.target.value);
              if (errors.name) setErrors(prev => ({ ...prev, name: undefined }));
            }}
            error={errors.name}
            disabled={isSubmitting}
            required
            autoComplete="off"
          />

          <div>
            <label
              htmlFor="edit-project-description"
              className="block text-xs font-medium text-text-primary mb-1.5"
            >
              Description <span className="text-text-muted">(Optional)</span>
            </label>
            <textarea
              id="edit-project-description"
              name="description"
              rows={3}
              value={description}
              onChange={e => {
                setDescription(e.target.value);
                if (errors.description) {
                  setErrors(prev => ({ ...prev, description: undefined }));
                }
              }}
              placeholder="Brief summary of goals and scope..."
              disabled={isSubmitting}
              maxLength={1000}
              className="w-full px-3 py-2 text-xs bg-surface-elevated border border-border-subtle rounded-lg text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-colors resize-none disabled:opacity-50"
            />
            {errors.description && (
              <p className="text-xs text-red-400 mt-1">{errors.description}</p>
            )}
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
              disabled={isSubmitting}
            >
              Save Changes
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default EditProjectDialog;

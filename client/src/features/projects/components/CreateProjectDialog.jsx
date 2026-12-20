import React, { useState, useEffect, useRef } from 'react';
import { X, FolderPlus, AlertCircle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import Input from '../../../components/ui/Input.jsx';
import {
  generateProjectKey,
  validateCreateProjectForm,
} from '../validation/projectValidation.js';
import { useWorkspace } from '../../workspaces/hooks/useWorkspace.js';
import { projectApi } from '../api/projectApi.js';
import { ApiError } from '../../../lib/api/apiError.js';

export const CreateProjectDialog = ({ isOpen, onClose, onSuccess }) => {
  const { activeWorkspaceId } = useWorkspace();

  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [description, setDescription] = useState('');
  const [isKeyManual, setIsKeyManual] = useState(false);
  const [errors, setErrors] = useState({});
  const [generalError, setGeneralError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const nameInputRef = useRef(null);

  // Reset form when dialog opens
  useEffect(() => {
    if (isOpen) {
      setName('');
      setKey('');
      setDescription('');
      setIsKeyManual(false);
      setErrors({});
      setGeneralError(null);
      setIsSubmitting(false);

      setTimeout(() => {
        nameInputRef.current?.focus();
      }, 50);
    }
  }, [isOpen]);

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

  if (!isOpen) return null;

  const handleNameChange = e => {
    const newName = e.target.value;
    setName(newName);
    if (errors.name) {
      setErrors(prev => ({ ...prev, name: undefined }));
    }
    if (generalError) {
      setGeneralError(null);
    }

    if (!isKeyManual) {
      setKey(generateProjectKey(newName));
      if (errors.key) {
        setErrors(prev => ({ ...prev, key: undefined }));
      }
    }
  };

  const handleKeyChange = e => {
    setIsKeyManual(true);
    setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
    if (errors.key) {
      setErrors(prev => ({ ...prev, key: undefined }));
    }
    if (generalError) {
      setGeneralError(null);
    }
  };

  const handleSubmit = async e => {
    e.preventDefault();
    setGeneralError(null);

    const validation = validateCreateProjectForm({ name, key, description });
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    if (!activeWorkspaceId) {
      setGeneralError('No active workspace selected.');
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await projectApi.createProject(activeWorkspaceId, {
        name,
        key,
        description: description || undefined,
      });

      if (onSuccess) {
        onSuccess(created);
      }
      onClose();
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      if (apiErr.code === 'PROJECT_KEY_EXISTS' || apiErr.status === 409) {
        setErrors(prev => ({
          ...prev,
          key: 'A project with this key already exists in this workspace.',
        }));
      } else {
        setGeneralError(apiErr.message || 'Failed to create project.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-project-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-sm transition-opacity"
        onClick={() => {
          if (!isSubmitting) onClose();
        }}
        aria-hidden="true"
      />

      {/* Modal card */}
      <div className="relative w-full max-w-lg bg-surface border border-border-subtle rounded-xl shadow-2xl p-6 z-10 space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-accent/20 border border-accent/40 flex items-center justify-center text-accent">
              <FolderPlus className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="create-project-title"
                className="text-base font-semibold text-text-primary tracking-tight"
              >
                Create New Project
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Set up a project to organize tasks, assign roles, and track sprints.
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

        {/* General Error Banner */}
        {generalError && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-400 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{generalError}</span>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            ref={nameInputRef}
            label="Project Name"
            name="name"
            value={name}
            onChange={handleNameChange}
            placeholder="e.g. Mobile App Redesign"
            error={errors.name}
            disabled={isSubmitting}
            required
            autoComplete="off"
          />

          <div>
            <Input
              label="Project Key"
              name="key"
              value={key}
              onChange={handleKeyChange}
              placeholder="e.g. MAR"
              error={errors.key}
              disabled={isSubmitting}
              required
              maxLength={10}
              autoComplete="off"
            />
            <p className="text-[11px] text-text-muted mt-1">
              Used as a prefix for all task keys in this project (e.g.{' '}
              <span className="font-mono text-accent-light">
                {key ? `${key}-1` : 'KEY-1'}
              </span>
              ). 2–10 uppercase letters or numbers. Permanent once created.
            </p>
          </div>

          <div>
            <label
              htmlFor="project-description-input"
              className="block text-xs font-medium text-text-primary mb-1.5"
            >
              Description <span className="text-text-muted">(Optional)</span>
            </label>
            <textarea
              id="project-description-input"
              name="description"
              rows={3}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Brief summary of goals and scope..."
              disabled={isSubmitting}
              maxLength={1000}
              className="w-full px-3 py-2 text-xs bg-surface-elevated border border-border-subtle rounded-lg text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-colors resize-none disabled:opacity-50"
            />
            {errors.description && (
              <p className="text-xs text-red-400 mt-1">{errors.description}</p>
            )}
          </div>

          {/* Action buttons */}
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
              Create Project
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CreateProjectDialog;

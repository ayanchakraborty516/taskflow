import React, { useState, useEffect, useRef } from 'react';
import { X, Plus, AlertCircle, Building2 } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import Input from '../../../components/ui/Input.jsx';
import {
  generateSlug,
  validateWorkspaceForm,
} from '../validation/workspaceValidation.js';
import { useWorkspace } from '../hooks/useWorkspace.js';
import { ApiError } from '../../../lib/api/apiError.js';

export const CreateWorkspaceDialog = ({ isOpen, onClose, onSuccess }) => {
  const { createWorkspace } = useWorkspace();

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [isSlugManual, setIsSlugManual] = useState(false);
  const [errors, setErrors] = useState({});
  const [generalError, setGeneralError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const nameInputRef = useRef(null);
  const dialogRef = useRef(null);

  // Reset form and focus initial input when opened
  useEffect(() => {
    if (isOpen) {
      setName('');
      setSlug('');
      setIsSlugManual(false);
      setErrors({});
      setGeneralError(null);
      setIsSubmitting(false);

      // Focus first input after render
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

    if (!isSlugManual) {
      setSlug(generateSlug(newName));
      if (errors.slug) {
        setErrors(prev => ({ ...prev, slug: undefined }));
      }
    }
  };

  const handleSlugChange = e => {
    setIsSlugManual(true);
    setSlug(e.target.value.toLowerCase());
    if (errors.slug) {
      setErrors(prev => ({ ...prev, slug: undefined }));
    }
    if (generalError) {
      setGeneralError(null);
    }
  };

  const handleSubmit = async e => {
    e.preventDefault();
    setGeneralError(null);

    const validation = validateWorkspaceForm({ name, slug });
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await createWorkspace({
        name: name.trim(),
        slug: slug.trim().toLowerCase(),
      });

      if (onSuccess) {
        onSuccess(created);
      }
      onClose();
    } catch (err) {
      const apiErr = ApiError.fromError(err);

      if (apiErr.status === 409 || apiErr.code === 'SLUG_ALREADY_EXISTS') {
        setErrors(prev => ({
          ...prev,
          slug: 'A workspace with this slug already exists. Please choose a different slug.',
        }));
      } else if (apiErr.status === 429 || apiErr.code === 'RATE_LIMIT_EXCEEDED') {
        setGeneralError(
          'Too many workspace creation requests. Please try again in 15 minutes.'
        );
      } else if (apiErr.details?.errors) {
        const serverFieldErrors = {};
        if (apiErr.details.errors.name) {
          serverFieldErrors.name = Array.isArray(apiErr.details.errors.name)
            ? apiErr.details.errors.name[0]
            : apiErr.details.errors.name;
        }
        if (apiErr.details.errors.slug) {
          serverFieldErrors.slug = Array.isArray(apiErr.details.errors.slug)
            ? apiErr.details.errors.slug[0]
            : apiErr.details.errors.slug;
        }
        setErrors(serverFieldErrors);
        if (Object.keys(serverFieldErrors).length === 0) {
          setGeneralError(
            apiErr.message || 'Validation failed. Please check your inputs.'
          );
        }
      } else {
        setGeneralError(
          apiErr.message || 'Failed to create workspace. Please try again.'
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-workspace-dialog-title"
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

      {/* Dialog card */}
      <div
        ref={dialogRef}
        className="relative w-full max-w-md bg-surface border border-border-subtle rounded-xl shadow-2xl p-6 z-10 space-y-5"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-accent/20 border border-accent/40 flex items-center justify-center text-accent">
              <Building2 className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="create-workspace-dialog-title"
                className="text-base font-semibold text-text-primary tracking-tight"
              >
                Create Workspace
              </h2>
              <p className="text-xs text-text-muted">
                Create a shared workspace for your team and projects.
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

        {/* Global Error Notice */}
        {generalError && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 flex items-start gap-2.5 text-xs text-red-300"
          >
            <AlertCircle
              className="w-4 h-4 shrink-0 text-red-400 mt-0.5"
              aria-hidden="true"
            />
            <span>{generalError}</span>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <Input
            ref={nameInputRef}
            id="workspace-name"
            name="name"
            label="Workspace Name"
            required
            placeholder="e.g. Acme Engineering"
            value={name}
            onChange={handleNameChange}
            error={errors.name}
            disabled={isSubmitting}
            hint="A familiar name for your organization or team (1-64 characters)."
          />

          <Input
            id="workspace-slug"
            name="slug"
            label="Workspace Slug"
            required
            placeholder="e.g. acme-engineering"
            value={slug}
            onChange={handleSlugChange}
            error={errors.slug}
            disabled={isSubmitting}
            hint="URL-friendly identifier. Lowercase letters, numbers, and hyphens (3-48 characters)."
          />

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
              icon={Plus}
              isLoading={isSubmitting}
              disabled={isSubmitting}
            >
              Create Workspace
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CreateWorkspaceDialog;

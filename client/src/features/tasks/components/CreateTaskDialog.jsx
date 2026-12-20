import React, { useState, useEffect, useRef } from 'react';
import { X, CheckCircle2, AlertCircle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import Input from '../../../components/ui/Input.jsx';
import { validateCreateTaskForm, TaskPriorities } from '../utils/taskValidation.js';
import { toUtcIsoString } from '../utils/taskFormatting.js';
import { ApiError } from '../../../lib/api/apiError.js';

export const CreateTaskDialog = ({
  isOpen,
  onClose,
  onSuccess,
  onCreateTask,
  _defaultStatus = 'TODO',
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState(TaskPriorities.MEDIUM);
  const [dueDate, setDueDate] = useState('');
  const [errors, setErrors] = useState({});
  const [generalError, setGeneralError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const titleInputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setTitle('');
      setDescription('');
      setPriority(TaskPriorities.MEDIUM);
      setDueDate('');
      setErrors({});
      setGeneralError(null);
      setIsSubmitting(false);

      setTimeout(() => {
        titleInputRef.current?.focus();
      }, 50);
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
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async e => {
    e.preventDefault();
    setGeneralError(null);

    const validation = validateCreateTaskForm({ title, description, priority });
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setIsSubmitting(true);
    try {
      const utcDueDate = dueDate ? toUtcIsoString(dueDate) : undefined;
      const created = await onCreateTask({
        title,
        description: description || undefined,
        priority,
        dueDate: utcDueDate,
      });

      if (onSuccess) {
        onSuccess(created);
      }
      onClose();
    } catch (err) {
      const apiErr = ApiError.fromError(err);
      setGeneralError(apiErr.message || 'Failed to create task.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-task-dialog-title"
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
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-accent/20 border border-accent/40 flex items-center justify-center text-accent">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="create-task-dialog-title"
                className="text-base font-semibold text-text-primary tracking-tight"
              >
                Create New Task
              </h2>
              <p className="text-xs text-text-muted mt-0.5">
                Add an actionable task with priorities and milestones.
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

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <Input
            ref={titleInputRef}
            label="Task Title"
            name="title"
            value={title}
            onChange={e => {
              setTitle(e.target.value);
              if (errors.title) setErrors(prev => ({ ...prev, title: undefined }));
            }}
            placeholder="e.g. Implement OAuth token refresh flow"
            error={errors.title}
            disabled={isSubmitting}
            required
            autoComplete="off"
          />

          <div>
            <label
              htmlFor="create-task-description"
              className="block text-xs font-medium text-text-primary mb-1.5"
            >
              Description <span className="text-text-muted">(Optional)</span>
            </label>
            <textarea
              id="create-task-description"
              rows={3}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Context, requirements, and acceptance criteria..."
              disabled={isSubmitting}
              maxLength={10000}
              className="w-full px-3 py-2 text-xs bg-surface-elevated border border-border-subtle rounded-lg text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent transition-colors resize-none disabled:opacity-50"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="create-task-priority"
                className="block text-xs font-medium text-text-primary mb-1.5"
              >
                Priority
              </label>
              <select
                id="create-task-priority"
                value={priority}
                onChange={e => setPriority(e.target.value)}
                disabled={isSubmitting}
                className="w-full px-3 py-2 text-xs bg-surface-elevated border border-border-subtle rounded-lg text-text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent"
              >
                <option value={TaskPriorities.LOW}>Low</option>
                <option value={TaskPriorities.MEDIUM}>Medium</option>
                <option value={TaskPriorities.HIGH}>High</option>
                <option value={TaskPriorities.URGENT}>Urgent</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="create-task-due-date"
                className="block text-xs font-medium text-text-primary mb-1.5"
              >
                Due Date <span className="text-text-muted">(Optional)</span>
              </label>
              <input
                id="create-task-due-date"
                type="date"
                value={dueDate}
                onChange={e => setDueDate(e.target.value)}
                disabled={isSubmitting}
                className="w-full px-3 py-2 text-xs bg-surface-elevated border border-border-subtle rounded-lg text-text-primary focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent"
              />
            </div>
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
              Create Task
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CreateTaskDialog;

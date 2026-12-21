import React, { useState, useRef } from 'react';
import { Plus, Trash2, CheckSquare, Square, AlertCircle } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';

export const SubtaskChecklist = ({
  subtasks = [],
  progress = { completed: 0, total: 0, percentage: 0 },
  onCreateSubtask,
  onToggleSubtask,
  onUpdateSubtaskTitle,
  onDeleteSubtask,
  canCreate = true,
  canToggle = true,
  canEditTitle = false,
  canDelete = false,
  isProjectActive = true,
}) => {
  const [newTitle, setNewTitle] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [error, setError] = useState(null);
  const savingIdRef = useRef(null);

  const handleCreate = async e => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    setIsSubmitting(true);
    setError(null);
    try {
      await onCreateSubtask?.(newTitle.trim());
      setNewTitle('');
    } catch (err) {
      setError(err?.message || 'Failed to add subtask.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggle = async (subtaskId, nextValue) => {
    setError(null);
    try {
      await onToggleSubtask?.(subtaskId, nextValue);
    } catch (err) {
      setError(err?.message || 'Failed to update subtask.');
    }
  };

  const handleSaveEdit = async subtaskId => {
    if (savingIdRef.current === subtaskId) return;
    if (!editTitle.trim()) {
      setEditingId(null);
      return;
    }
    savingIdRef.current = subtaskId;
    setError(null);
    try {
      await onUpdateSubtaskTitle?.(subtaskId, editTitle.trim());
      setEditingId(null);
    } catch (err) {
      setError(err?.message || 'Failed to rename subtask.');
      setEditingId(null);
    } finally {
      savingIdRef.current = null;
    }
  };

  const handleDelete = async subtaskId => {
    setError(null);
    try {
      await onDeleteSubtask?.(subtaskId);
    } catch (err) {
      setError(err?.message || 'Failed to delete subtask.');
    }
  };

  return (
    <div className="space-y-3">
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-red-950/40 border border-red-800/50 text-red-300 text-[11px]"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Progress Bar */}
      {subtasks.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex justify-between items-center text-xs text-text-muted">
            <span>Subtask Progress</span>
            <span className="font-mono">
              {progress.completed}/{progress.total} ({progress.percentage}%)
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-surface-elevated overflow-hidden">
            <div
              className="h-full bg-accent transition-all duration-300 rounded-full"
              style={{ width: `${progress.percentage}%` }}
            />
          </div>
        </div>
      )}

      {/* Subtask Items */}
      <div className="space-y-1.5">
        {subtasks.map(subtask => {
          const isEditing = editingId === subtask.id;

          return (
            <div
              key={subtask.id}
              data-testid={`subtask-item-${subtask.id}`}
              className="flex items-center justify-between gap-2 p-2 rounded-lg bg-surface-elevated/40 hover:bg-surface-elevated transition-colors border border-border-subtle/60 text-xs"
            >
              <div className="flex items-center gap-2.5 flex-1 min-w-0">
                <button
                  type="button"
                  disabled={!canToggle || !isProjectActive}
                  onClick={() => handleToggle(subtask.id, !subtask.isCompleted)}
                  className="text-text-muted hover:text-accent-light disabled:opacity-50 transition-colors shrink-0"
                  aria-label={subtask.isCompleted ? 'Mark incomplete' : 'Mark completed'}
                >
                  {subtask.isCompleted ? (
                    <CheckSquare
                      className="w-4 h-4 text-emerald-400"
                      aria-hidden="true"
                    />
                  ) : (
                    <Square className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>

                {isEditing ? (
                  <input
                    type="text"
                    aria-label="Edit subtask title"
                    value={editTitle}
                    onChange={e => setEditTitle(e.target.value)}
                    onBlur={() => handleSaveEdit(subtask.id)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSaveEdit(subtask.id);
                      }
                      if (e.key === 'Escape') {
                        savingIdRef.current = subtask.id;
                        setEditingId(null);
                        savingIdRef.current = null;
                      }
                    }}
                    maxLength={200}
                    autoFocus
                    className="w-full px-2 py-0.5 bg-surface border border-accent rounded text-xs text-text-primary focus:outline-none"
                  />
                ) : canEditTitle && isProjectActive ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(subtask.id);
                      setEditTitle(subtask.title);
                    }}
                    className={`truncate text-left flex-1 focus-visible:outline-none focus-visible:underline ${
                      subtask.isCompleted
                        ? 'line-through text-text-muted'
                        : 'text-text-primary'
                    }`}
                  >
                    {subtask.title}
                  </button>
                ) : (
                  <span
                    className={`truncate ${
                      subtask.isCompleted
                        ? 'line-through text-text-muted'
                        : 'text-text-primary'
                    }`}
                  >
                    {subtask.title}
                  </span>
                )}
              </div>

              {canDelete && isProjectActive && (
                <button
                  type="button"
                  onClick={() => handleDelete(subtask.id)}
                  className="text-text-muted hover:text-red-400 p-1 rounded transition-colors shrink-0"
                  title="Delete subtask"
                  aria-label={`Delete subtask ${subtask.title}`}
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Add Subtask Input */}
      {canCreate && isProjectActive && (
        <form onSubmit={handleCreate} className="flex items-center gap-2 pt-1">
          <input
            type="text"
            aria-label="New subtask title"
            value={newTitle}
            onChange={e => setNewTitle(e.target.value)}
            placeholder="Add a subtask..."
            disabled={isSubmitting}
            maxLength={200}
            className="flex-1 px-3 py-1.5 text-xs bg-surface border border-border-subtle rounded-lg text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent"
          />
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            disabled={!newTitle.trim() || isSubmitting}
            isLoading={isSubmitting}
            icon={Plus}
          >
            Add
          </Button>
        </form>
      )}
    </div>
  );
};

export default SubtaskChecklist;

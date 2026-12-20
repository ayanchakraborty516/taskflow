import React, { useState } from 'react';
import { Plus, Trash2, CheckSquare, Square } from 'lucide-react';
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
  canDelete = false,
  isProjectActive = true,
}) => {
  const [newTitle, setNewTitle] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');

  const handleCreate = async e => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    setIsSubmitting(true);
    try {
      await onCreateSubtask?.(newTitle.trim());
      setNewTitle('');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveEdit = async subtaskId => {
    if (!editTitle.trim()) {
      setEditingId(null);
      return;
    }
    await onUpdateSubtaskTitle?.(subtaskId, editTitle.trim());
    setEditingId(null);
  };

  return (
    <div className="space-y-3">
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
                  onClick={() => onToggleSubtask?.(subtask.id, !subtask.isCompleted)}
                  className="text-text-muted hover:text-accent-light disabled:opacity-50 transition-colors shrink-0"
                  aria-label={subtask.isCompleted ? 'Mark incomplete' : 'Mark completed'}
                >
                  {subtask.isCompleted ? (
                    <CheckSquare className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Square className="w-4 h-4" />
                  )}
                </button>

                {isEditing ? (
                  <input
                    type="text"
                    value={editTitle}
                    onChange={e => setEditTitle(e.target.value)}
                    onBlur={() => handleSaveEdit(subtask.id)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') handleSaveEdit(subtask.id);
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    autoFocus
                    className="w-full px-2 py-0.5 bg-surface border border-accent rounded text-xs text-text-primary focus:outline-none"
                  />
                ) : (
                  <span
                    onClick={() => {
                      if (canCreate && isProjectActive) {
                        setEditingId(subtask.id);
                        setEditTitle(subtask.title);
                      }
                    }}
                    className={`truncate cursor-text ${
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
                  onClick={() => onDeleteSubtask?.(subtask.id)}
                  className="text-text-muted hover:text-red-400 p-1 rounded transition-colors shrink-0"
                  title="Delete subtask"
                  aria-label={`Delete subtask ${subtask.title}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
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

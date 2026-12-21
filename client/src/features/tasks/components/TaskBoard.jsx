import React, { useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import TaskColumn from './TaskColumn.jsx';
import { STATUS_COLUMNS } from '../utils/taskFormatting.js';

export const TaskBoard = ({
  tasks = [],
  onSelectTask,
  onReorderTask,
  onQuickCreate,
  canCreate = true,
  canMove = true,
  isProjectActive = true,
}) => {
  const [announcement, setAnnouncement] = useState('');
  const [reorderError, setReorderError] = useState(null);

  const handleReorder = async ({ taskId, targetStatus, afterTaskId }) => {
    setReorderError(null);
    try {
      const moved = await onReorderTask?.({ taskId, targetStatus, afterTaskId });
      if (moved && targetStatus) {
        setAnnouncement(`Task ${moved.key || ''} moved to ${targetStatus}`);
      }
    } catch (err) {
      const msg = err?.message || 'Failed to move task. Changes were reverted.';
      setReorderError(msg);
      setAnnouncement('Failed to move task. Reverted.');
    }
  };

  return (
    <div className="relative space-y-2">
      {/* Screen reader live region */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {/* Visible error banner on reorder failure */}
      {reorderError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-red-950/40 border border-red-800/60 text-red-300 text-xs"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{reorderError}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setReorderError(null)}
            className="p-0.5 rounded hover:bg-red-900/40"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Board Columns Horizontal Track */}
      <div
        data-testid="task-board-track"
        className="flex items-start gap-4 overflow-x-auto pb-4 pt-1 px-0.5"
      >
        {STATUS_COLUMNS.map(column => {
          const columnTasks = tasks.filter(t => t.status === column.id);
          return (
            <TaskColumn
              key={column.id}
              status={column.id}
              label={column.label}
              tasks={columnTasks}
              onSelectTask={onSelectTask}
              onReorderTask={handleReorder}
              onQuickCreate={onQuickCreate}
              canCreate={canCreate}
              canMove={canMove}
              isProjectActive={isProjectActive}
            />
          );
        })}
      </div>
    </div>
  );
};

export default TaskBoard;

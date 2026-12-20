import React, { useState } from 'react';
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

  // Handle reorder and announce for screen readers
  const handleReorder = async ({ taskId, targetStatus, afterTaskId }) => {
    try {
      const moved = await onReorderTask?.({ taskId, targetStatus, afterTaskId });
      if (moved && targetStatus) {
        setAnnouncement(`Task ${moved.key || ''} moved to ${targetStatus}`);
      }
    } catch {
      setAnnouncement('Failed to move task. Reverted.');
    }
  };

  return (
    <div className="relative">
      {/* Screen reader live region */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {/* Board Columns Horizontal Track */}
      <div
        data-testid="task-board-track"
        className="flex items-start gap-4 overflow-x-auto pb-4 pt-1 px-0.5 select-none scrollbar-thin scrollbar-thumb-border scrollbar-track-transparent"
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

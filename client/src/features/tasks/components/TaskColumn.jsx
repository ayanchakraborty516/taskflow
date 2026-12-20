import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import TaskCard from './TaskCard.jsx';
import { STATUS_CONFIG } from '../utils/taskFormatting.js';

export const TaskColumn = ({
  status,
  label,
  tasks = [],
  onSelectTask,
  onReorderTask,
  onQuickCreate,
  canCreate = true,
  canMove = true,
  isProjectActive = true,
}) => {
  const [isDragOver, setIsDragOver] = useState(false);

  const statusInfo = STATUS_CONFIG[status] || {
    label,
    badgeClass: 'bg-surface-elevated text-text-muted',
    dotClass: 'bg-zinc-400',
  };

  const handleDragOver = e => {
    if (!canMove || !isProjectActive) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDragEnter = e => {
    if (!canMove || !isProjectActive) return;
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = e => {
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setIsDragOver(false);
    }
  };

  const handleDrop = e => {
    e.preventDefault();
    setIsDragOver(false);
    if (!canMove || !isProjectActive) return;

    try {
      const dataStr = e.dataTransfer.getData('text/plain');
      if (!dataStr) return;
      const { taskId, status: sourceStatus } = JSON.parse(dataStr);

      if (
        sourceStatus === status &&
        tasks.length > 0 &&
        tasks[tasks.length - 1].id === taskId
      ) {
        return; // Dropped at end of same column
      }

      // If dropped onto column, place at the bottom of target column
      const lastTaskId = tasks.length > 0 ? tasks[tasks.length - 1].id : null;
      onReorderTask?.({
        taskId,
        targetStatus: status,
        afterTaskId: lastTaskId,
      });
    } catch {
      // Ignore parse errors
    }
  };

  return (
    <div
      data-testid={`task-column-${status}`}
      onDragOver={handleDragOver}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`flex flex-col w-72 shrink-0 rounded-xl bg-surface/50 border transition-colors ${
        isDragOver
          ? 'border-accent bg-accent/5 ring-1 ring-accent'
          : 'border-border-subtle'
      }`}
    >
      {/* Column Header */}
      <div className="p-3 border-b border-border-subtle flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full ${statusInfo.dotClass}`} />
          <h3 className="text-xs font-semibold text-text-primary tracking-tight">
            {label}
          </h3>
          <span className="text-[11px] font-mono text-text-muted px-1.5 py-0.5 rounded-full bg-surface-elevated">
            {tasks.length}
          </span>
        </div>

        {canCreate && isProjectActive && onQuickCreate && (
          <button
            type="button"
            onClick={() => onQuickCreate(status)}
            className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors"
            title={`Create task in ${label}`}
            aria-label={`Create task in ${label}`}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Task List / Drop Area */}
      <div className="p-2 space-y-2 flex-1 overflow-y-auto max-h-[calc(100vh-280px)] min-h-[140px]">
        {tasks.map(task => (
          <TaskCard
            key={task.id}
            task={task}
            onSelectTask={onSelectTask}
            onReorderTask={onReorderTask}
            canMove={canMove}
            isProjectActive={isProjectActive}
          />
        ))}

        {tasks.length === 0 && (
          <div className="h-28 border border-dashed border-border-subtle/80 rounded-lg flex items-center justify-center text-center p-3 text-[11px] text-text-muted select-none">
            No tasks in {label}
          </div>
        )}
      </div>
    </div>
  );
};

export default TaskColumn;

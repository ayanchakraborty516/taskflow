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
  const [dropIndicator, setDropIndicator] = useState(null); // { index: number }

  const statusInfo = STATUS_CONFIG[status] || {
    label,
    badgeClass: 'bg-surface-elevated text-text-muted',
    dotClass: 'bg-zinc-400',
  };

  const handleDragOver = e => {
    if (!canMove || !isProjectActive) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDropIndicator(null);
  };

  const handleDragEnter = e => {
    if (!canMove || !isProjectActive) return;
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = e => {
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setIsDragOver(false);
      setDropIndicator(null);
    }
  };

  const handleCardDragOver = (e, idx) => {
    if (!canMove || !isProjectActive) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const isTopHalf = e.clientY - rect.top < rect.height / 2;
    setDropIndicator({ index: isTopHalf ? idx : idx + 1 });
    setIsDragOver(true);
  };

  const commitDrop = (rawData, insertIndex) => {
    try {
      if (!rawData) return;
      const { taskId, status: sourceStatus } = JSON.parse(rawData);
      if (!taskId) return;

      const others = tasks.filter(t => t.id !== taskId);
      const safeIndex =
        insertIndex === null || insertIndex === undefined
          ? tasks.length
          : Math.min(Math.max(insertIndex, 0), tasks.length);

      // Determine exact anchor task id in destination column excluding dragged task
      let adjustedIndex = safeIndex;
      if (sourceStatus === status) {
        const oldIdx = tasks.findIndex(t => t.id === taskId);
        if (oldIdx !== -1 && oldIdx < safeIndex) {
          adjustedIndex = safeIndex - 1;
        }
        if (oldIdx === adjustedIndex) {
          return; // No-op drop in same slot
        }
      }

      const afterTaskId =
        adjustedIndex <= 0 ? null : others[adjustedIndex - 1]?.id || null;

      onReorderTask?.({
        taskId,
        targetStatus: status,
        afterTaskId,
      });
    } catch {
      // Ignore malformed drag payload
    }
  };

  const handleDrop = e => {
    e.preventDefault();
    const idx = dropIndicator?.index ?? null;
    setIsDragOver(false);
    setDropIndicator(null);
    if (!canMove || !isProjectActive) return;
    commitDrop(e.dataTransfer.getData('text/plain'), idx);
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
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Task List / Drop Area */}
      <div className="p-2 space-y-2 flex-1 overflow-y-auto max-h-[calc(100vh-280px)] min-h-[140px]">
        {tasks.map((task, idx) => (
          <div
            key={task.id}
            onDragOver={e => handleCardDragOver(e, idx)}
            className="relative"
          >
            {dropIndicator?.index === idx && (
              <div className="h-0.5 bg-accent rounded-full mb-1.5" aria-hidden="true" />
            )}
            <TaskCard
              task={task}
              onSelectTask={onSelectTask}
              onReorderTask={onReorderTask}
              canMove={canMove}
              isProjectActive={isProjectActive}
            />
            {dropIndicator?.index === idx + 1 && idx === tasks.length - 1 && (
              <div className="h-0.5 bg-accent rounded-full mt-1.5" aria-hidden="true" />
            )}
          </div>
        ))}

        {tasks.length === 0 && (
          <div className="flex flex-col items-center justify-center h-28 rounded-lg border border-dashed border-border-subtle/60 text-text-muted text-[11px] p-4 text-center">
            {isDragOver ? 'Drop task here' : 'No tasks in this column'}
          </div>
        )}
      </div>
    </div>
  );
};

export default TaskColumn;

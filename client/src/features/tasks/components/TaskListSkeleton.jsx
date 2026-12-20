import React from 'react';

export const TaskListSkeleton = ({ viewMode = 'board' }) => {
  if (viewMode === 'list') {
    return (
      <div
        data-testid="task-list-skeleton"
        className="rounded-xl border border-border-subtle bg-surface p-4 space-y-3 animate-pulse"
      >
        <div className="h-8 bg-surface-elevated rounded w-full mb-4" />
        {[1, 2, 3, 4, 5].map(i => (
          <div key={i} className="h-10 bg-surface-elevated/60 rounded w-full" />
        ))}
      </div>
    );
  }

  return (
    <div
      data-testid="task-board-skeleton"
      className="flex gap-4 overflow-hidden animate-pulse pb-4"
    >
      {[1, 2, 3, 4, 5].map(col => (
        <div
          key={col}
          className="w-72 shrink-0 rounded-xl bg-surface/50 border border-border-subtle p-3 space-y-3"
        >
          <div className="flex justify-between items-center pb-2 border-b border-border-subtle">
            <div className="w-20 h-4 bg-surface-elevated rounded" />
            <div className="w-6 h-4 bg-surface-elevated rounded-full" />
          </div>
          {[1, 2, 3].map(card => (
            <div
              key={card}
              className="h-28 bg-surface-elevated/70 rounded-lg p-3 space-y-2"
            >
              <div className="flex justify-between">
                <div className="w-12 h-3 bg-surface-elevated rounded" />
                <div className="w-12 h-3 bg-surface-elevated rounded" />
              </div>
              <div className="w-3/4 h-4 bg-surface-elevated rounded" />
              <div className="w-full h-3 bg-surface-elevated/50 rounded mt-4" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};

export default TaskListSkeleton;

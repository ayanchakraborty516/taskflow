import React from 'react';
import { Clock } from 'lucide-react';
import { formatActivityEvent } from '../utils/taskFormatting.js';

export const TaskActivityTimeline = ({
  activities = [],
  isLoading = false,
  usersMap = {},
}) => {
  if (isLoading) {
    return (
      <div className="space-y-3 animate-pulse py-2">
        {[1, 2, 3].map(i => (
          <div key={i} className="flex gap-2.5 items-center">
            <div className="w-6 h-6 rounded-full bg-surface-elevated" />
            <div className="h-4 bg-surface-elevated/70 rounded w-3/4" />
          </div>
        ))}
      </div>
    );
  }

  if (activities.length === 0) {
    return (
      <p className="text-xs text-text-muted text-center py-4 italic">
        No activity history recorded yet.
      </p>
    );
  }

  return (
    <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
      {activities.map(activity => {
        const text = formatActivityEvent(activity, usersMap);
        const formattedDate = activity.createdAt
          ? new Date(activity.createdAt).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })
          : '';

        return (
          <div
            key={activity.id}
            data-testid={`activity-item-${activity.id}`}
            className="flex items-start gap-2.5 text-xs text-text-muted"
          >
            <div className="w-5 h-5 rounded-full bg-accent/15 text-accent-light flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">
              {activity.actor?.displayName
                ? activity.actor.displayName[0].toUpperCase()
                : 'A'}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-text-primary text-xs leading-relaxed">{text}</p>
              <span className="text-[10px] text-text-muted flex items-center gap-1 mt-0.5">
                <Clock className="w-2.5 h-2.5" />
                {formattedDate}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default TaskActivityTimeline;

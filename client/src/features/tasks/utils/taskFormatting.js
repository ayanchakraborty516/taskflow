/**
 * TaskFlow 2.0 — Task Presentation & Formatting Helpers
 *
 * Status configs, priority styles, due date parsing, and activity event formatting.
 */

export const STATUS_COLUMNS = [
  { id: 'TODO', label: 'To Do', variant: 'neutral' },
  { id: 'IN_PROGRESS', label: 'In Progress', variant: 'default' },
  { id: 'IN_REVIEW', label: 'In Review', variant: 'warning' },
  { id: 'DONE', label: 'Done', variant: 'success' },
  { id: 'CANCELLED', label: 'Cancelled', variant: 'neutral' },
];

export const STATUS_CONFIG = {
  TODO: {
    label: 'To Do',
    variant: 'neutral',
    badgeClass: 'bg-zinc-800/60 text-zinc-300 border-zinc-700/60',
    dotClass: 'bg-zinc-400',
  },
  IN_PROGRESS: {
    label: 'In Progress',
    variant: 'default',
    badgeClass: 'bg-blue-950/40 text-blue-300 border-blue-800/40',
    dotClass: 'bg-blue-400',
  },
  IN_REVIEW: {
    label: 'In Review',
    variant: 'warning',
    badgeClass: 'bg-amber-950/40 text-amber-300 border-amber-800/40',
    dotClass: 'bg-amber-400',
  },
  DONE: {
    label: 'Done',
    variant: 'success',
    badgeClass: 'bg-emerald-950/40 text-emerald-300 border-emerald-800/40',
    dotClass: 'bg-emerald-400',
  },
  CANCELLED: {
    label: 'Cancelled',
    variant: 'neutral',
    badgeClass: 'bg-red-950/30 text-red-300 border-red-800/40',
    dotClass: 'bg-red-400',
  },
};

export const PRIORITY_CONFIG = {
  LOW: {
    label: 'Low',
    color: 'text-zinc-400',
    badgeClass: 'bg-zinc-800/40 text-zinc-400 border-zinc-700/40',
  },
  MEDIUM: {
    label: 'Medium',
    color: 'text-blue-400',
    badgeClass: 'bg-blue-950/30 text-blue-300 border-blue-800/30',
  },
  HIGH: {
    label: 'High',
    color: 'text-amber-400',
    badgeClass: 'bg-amber-950/30 text-amber-300 border-amber-800/30',
  },
  URGENT: {
    label: 'Urgent',
    color: 'text-red-400',
    badgeClass: 'bg-red-950/40 text-red-300 border-red-800/40 font-semibold',
  },
};

/**
 * Formats ISO timestamp into local display string.
 */
export const formatDueDate = isoString => {
  if (!isoString) return null;
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return null;
    // Format midnight UTC timestamps in UTC so date-only inputs never shift by 1 day
    const isUtcMidnight =
      typeof isoString === 'string' && /T00:00:00(?:\.000)?Z$/.test(isoString);
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      ...(isUtcMidnight ? { timeZone: 'UTC' } : {}),
    });
  } catch {
    return null;
  }
};

/**
 * Checks if a due date is in the past.
 */
export const isDueDateOverdue = (isoString, status) => {
  if (!isoString) return false;
  if (status === 'DONE' || status === 'CANCELLED') return false;
  try {
    const d = new Date(isoString);
    return d.getTime() < Date.now();
  } catch {
    return false;
  }
};

/**
 * Converts a date input string (e.g. YYYY-MM-DD) or Date object into UTC ISO-8601 string.
 */
export const toUtcIsoString = dateInput => {
  if (!dateInput) return null;
  try {
    const d = new Date(dateInput);
    if (isNaN(d.getTime())) return null;
    return d.toISOString();
  } catch {
    return null;
  }
};

/**
 * Formats a task activity event into human-readable prose.
 */
export const formatActivityEvent = (activity, usersMap = {}) => {
  if (!activity) return 'Activity recorded';
  const { eventType, metadata, actor } = activity;
  const actorName = actor?.displayName || 'A team member';

  switch (eventType) {
    case 'TASK_CREATED':
    case 'CREATED':
      return `${actorName} created this task`;
    case 'STATUS_CHANGED': {
      const fromVal = metadata?.from || activity.fromValue;
      const toVal = metadata?.to || activity.toValue;
      const fromLabel = STATUS_CONFIG[fromVal]?.label || fromVal || 'Unknown';
      const toLabel = STATUS_CONFIG[toVal]?.label || toVal || 'Unknown';
      return `${actorName} changed status from ${fromLabel} to ${toLabel}`;
    }
    case 'PRIORITY_CHANGED': {
      const fromLabel =
        PRIORITY_CONFIG[metadata?.from]?.label || metadata?.from || 'None';
      const toLabel = PRIORITY_CONFIG[metadata?.to]?.label || metadata?.to || 'None';
      return `${actorName} changed priority from ${fromLabel} to ${toLabel}`;
    }
    case 'UPDATED': {
      if (
        metadata?.action === 'subtask_completed' ||
        (metadata?.action === 'SUBTASK_UPDATED' && metadata?.isCompleted !== undefined)
      ) {
        return `${actorName} marked a subtask as ${metadata?.isCompleted ? 'completed' : 'incomplete'}`;
      }
      if (
        metadata?.action === 'subtask_created' ||
        metadata?.action === 'SUBTASK_CREATED'
      ) {
        return `${actorName} added a subtask`;
      }
      if (
        metadata?.action === 'subtask_deleted' ||
        metadata?.action === 'SUBTASK_DELETED'
      ) {
        return `${actorName} removed a subtask`;
      }
      if (metadata?.action === 'SUBTASK_UPDATED' && metadata?.titleChanged) {
        return `${actorName} renamed a subtask`;
      }
      const fields = Array.isArray(metadata?.fields)
        ? metadata.fields.join(', ')
        : 'details';
      return `${actorName} updated task ${fields}`;
    }
    case 'ASSIGNED': {
      const assignedName = usersMap[metadata?.assignedUserId] || 'a member';
      return `${actorName} assigned ${assignedName} to this task`;
    }
    case 'UNASSIGNED': {
      const unassignedName = usersMap[metadata?.unassignedUserId] || 'a member';
      return `${actorName} unassigned ${unassignedName} from this task`;
    }
    case 'COMMENTED':
      return `${actorName} commented on this task`;
    case 'COMMENT_EDITED':
      return `${actorName} edited a comment`;
    case 'COMMENT_DELETED':
      return `${actorName} deleted a comment`;
    case 'ATTACHMENT_UPLOADED':
      return `${actorName} uploaded attachment ${metadata?.fileName || ''}`.trim();
    case 'ATTACHMENT_DELETED':
      return `${actorName} removed attachment ${metadata?.fileName || ''}`.trim();
    default:
      return `${actorName} modified the task`;
  }
};

export default {
  STATUS_COLUMNS,
  STATUS_CONFIG,
  PRIORITY_CONFIG,
  formatDueDate,
  isDueDateOverdue,
  toUtcIsoString,
  formatActivityEvent,
};

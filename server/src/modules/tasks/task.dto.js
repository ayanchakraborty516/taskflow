/**
 * TaskFlow 2.0 — Task Data Transfer Objects (DTO)
 * Explicit, sanitized projection of Task and Assignee entities.
 * Internal fields and relations are stripped.
 */

/**
 * Maps a Prisma TaskAssignee model to a clean TaskAssigneeDTO.
 *
 * @param {Object} assignee - Database task assignee record
 * @returns {Object} Sanitized TaskAssigneeDTO
 */
export const toTaskAssigneeDTO = assignee => {
  if (!assignee) return null;

  return {
    userId: assignee.userId,
    displayName: assignee.user?.displayName || null,
    email: assignee.user?.email || null,
    avatarUrl: assignee.user?.avatarUrl || null,
    assignedAt:
      assignee.assignedAt instanceof Date
        ? assignee.assignedAt.toISOString()
        : assignee.assignedAt,
  };
};

/**
 * Maps a Prisma Task model to a clean TaskDTO.
 *
 * @param {Object} task - Database task record
 * @returns {Object} Sanitized TaskDTO
 */
export const toTaskDTO = task => {
  if (!task) return null;

  return {
    id: task.id,
    workspaceId: task.workspaceId,
    projectId: task.projectId,
    taskNumber: task.taskNumber,
    key: task.key,
    title: task.title,
    description: task.description || null,
    status: task.status,
    priority: task.priority,
    reporterId: task.reporterId,
    reporter: task.reporter
      ? {
          id: task.reporter.id,
          email: task.reporter.email,
          displayName: task.reporter.displayName,
          avatarUrl: task.reporter.avatarUrl || null,
        }
      : undefined,
    assignees: task.assignees ? task.assignees.map(toTaskAssigneeDTO) : undefined,
    subtasks: task.subtasks ? task.subtasks.map(toSubtaskDTO) : undefined,
    comments: task.comments ? task.comments.map(toTaskCommentDTO) : undefined,
    dueDate:
      task.dueDate instanceof Date ? task.dueDate.toISOString() : task.dueDate || null,
    position: task.position ?? 0,
    createdAt:
      task.createdAt instanceof Date ? task.createdAt.toISOString() : task.createdAt,
    updatedAt:
      task.updatedAt instanceof Date ? task.updatedAt.toISOString() : task.updatedAt,
  };
};

/**
 * Maps a Prisma Subtask model to a clean SubtaskDTO.
 *
 * @param {Object} subtask - Database subtask record
 * @returns {Object} Sanitized SubtaskDTO
 */
export const toSubtaskDTO = subtask => {
  if (!subtask) return null;

  return {
    id: subtask.id,
    workspaceId: subtask.workspaceId,
    taskId: subtask.taskId,
    title: subtask.title,
    isCompleted: subtask.isCompleted,
    position: subtask.position,
    createdAt:
      subtask.createdAt instanceof Date
        ? subtask.createdAt.toISOString()
        : subtask.createdAt,
    updatedAt:
      subtask.updatedAt instanceof Date
        ? subtask.updatedAt.toISOString()
        : subtask.updatedAt,
  };
};

/**
 * Maps a Prisma TaskComment model to a clean TaskCommentDTO.
 *
 * @param {Object} comment - Database task comment record
 * @returns {Object} Sanitized TaskCommentDTO
 */
export const toTaskCommentDTO = comment => {
  if (!comment) return null;

  return {
    id: comment.id,
    workspaceId: comment.workspaceId,
    taskId: comment.taskId,
    authorId: comment.authorId,
    author: comment.author
      ? {
          id: comment.author.id,
          displayName: comment.author.displayName,
          avatarUrl: comment.author.avatarUrl || null,
        }
      : undefined,
    content: comment.content,
    createdAt:
      comment.createdAt instanceof Date
        ? comment.createdAt.toISOString()
        : comment.createdAt,
    updatedAt:
      comment.updatedAt instanceof Date
        ? comment.updatedAt.toISOString()
        : comment.updatedAt,
  };
};

/**
 * Sanitizes metadata for TaskActivityDTO according to strict event-type allowlists.
 *
 * @param {string} eventType
 * @param {Object} rawMetadata
 * @returns {Object} Sanitized metadata
 */
export const sanitizeActivityMetadata = (eventType, rawMetadata) => {
  if (!rawMetadata || typeof rawMetadata !== 'object' || Array.isArray(rawMetadata)) {
    return {};
  }

  switch (eventType) {
    case 'STATUS_CHANGED':
    case 'PRIORITY_CHANGED':
      return {
        from: rawMetadata.from ?? null,
        to: rawMetadata.to ?? null,
      };

    case 'CREATED':
      return {
        title: rawMetadata.title ?? null,
        priority: rawMetadata.priority ?? null,
      };

    case 'UPDATED':
      if (rawMetadata.action) {
        return {
          action: rawMetadata.action,
          subtaskId: rawMetadata.subtaskId ?? null,
          ...(rawMetadata.field ? { field: rawMetadata.field } : {}),
          ...(rawMetadata.titleChanged !== undefined
            ? { titleChanged: Boolean(rawMetadata.titleChanged) }
            : {}),
          ...(rawMetadata.isCompleted !== undefined
            ? { isCompleted: Boolean(rawMetadata.isCompleted) }
            : {}),
        };
      }
      return {
        fields: Array.isArray(rawMetadata.fields) ? rawMetadata.fields : [],
      };

    case 'ASSIGNED':
      return {
        assignedUserId: rawMetadata.assignedUserId ?? null,
      };

    case 'UNASSIGNED':
      return {
        unassignedUserId: rawMetadata.unassignedUserId ?? null,
      };

    case 'COMMENTED':
    case 'COMMENT_EDITED':
    case 'COMMENT_DELETED':
      return {
        commentId: rawMetadata.commentId ?? null,
      };

    case 'ATTACHMENT_UPLOADED':
    case 'ATTACHMENT_DELETED':
      return {
        attachmentId: rawMetadata.attachmentId ?? null,
        fileName: rawMetadata.fileName ?? null,
      };

    default: {
      const safe = {};
      for (const [key, value] of Object.entries(rawMetadata)) {
        if (
          !/token|secret|password|hash|key/i.test(key) &&
          (typeof value === 'string' ||
            typeof value === 'number' ||
            typeof value === 'boolean' ||
            Array.isArray(value))
        ) {
          safe[key] = value;
        }
      }
      return safe;
    }
  }
};

/**
 * Maps a Prisma TaskActivity model to a clean TaskActivityDTO.
 *
 * @param {Object} activity - Database task activity record
 * @returns {Object} Sanitized TaskActivityDTO
 */
export const toTaskActivityDTO = activity => {
  if (!activity) return null;

  return {
    id: activity.id,
    taskId: activity.taskId,
    eventType: activity.eventType,
    metadata: sanitizeActivityMetadata(activity.eventType, activity.metadata),
    createdAt:
      activity.createdAt instanceof Date
        ? activity.createdAt.toISOString()
        : activity.createdAt,
    actor: activity.actor
      ? {
          id: activity.actor.id,
          displayName: activity.actor.displayName,
          avatarUrl: activity.actor.avatarUrl || null,
        }
      : null,
  };
};

export default {
  toTaskDTO,
  toTaskAssigneeDTO,
  toSubtaskDTO,
  toTaskCommentDTO,
  toTaskActivityDTO,
};

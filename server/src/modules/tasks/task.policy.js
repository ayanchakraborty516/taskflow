import AppError from '../../utils/AppError.js';

/**
 * TaskFlow 2.0 — Task Authorization Policy
 * Pure role evaluation and access control for tasks based on
 * database-backed WorkspaceRole, ProjectMemberRole, and ownership/assignment context.
 */

export const WorkspaceRoles = Object.freeze({
  OWNER: 'OWNER',
  ADMIN: 'ADMIN',
  MEMBER: 'MEMBER',
  VIEWER: 'VIEWER',
});

export const ProjectMemberRoles = Object.freeze({
  LEAD: 'LEAD',
  CONTRIBUTOR: 'CONTRIBUTOR',
  VIEWER: 'VIEWER',
});

export const TaskStatuses = Object.freeze({
  TODO: 'TODO',
  IN_PROGRESS: 'IN_PROGRESS',
  IN_REVIEW: 'IN_REVIEW',
  DONE: 'DONE',
  CANCELLED: 'CANCELLED',
});

export const TaskPriorities = Object.freeze({
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  URGENT: 'URGENT',
});

/**
 * Validates whether a caller can view tasks within a project.
 * Rules:
 * - Workspace OWNER and ADMIN have administrative visibility across all projects.
 * - Project members (LEAD, CONTRIBUTOR, VIEWER) can view tasks.
 * - Non-project workspace members cannot view tasks (returns 404 anti-enumeration).
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 * @returns {boolean}
 */
export const canViewTasks = (workspaceRole, projectMemberRole) => {
  if (!workspaceRole) return false;
  if ([WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN].includes(workspaceRole)) {
    return true;
  }
  return projectMemberRole !== null && projectMemberRole !== undefined;
};

/**
 * Validates whether a caller can create tasks in the project.
 * Rules:
 * - Workspace OWNER and ADMIN can create tasks.
 * - Project LEAD and CONTRIBUTOR can create tasks.
 * - Project VIEWER cannot create tasks (403 Forbidden).
 * - Non-project workspace members cannot create tasks (404 Not Found anti-enumeration).
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 * @returns {boolean}
 */
export const canCreateTask = (workspaceRole, projectMemberRole) => {
  if (!workspaceRole) return false;
  if ([WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN].includes(workspaceRole)) {
    return true;
  }
  if (
    projectMemberRole === ProjectMemberRoles.LEAD ||
    projectMemberRole === ProjectMemberRoles.CONTRIBUTOR
  ) {
    return true;
  }
  return false;
};

/**
 * Asserts that a caller can create tasks, or throws appropriate AppError.
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 * @throws {AppError} 404 if project access missing; 403 if project viewer
 */
export const assertCanCreateTask = (workspaceRole, projectMemberRole) => {
  if (!canViewTasks(workspaceRole, projectMemberRole)) {
    throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
  }
  if (!canCreateTask(workspaceRole, projectMemberRole)) {
    throw AppError.forbidden(
      'You do not have permission to create tasks in this project.',
      'INSUFFICIENT_PERMISSIONS'
    );
  }
};

/**
 * Validates whether a caller can update task status.
 * Rules:
 * - Workspace OWNER and ADMIN can update status.
 * - Project LEAD and CONTRIBUTOR can update status.
 * - Project VIEWER cannot (403 Forbidden).
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 * @returns {boolean}
 */
export const canUpdateTaskStatus = (workspaceRole, projectMemberRole) => {
  if (!workspaceRole) return false;
  if ([WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN].includes(workspaceRole)) {
    return true;
  }
  if (
    projectMemberRole === ProjectMemberRoles.LEAD ||
    projectMemberRole === ProjectMemberRoles.CONTRIBUTOR
  ) {
    return true;
  }
  return false;
};

/**
 * Validates whether a caller can update task metadata (title, description, priority, dueDate).
 * Rules:
 * - Workspace OWNER and ADMIN can update any task metadata.
 * - Project LEAD can update any task metadata.
 * - Project CONTRIBUTOR can update metadata ONLY IF they are the task reporter or currently assigned.
 * - Project VIEWER cannot update any task metadata (403 Forbidden).
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 * @param {boolean} isReporterOrAssignee
 * @returns {boolean}
 */
export const canUpdateTaskDetails = (
  workspaceRole,
  projectMemberRole,
  isReporterOrAssignee = false
) => {
  if (!workspaceRole) return false;
  if ([WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN].includes(workspaceRole)) {
    return true;
  }
  if (projectMemberRole === ProjectMemberRoles.LEAD) {
    return true;
  }
  if (projectMemberRole === ProjectMemberRoles.CONTRIBUTOR) {
    return Boolean(isReporterOrAssignee);
  }
  return false;
};

/**
 * Asserts update permissions for a task, considering both status changes and metadata updates.
 *
 * @param {Object} params
 * @param {string} params.workspaceRole
 * @param {string|null} params.projectMemberRole
 * @param {boolean} params.isReporterOrAssignee
 * @param {boolean} params.hasStatusChange
 * @param {boolean} params.hasDetailsChange
 * @throws {AppError}
 */
export const assertCanUpdateTask = ({
  workspaceRole,
  projectMemberRole,
  isReporterOrAssignee,
  hasStatusChange,
  hasDetailsChange,
}) => {
  if (!canViewTasks(workspaceRole, projectMemberRole)) {
    throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
  }

  const isWsAdmin =
    workspaceRole === WorkspaceRoles.OWNER || workspaceRole === WorkspaceRoles.ADMIN;

  if (!isWsAdmin && projectMemberRole === ProjectMemberRoles.VIEWER) {
    throw AppError.forbidden('Viewers cannot modify tasks.', 'INSUFFICIENT_PERMISSIONS');
  }

  if (hasStatusChange && !canUpdateTaskStatus(workspaceRole, projectMemberRole)) {
    throw AppError.forbidden(
      'You do not have permission to change task status.',
      'INSUFFICIENT_PERMISSIONS'
    );
  }

  if (
    hasDetailsChange &&
    !canUpdateTaskDetails(workspaceRole, projectMemberRole, isReporterOrAssignee)
  ) {
    throw AppError.forbidden(
      'Contributors can only edit title, description, priority, or due date on tasks they reported or are assigned to.',
      'INSUFFICIENT_PERMISSIONS'
    );
  }
};

/**
 * Validates whether a caller can manage task assignees (assign or unassign).
 * Rules:
 * - Workspace OWNER and ADMIN can manage assignees across all workspace projects.
 * - Project LEAD can manage assignees within their project.
 * - Project CONTRIBUTOR and VIEWER cannot manage assignees (403 Forbidden).
 * - Non-project workspace members cannot (404 Not Found anti-enumeration).
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 * @returns {boolean}
 */
export const canManageTaskAssignees = (workspaceRole, projectMemberRole) => {
  if (!workspaceRole) return false;
  if ([WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN].includes(workspaceRole)) {
    return true;
  }
  return projectMemberRole === ProjectMemberRoles.LEAD;
};

/**
 * Asserts that a caller can manage task assignees, or throws appropriate AppError.
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 * @throws {AppError} 404 if project access missing; 403 if insufficient role
 */
export const assertCanManageTaskAssignees = (workspaceRole, projectMemberRole) => {
  if (!canViewTasks(workspaceRole, projectMemberRole)) {
    throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
  }
  if (!canManageTaskAssignees(workspaceRole, projectMemberRole)) {
    throw AppError.forbidden(
      'You do not have permission to manage task assignments. Project LEAD or Workspace Admin required.',
      'INSUFFICIENT_PERMISSIONS'
    );
  }
};

export const COMMENT_EDIT_WINDOW_MS = 15 * 60 * 1000; // 15-minute server-enforced edit window

/**
 * Validates whether a caller can create subtasks.
 * Rules:
 * - Workspace OWNER and ADMIN can create subtasks.
 * - Project LEAD and CONTRIBUTOR can create subtasks.
 * - Project VIEWER cannot (403 Forbidden).
 */
export const canCreateSubtask = (workspaceRole, projectMemberRole) => {
  return canCreateTask(workspaceRole, projectMemberRole);
};

export const assertCanCreateSubtask = (workspaceRole, projectMemberRole) => {
  if (!canViewTasks(workspaceRole, projectMemberRole)) {
    throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
  }
  if (!canCreateSubtask(workspaceRole, projectMemberRole)) {
    throw AppError.forbidden(
      'You do not have permission to create subtasks in this project.',
      'INSUFFICIENT_PERMISSIONS'
    );
  }
};

/**
 * Validates whether a caller can update subtasks.
 * Rules:
 * - Workspace OWNER and ADMIN can update any subtask property.
 * - Project LEAD can update any subtask property.
 * - Project CONTRIBUTOR can toggle completion; can edit title only if reporter or assignee.
 * - Project VIEWER cannot modify subtasks (403 Forbidden).
 */
export const canUpdateSubtask = ({
  workspaceRole,
  projectMemberRole,
  isReporterOrAssignee = false,
  hasTitleChange = false,
  _hasCompletionChange = false,
}) => {
  if (!workspaceRole) return false;
  if ([WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN].includes(workspaceRole)) {
    return true;
  }
  if (projectMemberRole === ProjectMemberRoles.LEAD) {
    return true;
  }
  if (projectMemberRole === ProjectMemberRoles.CONTRIBUTOR) {
    if (hasTitleChange) {
      return Boolean(isReporterOrAssignee);
    }
    return true;
  }
  return false;
};

export const assertCanUpdateSubtask = ({
  workspaceRole,
  projectMemberRole,
  isReporterOrAssignee,
  hasTitleChange,
  hasCompletionChange,
}) => {
  if (!canViewTasks(workspaceRole, projectMemberRole)) {
    throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
  }
  const isWsAdmin =
    workspaceRole === WorkspaceRoles.OWNER || workspaceRole === WorkspaceRoles.ADMIN;
  if (!isWsAdmin && projectMemberRole === ProjectMemberRoles.VIEWER) {
    throw AppError.forbidden(
      'Viewers cannot modify subtasks.',
      'INSUFFICIENT_PERMISSIONS'
    );
  }
  if (
    !canUpdateSubtask({
      workspaceRole,
      projectMemberRole,
      isReporterOrAssignee,
      hasTitleChange,
      hasCompletionChange,
    })
  ) {
    throw AppError.forbidden(
      'Contributors can only edit subtask titles on tasks they reported or are assigned to.',
      'INSUFFICIENT_PERMISSIONS'
    );
  }
};

/**
 * Validates whether a caller can delete subtasks.
 * Rules:
 * - Workspace OWNER and ADMIN can delete subtasks.
 * - Project LEAD can delete subtasks.
 * - Project CONTRIBUTOR can delete subtasks if reporter or assignee.
 * - Project VIEWER cannot delete subtasks (403 Forbidden).
 */
export const canDeleteSubtask = (
  workspaceRole,
  projectMemberRole,
  isReporterOrAssignee = false
) => {
  if (!workspaceRole) return false;
  if ([WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN].includes(workspaceRole)) {
    return true;
  }
  if (projectMemberRole === ProjectMemberRoles.LEAD) {
    return true;
  }
  if (projectMemberRole === ProjectMemberRoles.CONTRIBUTOR) {
    return Boolean(isReporterOrAssignee);
  }
  return false;
};

export const assertCanDeleteSubtask = (
  workspaceRole,
  projectMemberRole,
  isReporterOrAssignee = false
) => {
  if (!canViewTasks(workspaceRole, projectMemberRole)) {
    throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
  }
  if (!canDeleteSubtask(workspaceRole, projectMemberRole, isReporterOrAssignee)) {
    throw AppError.forbidden(
      'You do not have permission to delete this subtask.',
      'INSUFFICIENT_PERMISSIONS'
    );
  }
};

/**
 * Validates whether a caller can post comments on a task.
 * Rules:
 * - Workspace OWNER and ADMIN can post comments.
 * - Project LEAD and CONTRIBUTOR can post comments.
 * - Project VIEWER cannot post comments (403 Forbidden).
 */
export const canCreateComment = (workspaceRole, projectMemberRole) => {
  return canCreateTask(workspaceRole, projectMemberRole);
};

export const assertCanCreateComment = (workspaceRole, projectMemberRole) => {
  if (!canViewTasks(workspaceRole, projectMemberRole)) {
    throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
  }
  if (!canCreateComment(workspaceRole, projectMemberRole)) {
    throw AppError.forbidden(
      'You do not have permission to comment on tasks in this project.',
      'INSUFFICIENT_PERMISSIONS'
    );
  }
};

/**
 * Validates whether a caller can edit a comment.
 * Rules:
 * - Only the original author can edit their own comment.
 * - Edits are permitted only within the 15-minute server window from creation.
 */
export const canEditComment = ({ authorId, userId, createdAt }) => {
  if (authorId !== userId) return false;
  const elapsed = Date.now() - new Date(createdAt).getTime();
  return elapsed <= COMMENT_EDIT_WINDOW_MS;
};

export const assertCanEditComment = ({
  workspaceRole,
  projectMemberRole,
  authorId,
  userId,
  createdAt,
}) => {
  if (!canViewTasks(workspaceRole, projectMemberRole)) {
    throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
  }
  if (authorId !== userId) {
    throw AppError.forbidden(
      'You can only edit your own comments.',
      'INSUFFICIENT_PERMISSIONS'
    );
  }
  const elapsed = Date.now() - new Date(createdAt).getTime();
  if (elapsed > COMMENT_EDIT_WINDOW_MS) {
    throw AppError.badRequest(
      'Comments can only be edited within 15 minutes of creation.',
      'COMMENT_EDIT_WINDOW_EXPIRED'
    );
  }
};

/**
 * Validates whether a caller can delete a comment.
 * Rules:
 * - Original author can delete their comment.
 * - Workspace OWNER, ADMIN, and Project LEAD can moderate/delete any comment.
 * - Project CONTRIBUTOR (non-author) and VIEWER cannot delete comments (403).
 */
export const canDeleteComment = ({
  workspaceRole,
  projectMemberRole,
  authorId,
  userId,
}) => {
  if (!workspaceRole) return false;
  if ([WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN].includes(workspaceRole)) {
    return true;
  }
  if (projectMemberRole === ProjectMemberRoles.LEAD) {
    return true;
  }
  return authorId === userId;
};

export const assertCanDeleteComment = ({
  workspaceRole,
  projectMemberRole,
  authorId,
  userId,
}) => {
  if (!canViewTasks(workspaceRole, projectMemberRole)) {
    throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
  }
  if (!canDeleteComment({ workspaceRole, projectMemberRole, authorId, userId })) {
    throw AppError.forbidden(
      'You do not have permission to delete this comment.',
      'INSUFFICIENT_PERMISSIONS'
    );
  }
};

/**
 * Validates whether a caller can view task activities timeline.
 * Same visibility as canViewTasks.
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 * @returns {boolean}
 */
export const canViewTaskActivities = (workspaceRole, projectMemberRole) => {
  return canViewTasks(workspaceRole, projectMemberRole);
};

/**
 * Asserts that a caller can view task activities, or throws appropriate AppError.
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 */
export const assertCanViewTaskActivities = (workspaceRole, projectMemberRole) => {
  if (!canViewTaskActivities(workspaceRole, projectMemberRole)) {
    throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
  }
};

/**
 * Validates whether a caller can reorder tasks within a project.
 * Rules:
 * - Workspace OWNER and ADMIN can reorder tasks.
 * - Project LEAD and CONTRIBUTOR can reorder tasks.
 * - Project VIEWER cannot reorder tasks (403 Forbidden).
 * - Non-project workspace member cannot reorder tasks (404 Not Found anti-enumeration).
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 * @returns {boolean}
 */
export const canReorderTask = (workspaceRole, projectMemberRole) => {
  if (!workspaceRole) return false;
  if ([WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN].includes(workspaceRole)) {
    return true;
  }
  if (
    projectMemberRole === ProjectMemberRoles.LEAD ||
    projectMemberRole === ProjectMemberRoles.CONTRIBUTOR
  ) {
    return true;
  }
  return false;
};

/**
 * Asserts that a caller can reorder tasks, or throws appropriate AppError.
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 */
export const assertCanReorderTask = (workspaceRole, projectMemberRole) => {
  if (!canViewTasks(workspaceRole, projectMemberRole)) {
    throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
  }
  if (!canReorderTask(workspaceRole, projectMemberRole)) {
    throw AppError.forbidden(
      'You do not have permission to reorder tasks in this project.',
      'INSUFFICIENT_PERMISSIONS'
    );
  }
};

/**
 * Validates whether a caller can delete a task.
 * Rules:
 * - Workspace OWNER and ADMIN can delete tasks.
 * - Project LEAD can delete tasks in their project.
 * - Project CONTRIBUTOR and VIEWER cannot delete tasks (403 Forbidden).
 * - Non-project workspace members receive 404 anti-enumeration.
 */
export const canDeleteTask = (workspaceRole, projectMemberRole) => {
  return canManageTaskAssignees(workspaceRole, projectMemberRole);
};

export const assertCanDeleteTask = (workspaceRole, projectMemberRole) => {
  if (!canViewTasks(workspaceRole, projectMemberRole)) {
    throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
  }
  if (!canDeleteTask(workspaceRole, projectMemberRole)) {
    throw AppError.forbidden(
      'You do not have permission to delete tasks. Project LEAD or Workspace Admin required.',
      'INSUFFICIENT_PERMISSIONS'
    );
  }
};

export default {
  WorkspaceRoles,
  ProjectMemberRoles,
  TaskStatuses,
  TaskPriorities,
  COMMENT_EDIT_WINDOW_MS,
  canViewTasks,
  canCreateTask,
  assertCanCreateTask,
  canUpdateTaskStatus,
  canUpdateTaskDetails,
  assertCanUpdateTask,
  canDeleteTask,
  assertCanDeleteTask,
  canManageTaskAssignees,
  assertCanManageTaskAssignees,
  canCreateSubtask,
  assertCanCreateSubtask,
  canUpdateSubtask,
  assertCanUpdateSubtask,
  canDeleteSubtask,
  assertCanDeleteSubtask,
  canCreateComment,
  assertCanCreateComment,
  canEditComment,
  assertCanEditComment,
  canDeleteComment,
  assertCanDeleteComment,
  canViewTaskActivities,
  assertCanViewTaskActivities,
  canReorderTask,
  assertCanReorderTask,
};

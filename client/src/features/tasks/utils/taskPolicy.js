/**
 * TaskFlow 2.0 — Task Role-Based Access Control Policy
 * Client-side mirror of backend task.policy.js rules.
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

export const COMMENT_EDIT_WINDOW_MS = 15 * 60 * 1000; // 15-minute window

export const canViewTasks = (workspaceRole, projectMemberRole) => {
  if (!workspaceRole) return false;
  if ([WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN].includes(workspaceRole)) {
    return true;
  }
  return projectMemberRole !== null && projectMemberRole !== undefined;
};

export const canCreateTask = (workspaceRole, projectMemberRole) => {
  if (!workspaceRole) return false;
  if ([WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN].includes(workspaceRole)) {
    return true;
  }
  return [ProjectMemberRoles.LEAD, ProjectMemberRoles.CONTRIBUTOR].includes(
    projectMemberRole
  );
};

export const canUpdateTaskStatus = (workspaceRole, projectMemberRole) => {
  return canCreateTask(workspaceRole, projectMemberRole);
};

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

export const canManageTaskAssignees = (workspaceRole, projectMemberRole) => {
  if (!workspaceRole) return false;
  if ([WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN].includes(workspaceRole)) {
    return true;
  }
  return projectMemberRole === ProjectMemberRoles.LEAD;
};

export const canReorderTask = (workspaceRole, projectMemberRole) => {
  return canCreateTask(workspaceRole, projectMemberRole);
};

export const canCreateSubtask = (workspaceRole, projectMemberRole) => {
  return canCreateTask(workspaceRole, projectMemberRole);
};

export const canUpdateSubtask = ({
  workspaceRole,
  projectMemberRole,
  isReporterOrAssignee = false,
  hasTitleChange = false,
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

export const canCreateComment = (workspaceRole, projectMemberRole) => {
  return canCreateTask(workspaceRole, projectMemberRole);
};

export const canEditComment = ({ authorId, userId, createdAt }) => {
  if (!authorId || !userId || authorId !== userId) return false;
  const elapsed = Date.now() - new Date(createdAt).getTime();
  return elapsed <= COMMENT_EDIT_WINDOW_MS;
};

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

export default {
  WorkspaceRoles,
  ProjectMemberRoles,
  TaskStatuses,
  TaskPriorities,
  COMMENT_EDIT_WINDOW_MS,
  canViewTasks,
  canCreateTask,
  canUpdateTaskStatus,
  canUpdateTaskDetails,
  canManageTaskAssignees,
  canReorderTask,
  canCreateSubtask,
  canUpdateSubtask,
  canDeleteSubtask,
  canCreateComment,
  canEditComment,
  canDeleteComment,
};

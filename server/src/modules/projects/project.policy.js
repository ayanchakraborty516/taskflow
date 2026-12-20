import AppError from '../../utils/AppError.js';

/**
 * TaskFlow 2.0 — Project Role-Based Access Control (RBAC) Policy
 * Pure authorization evaluation based on database-backed WorkspaceRole and ProjectMemberRole.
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

export const ProjectPermissions = Object.freeze({
  PROJECT_CREATE: 'project:create',
  PROJECT_READ: 'project:read',
  PROJECT_UPDATE: 'project:update',
  PROJECT_LIST: 'project:list',
  PROJECT_MEMBER_LIST: 'project:member_list',
  PROJECT_MEMBER_MANAGE: 'project:member_manage',
  PROJECT_STATUS_UPDATE: 'project:status_update',
});

/**
 * Determines whether a workspace member can create a project.
 * Rules: OWNER, ADMIN, and MEMBER can create projects.
 * Workspace VIEWER cannot create projects.
 *
 * @param {string} workspaceRole
 * @returns {boolean}
 */
export const canCreateProject = workspaceRole => {
  if (!workspaceRole) return false;
  return [WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN, WorkspaceRoles.MEMBER].includes(
    workspaceRole
  );
};

/**
 * Asserts that the actor can create a project, or throws HTTP 403 AppError.
 *
 * @param {string} workspaceRole
 * @throws {AppError} 403 Forbidden
 */
export const assertCanCreateProject = workspaceRole => {
  if (!canCreateProject(workspaceRole)) {
    throw AppError.forbidden(
      'You do not have permission to create projects in this workspace.',
      'INSUFFICIENT_PERMISSIONS'
    );
  }
};

/**
 * Determines whether a workspace member can view a project.
 * Rules:
 * - Workspace OWNER and ADMIN can view all projects in the workspace.
 * - Workspace MEMBER and VIEWER can view a project ONLY if they have an active ProjectMember record.
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 * @returns {boolean}
 */
export const canViewProject = (workspaceRole, projectMemberRole) => {
  if (!workspaceRole) return false;
  if ([WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN].includes(workspaceRole)) {
    return true;
  }
  return projectMemberRole !== null && projectMemberRole !== undefined;
};

/**
 * Determines whether a user can update project metadata (name, description).
 * Rules:
 * - Workspace OWNER and ADMIN can update any project metadata in their workspace.
 * - Project LEAD can update their project's metadata.
 * - Project CONTRIBUTOR and VIEWER cannot update metadata.
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 * @returns {boolean}
 */
export const canUpdateProject = (workspaceRole, projectMemberRole) => {
  if (!workspaceRole) return false;
  if ([WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN].includes(workspaceRole)) {
    return true;
  }
  return projectMemberRole === ProjectMemberRoles.LEAD;
};

/**
 * Determines whether a user can list members of a project.
 * Rules:
 * - Workspace OWNER and ADMIN can view the member roster of all projects.
 * - Project members (LEAD, CONTRIBUTOR, VIEWER) can view the member roster.
 * - Non-member workspace users cannot view the roster (404 anti-enumeration).
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 * @returns {boolean}
 */
export const canListProjectMembers = (workspaceRole, projectMemberRole) => {
  return canViewProject(workspaceRole, projectMemberRole);
};

/**
 * Determines whether a user can manage project memberships (add, update role, remove).
 * Rules:
 * - Workspace OWNER and ADMIN can manage memberships in any workspace project.
 * - Project LEAD can manage memberships in their project (assign LEAD, CONTRIBUTOR, VIEWER).
 * - Project CONTRIBUTOR and VIEWER cannot manage memberships.
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 * @returns {boolean}
 */
export const canManageProjectMembers = (workspaceRole, projectMemberRole) => {
  if (!workspaceRole) return false;
  if ([WorkspaceRoles.OWNER, WorkspaceRoles.ADMIN].includes(workspaceRole)) {
    return true;
  }
  return projectMemberRole === ProjectMemberRoles.LEAD;
};

/**
 * Determines whether a user can change project lifecycle status (archive, reactivate).
 * Rules:
 * - Workspace OWNER and ADMIN can change status.
 * - Project LEAD can change status.
 * - Project CONTRIBUTOR and VIEWER cannot change status.
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 * @returns {boolean}
 */
export const canChangeProjectStatus = (workspaceRole, projectMemberRole) => {
  return canManageProjectMembers(workspaceRole, projectMemberRole);
};

export default {
  WorkspaceRoles,
  ProjectMemberRoles,
  ProjectPermissions,
  canCreateProject,
  assertCanCreateProject,
  canViewProject,
  canUpdateProject,
  canListProjectMembers,
  canManageProjectMembers,
  canChangeProjectStatus,
};

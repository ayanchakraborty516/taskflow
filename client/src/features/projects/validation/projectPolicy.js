/**
 * TaskFlow 2.0 — Client-Side Project Role & Policy Helpers
 * Mirrors backend project.policy.js RBAC rules to ensure UI controls strictly adhere to authorization contracts.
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

export const ProjectStatuses = Object.freeze({
  ACTIVE: 'ACTIVE',
  COMPLETED: 'COMPLETED',
  ARCHIVED: 'ARCHIVED',
});

/**
 * Checks whether an actor can create a project in the workspace.
 * Rules: OWNER, ADMIN, and MEMBER can create projects. VIEWER cannot.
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
 * Checks whether an actor can view a project.
 * Rules: Workspace OWNER and ADMIN can view all projects in the workspace.
 * Workspace MEMBER and VIEWER can view a project ONLY if they have an active ProjectMember record.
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
 * Checks whether an actor can update project metadata (name, description).
 * Rules: Workspace OWNER and ADMIN can update any project in the workspace.
 * Project LEAD can update their project's metadata.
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
 * Checks whether an actor can list project members.
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 * @returns {boolean}
 */
export const canListProjectMembers = (workspaceRole, projectMemberRole) => {
  return canViewProject(workspaceRole, projectMemberRole);
};

/**
 * Checks whether an actor can manage project members (add, change role, remove).
 * Rules: Workspace OWNER and ADMIN can manage members in any workspace project.
 * Project LEAD can manage members in their project.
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
 * Checks whether an actor can change project lifecycle status.
 *
 * @param {string} workspaceRole
 * @param {string|null} projectMemberRole
 * @returns {boolean}
 */
export const canChangeProjectStatus = (workspaceRole, projectMemberRole) => {
  return canManageProjectMembers(workspaceRole, projectMemberRole);
};

/**
 * Checks whether a user can leave the project.
 * Rules: User must be a member. If user is the last active LEAD, they cannot leave
 * without appointing another LEAD first (or unless workspace admin recovers leadership).
 *
 * @param {string|null} projectMemberRole
 * @param {boolean} isLastLead
 * @returns {boolean}
 */
export const canLeaveProject = (projectMemberRole, isLastLead = false) => {
  if (!projectMemberRole) return false;
  if (projectMemberRole === ProjectMemberRoles.LEAD && isLastLead) {
    return false;
  }
  return true;
};

/**
 * Returns available project member roles for selection.
 *
 * @returns {Array<string>}
 */
export const getAllowedProjectMemberRoles = () => {
  return [
    ProjectMemberRoles.LEAD,
    ProjectMemberRoles.CONTRIBUTOR,
    ProjectMemberRoles.VIEWER,
  ];
};

export default {
  WorkspaceRoles,
  ProjectMemberRoles,
  ProjectStatuses,
  canCreateProject,
  canViewProject,
  canUpdateProject,
  canListProjectMembers,
  canManageProjectMembers,
  canChangeProjectStatus,
  canLeaveProject,
  getAllowedProjectMemberRoles,
};

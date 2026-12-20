import AppError from '../../utils/AppError.js';

/**
 * TaskFlow 2.0 — Workspace Role-Based Access Control (RBAC) Policy
 * Pure role evaluation and permission mapping based on database-backed WorkspaceRole.
 */

export const WorkspaceRoles = Object.freeze({
  OWNER: 'OWNER',
  ADMIN: 'ADMIN',
  MEMBER: 'MEMBER',
  VIEWER: 'VIEWER',
});

export const WorkspacePermissions = Object.freeze({
  WORKSPACE_CREATE: 'workspace:create',
  WORKSPACE_READ: 'workspace:read',
  WORKSPACE_UPDATE: 'workspace:update',
  MEMBER_LIST: 'member:list',
  INVITATION_CREATE: 'invitation:create',
  INVITATION_LIST: 'invitation:list',
  INVITATION_REVOKE: 'invitation:revoke',
  MEMBER_UPDATE_ROLE: 'member:update_role',
  MEMBER_REMOVE: 'member:remove',
  WORKSPACE_LEAVE: 'workspace:leave',
  WORKSPACE_TRANSFER: 'workspace:transfer',
});

/**
 * Explicit permission mapping per role.
 */
const ROLE_PERMISSIONS = {
  [WorkspaceRoles.OWNER]: new Set([
    WorkspacePermissions.WORKSPACE_READ,
    WorkspacePermissions.WORKSPACE_UPDATE,
    WorkspacePermissions.MEMBER_LIST,
    WorkspacePermissions.INVITATION_CREATE,
    WorkspacePermissions.INVITATION_LIST,
    WorkspacePermissions.INVITATION_REVOKE,
    WorkspacePermissions.MEMBER_UPDATE_ROLE,
    WorkspacePermissions.MEMBER_REMOVE,
    WorkspacePermissions.WORKSPACE_LEAVE,
    WorkspacePermissions.WORKSPACE_TRANSFER,
  ]),
  [WorkspaceRoles.ADMIN]: new Set([
    WorkspacePermissions.WORKSPACE_READ,
    WorkspacePermissions.WORKSPACE_UPDATE,
    WorkspacePermissions.MEMBER_LIST,
    WorkspacePermissions.INVITATION_CREATE,
    WorkspacePermissions.INVITATION_LIST,
    WorkspacePermissions.INVITATION_REVOKE,
    WorkspacePermissions.MEMBER_UPDATE_ROLE,
    WorkspacePermissions.MEMBER_REMOVE,
    WorkspacePermissions.WORKSPACE_LEAVE,
  ]),
  [WorkspaceRoles.MEMBER]: new Set([
    WorkspacePermissions.WORKSPACE_READ,
    WorkspacePermissions.MEMBER_LIST,
    WorkspacePermissions.WORKSPACE_LEAVE,
  ]),
  [WorkspaceRoles.VIEWER]: new Set([
    WorkspacePermissions.WORKSPACE_READ,
    WorkspacePermissions.MEMBER_LIST,
    WorkspacePermissions.WORKSPACE_LEAVE,
  ]),
};

/**
 * Checks whether a given role holds the requested permission.
 *
 * @param {string} role - WorkspaceRole enum value
 * @param {string} permission - WorkspacePermissions value
 * @returns {boolean}
 */
export const hasPermission = (role, permission) => {
  if (!role || typeof role !== 'string') return false;
  const permissions = ROLE_PERMISSIONS[role];
  if (!permissions) return false;
  return permissions.has(permission);
};

/**
 * Asserts that a given role holds the requested permission, or throws HTTP 403 AppError.
 *
 * @param {string} role - WorkspaceRole enum value
 * @param {string} permission - WorkspacePermissions value
 * @throws {AppError} 403 Forbidden
 */
export const assertPermission = (role, permission) => {
  if (!hasPermission(role, permission)) {
    throw AppError.forbidden(
      'You do not have permission to perform this action in this workspace.',
      'INSUFFICIENT_PERMISSIONS'
    );
  }
};

/**
 * Evaluates whether an actor role can issue an invitation for the specified target role.
 * Rules:
 * - Direct OWNER invitations are strictly prohibited.
 * - OWNER can invite: ADMIN, MEMBER, VIEWER.
 * - ADMIN can invite: MEMBER, VIEWER.
 * - MEMBER / VIEWER: cannot invite.
 *
 * @param {string} actorRole
 * @param {string} targetRole
 * @returns {boolean}
 */
export const canInviteRole = (actorRole, targetRole) => {
  if (!actorRole || !targetRole) return false;
  if (targetRole === WorkspaceRoles.OWNER) return false;

  if (actorRole === WorkspaceRoles.OWNER) {
    return [WorkspaceRoles.ADMIN, WorkspaceRoles.MEMBER, WorkspaceRoles.VIEWER].includes(
      targetRole
    );
  }

  if (actorRole === WorkspaceRoles.ADMIN) {
    return [WorkspaceRoles.MEMBER, WorkspaceRoles.VIEWER].includes(targetRole);
  }

  return false;
};

/**
 * Asserts that an actor role can invite the target role.
 *
 * @param {string} actorRole
 * @param {string} targetRole
 */
export const assertCanInviteRole = (actorRole, targetRole) => {
  if (!canInviteRole(actorRole, targetRole)) {
    throw AppError.forbidden(
      `Users with role ${actorRole} cannot invite users with role ${targetRole}.`,
      'INSUFFICIENT_PERMISSIONS'
    );
  }
};

/**
 * Evaluates whether an actor role can modify the role of a target member.
 * Rules:
 * - Promotion to OWNER is prohibited via this endpoint (must use transfer-ownership).
 * - Demotion of an OWNER is prohibited via this endpoint.
 * - OWNER can modify target holding ADMIN, MEMBER, or VIEWER to ADMIN, MEMBER, or VIEWER.
 * - ADMIN can modify target holding MEMBER or VIEWER to MEMBER or VIEWER only.
 * - ADMIN cannot modify another ADMIN or OWNER.
 * - MEMBER / VIEWER cannot modify roles.
 *
 * @param {string} actorRole
 * @param {string} currentTargetRole
 * @param {string} newRole
 * @returns {boolean}
 */
export const canManageMemberRole = (actorRole, currentTargetRole, newRole) => {
  if (!actorRole || !currentTargetRole || !newRole) return false;
  if (newRole === WorkspaceRoles.OWNER) return false;
  if (currentTargetRole === WorkspaceRoles.OWNER) return false;

  if (actorRole === WorkspaceRoles.OWNER) {
    const validRoles = [
      WorkspaceRoles.ADMIN,
      WorkspaceRoles.MEMBER,
      WorkspaceRoles.VIEWER,
    ];
    return validRoles.includes(currentTargetRole) && validRoles.includes(newRole);
  }

  if (actorRole === WorkspaceRoles.ADMIN) {
    const allowedTargets = [WorkspaceRoles.MEMBER, WorkspaceRoles.VIEWER];
    return allowedTargets.includes(currentTargetRole) && allowedTargets.includes(newRole);
  }

  return false;
};

/**
 * Asserts that an actor role can manage the target member's role.
 *
 * @param {string} actorRole
 * @param {string} currentTargetRole
 * @param {string} newRole
 */
export const assertCanManageMemberRole = (actorRole, currentTargetRole, newRole) => {
  if (!canManageMemberRole(actorRole, currentTargetRole, newRole)) {
    throw AppError.forbidden(
      `Users with role ${actorRole} cannot change role of a ${currentTargetRole} to ${newRole}.`,
      'INSUFFICIENT_PERMISSIONS'
    );
  }
};

/**
 * Evaluates whether an actor role can remove a target member from the workspace.
 * Rules:
 * - Direct removal of an OWNER is prohibited (ownership transfer required).
 * - OWNER can remove ADMIN, MEMBER, and VIEWER.
 * - ADMIN can remove MEMBER and VIEWER only.
 * - MEMBER / VIEWER cannot remove members.
 *
 * @param {string} actorRole
 * @param {string} targetRole
 * @returns {boolean}
 */
export const canRemoveMember = (actorRole, targetRole) => {
  if (!actorRole || !targetRole) return false;
  if (targetRole === WorkspaceRoles.OWNER) return false;

  if (actorRole === WorkspaceRoles.OWNER) {
    return [WorkspaceRoles.ADMIN, WorkspaceRoles.MEMBER, WorkspaceRoles.VIEWER].includes(
      targetRole
    );
  }

  if (actorRole === WorkspaceRoles.ADMIN) {
    return [WorkspaceRoles.MEMBER, WorkspaceRoles.VIEWER].includes(targetRole);
  }

  return false;
};

/**
 * Asserts that an actor role can remove a target member.
 *
 * @param {string} actorRole
 * @param {string} targetRole
 */
export const assertCanRemoveMember = (actorRole, targetRole) => {
  if (!canRemoveMember(actorRole, targetRole)) {
    throw AppError.forbidden(
      `Users with role ${actorRole} cannot remove a ${targetRole} from this workspace.`,
      'INSUFFICIENT_PERMISSIONS'
    );
  }
};

/**
 * Evaluates whether an actor role can revoke an invitation for a specified role.
 * Rules:
 * - OWNER can revoke any invitation.
 * - ADMIN can revoke invitations for MEMBER and VIEWER (cannot revoke ADMIN invitations).
 * - MEMBER / VIEWER cannot revoke invitations.
 *
 * @param {string} actorRole
 * @param {string} invitationRole
 * @returns {boolean}
 */
export const canRevokeInvitation = (actorRole, invitationRole) => {
  if (!actorRole || !invitationRole) return false;

  if (actorRole === WorkspaceRoles.OWNER) {
    return true;
  }

  if (actorRole === WorkspaceRoles.ADMIN) {
    return [WorkspaceRoles.MEMBER, WorkspaceRoles.VIEWER].includes(invitationRole);
  }

  return false;
};

/**
 * Asserts that an actor role can revoke an invitation.
 *
 * @param {string} actorRole
 * @param {string} invitationRole
 */
export const assertCanRevokeInvitation = (actorRole, invitationRole) => {
  if (!canRevokeInvitation(actorRole, invitationRole)) {
    throw AppError.forbidden(
      `Users with role ${actorRole} cannot revoke an invitation for role ${invitationRole}.`,
      'INSUFFICIENT_PERMISSIONS'
    );
  }
};

export default {
  WorkspaceRoles,
  WorkspacePermissions,
  hasPermission,
  assertPermission,
  canInviteRole,
  assertCanInviteRole,
  canManageMemberRole,
  assertCanManageMemberRole,
  canRemoveMember,
  assertCanRemoveMember,
  canRevokeInvitation,
  assertCanRevokeInvitation,
};

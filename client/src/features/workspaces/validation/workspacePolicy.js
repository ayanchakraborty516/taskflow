/**
 * TaskFlow 2.0 — Client-Side Workspace Role & Policy Helpers
 * Mirrors backend workspace.policy.js RBAC rules to ensure UI controls strictly adhere to authorization contracts.
 */

export const WorkspaceRoles = Object.freeze({
  OWNER: 'OWNER',
  ADMIN: 'ADMIN',
  MEMBER: 'MEMBER',
  VIEWER: 'VIEWER',
});

/**
 * Checks whether an actor role can invite a target role.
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
 * Returns allowed roles an actor can invite.
 *
 * @param {string} actorRole
 * @returns {Array<string>}
 */
export const getAllowedInviteRoles = actorRole => {
  if (actorRole === WorkspaceRoles.OWNER) {
    return [WorkspaceRoles.ADMIN, WorkspaceRoles.MEMBER, WorkspaceRoles.VIEWER];
  }
  if (actorRole === WorkspaceRoles.ADMIN) {
    return [WorkspaceRoles.MEMBER, WorkspaceRoles.VIEWER];
  }
  return [];
};

/**
 * Checks whether an actor can modify the role of a target member.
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
 * Returns allowed roles an actor can assign to a member.
 *
 * @param {string} actorRole
 * @param {string} currentTargetRole
 * @returns {Array<string>}
 */
export const getAllowedTargetRoles = (actorRole, currentTargetRole) => {
  if (!actorRole || !currentTargetRole) return [];
  if (currentTargetRole === WorkspaceRoles.OWNER) return [];

  if (actorRole === WorkspaceRoles.OWNER) {
    return [WorkspaceRoles.ADMIN, WorkspaceRoles.MEMBER, WorkspaceRoles.VIEWER].filter(
      r => r !== currentTargetRole
    );
  }

  if (actorRole === WorkspaceRoles.ADMIN) {
    if ([WorkspaceRoles.MEMBER, WorkspaceRoles.VIEWER].includes(currentTargetRole)) {
      return [WorkspaceRoles.MEMBER, WorkspaceRoles.VIEWER].filter(
        r => r !== currentTargetRole
      );
    }
  }

  return [];
};

/**
 * Checks whether an actor can remove a target member.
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
 * Checks whether an actor can revoke an invitation for a specified role.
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

export default {
  WorkspaceRoles,
  canInviteRole,
  getAllowedInviteRoles,
  canManageMemberRole,
  getAllowedTargetRoles,
  canRemoveMember,
  canRevokeInvitation,
};

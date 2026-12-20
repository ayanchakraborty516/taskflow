/**
 * TaskFlow 2.0 — Workspace DTOs
 * Provides data sanitation and consistent response representations for workspaces, members, and invitations.
 */

/**
 * Transforms a raw workspace database entity or joined object into a public workspace DTO.
 *
 * @param {Object} workspace
 * @param {string|null} [role]
 * @param {number|null} [memberCount]
 * @returns {Object|null}
 */
export const toWorkspaceDto = (workspace, role = null, memberCount = null) => {
  if (!workspace) return null;

  return {
    id: workspace.id,
    name: workspace.name,
    slug: workspace.slug,
    role: role || workspace.role || workspace.currentUserRole || null,
    creatorId: workspace.creatorId,
    memberCount:
      typeof memberCount === 'number'
        ? memberCount
        : (workspace.memberCount ?? workspace._count?.members ?? null),
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
  };
};

/**
 * Transforms a workspace member entity (with joined user) into a sanitized public member DTO.
 * Guarantees that internal authentication secrets (passwordHash, tokenHash, session IDs) are never exposed.
 *
 * @param {Object} member
 * @returns {Object|null}
 */
export const toWorkspaceMemberDto = member => {
  if (!member) return null;

  return {
    userId: member.user?.id || member.userId,
    displayName: member.user?.displayName || '',
    email: member.user?.email || '',
    avatarUrl: member.user?.avatarUrl || null,
    role: member.role,
    joinedAt: member.joinedAt,
  };
};

/**
 * Transforms a workspace invitation entity into a sanitized public invitation DTO.
 * Guarantees that token hashes and raw tokens are never exposed.
 *
 * @param {Object} invitation
 * @returns {Object|null}
 */
export const toWorkspaceInvitationDto = invitation => {
  if (!invitation) return null;

  return {
    id: invitation.id,
    workspaceId: invitation.workspaceId,
    email: invitation.email,
    role: invitation.role,
    status: invitation.status,
    expiresAt: invitation.expiresAt,
    acceptedAt: invitation.acceptedAt,
    createdAt: invitation.createdAt,
    inviter: invitation.inviter
      ? {
          id: invitation.inviter.id,
          displayName: invitation.inviter.displayName,
          email: invitation.inviter.email,
        }
      : undefined,
  };
};

export default {
  toWorkspaceDto,
  toWorkspaceMemberDto,
  toWorkspaceInvitationDto,
};

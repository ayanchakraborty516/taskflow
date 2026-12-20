/**
 * TaskFlow 2.0 — Project Data Transfer Objects (DTO)
 * Guarantees that internal database artifacts and sensitive fields are never exposed.
 */

/**
 * Serializes a full project entity into a public-safe API response object.
 *
 * @param {Object} project - Prisma project row
 * @param {Object} [options={}] - Role and counter metadata
 * @param {string|null} [options.currentUserRole=null] - Actor's project role (LEAD, CONTRIBUTOR, VIEWER, or null)
 * @param {number} [options.memberCount] - Total project member count
 * @returns {Object} Sanitized project DTO
 */
export const toProjectDTO = (project, options = {}) => {
  if (!project) return null;

  return {
    id: project.id,
    workspaceId: project.workspaceId,
    name: project.name,
    key: project.key,
    description: project.description ?? null,
    status: project.status,
    creatorId: project.creatorId,
    currentUserRole: options.currentUserRole ?? null,
    taskSequence: project.taskSequence,
    createdAt:
      project.createdAt instanceof Date
        ? project.createdAt.toISOString()
        : project.createdAt,
    updatedAt:
      project.updatedAt instanceof Date
        ? project.updatedAt.toISOString()
        : project.updatedAt,
    ...(options.memberCount !== undefined ? { memberCount: options.memberCount } : {}),
  };
};

/**
 * Serializes a project entity into a summary object for listing endpoints.
 *
 * @param {Object} project - Prisma project row
 * @param {Object} [options={}] - Role and counter metadata
 * @returns {Object} Sanitized project summary DTO
 */
export const toProjectSummaryDTO = (project, options = {}) => {
  if (!project) return null;

  const memberCount =
    options.memberCount !== undefined
      ? options.memberCount
      : (project._count?.members ?? 0);

  return {
    id: project.id,
    workspaceId: project.workspaceId,
    name: project.name,
    key: project.key,
    description: project.description ?? null,
    status: project.status,
    creatorId: project.creatorId,
    currentUserRole: options.currentUserRole ?? null,
    memberCount,
    createdAt:
      project.createdAt instanceof Date
        ? project.createdAt.toISOString()
        : project.createdAt,
    updatedAt:
      project.updatedAt instanceof Date
        ? project.updatedAt.toISOString()
        : project.updatedAt,
  };
};

/**
 * Serializes a ProjectMember entity into a public-safe API response object.
 * Excludes all sensitive authentication hashes, tokens, and session details.
 *
 * @param {Object} member - Prisma ProjectMember row with joined User
 * @returns {Object} Sanitized project member DTO
 */
export const toProjectMemberDTO = member => {
  if (!member) return null;

  return {
    id: member.id,
    projectId: member.projectId,
    userId: member.userId,
    role: member.role,
    createdAt:
      member.createdAt instanceof Date
        ? member.createdAt.toISOString()
        : member.createdAt,
    ...(member.user
      ? {
          displayName: member.user.displayName,
          email: member.user.email,
          avatarUrl: member.user.avatarUrl ?? null,
        }
      : {}),
  };
};

export default {
  toProjectDTO,
  toProjectSummaryDTO,
  toProjectMemberDTO,
};

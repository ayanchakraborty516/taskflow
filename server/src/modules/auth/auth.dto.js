/**
 * TaskFlow 2.0 — Authentication Data Transfer Objects (DTOs)
 * Strict projection to prevent accidental exposure of password hashes,
 * session secrets, and internal timestamps.
 */

/**
 * Maps a database User entity to a clean, public-safe User DTO.
 * Explicitly excludes passwordHash, deactivatedAt, and any sensitive relations.
 *
 * @param {Object} user - Raw database user record
 * @returns {Object} Public user DTO
 */
export const toPublicUser = user => {
  if (!user) return null;

  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl || null,
    createdAt: user.createdAt,
  };
};

export default {
  toPublicUser,
};

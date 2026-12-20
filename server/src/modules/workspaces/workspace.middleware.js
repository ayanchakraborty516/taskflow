import AppError from '../../utils/AppError.js';
import workspaceRepository from './workspace.repository.js';
import { assertPermission } from './workspace.policy.js';

/**
 * TaskFlow 2.0 — Workspace Authorization Middleware
 * Verifies that the authenticated user is an active member of the target workspace.
 *
 * SECURITY INVARIANT:
 * If the user is NOT a member of the workspace (or if the workspace does not exist),
 * an HTTP 404 NOT_FOUND is returned rather than 403.
 * This strictly prevents workspace enumeration / existence probing by unauthorized actors.
 *
 * @param {string} [requiredPermission] - Optional WorkspacePermissions value
 */
export const requireWorkspaceMember = (requiredPermission = null) => {
  return async (req, _res, next) => {
    try {
      const { workspaceId } = req.params;
      const userId = req.user?.id;

      if (!userId) {
        return next(AppError.unauthorized('Authentication required.', 'UNAUTHORIZED'));
      }

      if (!workspaceId) {
        return next(
          AppError.badRequest('Workspace ID parameter is required.', 'VALIDATION_ERROR')
        );
      }

      // Query current membership in PostgreSQL
      const member = await workspaceRepository.findMember(workspaceId, userId);

      if (!member) {
        // Return 404 to avoid exposing workspace existence to non-members
        return next(AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND'));
      }

      // If a specific RBAC permission is required, assert it
      if (requiredPermission) {
        assertPermission(member.role, requiredPermission);
      }

      req.workspaceMember = member;
      req.workspaceId = workspaceId;

      next();
    } catch (err) {
      next(err);
    }
  };
};

export default {
  requireWorkspaceMember,
};

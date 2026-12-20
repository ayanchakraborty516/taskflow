import workspaceService from './workspace.service.js';

/**
 * TaskFlow 2.0 — Workspace Controller
 * Handles HTTP requests, invokes WorkspaceService, and formats standardized JSON responses.
 */

/**
 * POST /api/v1/workspaces
 * Creates a new workspace and sets the creator as OWNER.
 */
export const createWorkspace = async (req, res, next) => {
  try {
    const { name, slug } = req.body;
    const userId = req.user.id;

    const workspace = await workspaceService.createWorkspace({
      name,
      slug,
      userId,
    });

    return res.status(201).json({
      success: true,
      data: { workspace },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/workspaces
 * Lists all workspaces where the authenticated user is an active member.
 */
export const listWorkspaces = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const result = await workspaceService.listUserWorkspaces(userId);

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/workspaces/:workspaceId
 * Retrieves details for a specific workspace.
 */
export const getWorkspace = async (req, res, next) => {
  try {
    const { workspaceId } = req.params;
    const userId = req.user.id;

    const result = await workspaceService.getWorkspaceDetails(workspaceId, userId);

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/v1/workspaces/:workspaceId
 * Updates workspace name/metadata.
 */
export const updateWorkspace = async (req, res, next) => {
  try {
    const { workspaceId } = req.params;
    const userId = req.user.id;
    const { name } = req.body;

    const workspace = await workspaceService.updateWorkspaceMetadata(
      workspaceId,
      userId,
      { name }
    );

    return res.status(200).json({
      success: true,
      data: { workspace },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/workspaces/:workspaceId/members
 * Lists all members of a workspace.
 */
export const listMembers = async (req, res, next) => {
  try {
    const { workspaceId } = req.params;
    const userId = req.user.id;

    const result = await workspaceService.listWorkspaceMembers(workspaceId, userId);

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/workspaces/:workspaceId/invitations
 * Creates and issues a new invitation to join the workspace.
 */
export const inviteMember = async (req, res, next) => {
  try {
    const { workspaceId } = req.params;
    const { email, role } = req.body;
    const actorId = req.user.id;

    const result = await workspaceService.inviteMember({
      workspaceId,
      actorId,
      email,
      role,
    });

    return res.status(201).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/workspaces/:workspaceId/invitations
 * Lists all pending invitations for a workspace.
 */
export const listInvitations = async (req, res, next) => {
  try {
    const { workspaceId } = req.params;
    const actorId = req.user.id;

    const result = await workspaceService.listPendingInvitations(workspaceId, actorId);

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/v1/workspaces/:workspaceId/invitations/:invitationId
 * Revokes a pending workspace invitation.
 */
export const revokeInvitation = async (req, res, next) => {
  try {
    const { workspaceId, invitationId } = req.params;
    const actorId = req.user.id;

    const result = await workspaceService.revokeInvitation({
      workspaceId,
      actorId,
      invitationId,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/workspaces/invitations/accept
 * Accepts a workspace invitation using raw token.
 */
export const acceptInvitation = async (req, res, next) => {
  try {
    const { token } = req.body;
    const userId = req.user.id;
    const userEmail = req.user.email;

    const result = await workspaceService.acceptInvitation({
      token,
      userId,
      userEmail,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/workspaces/invitations/decline
 * Declines a workspace invitation using raw token.
 */
export const declineInvitation = async (req, res, next) => {
  try {
    const { token } = req.body;
    const userId = req.user.id;
    const userEmail = req.user.email;

    const result = await workspaceService.declineInvitation({
      token,
      userId,
      userEmail,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/v1/workspaces/:workspaceId/members/:userId
 * Updates a workspace member's role.
 */
export const updateMemberRole = async (req, res, next) => {
  try {
    const { workspaceId, userId: targetUserId } = req.params;
    const { role: newRole } = req.body;
    const actorId = req.user.id;

    const result = await workspaceService.updateMemberRole({
      workspaceId,
      actorId,
      targetUserId,
      newRole,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/v1/workspaces/:workspaceId/members/:userId
 * Removes a member from the workspace.
 */
export const removeMember = async (req, res, next) => {
  try {
    const { workspaceId, userId: targetUserId } = req.params;
    const actorId = req.user.id;

    const result = await workspaceService.removeMember({
      workspaceId,
      actorId,
      targetUserId,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/workspaces/:workspaceId/leave
 * Allows a member to voluntarily leave a workspace.
 */
export const leaveWorkspace = async (req, res, next) => {
  try {
    const { workspaceId } = req.params;
    const userId = req.user.id;

    const result = await workspaceService.leaveWorkspace({
      workspaceId,
      userId,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/workspaces/:workspaceId/transfer-ownership
 * Atomically transfers workspace ownership to an active member.
 */
export const transferOwnership = async (req, res, next) => {
  try {
    const { workspaceId } = req.params;
    const { targetUserId, demoteToRole } = req.body;
    const actorId = req.user.id;

    const result = await workspaceService.transferOwnership({
      workspaceId,
      actorId,
      targetUserId,
      demoteToRole,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export default {
  createWorkspace,
  listWorkspaces,
  getWorkspace,
  updateWorkspace,
  listMembers,
  inviteMember,
  listInvitations,
  revokeInvitation,
  acceptInvitation,
  declineInvitation,
  updateMemberRole,
  removeMember,
  leaveWorkspace,
  transferOwnership,
};

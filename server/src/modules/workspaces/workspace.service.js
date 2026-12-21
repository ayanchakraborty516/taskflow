import crypto from 'node:crypto';
import { workspaceRepository as defaultRepo } from './workspace.repository.js';
import { executeTransaction } from '../../database/transaction.js';
import {
  toWorkspaceDto,
  toWorkspaceMemberDto,
  toWorkspaceInvitationDto,
} from './workspace.dto.js';
import {
  WorkspacePermissions,
  WorkspaceRoles,
  assertPermission,
  assertCanInviteRole,
  assertCanManageMemberRole,
  assertCanRemoveMember,
  assertCanRevokeInvitation,
} from './workspace.policy.js';
import emailService from '../auth/email.service.js';
import logger from '../../config/logger.js';
import AppError from '../../utils/AppError.js';
import { evictUserFromWorkspaceRoom } from '../../realtime/socket.js';

/**
 * TaskFlow 2.0 — Workspace Service
 * Implements business invariants, concurrency locking, and tenant isolation for workspace resources.
 */
export class WorkspaceService {
  constructor(repository = defaultRepo, mailer = emailService) {
    this.repository = repository;
    this.mailer = mailer;
  }

  /**
   * Creates a new workspace and sets the creator as OWNER atomically.
   *
   * @param {Object} params
   * @param {string} params.name
   * @param {string} params.slug
   * @param {string} params.userId
   * @returns {Promise<Object>}
   */
  async createWorkspace({ name, slug, userId }) {
    if (!userId) {
      throw AppError.unauthorized('Authentication required.', 'UNAUTHORIZED');
    }

    try {
      const workspace = await executeTransaction(async tx => {
        return this.repository.createWorkspace(
          {
            name: name.trim(),
            slug: slug.trim().toLowerCase(),
            creatorId: userId,
          },
          tx
        );
      });

      return toWorkspaceDto(workspace, 'OWNER', 1);
    } catch (error) {
      // Check for Prisma or PostgreSQL unique constraint violation on slug
      const isSlugCollision =
        (error.code === 'P2002' &&
          (error.message?.includes('slug') ||
            error.message?.includes('workspaces_slug_key') ||
            JSON.stringify(error.meta || {}).includes('slug'))) ||
        error.rawCode === '23505' ||
        error.message?.includes('workspaces_slug_key');

      if (isSlugCollision) {
        throw AppError.conflict(
          'A workspace with this slug already exists.',
          'SLUG_ALREADY_EXISTS'
        );
      }

      throw error;
    }
  }

  /**
   * Lists all workspaces where the authenticated user is an active member.
   *
   * @param {string} userId
   * @returns {Promise<{ workspaces: Array<Object> }>}
   */
  async listUserWorkspaces(userId) {
    if (!userId) {
      throw AppError.unauthorized('Authentication required.', 'UNAUTHORIZED');
    }

    const items = await this.repository.listWorkspacesForUser(userId);

    return {
      workspaces: items.map(ws => toWorkspaceDto(ws, ws.role, ws.memberCount)),
    };
  }

  /**
   * Retrieves workspace details by ID if the authenticated user is a member.
   * Throws 404 if the workspace does not exist or the user is not a member.
   *
   * @param {string} workspaceId
   * @param {string} userId
   * @returns {Promise<{ workspace: Object }>}
   */
  async getWorkspaceDetails(workspaceId, userId) {
    if (!userId) {
      throw AppError.unauthorized('Authentication required.', 'UNAUTHORIZED');
    }

    const workspace = await this.repository.findWorkspaceWithUserMembership(
      workspaceId,
      userId
    );

    if (!workspace) {
      // Security Invariant: Return 404 to avoid leaking workspace existence to non-members
      throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
    }

    return {
      workspace: toWorkspaceDto(
        workspace,
        workspace.currentUserRole,
        workspace.memberCount
      ),
    };
  }

  /**
   * Updates workspace metadata within an exclusive row-level lock transaction.
   * Enforces OWNER or ADMIN role at transaction evaluation time.
   *
   * @param {string} workspaceId
   * @param {string} userId
   * @param {Object} data
   * @param {string} data.name
   * @returns {Promise<Object>}
   */
  async updateWorkspaceMetadata(workspaceId, userId, { name }) {
    if (!userId) {
      throw AppError.unauthorized('Authentication required.', 'UNAUTHORIZED');
    }

    return executeTransaction(async tx => {
      // 1. Acquire row-level lock on the target workspace
      await this.repository.lockWorkspace(workspaceId, tx);

      // 2. Lock and re-read member row to verify role within current transaction snapshot
      const member = await this.repository.findMember(workspaceId, userId, tx);

      if (!member) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 3. Assert role permission (OWNER or ADMIN)
      assertPermission(member.role, WorkspacePermissions.WORKSPACE_UPDATE);

      // 4. Perform update
      const updated = await this.repository.updateWorkspace(
        workspaceId,
        { name: name.trim() },
        tx
      );

      return toWorkspaceDto(updated, member.role);
    });
  }

  /**
   * Lists all members in the target workspace.
   * Requires active membership in the target workspace.
   *
   * @param {string} workspaceId
   * @param {string} userId
   * @returns {Promise<{ members: Array<Object> }>}
   */
  async listWorkspaceMembers(workspaceId, userId) {
    if (!userId) {
      throw AppError.unauthorized('Authentication required.', 'UNAUTHORIZED');
    }

    // Verify current membership before listing
    const member = await this.repository.findMember(workspaceId, userId);

    if (!member) {
      throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
    }

    assertPermission(member.role, WorkspacePermissions.MEMBER_LIST);

    const members = await this.repository.listMembers(workspaceId);

    return {
      members: members.map(toWorkspaceMemberDto),
    };
  }

  /**
   * Invites a new member by email to the workspace.
   * Issues a 7-day cryptographically secure invitation token and dispatches an invitation email post-commit.
   *
   * @param {Object} params
   * @param {string} params.workspaceId
   * @param {string} params.actorId
   * @param {string} params.email
   * @param {string} params.role
   * @returns {Promise<Object>}
   */
  async inviteMember({ workspaceId, actorId, email, role }) {
    if (!actorId) {
      throw AppError.unauthorized('Authentication required.', 'UNAUTHORIZED');
    }

    const normalizedEmail = email.trim().toLowerCase();

    // 1. Execute transactional creation and lock ordering
    const { invitation, rawToken, workspaceName, inviterName } = await executeTransaction(
      async tx => {
        // Step 1: Row-level lock on workspace
        await this.repository.lockWorkspace(workspaceId, tx);
        const workspace = await this.repository.findById(workspaceId, tx);
        if (!workspace) {
          throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
        }

        // Step 2: Lock and verify actor membership & invitation permissions
        const actor = await this.repository.findMember(workspaceId, actorId, tx);
        if (!actor) {
          throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
        }

        assertPermission(actor.role, WorkspacePermissions.INVITATION_CREATE);
        assertCanInviteRole(actor.role, role);

        // Step 3: Check if target email is already an active member
        const existingMember = await this.repository.findMemberByEmail(
          workspaceId,
          normalizedEmail,
          tx
        );
        if (existingMember) {
          throw AppError.conflict(
            'User is already a member of this workspace.',
            'ALREADY_MEMBER'
          );
        }

        // Step 4: Check if there is an existing PENDING invitation for this email
        const existingInvite = await this.repository.findPendingInvitationForEmail(
          workspaceId,
          normalizedEmail,
          tx
        );

        if (existingInvite) {
          const now = new Date();
          if (existingInvite.expiresAt > now) {
            throw AppError.conflict(
              'An active invitation for this email already exists.',
              'INVITATION_ALREADY_EXISTS'
            );
          }
          // Expired invitation still holding PENDING status in partial index:
          // Atomically update its status to EXPIRED so new invite can be created
          await this.repository.expireInvitation(existingInvite.id, tx);
        }

        // Step 5: Generate CSPRNG token (32 bytes = 64 hex characters)
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

        // Step 6: Create invitation record
        const created = await this.repository.createInvitation(
          {
            workspaceId,
            email: normalizedEmail,
            role,
            tokenHash,
            inviterId: actorId,
            expiresAt,
          },
          tx
        );

        return {
          invitation: created,
          rawToken,
          workspaceName: workspace.name,
          inviterName: actor.user?.displayName || 'A workspace member',
        };
      }
    );

    // 2. Post-commit transactional email dispatch
    let emailDelivered = true;
    try {
      await this.mailer.sendWorkspaceInvitationEmail({
        to: normalizedEmail,
        workspaceName,
        inviterName,
        role,
        rawToken,
      });
    } catch (emailError) {
      emailDelivered = false;
      logger.error(
        {
          error: emailError.message,
          workspaceId,
          invitationId: invitation.id,
        },
        'Failed to dispatch workspace invitation email after transaction commit'
      );
    }

    return {
      invitation: toWorkspaceInvitationDto(invitation),
      emailDelivered,
    };
  }

  /**
   * Lists all pending invitations for a workspace.
   *
   * @param {string} workspaceId
   * @param {string} actorId
   * @returns {Promise<{ invitations: Array<Object> }>}
   */
  async listPendingInvitations(workspaceId, actorId) {
    if (!actorId) {
      throw AppError.unauthorized('Authentication required.', 'UNAUTHORIZED');
    }

    const member = await this.repository.findMember(workspaceId, actorId);
    if (!member) {
      throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
    }

    assertPermission(member.role, WorkspacePermissions.INVITATION_LIST);

    const invitations = await this.repository.listPendingInvitations(workspaceId);

    return {
      invitations: invitations.map(toWorkspaceInvitationDto),
    };
  }

  /**
   * Revokes a pending workspace invitation.
   *
   * @param {Object} params
   * @param {string} params.workspaceId
   * @param {string} params.actorId
   * @param {string} params.invitationId
   * @returns {Promise<{ invitation: Object }>}
   */
  async revokeInvitation({ workspaceId, actorId, invitationId }) {
    if (!actorId) {
      throw AppError.unauthorized('Authentication required.', 'UNAUTHORIZED');
    }

    return executeTransaction(async tx => {
      // 1. Lock workspace
      await this.repository.lockWorkspace(workspaceId, tx);

      // 2. Lock & re-read actor
      const actor = await this.repository.findMember(workspaceId, actorId, tx);
      if (!actor) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      assertPermission(actor.role, WorkspacePermissions.INVITATION_REVOKE);

      // 3. Lock invitation record
      const locked = await this.repository.lockInvitation(invitationId, tx);
      if (!locked || locked.length === 0) {
        throw AppError.notFound('Invitation not found.', 'INVITATION_NOT_FOUND');
      }

      const invitation = await this.repository.findInvitationById(invitationId, tx);
      if (!invitation || invitation.workspaceId !== workspaceId) {
        throw AppError.notFound('Invitation not found.', 'INVITATION_NOT_FOUND');
      }

      if (invitation.status !== 'PENDING') {
        throw AppError.badRequest(
          'Only pending invitations can be revoked.',
          'INVALID_INVITATION_STATUS'
        );
      }

      assertCanRevokeInvitation(actor.role, invitation.role);

      // 4. Update status to REVOKED
      const updated = await this.repository.updateInvitationStatus(
        invitationId,
        'REVOKED',
        tx
      );

      return {
        invitation: toWorkspaceInvitationDto(updated),
      };
    });
  }

  /**
   * Accepts a workspace invitation using raw token.
   * Pre-discovery outside transaction; strict lock ordering inside transaction.
   *
   * @param {Object} params
   * @param {string} params.token
   * @param {string} params.userId
   * @param {string} params.userEmail
   * @returns {Promise<{ workspace: Object, invitation: Object }>}
   */
  async acceptInvitation({ token, userId, userEmail }) {
    if (!userId || !userEmail) {
      throw AppError.unauthorized('Authentication required.', 'UNAUTHORIZED');
    }

    const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');

    // Discovery pre-check outside transaction to locate workspace
    const discovery = await this.repository.findInvitationByTokenHash(tokenHash);
    if (!discovery) {
      throw AppError.notFound('Invitation not found or invalid.', 'INVITATION_NOT_FOUND');
    }

    if (discovery.status !== 'PENDING') {
      throw AppError.badRequest(
        `Invitation has already been ${discovery.status.toLowerCase()}.`,
        'INVITATION_ALREADY_RESOLVED'
      );
    }

    if (new Date() > discovery.expiresAt) {
      throw AppError.badRequest('Invitation has expired.', 'INVITATION_EXPIRED');
    }

    const normalizedUserEmail = userEmail.trim().toLowerCase();
    if (discovery.email.toLowerCase() !== normalizedUserEmail) {
      throw AppError.forbidden(
        'This invitation was sent to a different email address.',
        'EMAIL_MISMATCH'
      );
    }

    // Atomic transaction under exclusive locks
    return executeTransaction(async tx => {
      // 1. Lock workspace
      await this.repository.lockWorkspace(discovery.workspaceId, tx);
      const workspace = await this.repository.findById(discovery.workspaceId, tx);
      if (!workspace) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      // 2. Lock & check user membership in this workspace
      const existingMember = await this.repository.findMember(
        discovery.workspaceId,
        userId,
        tx
      );
      if (existingMember) {
        throw AppError.conflict(
          'You are already a member of this workspace.',
          'ALREADY_MEMBER'
        );
      }

      // 3. Lock invitation record
      const locked = await this.repository.lockInvitation(discovery.id, tx);
      if (!locked || locked.length === 0) {
        throw AppError.notFound(
          'Invitation not found or invalid.',
          'INVITATION_NOT_FOUND'
        );
      }

      const currentInvite = locked[0];
      if (currentInvite.status !== 'PENDING') {
        throw AppError.badRequest(
          `Invitation has already been ${currentInvite.status.toLowerCase()}.`,
          'INVITATION_ALREADY_RESOLVED'
        );
      }

      if (new Date() > new Date(currentInvite.expires_at)) {
        await this.repository.expireInvitation(discovery.id, tx);
        throw AppError.badRequest('Invitation has expired.', 'INVITATION_EXPIRED');
      }

      // 4. Create membership
      await this.repository.addMember(
        {
          workspaceId: discovery.workspaceId,
          userId,
          role: discovery.role,
        },
        tx
      );

      // 5. Update invitation status to ACCEPTED
      const updatedInvitation = await this.repository.updateInvitationStatus(
        discovery.id,
        'ACCEPTED',
        tx
      );

      return {
        workspace: toWorkspaceDto(workspace, discovery.role),
        invitation: toWorkspaceInvitationDto(updatedInvitation),
      };
    });
  }

  /**
   * Declines a workspace invitation using raw token.
   *
   * @param {Object} params
   * @param {string} params.token
   * @param {string} params.userId
   * @param {string} params.userEmail
   * @returns {Promise<{ invitation: Object }>}
   */
  async declineInvitation({ token, userId, userEmail }) {
    if (!userId || !userEmail) {
      throw AppError.unauthorized('Authentication required.', 'UNAUTHORIZED');
    }

    const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');

    const discovery = await this.repository.findInvitationByTokenHash(tokenHash);
    if (!discovery) {
      throw AppError.notFound('Invitation not found or invalid.', 'INVITATION_NOT_FOUND');
    }

    if (discovery.status !== 'PENDING') {
      throw AppError.badRequest(
        `Invitation has already been ${discovery.status.toLowerCase()}.`,
        'INVITATION_ALREADY_RESOLVED'
      );
    }

    if (new Date() > discovery.expiresAt) {
      throw AppError.badRequest('Invitation has expired.', 'INVITATION_EXPIRED');
    }

    const normalizedUserEmail = userEmail.trim().toLowerCase();
    if (discovery.email.toLowerCase() !== normalizedUserEmail) {
      throw AppError.forbidden(
        'This invitation was sent to a different email address.',
        'EMAIL_MISMATCH'
      );
    }

    return executeTransaction(async tx => {
      // 1. Lock workspace
      await this.repository.lockWorkspace(discovery.workspaceId, tx);

      // 2. Lock invitation
      const locked = await this.repository.lockInvitation(discovery.id, tx);
      if (!locked || locked.length === 0) {
        throw AppError.notFound(
          'Invitation not found or invalid.',
          'INVITATION_NOT_FOUND'
        );
      }

      const currentInvite = locked[0];
      if (currentInvite.status !== 'PENDING') {
        throw AppError.badRequest(
          `Invitation has already been ${currentInvite.status.toLowerCase()}.`,
          'INVITATION_ALREADY_RESOLVED'
        );
      }

      if (new Date() > new Date(currentInvite.expires_at)) {
        await this.repository.expireInvitation(discovery.id, tx);
        throw AppError.badRequest('Invitation has expired.', 'INVITATION_EXPIRED');
      }

      // 3. Mark as DECLINED
      const updated = await this.repository.updateInvitationStatus(
        discovery.id,
        'DECLINED',
        tx
      );

      return {
        invitation: toWorkspaceInvitationDto(updated),
      };
    });
  }

  /**
   * Updates a member's role in the workspace.
   *
   * @param {Object} params
   * @param {string} params.workspaceId
   * @param {string} params.actorId
   * @param {string} params.targetUserId
   * @param {string} params.newRole
   * @returns {Promise<{ member: Object }>}
   */
  async updateMemberRole({ workspaceId, actorId, targetUserId, newRole }) {
    if (!actorId) {
      throw AppError.unauthorized('Authentication required.', 'UNAUTHORIZED');
    }

    if (actorId === targetUserId) {
      throw AppError.badRequest(
        'Cannot modify your own role through this endpoint.',
        'CANNOT_MODIFY_OWN_ROLE'
      );
    }

    return executeTransaction(async tx => {
      // 1. Lock workspace
      await this.repository.lockWorkspace(workspaceId, tx);

      // 2. Lock actor and target members in deterministic alphabetical sort order
      await this.repository.lockWorkspaceMembers(
        workspaceId,
        [actorId, targetUserId],
        tx
      );

      // 3. Verify actor membership & role management permissions
      const actor = await this.repository.findMember(workspaceId, actorId, tx);
      if (!actor) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      assertPermission(actor.role, WorkspacePermissions.MEMBER_UPDATE_ROLE);

      // 4. Verify target membership
      const target = await this.repository.findMember(workspaceId, targetUserId, tx);
      if (!target) {
        throw AppError.notFound(
          'Member not found in this workspace.',
          'MEMBER_NOT_FOUND'
        );
      }

      // 5. Assert actor can manage target's role to newRole
      assertCanManageMemberRole(actor.role, target.role, newRole);

      // 6. Update role
      const updated = await this.repository.updateMemberRole(
        workspaceId,
        targetUserId,
        newRole,
        tx
      );

      return {
        member: toWorkspaceMemberDto(updated),
      };
    });
  }

  /**
   * Removes a member from the workspace.
   *
   * @param {Object} params
   * @param {string} params.workspaceId
   * @param {string} params.actorId
   * @param {string} params.targetUserId
   * @returns {Promise<{ memberId: string, removed: boolean }>}
   */
  async removeMember({ workspaceId, actorId, targetUserId }) {
    if (!actorId) {
      throw AppError.unauthorized('Authentication required.', 'UNAUTHORIZED');
    }

    if (actorId === targetUserId) {
      throw AppError.badRequest(
        'Cannot remove yourself. Use the leave workspace endpoint instead.',
        'CANNOT_REMOVE_SELF'
      );
    }

    const { projectIds, result } = await executeTransaction(async tx => {
      // 1. Lock workspace
      await this.repository.lockWorkspace(workspaceId, tx);

      // 2. Lock members in deterministic order
      await this.repository.lockWorkspaceMembers(
        workspaceId,
        [actorId, targetUserId],
        tx
      );

      // 3. Verify actor membership
      const actor = await this.repository.findMember(workspaceId, actorId, tx);
      if (!actor) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      assertPermission(actor.role, WorkspacePermissions.MEMBER_REMOVE);

      // 4. Verify target membership
      const target = await this.repository.findMember(workspaceId, targetUserId, tx);
      if (!target) {
        throw AppError.notFound(
          'Member not found in this workspace.',
          'MEMBER_NOT_FOUND'
        );
      }

      assertCanRemoveMember(actor.role, target.role);

      // Collect all workspace project rooms to evict post-commit
      const projectRows = await tx.project.findMany({
        where: { workspaceId },
        select: { id: true },
      });

      // 5. Delete member record (cascades project memberships in this workspace)
      await this.repository.removeMember(workspaceId, targetUserId, tx);

      return {
        projectIds: projectRows.map(p => p.id),
        result: {
          memberId: targetUserId,
          removed: true,
        },
      };
    });

    evictUserFromWorkspaceRoom(targetUserId, workspaceId, projectIds);
    return result;
  }

  /**
   * Leaves a workspace voluntarily. Enforces the Last Owner Standing invariant.
   *
   * @param {Object} params
   * @param {string} params.workspaceId
   * @param {string} params.userId
   * @returns {Promise<{ workspaceId: string, left: boolean }>}
   */
  async leaveWorkspace({ workspaceId, userId }) {
    if (!userId) {
      throw AppError.unauthorized('Authentication required.', 'UNAUTHORIZED');
    }

    const { projectIds, result } = await executeTransaction(async tx => {
      // 1. Lock workspace
      await this.repository.lockWorkspace(workspaceId, tx);

      // 2. Lock member
      await this.repository.lockWorkspaceMember(workspaceId, userId, tx);
      const member = await this.repository.findMember(workspaceId, userId, tx);
      if (!member) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      assertPermission(member.role, WorkspacePermissions.WORKSPACE_LEAVE);

      // 3. Enforce Last Owner Standing rule
      if (member.role === WorkspaceRoles.OWNER) {
        const ownerCount = await this.repository.countOwners(workspaceId, tx);
        if (ownerCount <= 1) {
          throw AppError.badRequest(
            'The last owner cannot leave the workspace. Transfer ownership first.',
            'LAST_OWNER_CANNOT_LEAVE'
          );
        }
      }

      // Collect all workspace project rooms to evict post-commit
      const projectRows = await tx.project.findMany({
        where: { workspaceId },
        select: { id: true },
      });

      // 4. Delete membership
      await this.repository.removeMember(workspaceId, userId, tx);

      return {
        projectIds: projectRows.map(p => p.id),
        result: {
          workspaceId,
          left: true,
        },
      };
    });

    evictUserFromWorkspaceRoom(userId, workspaceId, projectIds);
    return result;
  }

  /**
   * Atomically transfers ownership to an active member and demotes the caller.
   *
   * @param {Object} params
   * @param {string} params.workspaceId
   * @param {string} params.actorId
   * @param {string} params.targetUserId
   * @param {string} [params.demoteToRole]
   * @returns {Promise<{ target: Object, actor: Object }>}
   */
  async transferOwnership({
    workspaceId,
    actorId,
    targetUserId,
    demoteToRole = 'ADMIN',
  }) {
    if (!actorId) {
      throw AppError.unauthorized('Authentication required.', 'UNAUTHORIZED');
    }

    if (actorId === targetUserId) {
      throw AppError.badRequest(
        'Cannot transfer ownership to yourself.',
        'CANNOT_TRANSFER_TO_SELF'
      );
    }

    if (demoteToRole === WorkspaceRoles.OWNER) {
      throw AppError.badRequest('Demoted role cannot be OWNER.', 'INVALID_ROLE');
    }

    return executeTransaction(async tx => {
      // 1. Lock workspace
      await this.repository.lockWorkspace(workspaceId, tx);

      // 2. Lock members in deterministic order
      await this.repository.lockWorkspaceMembers(
        workspaceId,
        [actorId, targetUserId],
        tx
      );

      // 3. Verify actor membership & OWNER status
      const actor = await this.repository.findMember(workspaceId, actorId, tx);
      if (!actor) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      assertPermission(actor.role, WorkspacePermissions.WORKSPACE_TRANSFER);

      if (actor.role !== WorkspaceRoles.OWNER) {
        throw AppError.forbidden(
          'Only an OWNER can transfer workspace ownership.',
          'INSUFFICIENT_PERMISSIONS'
        );
      }

      // 4. Verify target membership
      const target = await this.repository.findMember(workspaceId, targetUserId, tx);
      if (!target) {
        throw AppError.notFound(
          'Target user is not a member of this workspace.',
          'MEMBER_NOT_FOUND'
        );
      }

      if (!target.user?.isActive) {
        throw AppError.badRequest(
          'Target user account is deactivated.',
          'TARGET_USER_INACTIVE'
        );
      }

      // 5. Promote target to OWNER
      const updatedTarget = await this.repository.updateMemberRole(
        workspaceId,
        targetUserId,
        WorkspaceRoles.OWNER,
        tx
      );

      // 6. Demote actor to demoteToRole
      const updatedActor = await this.repository.updateMemberRole(
        workspaceId,
        actorId,
        demoteToRole,
        tx
      );

      return {
        target: toWorkspaceMemberDto(updatedTarget),
        actor: toWorkspaceMemberDto(updatedActor),
      };
    });
  }
}

export const workspaceService = new WorkspaceService();
export default workspaceService;

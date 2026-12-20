import { getPrismaClient } from '../../database/prisma.js';

/**
 * TaskFlow 2.0 — Workspace Repository
 * Encapsulates all database access for workspaces, memberships, and invitations.
 * Supports explicit transaction injection for atomic operations and row-level locking.
 */
export class WorkspaceRepository {
  constructor(prisma = getPrismaClient()) {
    this.prisma = prisma;
  }

  /**
   * Atomically creates a workspace and assigns the creator as OWNER in a single database transaction.
   *
   * @param {Object} params
   * @param {string} params.name
   * @param {string} params.slug
   * @param {string} params.creatorId
   * @param {Object} [tx] - Prisma transaction client
   * @returns {Promise<Object>}
   */
  async createWorkspace({ name, slug, creatorId }, tx = this.prisma) {
    return tx.workspace.create({
      data: {
        name,
        slug: slug.trim().toLowerCase(),
        creatorId,
        members: {
          create: {
            userId: creatorId,
            role: 'OWNER',
          },
        },
      },
      include: {
        members: true,
        _count: {
          select: { members: true },
        },
      },
    });
  }

  /**
   * Finds a workspace by primary UUID.
   *
   * @param {string} id
   * @param {Object} [tx]
   * @returns {Promise<Object|null>}
   */
  async findById(id, tx = this.prisma) {
    return tx.workspace.findUnique({
      where: { id },
      include: {
        _count: {
          select: { members: true },
        },
      },
    });
  }

  /**
   * Finds a workspace by slug.
   *
   * @param {string} slug
   * @param {Object} [tx]
   * @returns {Promise<Object|null>}
   */
  async findBySlug(slug, tx = this.prisma) {
    return tx.workspace.findUnique({
      where: { slug: slug.trim().toLowerCase() },
    });
  }

  /**
   * Lists all workspaces where the given user holds active membership.
   *
   * @param {string} userId
   * @param {Object} [tx]
   * @returns {Promise<Array<Object>>}
   */
  async listWorkspacesForUser(userId, tx = this.prisma) {
    const memberships = await tx.workspaceMember.findMany({
      where: { userId },
      include: {
        workspace: {
          include: {
            _count: {
              select: { members: true },
            },
          },
        },
      },
      orderBy: {
        workspace: {
          name: 'asc',
        },
      },
    });

    return memberships.map(m => ({
      ...m.workspace,
      role: m.role,
      memberCount: m.workspace._count?.members ?? 1,
    }));
  }

  /**
   * Finds a workspace by ID only if the user is an active member.
   * Returns null if the user has no membership or workspace does not exist.
   *
   * @param {string} workspaceId
   * @param {string} userId
   * @param {Object} [tx]
   * @returns {Promise<Object|null>}
   */
  async findWorkspaceWithUserMembership(workspaceId, userId, tx = this.prisma) {
    const membership = await tx.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId,
        },
      },
      include: {
        workspace: {
          include: {
            _count: {
              select: { members: true },
            },
          },
        },
      },
    });

    if (!membership || !membership.workspace) {
      return null;
    }

    return {
      ...membership.workspace,
      currentUserRole: membership.role,
      memberCount: membership.workspace._count?.members ?? 1,
    };
  }

  /**
   * Updates workspace metadata.
   *
   * @param {string} workspaceId
   * @param {Object} data
   * @param {Object} [tx]
   * @returns {Promise<Object>}
   */
  async updateWorkspace(workspaceId, data, tx = this.prisma) {
    return tx.workspace.update({
      where: { id: workspaceId },
      data,
      include: {
        _count: {
          select: { members: true },
        },
      },
    });
  }

  /**
   * Acquires an exclusive row-level lock on the workspace record.
   * Must be called within an active transaction.
   *
   * @param {string} workspaceId
   * @param {Object} tx
   * @returns {Promise<Array>}
   */
  async lockWorkspace(workspaceId, tx = this.prisma) {
    return tx.$queryRaw`SELECT id FROM workspaces WHERE id = ${workspaceId}::uuid FOR UPDATE`;
  }

  /**
   * Adds a member to a workspace.
   *
   * @param {Object} params
   * @param {string} params.workspaceId
   * @param {string} params.userId
   * @param {string} [params.role]
   * @param {Object} [tx]
   * @returns {Promise<Object>}
   */
  async addMember({ workspaceId, userId, role = 'MEMBER' }, tx = this.prisma) {
    return tx.workspaceMember.create({
      data: {
        workspaceId,
        userId,
        role,
      },
    });
  }

  /**
   * Finds a member record by composite primary key (workspaceId, userId).
   *
   * @param {string} workspaceId
   * @param {string} userId
   * @param {Object} [tx]
   * @returns {Promise<Object|null>}
   */
  async findMember(workspaceId, userId, tx = this.prisma) {
    return tx.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId,
        },
      },
      include: {
        user: {
          select: {
            id: true,
            displayName: true,
            email: true,
            avatarUrl: true,
            isActive: true,
          },
        },
      },
    });
  }

  /**
   * Finds a member record by email within a workspace.
   *
   * @param {string} workspaceId
   * @param {string} email
   * @param {Object} [tx]
   * @returns {Promise<Object|null>}
   */
  async findMemberByEmail(workspaceId, email, tx = this.prisma) {
    return tx.workspaceMember.findFirst({
      where: {
        workspaceId,
        user: {
          email: email.trim().toLowerCase(),
        },
      },
      include: {
        user: {
          select: {
            id: true,
            displayName: true,
            email: true,
            avatarUrl: true,
            isActive: true,
          },
        },
      },
    });
  }

  /**
   * Acquires an exclusive row-level lock on a single workspace member record.
   *
   * @param {string} workspaceId
   * @param {string} userId
   * @param {Object} tx
   * @returns {Promise<Array>}
   */
  async lockWorkspaceMember(workspaceId, userId, tx = this.prisma) {
    return tx.$queryRaw`SELECT workspace_id, user_id, role FROM workspace_members WHERE workspace_id = ${workspaceId}::uuid AND user_id = ${userId}::uuid FOR UPDATE`;
  }

  /**
   * Acquires exclusive row-level locks on multiple workspace member records in deterministic alphabetical sort order
   * to strictly prevent lock-order deadlocks.
   *
   * @param {string} workspaceId
   * @param {Array<string>} userIds
   * @param {Object} tx
   * @returns {Promise<Array<Object>>}
   */
  async lockWorkspaceMembers(workspaceId, userIds, tx = this.prisma) {
    const sortedUserIds = [...new Set(userIds)].sort();
    const lockedMembers = [];

    for (const uid of sortedUserIds) {
      const rows = await tx.$queryRaw`
        SELECT workspace_id, user_id, role 
        FROM workspace_members 
        WHERE workspace_id = ${workspaceId}::uuid AND user_id = ${uid}::uuid 
        FOR UPDATE
      `;
      if (rows.length > 0) {
        lockedMembers.push(rows[0]);
      }
    }

    return lockedMembers;
  }

  /**
   * Counts the number of active OWNER members in a workspace.
   *
   * @param {string} workspaceId
   * @param {Object} [tx]
   * @returns {Promise<number>}
   */
  async countOwners(workspaceId, tx = this.prisma) {
    return tx.workspaceMember.count({
      where: {
        workspaceId,
        role: 'OWNER',
      },
    });
  }

  /**
   * Updates a member's role in a workspace.
   *
   * @param {string} workspaceId
   * @param {string} userId
   * @param {string} role
   * @param {Object} [tx]
   * @returns {Promise<Object>}
   */
  async updateMemberRole(workspaceId, userId, role, tx = this.prisma) {
    return tx.workspaceMember.update({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId,
        },
      },
      data: { role },
      include: {
        user: {
          select: {
            id: true,
            displayName: true,
            email: true,
            avatarUrl: true,
            isActive: true,
          },
        },
      },
    });
  }

  /**
   * Lists all members of a workspace, selecting only sanitized user attributes.
   *
   * @param {string} workspaceId
   * @param {Object} [tx]
   * @returns {Promise<Array<Object>>}
   */
  async listMembers(workspaceId, tx = this.prisma) {
    return tx.workspaceMember.findMany({
      where: { workspaceId },
      select: {
        workspaceId: true,
        userId: true,
        role: true,
        joinedAt: true,
        user: {
          select: {
            id: true,
            displayName: true,
            email: true,
            avatarUrl: true,
            isActive: true,
          },
        },
      },
      orderBy: { joinedAt: 'asc' },
    });
  }

  /**
   * Removes a member from a workspace.
   *
   * @param {string} workspaceId
   * @param {string} userId
   * @param {Object} [tx]
   * @returns {Promise<Object>}
   */
  async removeMember(workspaceId, userId, tx = this.prisma) {
    return tx.workspaceMember.delete({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId,
        },
      },
    });
  }

  /**
   * Creates an invitation for a workspace.
   *
   * @param {Object} params
   * @param {Object} [tx]
   * @returns {Promise<Object>}
   */
  async createInvitation(
    { workspaceId, email, role, tokenHash, inviterId, expiresAt },
    tx = this.prisma
  ) {
    return tx.workspaceInvitation.create({
      data: {
        workspaceId,
        email: email.trim().toLowerCase(),
        role,
        tokenHash,
        inviterId,
        expiresAt,
      },
      include: {
        inviter: {
          select: {
            id: true,
            displayName: true,
            email: true,
          },
        },
      },
    });
  }

  /**
   * Finds an invitation by primary UUID.
   *
   * @param {string} id
   * @param {Object} [tx]
   * @returns {Promise<Object|null>}
   */
  async findInvitationById(id, tx = this.prisma) {
    return tx.workspaceInvitation.findUnique({
      where: { id },
      include: {
        workspace: true,
        inviter: {
          select: {
            id: true,
            displayName: true,
            email: true,
          },
        },
      },
    });
  }

  /**
   * Acquires an exclusive row-level lock on an invitation record.
   *
   * @param {string} invitationId
   * @param {Object} tx
   * @returns {Promise<Array>}
   */
  async lockInvitation(invitationId, tx = this.prisma) {
    return tx.$queryRaw`SELECT id, workspace_id, email, role, status, expires_at FROM workspace_invitations WHERE id = ${invitationId}::uuid FOR UPDATE`;
  }

  /**
   * Finds an active PENDING invitation for a specific workspace and lowercase email.
   *
   * @param {string} workspaceId
   * @param {string} email
   * @param {Object} [tx]
   * @returns {Promise<Object|null>}
   */
  async findPendingInvitationForEmail(workspaceId, email, tx = this.prisma) {
    return tx.workspaceInvitation.findFirst({
      where: {
        workspaceId,
        email: email.trim().toLowerCase(),
        status: 'PENDING',
      },
    });
  }

  /**
   * Lists all pending invitations for a workspace, ordered by creation date descending.
   * Excludes tokenHash.
   *
   * @param {string} workspaceId
   * @param {Object} [tx]
   * @returns {Promise<Array<Object>>}
   */
  async listPendingInvitations(workspaceId, tx = this.prisma) {
    return tx.workspaceInvitation.findMany({
      where: {
        workspaceId,
        status: 'PENDING',
      },
      select: {
        id: true,
        workspaceId: true,
        email: true,
        role: true,
        status: true,
        expiresAt: true,
        acceptedAt: true,
        createdAt: true,
        inviter: {
          select: {
            id: true,
            displayName: true,
            email: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Finds an invitation by token hash (includes workspace and inviter).
   *
   * @param {string} tokenHash
   * @param {Object} [tx]
   * @returns {Promise<Object|null>}
   */
  async findInvitationByTokenHash(tokenHash, tx = this.prisma) {
    return tx.workspaceInvitation.findUnique({
      where: { tokenHash },
      include: {
        workspace: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
        inviter: {
          select: {
            id: true,
            displayName: true,
            email: true,
          },
        },
      },
    });
  }

  /**
   * Updates an invitation's status.
   *
   * @param {string} id
   * @param {string} status
   * @param {Object} [tx]
   * @returns {Promise<Object>}
   */
  async updateInvitationStatus(id, status, tx = this.prisma) {
    return tx.workspaceInvitation.update({
      where: { id },
      data: {
        status,
        ...(status === 'ACCEPTED' ? { acceptedAt: new Date() } : {}),
      },
    });
  }

  /**
   * Marks an invitation as EXPIRED.
   *
   * @param {string} id
   * @param {Object} [tx]
   * @returns {Promise<Object>}
   */
  async expireInvitation(id, tx = this.prisma) {
    return tx.workspaceInvitation.update({
      where: { id },
      data: { status: 'EXPIRED' },
    });
  }
}

export const workspaceRepository = new WorkspaceRepository();
export default workspaceRepository;

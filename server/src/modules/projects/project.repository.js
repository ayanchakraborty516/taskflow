import { getPrismaClient } from '../../database/prisma.js';
import AppError from '../../utils/AppError.js';

export class ProjectRepository {
  constructor(prisma = getPrismaClient()) {
    this.prisma = prisma;
  }

  /**
   * Creates a new project and attaches the creator as the initial LEAD member atomically.
   */
  async createProject(
    { workspaceId, name, key, description, creatorId, status = 'ACTIVE' },
    tx = this.prisma
  ) {
    return tx.project.create({
      data: {
        workspaceId,
        name,
        key: key.trim().toUpperCase(),
        description,
        creatorId,
        status,
        members: {
          create: {
            userId: creatorId,
            role: 'LEAD',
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
   * Retrieves a project scoped by composite [workspaceId, id].
   */
  async findById(workspaceId, id, tx = this.prisma) {
    return tx.project.findUnique({
      where: {
        workspaceId_id: {
          workspaceId,
          id,
        },
      },
      include: {
        _count: {
          select: { members: true },
        },
      },
    });
  }

  /**
   * Retrieves a project scoped by composite [workspaceId, key].
   */
  async findByKey(workspaceId, key, tx = this.prisma) {
    return tx.project.findUnique({
      where: {
        workspaceId_key: {
          workspaceId,
          key: key.trim().toUpperCase(),
        },
      },
    });
  }

  /**
   * Lists all projects for a workspace with optional status filter and pagination.
   * Deterministic ordering: createdAt desc, id asc.
   */
  async listByWorkspace(workspaceId, filters = {}, tx = this.prisma) {
    const { status, skip = 0, take = 20 } = filters;
    return tx.project.findMany({
      where: {
        workspaceId,
        ...(status ? { status } : {}),
      },
      include: {
        _count: {
          select: { members: true },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip,
      take,
    });
  }

  /**
   * Counts total projects for a workspace matching status filter.
   */
  async countByWorkspace(workspaceId, filters = {}, tx = this.prisma) {
    const { status } = filters;
    return tx.project.count({
      where: {
        workspaceId,
        ...(status ? { status } : {}),
      },
    });
  }

  /**
   * Lists projects in a workspace where the target user holds active ProjectMember membership.
   * Deterministic ordering: createdAt desc, id asc.
   */
  async listProjectsForMember(workspaceId, userId, filters = {}, tx = this.prisma) {
    const { status, skip = 0, take = 20 } = filters;
    return tx.project.findMany({
      where: {
        workspaceId,
        ...(status ? { status } : {}),
        members: {
          some: {
            userId,
          },
        },
      },
      include: {
        members: {
          where: { userId },
          select: { role: true },
        },
        _count: {
          select: { members: true },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip,
      take,
    });
  }

  /**
   * Counts projects where the target user is a ProjectMember.
   */
  async countProjectsForMember(workspaceId, userId, filters = {}, tx = this.prisma) {
    const { status } = filters;
    return tx.project.count({
      where: {
        workspaceId,
        ...(status ? { status } : {}),
        members: {
          some: {
            userId,
          },
        },
      },
    });
  }

  /**
   * Updates project metadata (name, description) scoped by [workspaceId, id].
   */
  async updateProject(workspaceId, id, data, tx = this.prisma) {
    return tx.project.update({
      where: {
        workspaceId_id: {
          workspaceId,
          id,
        },
      },
      data,
      include: {
        _count: {
          select: { members: true },
        },
      },
    });
  }

  /**
   * Updates project lifecycle status (ACTIVE, ARCHIVED, COMPLETED).
   */
  async updateStatus(workspaceId, id, status, tx = this.prisma) {
    return tx.project.update({
      where: {
        workspaceId_id: {
          workspaceId,
          id,
        },
      },
      data: { status },
      include: {
        _count: {
          select: { members: true },
        },
      },
    });
  }

  /**
   * Concurrency-safe atomic increment of the project task sequence counter.
   * Scoped by workspaceId and projectId when workspaceId is provided for strict tenant isolation.
   */
  async getNextTaskSequence(projectId, tx = this.prisma, workspaceId = null) {
    try {
      let result;
      if (workspaceId) {
        result = await tx.$queryRaw`
          UPDATE projects
          SET task_sequence = task_sequence + 1
          WHERE workspace_id = ${workspaceId}::uuid AND id = ${projectId}::uuid
          RETURNING task_sequence;
        `;
      } else {
        result = await tx.$queryRaw`
          UPDATE projects
          SET task_sequence = task_sequence + 1
          WHERE id = ${projectId}::uuid
          RETURNING task_sequence;
        `;
      }

      if (!result || result.length === 0) {
        throw new Error(`Project ${projectId} not found for sequence increment.`);
      }

      return result[0].task_sequence;
    } catch (err) {
      if (
        err.code === 'P2010' ||
        err.rawCode === '22003' ||
        err.meta?.code === '22003' ||
        (err.message || '').includes('integer out of range')
      ) {
        throw new AppError(
          'Project task sequence has exceeded maximum limit.',
          400,
          'TASK_SEQUENCE_OVERFLOW'
        );
      }
      throw err;
    }
  }

  /**
   * Inserts a new ProjectMember record.
   */
  async addMember(
    { workspaceId, projectId, userId, role = 'CONTRIBUTOR' },
    tx = this.prisma
  ) {
    return tx.projectMember.create({
      data: {
        workspaceId,
        projectId,
        userId,
        role,
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            displayName: true,
            avatarUrl: true,
          },
        },
      },
    });
  }

  /**
   * Finds a project member by [projectId, userId].
   */
  async findMember(projectId, userId, tx = this.prisma) {
    return tx.projectMember.findUnique({
      where: {
        projectId_userId: {
          projectId,
          userId,
        },
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            displayName: true,
            avatarUrl: true,
          },
        },
      },
    });
  }

  /**
   * Lists project members with user profiles and pagination.
   * Deterministic ordering: role asc, displayName asc, id asc.
   */
  async listMembersWithUsers(projectId, { skip = 0, take = 50 } = {}, tx = this.prisma) {
    return tx.projectMember.findMany({
      where: { projectId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            displayName: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: [{ role: 'asc' }, { user: { displayName: 'asc' } }, { id: 'asc' }],
      skip,
      take,
    });
  }

  /**
   * Counts total members in a project.
   */
  async countMembers(projectId, tx = this.prisma) {
    return tx.projectMember.count({
      where: { projectId },
    });
  }

  /**
   * Updates a project member's role.
   */
  async updateMemberRole(projectId, userId, role, tx = this.prisma) {
    return tx.projectMember.update({
      where: {
        projectId_userId: {
          projectId,
          userId,
        },
      },
      data: { role },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            displayName: true,
            avatarUrl: true,
          },
        },
      },
    });
  }

  /**
   * Deletes a project member and removes their project-scoped task assignments.
   * Lock sequence: project_members -> task_assignees.
   * Scopes deletion unconditionally by workspaceId, projectId, and userId.
   */
  async removeMemberAndAssignments(workspaceId, projectId, userId, tx = this.prisma) {
    if (!workspaceId || typeof workspaceId !== 'string') {
      throw new Error('removeMemberAndAssignments: workspaceId is required');
    }
    if (!projectId || typeof projectId !== 'string') {
      throw new Error('removeMemberAndAssignments: projectId is required');
    }
    if (!userId || typeof userId !== 'string') {
      throw new Error('removeMemberAndAssignments: userId is required');
    }

    // 1. Delete project membership
    const deleted = await tx.projectMember.delete({
      where: {
        projectId_userId: {
          projectId,
          userId,
        },
      },
    });

    // 2. Delete task assignments for this user within this project and workspace unconditionally
    await tx.taskAssignee.deleteMany({
      where: {
        workspaceId,
        userId,
        task: {
          workspaceId,
          projectId,
        },
      },
    });

    return deleted;
  }

  /**
   * Removes project membership without altering task assignments.
   */
  async removeMember(projectId, userId, tx = this.prisma) {
    return tx.projectMember.delete({
      where: {
        projectId_userId: {
          projectId,
          userId,
        },
      },
    });
  }
}

export const projectRepository = new ProjectRepository();
export default projectRepository;

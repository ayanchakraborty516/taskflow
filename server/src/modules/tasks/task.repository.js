import { getPrismaClient } from '../../database/prisma.js';
import projectRepository from '../projects/project.repository.js';

const SAFE_USER_SELECT = Object.freeze({
  id: true,
  email: true,
  displayName: true,
  avatarUrl: true,
});

// Both the page and its total must use the same predicate. Prisma contains uses
// PostgreSQL ILIKE, so treat %, _ and backslash as literal search characters.
const projectTaskWhere = (workspaceId, projectId, filters) => {
  const { status, priority, reporterId, assigneeId, overdue, search } = filters;
  const term = search?.replace(/[\\%_]/g, '\\$&');
  return {
    workspaceId,
    projectId,
    ...(status ? { status } : {}),
    ...(priority ? { priority } : {}),
    ...(reporterId ? { reporterId } : {}),
    ...(assigneeId ? { assignees: { some: { workspaceId, userId: assigneeId } } } : {}),
    ...(overdue === true
      ? {
          dueDate: { lt: new Date() },
          status: status || { notIn: ['DONE', 'CANCELLED'] },
        }
      : {}),
    ...(term
      ? {
          OR: ['title', 'key', 'description'].map(field => ({
            [field]: { contains: term, mode: 'insensitive' },
          })),
        }
      : {}),
  };
};

export class TaskRepository {
  constructor(prisma = getPrismaClient()) {
    this.prisma = prisma;
  }

  /**
   * Concurrency-safe task creation using atomic project sequence numbering.
   * If taskNumber and key are already provided (from service-orchestrated lock order),
   * uses them directly; otherwise generates them atomically.
   */
  async createTask(
    {
      workspaceId,
      projectId,
      taskNumber: providedTaskNumber,
      key: providedKey,
      title,
      description,
      status = 'TODO',
      priority = 'MEDIUM',
      reporterId,
      dueDate,
      position = 0,
      assigneeIds = [],
    },
    tx = this.prisma
  ) {
    const execute = async clientTx => {
      let taskNumber = providedTaskNumber;
      let key = providedKey;

      if (!taskNumber || !key) {
        // Fetch project to get prefix key and verify workspace
        const project = await clientTx.project.findUnique({
          where: { id: projectId },
          select: { key: true, workspaceId: true },
        });

        if (!project) {
          throw new Error(`Project ${projectId} not found.`);
        }

        if (project.workspaceId !== workspaceId) {
          throw new Error('Project does not belong to the specified workspace.');
        }

        // Concurrency-safe atomic sequence increment via row-lock
        taskNumber = await projectRepository.getNextTaskSequence(
          projectId,
          clientTx,
          workspaceId
        );
        key = `${project.key}-${taskNumber}`;
      }

      // Create the task
      return clientTx.task.create({
        data: {
          workspaceId,
          projectId,
          taskNumber,
          key,
          title,
          description,
          status,
          priority,
          reporterId,
          dueDate,
          position,
          assignees: {
            create: assigneeIds.map(userId => ({
              workspaceId,
              userId,
            })),
          },
        },
        include: {
          reporter: {
            select: SAFE_USER_SELECT,
          },
          assignees: {
            include: { user: { select: SAFE_USER_SELECT } },
          },
          subtasks: true,
        },
      });
    };

    if (tx !== this.prisma) {
      return execute(tx);
    }

    return this.prisma.$transaction(execute);
  }

  /**
   * Retrieves a task by ID.
   * Overloaded signature supports both:
   *   findById(workspaceId, id, tx)
   *   findById(workspaceId, projectId, id, tx)
   */
  async findById(workspaceId, arg2, arg3 = this.prisma, arg4 = null) {
    let projectId = null;
    let taskId;
    let tx;

    if (arg4 !== null || (typeof arg2 === 'string' && typeof arg3 === 'string')) {
      projectId = arg2;
      taskId = arg3;
      tx = arg4 || this.prisma;
    } else {
      taskId = arg2;
      tx = arg3 || this.prisma;
    }

    return tx.task.findFirst({
      where: {
        workspaceId,
        id: taskId,
        ...(projectId ? { projectId } : {}),
      },
      include: {
        reporter: {
          select: SAFE_USER_SELECT,
        },
        assignees: {
          include: { user: { select: SAFE_USER_SELECT } },
        },
        subtasks: {
          orderBy: { position: 'asc' },
        },
        comments: {
          orderBy: { createdAt: 'asc' },
          include: {
            author: {
              select: {
                id: true,
                displayName: true,
                avatarUrl: true,
              },
            },
          },
        },
      },
    });
  }

  /**
   * Lightweight existence/metadata check without loading comments/subtasks/assignees.
   */
  async findTaskSummary(workspaceId, projectId, taskId, tx = this.prisma) {
    return tx.task.findFirst({
      where: {
        workspaceId,
        projectId,
        id: taskId,
      },
      select: {
        id: true,
        workspaceId: true,
        projectId: true,
        taskNumber: true,
        key: true,
        title: true,
        status: true,
        priority: true,
        position: true,
        reporterId: true,
      },
    });
  }

  /**
   * Deletes a task scoped to workspaceId and projectId.
   */
  async deleteTask(workspaceId, projectId, taskId, tx = this.prisma) {
    return tx.task.deleteMany({
      where: {
        workspaceId,
        projectId,
        id: taskId,
      },
    });
  }

  /**
   * Retrieves a task by key scoped to project and workspace.
   */
  async findByKey(projectId, key, tx = this.prisma, workspaceId = null) {
    return tx.task.findFirst({
      where: {
        projectId,
        key,
        ...(workspaceId ? { workspaceId } : {}),
      },
      include: {
        reporter: {
          select: SAFE_USER_SELECT,
        },
        assignees: {
          include: { user: { select: SAFE_USER_SELECT } },
        },
      },
    });
  }

  /**
   * Lists tasks for a specific project with pagination, filtering, and deterministic sorting.
   */
  async listByProject(workspaceId, projectId, filters = {}, tx = this.prisma) {
    const { skip = 0, take = 20, sortBy = 'createdAt', sortOrder = 'desc' } = filters;

    const allowedSortFields = [
      'createdAt',
      'updatedAt',
      'dueDate',
      'taskNumber',
      'position',
    ];
    const validSortBy = allowedSortFields.includes(sortBy) ? sortBy : 'createdAt';
    const validSortOrder = ['asc', 'desc'].includes(sortOrder) ? sortOrder : 'desc';

    const where = projectTaskWhere(workspaceId, projectId, filters);

    const orderBy =
      validSortBy === 'position'
        ? [{ position: validSortOrder }, { createdAt: 'asc' }, { id: 'asc' }]
        : [{ [validSortBy]: validSortOrder }, { id: 'asc' }];

    return tx.task.findMany({
      where,
      include: {
        reporter: {
          select: SAFE_USER_SELECT,
        },
        assignees: {
          include: { user: { select: SAFE_USER_SELECT } },
        },
        subtasks: {
          select: {
            id: true,
            workspaceId: true,
            taskId: true,
            title: true,
            isCompleted: true,
            position: true,
          },
          orderBy: { position: 'asc' },
        },
      },
      orderBy,
      skip,
      take,
    });
  }

  /**
   * Counts total tasks matching filters for a project.
   */
  async countByProject(workspaceId, projectId, filters = {}, tx = this.prisma) {
    return tx.task.count({ where: projectTaskWhere(workspaceId, projectId, filters) });
  }

  /**
   * Updates task fields under tenant-scoped workspaceId and id.
   */
  async updateTask(workspaceId, projectId, taskId, data, tx = this.prisma) {
    return tx.task.update({
      where: {
        workspaceId_id: {
          workspaceId,
          id: taskId,
        },
        ...(projectId ? { projectId } : {}),
      },
      data,
      include: {
        reporter: {
          select: SAFE_USER_SELECT,
        },
        assignees: {
          include: { user: { select: SAFE_USER_SELECT } },
        },
        subtasks: {
          select: {
            id: true,
            workspaceId: true,
            taskId: true,
            title: true,
            isCompleted: true,
            position: true,
          },
          orderBy: { position: 'asc' },
        },
      },
    });
  }

  /**
   * Records a task activity row atomically within the same transaction.
   */
  async recordActivity(
    { workspaceId, taskId, actorId, eventType, metadata = {} },
    tx = this.prisma
  ) {
    return tx.taskActivity.create({
      data: {
        workspaceId,
        taskId,
        actorId,
        eventType,
        metadata,
      },
    });
  }

  /**
   * Legacy method for general task listing.
   */
  async listTasks(workspaceId, filters = {}, tx = this.prisma) {
    return tx.task.findMany({
      where: {
        workspaceId,
        ...(filters.projectId ? { projectId: filters.projectId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.priority ? { priority: filters.priority } : {}),
      },
      orderBy: [{ position: 'asc' }, { createdAt: 'desc' }],
    });
  }

  /**
   * Lists all active assignees for a task with user profile projections.
   * Deterministic ordering by assignedAt asc, userId asc.
   */
  async listAssignees(workspaceId, taskId, tx = this.prisma) {
    return tx.taskAssignee.findMany({
      where: {
        workspaceId,
        taskId,
      },
      include: {
        user: {
          select: {
            id: true,
            displayName: true,
            email: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: [{ assignedAt: 'asc' }, { userId: 'asc' }],
    });
  }

  /**
   * Finds a specific task assignee scoped by workspaceId, taskId, and userId.
   */
  async findAssignee(workspaceId, taskId, userId, tx = this.prisma) {
    return tx.taskAssignee.findFirst({
      where: {
        workspaceId,
        taskId,
        userId,
      },
      include: {
        user: {
          select: {
            id: true,
            displayName: true,
            email: true,
            avatarUrl: true,
          },
        },
      },
    });
  }

  /**
   * Checks whether a user is assigned to a task within the workspace.
   */
  async isUserAssigned(workspaceId, taskId, userId, tx = this.prisma) {
    const count = await tx.taskAssignee.count({
      where: {
        workspaceId,
        taskId,
        userId,
      },
    });
    return count > 0;
  }

  async assignUser({ workspaceId, taskId, userId }, tx = this.prisma) {
    return tx.taskAssignee.create({
      data: {
        workspaceId,
        taskId,
        userId,
      },
      include: {
        user: {
          select: {
            id: true,
            displayName: true,
            email: true,
            avatarUrl: true,
          },
        },
      },
    });
  }

  async unassignUser(arg1, arg2, tx = this.prisma) {
    let taskId;
    let userId;
    let clientTx = tx;

    if (typeof arg1 === 'object' && arg1 !== null) {
      taskId = arg1.taskId;
      userId = arg1.userId;
      if (arg2 && typeof arg2 !== 'string') {
        clientTx = arg2;
      }
    } else {
      taskId = arg1;
      userId = arg2;
    }

    return clientTx.taskAssignee.delete({
      where: {
        taskId_userId: {
          taskId,
          userId,
        },
      },
    });
  }

  /**
   * Lists all subtasks for a task, ordered by position asc, id asc.
   */
  async listSubtasks(workspaceId, taskId, tx = this.prisma) {
    return tx.subtask.findMany({
      where: {
        workspaceId,
        taskId,
      },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
  }

  /**
   * Finds a subtask scoped by workspaceId, taskId, and subtaskId.
   */
  async findSubtask(workspaceId, taskId, subtaskId, tx = this.prisma) {
    return tx.subtask.findFirst({
      where: {
        workspaceId,
        taskId,
        id: subtaskId,
      },
    });
  }

  /**
   * Gets highest position among subtasks for a task.
   */
  async getMaxSubtaskPosition(workspaceId, taskId, tx = this.prisma) {
    const aggregate = await tx.subtask.aggregate({
      where: {
        workspaceId,
        taskId,
      },
      _max: {
        position: true,
      },
    });
    return aggregate._max.position ?? 0;
  }

  /**
   * Creates a subtask scoped by workspaceId and taskId.
   */
  async createSubtask({ workspaceId, taskId, title, position = 0 }, tx = this.prisma) {
    return tx.subtask.create({
      data: {
        workspaceId,
        taskId,
        title,
        position,
      },
    });
  }

  /**
   * Updates a subtask scoped by workspaceId, taskId, and subtaskId.
   */
  async updateSubtask(workspaceId, arg2, arg3, arg4, arg5) {
    let taskId;
    let subtaskId;
    let data;
    let tx = this.prisma;

    if (
      arg5 !== undefined ||
      (typeof arg2 === 'string' && typeof arg3 === 'string' && typeof arg4 === 'object')
    ) {
      taskId = arg2;
      subtaskId = arg3;
      data = arg4;
      tx = arg5 || this.prisma;
    } else {
      subtaskId = arg2;
      data = arg3;
      tx = arg4 || this.prisma;
    }

    return tx.subtask.update({
      where: {
        workspaceId_id: {
          workspaceId,
          id: subtaskId,
        },
        ...(taskId ? { taskId } : {}),
      },
      data,
    });
  }

  /**
   * Deletes a subtask scoped by workspaceId, taskId, and subtaskId.
   */
  async deleteSubtask(workspaceId, taskId, subtaskId, tx = this.prisma) {
    return tx.subtask.delete({
      where: {
        workspaceId_id: {
          workspaceId,
          id: subtaskId,
        },
        taskId,
      },
    });
  }

  /**
   * Lists comments for a task with author profile projection and deterministic ordering.
   */
  async listComments(
    workspaceId,
    taskId,
    { skip = 0, take = 20 } = {},
    tx = this.prisma
  ) {
    return tx.taskComment.findMany({
      where: {
        workspaceId,
        taskId,
      },
      include: {
        author: {
          select: {
            id: true,
            displayName: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip,
      take,
    });
  }

  /**
   * Counts comments for a task.
   */
  async countComments(workspaceId, taskId, tx = this.prisma) {
    return tx.taskComment.count({
      where: {
        workspaceId,
        taskId,
      },
    });
  }

  /**
   * Finds a comment scoped by workspaceId, taskId, and commentId.
   */
  async findComment(workspaceId, taskId, commentId, tx = this.prisma) {
    return tx.taskComment.findFirst({
      where: {
        workspaceId,
        taskId,
        id: commentId,
      },
      include: {
        author: {
          select: {
            id: true,
            displayName: true,
            avatarUrl: true,
          },
        },
      },
    });
  }

  /**
   * Creates a comment scoped by workspaceId, taskId, and authorId.
   */
  async createComment({ workspaceId, taskId, authorId, content }, tx = this.prisma) {
    return tx.taskComment.create({
      data: {
        workspaceId,
        taskId,
        authorId,
        content,
      },
      include: {
        author: {
          select: {
            id: true,
            displayName: true,
            avatarUrl: true,
          },
        },
      },
    });
  }

  /**
   * Updates a comment scoped by workspaceId, taskId, and commentId.
   */
  async updateComment(workspaceId, taskId, commentId, data, tx = this.prisma) {
    return tx.taskComment.update({
      where: {
        id: commentId,
        workspaceId,
        taskId,
      },
      data,
      include: {
        author: {
          select: {
            id: true,
            displayName: true,
            avatarUrl: true,
          },
        },
      },
    });
  }

  /**
   * Deletes a comment scoped by workspaceId, taskId, and commentId.
   */
  async deleteComment(workspaceId, taskId, commentId, tx = this.prisma) {
    return tx.taskComment.delete({
      where: {
        id: commentId,
        workspaceId,
        taskId,
      },
    });
  }

  /**
   * Lists task activities with actor profile projection and chronological ordering (descending).
   */
  async listActivities(
    workspaceId,
    taskId,
    { skip = 0, take = 20 } = {},
    tx = this.prisma
  ) {
    return tx.taskActivity.findMany({
      where: {
        workspaceId,
        taskId,
      },
      include: {
        actor: {
          select: {
            id: true,
            displayName: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }

  /**
   * Counts task activities for a specific task.
   */
  async countActivities(workspaceId, taskId, tx = this.prisma) {
    return tx.taskActivity.count({
      where: {
        workspaceId,
        taskId,
      },
    });
  }

  /**
   * Gets highest position among tasks for a given project and status.
   */
  async getMaxTaskPosition(workspaceId, projectId, status, tx = this.prisma) {
    const aggregate = await tx.task.aggregate({
      where: {
        workspaceId,
        projectId,
        status,
      },
      _max: {
        position: true,
      },
    });
    return aggregate._max.position ?? 0;
  }

  /**
   * Lists all tasks in a project for a specific status, ordered deterministically.
   */
  async listTasksByStatus(workspaceId, projectId, status, tx = this.prisma) {
    return tx.task.findMany({
      where: {
        workspaceId,
        projectId,
        status,
      },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  /**
   * Atomically batch updates positions for multiple tasks sequentially with explicit tenant scoping.
   */
  async batchUpdateTaskPositions(
    updates,
    tx = this.prisma,
    workspaceId = null,
    projectId = null
  ) {
    const sorted = [...updates].sort((a, b) => a.id.localeCompare(b.id));
    const results = [];
    for (const { id, position } of sorted) {
      if (workspaceId && projectId) {
        const res = await tx.task.updateMany({
          where: { id, workspaceId, projectId },
          data: { position },
        });
        results.push(res);
      } else {
        const res = await tx.task.update({
          where: { id },
          data: { position },
        });
        results.push(res);
      }
    }
    return results;
  }
}

export const taskRepository = new TaskRepository();
export default taskRepository;

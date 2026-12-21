import { Router } from 'express';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { getPrismaClient } from '../../database/prisma.js';
import { sanitizeActivityMetadata, toTaskDTO } from '../tasks/task.dto.js';
import { validateQuery } from '../tasks/task.validation.js';
import AppError from '../../utils/AppError.js';
import env from '../../config/env.js';

export const dashboardRouter = Router({ mergeParams: true });

const readLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => req.user?.id || req.ip || 'unknown-client',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many dashboard requests. Please try again shortly.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

const myTasksQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  scope: z.enum(['assigned', 'reported', 'all']).default('assigned'),
  status: z.enum(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'CANCELLED']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  projectId: z.string().uuid({ message: 'Invalid project ID format' }).optional(),
  search: z.string().trim().max(200).optional(),
  overdue: z
    .enum(['true', 'false'])
    .optional()
    .transform(v => (v === 'true' ? true : v === 'false' ? false : undefined)),
  sortBy: z.enum(['dueDate', 'updatedAt', 'createdAt', 'priority']).default('dueDate'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
});

const SAFE_USER_SELECT = Object.freeze({
  id: true,
  email: true,
  displayName: true,
  avatarUrl: true,
});

const getAuthorizedProjectIds = async (prisma, workspaceId, userId, workspaceRole) => {
  const isWsAdmin = workspaceRole === 'OWNER' || workspaceRole === 'ADMIN';
  if (isWsAdmin) {
    const rows = await prisma.project.findMany({
      where: { workspaceId },
      select: { id: true },
    });
    return rows.map(r => r.id);
  }
  const rows = await prisma.projectMember.findMany({
    where: { workspaceId, userId },
    select: { projectId: true },
  });
  return rows.map(r => r.projectId);
};

// GET /api/v1/workspaces/:workspaceId/dashboard
dashboardRouter.get('/dashboard', readLimiter, async (req, res, next) => {
  try {
    const { workspaceId } = req.params;
    const userId = req.user.id;
    const workspaceRole = req.workspaceMember.role;
    const prisma = getPrismaClient();

    const authorizedProjectIds = await getAuthorizedProjectIds(
      prisma,
      workspaceId,
      userId,
      workspaceRole
    );

    const now = new Date();

    const [memberCount, projectGroups, recentProjects] = await Promise.all([
      prisma.workspaceMember.count({ where: { workspaceId } }),
      authorizedProjectIds.length > 0
        ? prisma.project.groupBy({
            by: ['status'],
            where: { workspaceId, id: { in: authorizedProjectIds } },
            _count: { _all: true },
          })
        : [],
      authorizedProjectIds.length > 0
        ? prisma.project.findMany({
            where: { workspaceId, id: { in: authorizedProjectIds } },
            orderBy: { updatedAt: 'desc' },
            take: 6,
            include: {
              _count: {
                select: {
                  members: true,
                  tasks: true,
                },
              },
            },
          })
        : [],
    ]);

    const projectsByStatus = { ACTIVE: 0, COMPLETED: 0, ARCHIVED: 0 };
    for (const g of projectGroups) {
      if (projectsByStatus[g.status] !== undefined) {
        projectsByStatus[g.status] = g._count._all;
      }
    }

    const tasksByStatus = {
      TODO: 0,
      IN_PROGRESS: 0,
      IN_REVIEW: 0,
      DONE: 0,
      CANCELLED: 0,
    };
    const tasksByPriority = { LOW: 0, MEDIUM: 0, HIGH: 0, URGENT: 0 };

    let totalTasks = 0;
    let overdueTasks = 0;
    let assignedToMe = 0;
    let upcomingDue = [];
    let recentActivity = [];

    if (authorizedProjectIds.length > 0) {
      const taskScope = { workspaceId, projectId: { in: authorizedProjectIds } };

      const [
        statusGroups,
        priorityGroups,
        overdueCount,
        myAssignedCount,
        dueRows,
        activityRows,
      ] = await Promise.all([
        prisma.task.groupBy({
          by: ['status'],
          where: taskScope,
          _count: { _all: true },
        }),
        prisma.task.groupBy({
          by: ['priority'],
          where: taskScope,
          _count: { _all: true },
        }),
        prisma.task.count({
          where: {
            ...taskScope,
            dueDate: { lt: now },
            status: { notIn: ['DONE', 'CANCELLED'] },
          },
        }),
        prisma.task.count({
          where: {
            ...taskScope,
            status: { notIn: ['DONE', 'CANCELLED'] },
            assignees: { some: { workspaceId, userId } },
          },
        }),
        prisma.task.findMany({
          where: {
            ...taskScope,
            dueDate: { not: null },
            status: { notIn: ['DONE', 'CANCELLED'] },
          },
          orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
          take: 8,
          include: {
            project: { select: { id: true, name: true, key: true, status: true } },
            assignees: { include: { user: { select: SAFE_USER_SELECT } } },
          },
        }),
        prisma.taskActivity.findMany({
          where: {
            workspaceId,
            task: { workspaceId, projectId: { in: authorizedProjectIds } },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 15,
          include: {
            actor: { select: { id: true, displayName: true, avatarUrl: true } },
            task: { select: { id: true, key: true, title: true, projectId: true } },
          },
        }),
      ]);

      for (const g of statusGroups) {
        if (tasksByStatus[g.status] !== undefined) {
          tasksByStatus[g.status] = g._count._all;
          totalTasks += g._count._all;
        }
      }
      for (const g of priorityGroups) {
        if (tasksByPriority[g.priority] !== undefined) {
          tasksByPriority[g.priority] = g._count._all;
        }
      }
      overdueTasks = overdueCount;
      assignedToMe = myAssignedCount;

      upcomingDue = dueRows.map(t => ({
        ...toTaskDTO(t),
        project: t.project,
      }));

      recentActivity = activityRows.map(a => ({
        id: a.id,
        eventType: a.eventType,
        metadata: sanitizeActivityMetadata(a.eventType, a.metadata),
        createdAt: a.createdAt instanceof Date ? a.createdAt.toISOString() : a.createdAt,
        actor: a.actor
          ? {
              id: a.actor.id,
              displayName: a.actor.displayName,
              avatarUrl: a.actor.avatarUrl || null,
            }
          : null,
        task: a.task,
      }));
    }

    return res.status(200).json({
      success: true,
      data: {
        projects: {
          total: authorizedProjectIds.length,
          byStatus: projectsByStatus,
          recent: recentProjects.map(p => ({
            id: p.id,
            workspaceId: p.workspaceId,
            name: p.name,
            key: p.key,
            description: p.description || null,
            status: p.status,
            memberCount: p._count?.members ?? 0,
            taskCount: p._count?.tasks ?? 0,
            updatedAt:
              p.updatedAt instanceof Date ? p.updatedAt.toISOString() : p.updatedAt,
          })),
        },
        tasks: {
          total: totalTasks,
          overdue: overdueTasks,
          assignedToMe,
          byStatus: tasksByStatus,
          byPriority: tasksByPriority,
        },
        members: { total: memberCount },
        upcomingDue,
        recentActivity,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/workspaces/:workspaceId/my-tasks
dashboardRouter.get(
  '/my-tasks',
  readLimiter,
  validateQuery(myTasksQuerySchema),
  async (req, res, next) => {
    try {
      const { workspaceId } = req.params;
      const userId = req.user.id;
      const workspaceRole = req.workspaceMember.role;
      const query = req.validatedQuery || req.query;
      const prisma = getPrismaClient();

      const authorizedProjectIds = await getAuthorizedProjectIds(
        prisma,
        workspaceId,
        userId,
        workspaceRole
      );

      if (authorizedProjectIds.length === 0) {
        return res.status(200).json({
          success: true,
          data: {
            tasks: [],
            pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 1 },
          },
        });
      }

      if (query.projectId && !authorizedProjectIds.includes(query.projectId)) {
        return res.status(200).json({
          success: true,
          data: {
            tasks: [],
            pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 1 },
          },
        });
      }

      const projectScope = query.projectId ? [query.projectId] : authorizedProjectIds;
      const userScope =
        query.scope === 'reported'
          ? { reporterId: userId }
          : query.scope === 'all'
            ? {
                OR: [
                  { reporterId: userId },
                  { assignees: { some: { workspaceId, userId } } },
                ],
              }
            : { assignees: { some: { workspaceId, userId } } };

      const where = {
        AND: [
          { workspaceId, projectId: { in: projectScope } },
          userScope,
          ...(query.status ? [{ status: query.status }] : []),
          ...(query.priority ? [{ priority: query.priority }] : []),
          ...(query.overdue === true
            ? [
                {
                  dueDate: { lt: new Date() },
                  status: query.status || { notIn: ['DONE', 'CANCELLED'] },
                },
              ]
            : []),
          ...(query.search
            ? [
                {
                  OR: [
                    { title: { contains: query.search, mode: 'insensitive' } },
                    { key: { contains: query.search, mode: 'insensitive' } },
                  ],
                },
              ]
            : []),
        ],
      };

      const skip = (query.page - 1) * query.limit;
      const orderBy =
        query.sortBy === 'dueDate'
          ? [
              { dueDate: { sort: query.sortOrder, nulls: 'last' } },
              { updatedAt: 'desc' },
              { id: 'asc' },
            ]
          : [{ [query.sortBy]: query.sortOrder }, { id: 'asc' }];

      const [rows, total] = await Promise.all([
        prisma.task.findMany({
          where,
          include: {
            project: { select: { id: true, name: true, key: true, status: true } },
            reporter: { select: SAFE_USER_SELECT },
            assignees: { include: { user: { select: SAFE_USER_SELECT } } },
            subtasks: {
              select: { id: true, isCompleted: true },
            },
          },
          orderBy,
          skip,
          take: query.limit,
        }),
        prisma.task.count({ where }),
      ]);

      return res.status(200).json({
        success: true,
        data: {
          tasks: rows.map(t => ({
            ...toTaskDTO(t),
            project: t.project,
          })),
          pagination: {
            page: query.page,
            limit: query.limit,
            total,
            totalPages: Math.ceil(total / query.limit) || 1,
          },
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

export default dashboardRouter;

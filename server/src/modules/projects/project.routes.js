import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  createProject,
  listProjects,
  getProject,
  updateProject,
  listProjectMembers,
  addProjectMember,
  updateProjectMemberRole,
  removeProjectMember,
  leaveProject,
  updateProjectStatus,
} from './project.controller.js';
import {
  createProjectSchema,
  updateProjectSchema,
  listProjectsQuerySchema,
  projectParamsSchema,
  projectMemberParamsSchema,
  addProjectMemberSchema,
  updateProjectMemberRoleSchema,
  updateProjectStatusSchema,
  listProjectMembersQuerySchema,
  validateBody,
  validateParams,
  validateQuery,
} from './project.validation.js';
import {
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  requireActiveSession,
} from '../auth/auth.middleware.js';
import { requireWorkspaceMember } from '../workspaces/workspace.middleware.js';
import taskRouter from '../tasks/task.routes.js';
import AppError from '../../utils/AppError.js';
import env from '../../config/env.js';

export const projectRouter = Router({ mergeParams: true });

/**
 * Rate Limiter for Project Creation:
 * 20 creations per 15-minute window per authenticated user or IP.
 */
export const projectCreationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => req.user?.id || req.ip || 'unknown-client',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many project creation requests. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

/**
 * Rate Limiter for Project Mutation (Metadata Update):
 * 60 updates per 15-minute window per authenticated user or IP.
 */
export const projectMutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => req.user?.id || req.ip || 'unknown-client',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many project update requests. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

/**
 * Rate Limiter for Project Membership Mutations:
 * 60 mutations per 15-minute window per authenticated user or IP.
 */
export const projectMemberMutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => req.user?.id || req.ip || 'unknown-client',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many project membership update requests. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

/**
 * Rate Limiter for Project Status Transitions:
 * 30 updates per 15-minute window per authenticated user or IP.
 */
export const projectStatusLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => req.user?.id || req.ip || 'unknown-client',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many project status update requests. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

// ==============================================================================
// Common Workspace Authentication & Membership Middleware
// ==============================================================================
projectRouter.use(
  validateOrigin,
  authenticateToken,
  requireActiveSession,
  requireWorkspaceMember()
);

// ==============================================================================
// Project Core Routes
// ==============================================================================

// POST /api/v1/workspaces/:workspaceId/projects — Create project
projectRouter.post(
  '/',
  requireCsrfHeader,
  projectCreationLimiter,
  validateBody(createProjectSchema),
  createProject
);

// GET /api/v1/workspaces/:workspaceId/projects — List projects
projectRouter.get('/', validateQuery(listProjectsQuerySchema), listProjects);

// GET /api/v1/workspaces/:workspaceId/projects/:projectId — Get project details
projectRouter.get('/:projectId', validateParams(projectParamsSchema), getProject);

// PATCH /api/v1/workspaces/:workspaceId/projects/:projectId — Update metadata
projectRouter.patch(
  '/:projectId',
  requireCsrfHeader,
  projectMutationLimiter,
  validateParams(projectParamsSchema),
  validateBody(updateProjectSchema),
  updateProject
);

// PATCH /api/v1/workspaces/:workspaceId/projects/:projectId/status — Update status
projectRouter.patch(
  '/:projectId/status',
  requireCsrfHeader,
  projectStatusLimiter,
  validateParams(projectParamsSchema),
  validateBody(updateProjectStatusSchema),
  updateProjectStatus
);

// ==============================================================================
// Project Membership Routes
// ==============================================================================

// GET /api/v1/workspaces/:workspaceId/projects/:projectId/members — List members
projectRouter.get(
  '/:projectId/members',
  validateParams(projectParamsSchema),
  validateQuery(listProjectMembersQuerySchema),
  listProjectMembers
);

// POST /api/v1/workspaces/:workspaceId/projects/:projectId/members — Add member
projectRouter.post(
  '/:projectId/members',
  requireCsrfHeader,
  projectMemberMutationLimiter,
  validateParams(projectParamsSchema),
  validateBody(addProjectMemberSchema),
  addProjectMember
);

// POST /api/v1/workspaces/:workspaceId/projects/:projectId/leave — Leave project
projectRouter.post(
  '/:projectId/leave',
  requireCsrfHeader,
  projectMemberMutationLimiter,
  validateParams(projectParamsSchema),
  leaveProject
);

// PATCH /api/v1/workspaces/:workspaceId/projects/:projectId/members/:userId — Update role
projectRouter.patch(
  '/:projectId/members/:userId',
  requireCsrfHeader,
  projectMemberMutationLimiter,
  validateParams(projectMemberParamsSchema),
  validateBody(updateProjectMemberRoleSchema),
  updateProjectMemberRole
);

// DELETE /api/v1/workspaces/:workspaceId/projects/:projectId/members/:userId — Remove member
projectRouter.delete(
  '/:projectId/members/:userId',
  requireCsrfHeader,
  projectMemberMutationLimiter,
  validateParams(projectMemberParamsSchema),
  removeProjectMember
);

// ==============================================================================
// Task Sub-Routes
// ==============================================================================
projectRouter.use('/:projectId/tasks', taskRouter);

export default projectRouter;

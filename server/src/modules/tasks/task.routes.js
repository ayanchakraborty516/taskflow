import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  createTask,
  listTasks,
  getTask,
  updateTask,
  deleteTask,
  listTaskAssignees,
  assignTaskUser,
  unassignTaskUser,
  listSubtasks,
  createSubtask,
  updateSubtask,
  deleteSubtask,
  listComments,
  createComment,
  updateComment,
  deleteComment,
  listTaskActivities,
  reorderTask,
} from './task.controller.js';
import {
  createTaskSchema,
  updateTaskSchema,
  listTasksQuerySchema,
  taskParamsSchema,
  taskProjectParamsSchema,
  taskAssigneeParamsSchema,
  taskSubtaskParamsSchema,
  taskCommentParamsSchema,
  createSubtaskSchema,
  updateSubtaskSchema,
  createCommentSchema,
  updateCommentSchema,
  listCommentsQuerySchema,
  listActivitiesQuerySchema,
  reorderTaskSchema,
  assignUserSchema,
  validateBody,
  validateParams,
  validateQuery,
} from './task.validation.js';
import { requireCsrfHeader } from '../auth/auth.middleware.js';
import attachmentRouter from '../attachments/attachment.routes.js';
import AppError from '../../utils/AppError.js';
import env from '../../config/env.js';

export const taskRouter = Router({ mergeParams: true });

/**
 * Rate Limiter for Task Creation:
 * 60 creations per 15-minute window per authenticated user or IP.
 */
export const taskCreationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => req.user?.id || req.ip || 'unknown-client',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many task creation requests. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

/**
 * Rate Limiter for Task Mutations:
 * 120 updates per 15-minute window per authenticated user or IP.
 */
export const taskMutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => req.user?.id || req.ip || 'unknown-client',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many task update requests. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

// ==============================================================================
// Task Routes
// Base: /api/v1/workspaces/:workspaceId/projects/:projectId/tasks
// ==============================================================================

// POST / — Create task
taskRouter.post(
  '/',
  requireCsrfHeader,
  taskCreationLimiter,
  validateParams(taskProjectParamsSchema),
  validateBody(createTaskSchema),
  createTask
);

// GET / — List tasks within project
taskRouter.get(
  '/',
  validateParams(taskProjectParamsSchema),
  validateQuery(listTasksQuerySchema),
  listTasks
);

// GET /:taskId — Retrieve task details
taskRouter.get('/:taskId', validateParams(taskParamsSchema), getTask);

// PATCH /:taskId — Update task properties
taskRouter.patch(
  '/:taskId',
  requireCsrfHeader,
  taskMutationLimiter,
  validateParams(taskParamsSchema),
  validateBody(updateTaskSchema),
  updateTask
);

// DELETE /:taskId — Delete task (Workspace OWNER/ADMIN or Project LEAD)
taskRouter.delete(
  '/:taskId',
  requireCsrfHeader,
  taskMutationLimiter,
  validateParams(taskParamsSchema),
  deleteTask
);

// PATCH /:taskId/reorder — Reorder task or move across status columns
taskRouter.patch(
  '/:taskId/reorder',
  requireCsrfHeader,
  taskMutationLimiter,
  validateParams(taskParamsSchema),
  validateBody(reorderTaskSchema),
  reorderTask
);

// GET /:taskId/activities — List task activity timeline
taskRouter.get(
  '/:taskId/activities',
  validateParams(taskParamsSchema),
  validateQuery(listActivitiesQuerySchema),
  listTaskActivities
);

// GET /:taskId/assignees — List task assignees
taskRouter.get('/:taskId/assignees', validateParams(taskParamsSchema), listTaskAssignees);

// POST /:taskId/assignees — Assign a user to task
taskRouter.post(
  '/:taskId/assignees',
  requireCsrfHeader,
  taskMutationLimiter,
  validateParams(taskParamsSchema),
  validateBody(assignUserSchema),
  assignTaskUser
);

// DELETE /:taskId/assignees/:userId — Remove assignee from task
taskRouter.delete(
  '/:taskId/assignees/:userId',
  requireCsrfHeader,
  taskMutationLimiter,
  validateParams(taskAssigneeParamsSchema),
  unassignTaskUser
);

// ==============================================================================
// Subtask Routes
// Base: /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/subtasks
// ==============================================================================

// GET /:taskId/subtasks — List subtasks
taskRouter.get('/:taskId/subtasks', validateParams(taskParamsSchema), listSubtasks);

// POST /:taskId/subtasks — Create subtask
taskRouter.post(
  '/:taskId/subtasks',
  requireCsrfHeader,
  taskMutationLimiter,
  validateParams(taskParamsSchema),
  validateBody(createSubtaskSchema),
  createSubtask
);

// PATCH /:taskId/subtasks/:subtaskId — Update subtask
taskRouter.patch(
  '/:taskId/subtasks/:subtaskId',
  requireCsrfHeader,
  taskMutationLimiter,
  validateParams(taskSubtaskParamsSchema),
  validateBody(updateSubtaskSchema),
  updateSubtask
);

// DELETE /:taskId/subtasks/:subtaskId — Delete subtask
taskRouter.delete(
  '/:taskId/subtasks/:subtaskId',
  requireCsrfHeader,
  taskMutationLimiter,
  validateParams(taskSubtaskParamsSchema),
  deleteSubtask
);

// ==============================================================================
// Comment Routes
// Base: /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/comments
// ==============================================================================

// GET /:taskId/comments — List comments
taskRouter.get(
  '/:taskId/comments',
  validateParams(taskParamsSchema),
  validateQuery(listCommentsQuerySchema),
  listComments
);

// POST /:taskId/comments — Create comment
taskRouter.post(
  '/:taskId/comments',
  requireCsrfHeader,
  taskMutationLimiter,
  validateParams(taskParamsSchema),
  validateBody(createCommentSchema),
  createComment
);

// PATCH /:taskId/comments/:commentId — Edit comment
taskRouter.patch(
  '/:taskId/comments/:commentId',
  requireCsrfHeader,
  taskMutationLimiter,
  validateParams(taskCommentParamsSchema),
  validateBody(updateCommentSchema),
  updateComment
);

// DELETE /:taskId/comments/:commentId — Delete/moderate comment
taskRouter.delete(
  '/:taskId/comments/:commentId',
  requireCsrfHeader,
  taskMutationLimiter,
  validateParams(taskCommentParamsSchema),
  deleteComment
);

// ==============================================================================
// Attachment Routes
// Base: /api/v1/workspaces/:workspaceId/projects/:projectId/tasks/:taskId/attachments
// ==============================================================================
taskRouter.use('/:taskId/attachments', attachmentRouter);

export default taskRouter;

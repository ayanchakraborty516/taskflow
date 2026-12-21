import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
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
} from './workspace.controller.js';
import {
  createWorkspaceSchema,
  updateWorkspaceSchema,
  inviteMemberSchema,
  invitationTokenSchema,
  updateMemberRoleSchema,
  transferOwnershipSchema,
  workspaceParamsSchema,
  invitationParamsSchema,
  memberParamsSchema,
  validateBody,
  validateParams,
} from './workspace.validation.js';
import {
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  requireActiveSession,
} from '../auth/auth.middleware.js';
import { requireWorkspaceMember } from './workspace.middleware.js';
import { WorkspacePermissions } from './workspace.policy.js';
import projectRouter from '../projects/project.routes.js';
import notificationRouter from '../notifications/notification.routes.js';
import dashboardRouter from '../dashboard/dashboard.routes.js';
import AppError from '../../utils/AppError.js';
import env from '../../config/env.js';

export const workspaceRouter = Router();

/**
 * Workspace Creation Rate Limiter:
 * Restricts workspace creation to 10 per 15-minute window per authenticated user or IP.
 */
export const workspaceCreationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => req.user?.id || req.ip || 'unknown-client',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many workspace creation requests. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

/**
 * Workspace Mutation Rate Limiter:
 * Restricts metadata updates to 30 per 15-minute window per authenticated user or IP.
 */
export const workspaceMutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => req.user?.id || req.ip || 'unknown-client',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many workspace update requests. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

/**
 * Invitation Issuance & Management Rate Limiter:
 * Restricts invitation actions to 20 per 15-minute window.
 */
export const invitationIssuanceLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => req.user?.id || req.ip || 'unknown-client',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many invitation requests. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

/**
 * Invitation Response Rate Limiter:
 * Restricts accept/decline actions to 30 per 15-minute window.
 */
export const invitationResponseLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => req.user?.id || req.ip || 'unknown-client',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many invitation responses. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

/**
 * Member Mutation Rate Limiter:
 * Restricts member role updates, removals, leave, and transfer to 30 per 15-minute window.
 */
export const memberMutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => req.user?.id || req.ip || 'unknown-client',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many member management requests. Please try again in 15 minutes.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

// ==============================================================================
// 1. Root Workspace Routes
// ==============================================================================

// POST /api/v1/workspaces — Create a new workspace
workspaceRouter.post(
  '/',
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  requireActiveSession,
  workspaceCreationLimiter,
  validateBody(createWorkspaceSchema),
  createWorkspace
);

// GET /api/v1/workspaces — List all workspaces for the authenticated user
workspaceRouter.get(
  '/',
  validateOrigin,
  authenticateToken,
  requireActiveSession,
  listWorkspaces
);

// ==============================================================================
// 2. Global Invitation Routes (Invitee is authenticated but not yet a workspace member)
// NOTE: Must precede parameterized /:workspaceId routes
// ==============================================================================

// POST /api/v1/workspaces/invitations/accept — Accept workspace invitation
workspaceRouter.post(
  '/invitations/accept',
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  requireActiveSession,
  invitationResponseLimiter,
  validateBody(invitationTokenSchema),
  acceptInvitation
);

// POST /api/v1/workspaces/invitations/decline — Decline workspace invitation
workspaceRouter.post(
  '/invitations/decline',
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  requireActiveSession,
  invitationResponseLimiter,
  validateBody(invitationTokenSchema),
  declineInvitation
);

// ==============================================================================
// 3. Workspace-Scoped Metadata & Membership Routes
// ==============================================================================

// GET /api/v1/workspaces/:workspaceId — Get workspace details
workspaceRouter.get(
  '/:workspaceId',
  validateOrigin,
  authenticateToken,
  requireActiveSession,
  validateParams(workspaceParamsSchema),
  requireWorkspaceMember(WorkspacePermissions.WORKSPACE_READ),
  getWorkspace
);

// PATCH /api/v1/workspaces/:workspaceId — Update workspace metadata (name only)
workspaceRouter.patch(
  '/:workspaceId',
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  requireActiveSession,
  validateParams(workspaceParamsSchema),
  requireWorkspaceMember(WorkspacePermissions.WORKSPACE_UPDATE),
  workspaceMutationLimiter,
  validateBody(updateWorkspaceSchema),
  updateWorkspace
);

// POST /api/v1/workspaces/:workspaceId/leave — Voluntarily leave workspace
workspaceRouter.post(
  '/:workspaceId/leave',
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  requireActiveSession,
  validateParams(workspaceParamsSchema),
  requireWorkspaceMember(WorkspacePermissions.WORKSPACE_LEAVE),
  memberMutationLimiter,
  leaveWorkspace
);

// POST /api/v1/workspaces/:workspaceId/transfer-ownership — Transfer ownership
workspaceRouter.post(
  '/:workspaceId/transfer-ownership',
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  requireActiveSession,
  validateParams(workspaceParamsSchema),
  requireWorkspaceMember(WorkspacePermissions.WORKSPACE_TRANSFER),
  memberMutationLimiter,
  validateBody(transferOwnershipSchema),
  transferOwnership
);

// ==============================================================================
// 4. Workspace Member Management Routes
// ==============================================================================

// GET /api/v1/workspaces/:workspaceId/members — List workspace members
workspaceRouter.get(
  '/:workspaceId/members',
  validateOrigin,
  authenticateToken,
  requireActiveSession,
  validateParams(workspaceParamsSchema),
  requireWorkspaceMember(WorkspacePermissions.MEMBER_LIST),
  listMembers
);

// PATCH /api/v1/workspaces/:workspaceId/members/:userId — Update member role
workspaceRouter.patch(
  '/:workspaceId/members/:userId',
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  requireActiveSession,
  validateParams(memberParamsSchema),
  requireWorkspaceMember(WorkspacePermissions.MEMBER_UPDATE_ROLE),
  memberMutationLimiter,
  validateBody(updateMemberRoleSchema),
  updateMemberRole
);

// DELETE /api/v1/workspaces/:workspaceId/members/:userId — Remove member
workspaceRouter.delete(
  '/:workspaceId/members/:userId',
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  requireActiveSession,
  validateParams(memberParamsSchema),
  requireWorkspaceMember(WorkspacePermissions.MEMBER_REMOVE),
  memberMutationLimiter,
  removeMember
);

// ==============================================================================
// 5. Workspace Invitation Management Routes
// ==============================================================================

// POST /api/v1/workspaces/:workspaceId/invitations — Issue workspace invitation
workspaceRouter.post(
  '/:workspaceId/invitations',
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  requireActiveSession,
  validateParams(workspaceParamsSchema),
  requireWorkspaceMember(WorkspacePermissions.INVITATION_CREATE),
  invitationIssuanceLimiter,
  validateBody(inviteMemberSchema),
  inviteMember
);

// GET /api/v1/workspaces/:workspaceId/invitations — List pending workspace invitations
workspaceRouter.get(
  '/:workspaceId/invitations',
  validateOrigin,
  authenticateToken,
  requireActiveSession,
  validateParams(workspaceParamsSchema),
  requireWorkspaceMember(WorkspacePermissions.INVITATION_LIST),
  listInvitations
);

// DELETE /api/v1/workspaces/:workspaceId/invitations/:invitationId — Revoke invitation
workspaceRouter.delete(
  '/:workspaceId/invitations/:invitationId',
  validateOrigin,
  requireCsrfHeader,
  authenticateToken,
  requireActiveSession,
  validateParams(invitationParamsSchema),
  requireWorkspaceMember(WorkspacePermissions.INVITATION_REVOKE),
  invitationIssuanceLimiter,
  revokeInvitation
);

// ==============================================================================
// 6. Dashboard, My Tasks, Notifications & Project Sub-Routes
// ==============================================================================
workspaceRouter.use(
  '/:workspaceId/dashboard',
  validateOrigin,
  authenticateToken,
  requireActiveSession,
  validateParams(workspaceParamsSchema),
  requireWorkspaceMember(),
  (req, res, next) => {
    req.url = '/dashboard' + (req.url === '/' ? '' : req.url);
    return dashboardRouter(req, res, next);
  }
);

workspaceRouter.use(
  '/:workspaceId/my-tasks',
  validateOrigin,
  authenticateToken,
  requireActiveSession,
  validateParams(workspaceParamsSchema),
  requireWorkspaceMember(),
  (req, res, next) => {
    req.url = '/my-tasks' + (req.url === '/' ? '' : req.url);
    return dashboardRouter(req, res, next);
  }
);

workspaceRouter.use(
  '/:workspaceId/notifications',
  validateOrigin,
  authenticateToken,
  requireActiveSession,
  validateParams(workspaceParamsSchema),
  requireWorkspaceMember(),
  notificationRouter
);

workspaceRouter.use(
  '/:workspaceId/projects',
  validateParams(workspaceParamsSchema),
  projectRouter
);

export default workspaceRouter;

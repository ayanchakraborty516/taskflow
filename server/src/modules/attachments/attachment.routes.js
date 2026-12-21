import crypto from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import { Router } from 'express';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { getPrismaClient } from '../../database/prisma.js';
import { executeTransaction } from '../../database/transaction.js';
import { requireCsrfHeader } from '../auth/auth.middleware.js';
import { validateParams } from '../tasks/task.validation.js';
import {
  canViewTasks,
  assertCanCreateTask,
  assertCanDeleteTask,
} from '../tasks/task.policy.js';
import storageAdapter from './storage.adapter.js';
import { emitProjectEvent } from '../../realtime/socket.js';
import AppError from '../../utils/AppError.js';
import env from '../../config/env.js';
import logger from '../../config/logger.js';

export const attachmentRouter = Router({ mergeParams: true });

const attachmentParamsSchema = z.object({
  workspaceId: z.string().uuid({ message: 'Invalid workspace ID format' }),
  projectId: z.string().uuid({ message: 'Invalid project ID format' }),
  taskId: z.string().uuid({ message: 'Invalid task ID format' }),
  attachmentId: z.string().uuid({ message: 'Invalid attachment ID format' }),
});

const taskOnlyParamsSchema = z.object({
  workspaceId: z.string().uuid({ message: 'Invalid workspace ID format' }),
  projectId: z.string().uuid({ message: 'Invalid project ID format' }),
  taskId: z.string().uuid({ message: 'Invalid task ID format' }),
});

// Strict allowlist (explicitly excludes HTML, SVG, JS, and executables to eliminate stored XSS)
const ALLOWED_MIME_TYPES = new Map([
  ['image/png', ['.png']],
  ['image/jpeg', ['.jpg', '.jpeg']],
  ['image/webp', ['.webp']],
  ['image/gif', ['.gif']],
  ['application/pdf', ['.pdf']],
  ['text/plain', ['.txt', '.log']],
  ['text/csv', ['.csv']],
  ['text/markdown', ['.md']],
  ['application/json', ['.json']],
  ['application/zip', ['.zip']],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', ['.docx']],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ['.xlsx']],
]);

const matchesMagicBytes = (mimeType, buffer) => {
  if (!buffer || buffer.length === 0) return false;
  switch (mimeType) {
    case 'image/png':
      return (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47
      );
    case 'image/jpeg':
      return (
        buffer.length >= 3 &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff
      );
    case 'image/gif':
      return buffer.length >= 6 && buffer.subarray(0, 4).toString('ascii') === 'GIF8';
    case 'image/webp':
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'application/pdf':
      return buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === '%PDF';
    case 'application/zip':
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
      return (
        buffer.length >= 4 &&
        buffer[0] === 0x50 &&
        buffer[1] === 0x4b &&
        (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07)
      );
    case 'text/plain':
    case 'text/csv':
    case 'text/markdown':
    case 'application/json':
      return !buffer.includes(0x00);
    default:
      return false;
  }
};

export const sanitizeFileName = rawName => {
  const base = path.basename(String(rawName || 'file'));
  // Strip control characters, quotes, and path-unsafe characters without control-regex lint violation
  const noCtrl = Array.from(base)
    .map(ch => {
      const code = ch.charCodeAt(0);
      return code <= 0x1f || code === 0x7f ? '_' : ch;
    })
    .join('');
  const cleaned = noCtrl
    .replace(/["\\/:*?<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'attachment').slice(0, 180);
};

const toAttachmentDTO = attachment => ({
  id: attachment.id,
  taskId: attachment.taskId,
  fileName: attachment.fileName,
  mimeType: attachment.mimeType,
  fileSize: attachment.fileSize,
  uploaderId: attachment.uploaderId,
  uploader: attachment.uploader
    ? {
        id: attachment.uploader.id,
        displayName: attachment.uploader.displayName,
        avatarUrl: attachment.uploader.avatarUrl || null,
      }
    : undefined,
  createdAt:
    attachment.createdAt instanceof Date
      ? attachment.createdAt.toISOString()
      : attachment.createdAt,
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_ATTACHMENT_BYTES,
    files: 1,
  },
});

const attachmentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  keyGenerator: req => req.user?.id || req.ip || 'unknown-client',
  handler: (_req, _res, next) => {
    next(
      new AppError(
        'Too many attachment requests. Please try again shortly.',
        429,
        'RATE_LIMIT_EXCEEDED'
      )
    );
  },
  skip: () => env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

// GET /:taskId/attachments
attachmentRouter.get(
  '/',
  validateParams(taskOnlyParamsSchema),
  async (req, res, next) => {
    try {
      const { workspaceId, projectId, taskId } = req.params;
      const userId = req.user.id;
      const workspaceRole = req.workspaceMember.role;
      const prisma = getPrismaClient();

      const project = await prisma.project.findFirst({
        where: { workspaceId, id: projectId },
        select: { id: true },
      });
      if (!project) throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');

      const isWsAdmin = ['OWNER', 'ADMIN'].includes(workspaceRole);
      const projMember = isWsAdmin
        ? null
        : await prisma.projectMember.findFirst({
            where: { workspaceId, projectId, userId },
            select: { role: true },
          });
      if (!canViewTasks(workspaceRole, projMember?.role)) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const task = await prisma.task.findFirst({
        where: { workspaceId, projectId, id: taskId },
        select: { id: true },
      });
      if (!task) throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');

      const rows = await prisma.attachment.findMany({
        where: { workspaceId, taskId },
        include: {
          uploader: { select: { id: true, displayName: true, avatarUrl: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });

      res.status(200).json({ success: true, data: rows.map(toAttachmentDTO) });
    } catch (err) {
      next(err);
    }
  }
);

// POST /:taskId/attachments
attachmentRouter.post(
  '/',
  requireCsrfHeader,
  attachmentLimiter,
  validateParams(taskOnlyParamsSchema),
  upload.single('file'),
  async (req, res, next) => {
    let storedKey = null;
    try {
      const { workspaceId, projectId, taskId } = req.params;
      const userId = req.user.id;
      const file = req.file;

      if (!file || !file.buffer || file.size <= 0) {
        throw AppError.badRequest('A non-empty file is required.', 'FILE_REQUIRED');
      }

      const safeFileName = sanitizeFileName(file.originalname);
      const ext = path.extname(safeFileName).toLowerCase();
      const allowedExts = ALLOWED_MIME_TYPES.get(file.mimetype);
      if (!allowedExts || !allowedExts.includes(ext)) {
        throw AppError.badRequest(
          'Unsupported or unsafe file type. Allowed: PNG, JPEG, WebP, GIF, PDF, TXT, CSV, MD, JSON, ZIP, DOCX, XLSX.',
          'UNSUPPORTED_FILE_TYPE'
        );
      }

      if (!matchesMagicBytes(file.mimetype, file.buffer)) {
        throw AppError.badRequest(
          'File content does not match the declared file type.',
          'INVALID_FILE_SIGNATURE'
        );
      }

      const storageKey = `${crypto.randomUUID()}${ext}`;
      const prisma = getPrismaClient();

      // Pre-upload authorization, lifecycle & existence check (no open DB transaction during S3/blob I/O)
      const preProject = await prisma.project.findFirst({
        where: { workspaceId, id: projectId },
        select: { id: true, status: true },
      });
      if (!preProject) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const preWsMember = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId } },
        select: { role: true },
      });
      if (!preWsMember) {
        throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
      }

      const preProjMember = await prisma.projectMember.findFirst({
        where: { workspaceId, projectId, userId },
        select: { role: true },
      });
      assertCanCreateTask(preWsMember.role, preProjMember?.role || null);

      if (preProject.status === 'ARCHIVED') {
        throw AppError.badRequest(
          'Cannot upload attachments to an archived project.',
          'PROJECT_ARCHIVED'
        );
      }
      if (preProject.status === 'COMPLETED') {
        throw AppError.badRequest(
          'Cannot upload attachments to a completed project.',
          'PROJECT_COMPLETED'
        );
      }

      const preTask = await prisma.task.findFirst({
        where: { workspaceId, projectId, id: taskId },
        select: { id: true },
      });
      if (!preTask) {
        throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
      }

      // Upload blob outside any PostgreSQL transaction so row locks are never held during network I/O
      await storageAdapter.putObject({
        storageKey,
        buffer: file.buffer,
        mimeType: file.mimetype,
      });
      storedKey = storageKey;

      const created = await executeTransaction(async tx => {
        const wsRows = await tx.$queryRaw`
          SELECT id FROM "workspaces" WHERE id = ${workspaceId}::uuid FOR KEY SHARE
        `;
        if (!wsRows?.length) {
          throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
        }

        const projectRows = await tx.$queryRaw`
          SELECT id, status FROM "projects"
          WHERE "workspace_id" = ${workspaceId}::uuid AND id = ${projectId}::uuid
          FOR UPDATE
        `;
        if (!projectRows?.length) {
          throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
        }

        const wsMembers = await tx.$queryRaw`
          SELECT role FROM "workspace_members"
          WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${userId}::uuid
          FOR UPDATE
        `;
        if (!wsMembers?.length) {
          throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
        }
        const wsRole = wsMembers[0].role;

        const pmRows = await tx.$queryRaw`
          SELECT role FROM "project_members"
          WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "user_id" = ${userId}::uuid
          FOR UPDATE
        `;
        const projRole = pmRows?.[0]?.role || null;

        // Revalidate authorization, lifecycle, and task existence under row locks
        assertCanCreateTask(wsRole, projRole);

        if (projectRows[0].status === 'ARCHIVED') {
          throw AppError.badRequest(
            'Cannot upload attachments to an archived project.',
            'PROJECT_ARCHIVED'
          );
        }
        if (projectRows[0].status === 'COMPLETED') {
          throw AppError.badRequest(
            'Cannot upload attachments to a completed project.',
            'PROJECT_COMPLETED'
          );
        }

        const taskRows = await tx.$queryRaw`
          SELECT id FROM "tasks"
          WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND id = ${taskId}::uuid
          FOR UPDATE
        `;
        if (!taskRows?.length) {
          throw AppError.notFound('Task not found.', 'TASK_NOT_FOUND');
        }

        const record = await tx.attachment.create({
          data: {
            workspaceId,
            taskId,
            uploaderId: userId,
            fileName: safeFileName,
            mimeType: file.mimetype,
            fileSize: file.size,
            storageKey,
          },
          include: {
            uploader: { select: { id: true, displayName: true, avatarUrl: true } },
          },
        });

        await tx.taskActivity.create({
          data: {
            workspaceId,
            taskId,
            actorId: userId,
            eventType: 'ATTACHMENT_UPLOADED',
            metadata: { attachmentId: record.id, fileName: safeFileName },
          },
        });

        return record;
      });

      const dto = toAttachmentDTO(created);
      emitProjectEvent(projectId, 'attachment:updated', {
        taskId,
        action: 'uploaded',
        attachment: dto,
      });
      res.status(201).json({ success: true, data: dto });
    } catch (err) {
      if (storedKey) {
        await storageAdapter.deleteObject({ storageKey: storedKey }).catch(cleanErr => {
          logger.warn(
            { err: cleanErr.message },
            'Failed to rollback stored attachment blob'
          );
        });
      }
      next(err);
    }
  }
);

// GET /:taskId/attachments/:attachmentId/download
attachmentRouter.get(
  '/:attachmentId/download',
  validateParams(attachmentParamsSchema),
  async (req, res, next) => {
    try {
      const { workspaceId, projectId, taskId, attachmentId } = req.params;
      const userId = req.user.id;
      const workspaceRole = req.workspaceMember.role;
      const prisma = getPrismaClient();

      const project = await prisma.project.findFirst({
        where: { workspaceId, id: projectId },
        select: { id: true },
      });
      if (!project) throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');

      const isWsAdmin = ['OWNER', 'ADMIN'].includes(workspaceRole);
      const projMember = isWsAdmin
        ? null
        : await prisma.projectMember.findFirst({
            where: { workspaceId, projectId, userId },
            select: { role: true },
          });
      if (!canViewTasks(workspaceRole, projMember?.role)) {
        throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
      }

      const record = await prisma.attachment.findFirst({
        where: {
          id: attachmentId,
          workspaceId,
          taskId,
          task: { workspaceId, projectId },
        },
      });
      if (!record) {
        throw AppError.notFound('Attachment not found.', 'ATTACHMENT_NOT_FOUND');
      }

      const buffer = await storageAdapter.getObject({ storageKey: record.storageKey });
      const safeDownloadName = sanitizeFileName(record.fileName).replace(/"/g, '_');

      res.setHeader('Content-Type', record.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', 'sandbox');
      res.setHeader('Content-Length', String(buffer.length));
      return res.status(200).send(buffer);
    } catch (err) {
      next(err);
    }
  }
);

// DELETE /:taskId/attachments/:attachmentId
attachmentRouter.delete(
  '/:attachmentId',
  requireCsrfHeader,
  attachmentLimiter,
  validateParams(attachmentParamsSchema),
  async (req, res, next) => {
    try {
      const { workspaceId, projectId, taskId, attachmentId } = req.params;
      const userId = req.user.id;

      const deleted = await executeTransaction(async tx => {
        const wsRows = await tx.$queryRaw`
          SELECT id FROM "workspaces" WHERE id = ${workspaceId}::uuid FOR KEY SHARE
        `;
        if (!wsRows?.length) {
          throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
        }

        const projectRows = await tx.$queryRaw`
          SELECT id, status FROM "projects"
          WHERE "workspace_id" = ${workspaceId}::uuid AND id = ${projectId}::uuid
          FOR UPDATE
        `;
        if (!projectRows?.length) {
          throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
        }

        const wsMembers = await tx.$queryRaw`
          SELECT role FROM "workspace_members"
          WHERE "workspace_id" = ${workspaceId}::uuid AND "user_id" = ${userId}::uuid
          FOR UPDATE
        `;
        if (!wsMembers?.length) {
          throw AppError.notFound('Workspace not found.', 'WORKSPACE_NOT_FOUND');
        }
        const wsRole = wsMembers[0].role;

        const pmRows = await tx.$queryRaw`
          SELECT role FROM "project_members"
          WHERE "workspace_id" = ${workspaceId}::uuid AND "project_id" = ${projectId}::uuid AND "user_id" = ${userId}::uuid
          FOR UPDATE
        `;
        const projRole = pmRows?.[0]?.role || null;

        if (!canViewTasks(wsRole, projRole)) {
          throw AppError.notFound('Project not found.', 'PROJECT_NOT_FOUND');
        }

        if (projectRows[0].status === 'ARCHIVED') {
          throw AppError.badRequest(
            'Cannot delete attachments in an archived project.',
            'PROJECT_ARCHIVED'
          );
        }
        if (projectRows[0].status === 'COMPLETED') {
          throw AppError.badRequest(
            'Cannot delete attachments in a completed project.',
            'PROJECT_COMPLETED'
          );
        }

        const record = await tx.attachment.findFirst({
          where: {
            id: attachmentId,
            workspaceId,
            taskId,
            task: { workspaceId, projectId },
          },
        });
        if (!record) {
          throw AppError.notFound('Attachment not found.', 'ATTACHMENT_NOT_FOUND');
        }

        if (record.uploaderId !== userId) {
          assertCanDeleteTask(wsRole, projRole);
        }

        await tx.attachment.delete({ where: { id: record.id } });
        await tx.taskActivity.create({
          data: {
            workspaceId,
            taskId,
            actorId: userId,
            eventType: 'ATTACHMENT_DELETED',
            metadata: { attachmentId: record.id, fileName: record.fileName },
          },
        });

        return record;
      });

      await storageAdapter
        .deleteObject({ storageKey: deleted.storageKey })
        .catch(cleanErr => {
          logger.warn(
            { err: cleanErr.message, attachmentId },
            'Failed to delete attachment blob post-commit'
          );
        });

      emitProjectEvent(projectId, 'attachment:updated', {
        taskId,
        action: 'deleted',
        attachmentId,
      });

      res
        .status(200)
        .json({ success: true, data: { deletedAttachmentId: attachmentId } });
    } catch (err) {
      next(err);
    }
  }
);

export default attachmentRouter;

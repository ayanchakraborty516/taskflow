import { describe, it, expect } from 'vitest';
import {
  toTaskDTO,
  toTaskAssigneeDTO,
  toSubtaskDTO,
  toTaskCommentDTO,
} from '../../../src/modules/tasks/task.dto.js';

describe('Unit: Task & Assignee DTO Mappers', () => {
  describe('toTaskAssigneeDTO', () => {
    it('returns null for nullish input', () => {
      expect(toTaskAssigneeDTO(null)).toBeNull();
      expect(toTaskAssigneeDTO(undefined)).toBeNull();
    });

    it('sanitizes and projects assignee with user relation and ISO timestamp', () => {
      const now = new Date('2026-11-20T10:00:00.000Z');
      const rawAssignee = {
        workspaceId: 'ws-123',
        taskId: 'task-123',
        userId: 'user-123',
        assignedAt: now,
        internalMetadata: 'sensitive',
        user: {
          id: 'user-123',
          displayName: 'Jane Doe',
          email: 'jane@example.com',
          avatarUrl: 'https://example.com/avatar.png',
          passwordHash: 'hash',
        },
      };

      const dto = toTaskAssigneeDTO(rawAssignee);
      expect(dto).toEqual({
        userId: 'user-123',
        displayName: 'Jane Doe',
        email: 'jane@example.com',
        avatarUrl: 'https://example.com/avatar.png',
        assignedAt: '2026-11-20T10:00:00.000Z',
      });
      expect(dto.internalMetadata).toBeUndefined();
      expect(dto.passwordHash).toBeUndefined();
    });
  });

  describe('toTaskDTO', () => {
    it('returns null for nullish input', () => {
      expect(toTaskDTO(null)).toBeNull();
      expect(toTaskDTO(undefined)).toBeNull();
    });

    it('correctly maps task and nested assignees', () => {
      const createdAt = new Date('2026-11-20T08:00:00.000Z');
      const updatedAt = new Date('2026-11-20T09:00:00.000Z');
      const dueDate = new Date('2026-12-01T12:00:00.000Z');

      const rawTask = {
        id: 'task-uuid',
        workspaceId: 'ws-uuid',
        projectId: 'proj-uuid',
        taskNumber: 42,
        key: 'PROJ-42',
        title: 'Complete Phase 5.3B',
        description: 'Implement multi-user assignment',
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        reporterId: 'reporter-uuid',
        dueDate,
        position: 0,
        createdAt,
        updatedAt,
        reporter: {
          id: 'reporter-uuid',
          email: 'reporter@example.com',
          displayName: 'Reporter Bob',
          avatarUrl: null,
          passwordHash: 'secret',
        },
        assignees: [
          {
            userId: 'user-1',
            assignedAt: createdAt,
            user: {
              id: 'user-1',
              displayName: 'Worker One',
              email: 'w1@example.com',
              avatarUrl: null,
            },
          },
        ],
      };

      const dto = toTaskDTO(rawTask);
      expect(dto.id).toBe('task-uuid');
      expect(dto.key).toBe('PROJ-42');
      expect(dto.taskNumber).toBe(42);
      expect(dto.dueDate).toBe('2026-12-01T12:00:00.000Z');
      expect(dto.createdAt).toBe('2026-11-20T08:00:00.000Z');
      expect(dto.updatedAt).toBe('2026-11-20T09:00:00.000Z');
      expect(dto.reporter.displayName).toBe('Reporter Bob');
      expect(dto.reporter.passwordHash).toBeUndefined();
      expect(dto.assignees).toHaveLength(1);
      expect(dto.assignees[0].displayName).toBe('Worker One');
    });
  });

  describe('toSubtaskDTO', () => {
    it('returns null for nullish input', () => {
      expect(toSubtaskDTO(null)).toBeNull();
      expect(toSubtaskDTO(undefined)).toBeNull();
    });

    it('correctly maps and sanitizes subtask record', () => {
      const now = new Date('2026-11-23T10:00:00.000Z');
      const raw = {
        id: 'subtask-uuid',
        workspaceId: 'ws-uuid',
        taskId: 'task-uuid',
        title: 'Checklist Item',
        isCompleted: true,
        position: 1000,
        createdAt: now,
        updatedAt: now,
        internalDbField: 'secret',
      };

      const dto = toSubtaskDTO(raw);
      expect(dto).toEqual({
        id: 'subtask-uuid',
        workspaceId: 'ws-uuid',
        taskId: 'task-uuid',
        title: 'Checklist Item',
        isCompleted: true,
        position: 1000,
        createdAt: '2026-11-23T10:00:00.000Z',
        updatedAt: '2026-11-23T10:00:00.000Z',
      });
      expect(dto.internalDbField).toBeUndefined();
    });
  });

  describe('toTaskCommentDTO', () => {
    it('returns null for nullish input', () => {
      expect(toTaskCommentDTO(null)).toBeNull();
      expect(toTaskCommentDTO(undefined)).toBeNull();
    });

    it('correctly maps comment and strips sensitive author details', () => {
      const now = new Date('2026-11-23T10:00:00.000Z');
      const raw = {
        id: 'comment-uuid',
        workspaceId: 'ws-uuid',
        taskId: 'task-uuid',
        authorId: 'author-uuid',
        content: 'This is a clean plain-text comment.',
        createdAt: now,
        updatedAt: now,
        author: {
          id: 'author-uuid',
          displayName: 'Comment Author',
          email: 'author@example.com',
          passwordHash: 'secret-hash',
          avatarUrl: 'https://example.com/avatar.png',
        },
      };

      const dto = toTaskCommentDTO(raw);
      expect(dto).toEqual({
        id: 'comment-uuid',
        workspaceId: 'ws-uuid',
        taskId: 'task-uuid',
        authorId: 'author-uuid',
        content: 'This is a clean plain-text comment.',
        author: {
          id: 'author-uuid',
          displayName: 'Comment Author',
          avatarUrl: 'https://example.com/avatar.png',
        },
        createdAt: '2026-11-23T10:00:00.000Z',
        updatedAt: '2026-11-23T10:00:00.000Z',
      });
      // Verify email and passwordHash were stripped
      expect(dto.author.email).toBeUndefined();
      expect(dto.author.passwordHash).toBeUndefined();
    });
  });
});

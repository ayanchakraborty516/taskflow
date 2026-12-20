import { describe, it, expect } from 'vitest';
import {
  toTaskActivityDTO,
  sanitizeActivityMetadata,
} from '../../../src/modules/tasks/task.dto.js';

describe('Unit: Task Activity DTO & Metadata Security', () => {
  it('returns null when activity is null or undefined', () => {
    expect(toTaskActivityDTO(null)).toBeNull();
    expect(toTaskActivityDTO(undefined)).toBeNull();
  });

  describe('sanitizeActivityMetadata', () => {
    it('sanitizes STATUS_CHANGED metadata to only from and to', () => {
      const raw = {
        from: 'TODO',
        to: 'IN_PROGRESS',
        extra: 'leak',
        passwordHash: 'secret',
      };
      const sanitized = sanitizeActivityMetadata('STATUS_CHANGED', raw);
      expect(sanitized).toEqual({ from: 'TODO', to: 'IN_PROGRESS' });
      expect(sanitized.extra).toBeUndefined();
      expect(sanitized.passwordHash).toBeUndefined();
    });

    it('sanitizes PRIORITY_CHANGED metadata to only from and to', () => {
      const raw = { from: 'LOW', to: 'URGENT', internalNote: 'confidential' };
      const sanitized = sanitizeActivityMetadata('PRIORITY_CHANGED', raw);
      expect(sanitized).toEqual({ from: 'LOW', to: 'URGENT' });
    });

    it('sanitizes UPDATED metadata for fields array', () => {
      const raw = { fields: ['title', 'description'], extraStuff: 'stripped' };
      const sanitized = sanitizeActivityMetadata('UPDATED', raw);
      expect(sanitized).toEqual({ fields: ['title', 'description'] });
    });

    it('sanitizes UPDATED metadata for subtasks', () => {
      const raw = {
        action: 'UPDATE_SUBTASK',
        subtaskId: 'sub-1',
        isCompleted: true,
        extra: 'ignore',
      };
      const sanitized = sanitizeActivityMetadata('UPDATED', raw);
      expect(sanitized).toEqual({
        action: 'UPDATE_SUBTASK',
        subtaskId: 'sub-1',
        isCompleted: true,
      });
    });

    it('sanitizes ASSIGNED and UNASSIGNED metadata', () => {
      expect(
        sanitizeActivityMetadata('ASSIGNED', {
          assignedUserId: 'u-1',
          leak: 'no',
        })
      ).toEqual({ assignedUserId: 'u-1' });

      expect(
        sanitizeActivityMetadata('UNASSIGNED', {
          unassignedUserId: 'u-2',
          leak: 'no',
        })
      ).toEqual({ unassignedUserId: 'u-2' });
    });

    it('sanitizes COMMENTED metadata and strictly excludes comment content', () => {
      const raw = {
        commentId: 'c-1',
        content: 'Confidential secret password',
        token: 'leak-token',
      };
      const sanitized = sanitizeActivityMetadata('COMMENTED', raw);
      expect(sanitized).toEqual({ commentId: 'c-1' });
      expect(sanitized.content).toBeUndefined();
      expect(sanitized.token).toBeUndefined();
    });

    it('fallback sanitization strips sensitive keywords', () => {
      const raw = {
        safeField: 'hello',
        count: 42,
        userToken: 'secret',
        passwordResetHash: '1234',
        nestedArray: ['a', 'b'],
      };
      const sanitized = sanitizeActivityMetadata('CUSTOM_EVENT', raw);
      expect(sanitized.safeField).toBe('hello');
      expect(sanitized.count).toBe(42);
      expect(sanitized.userToken).toBeUndefined();
      expect(sanitized.passwordResetHash).toBeUndefined();
      expect(sanitized.nestedArray).toEqual(['a', 'b']);
    });
  });

  describe('toTaskActivityDTO', () => {
    it('projects approved fields and sanitizes actor profile', () => {
      const date = new Date('2026-11-23T10:00:00.000Z');
      const rawActivity = {
        id: 'act-1',
        workspaceId: 'ws-1',
        taskId: 't-1',
        actorId: 'user-1',
        eventType: 'STATUS_CHANGED',
        metadata: { from: 'TODO', to: 'DONE', confidentialKey: 'hidden' },
        createdAt: date,
        actor: {
          id: 'user-1',
          displayName: 'Alice Admin',
          email: 'alice@example.com',
          passwordHash: 'secret-argon2',
          avatarUrl: 'https://example.com/avatar.png',
        },
      };

      const dto = toTaskActivityDTO(rawActivity);
      expect(dto).toEqual({
        id: 'act-1',
        taskId: 't-1',
        eventType: 'STATUS_CHANGED',
        metadata: { from: 'TODO', to: 'DONE' },
        createdAt: '2026-11-23T10:00:00.000Z',
        actor: {
          id: 'user-1',
          displayName: 'Alice Admin',
          avatarUrl: 'https://example.com/avatar.png',
        },
      });
      // Verifies sensitive fields are not leaked
      expect(dto.workspaceId).toBeUndefined();
      expect(dto.actor.email).toBeUndefined();
      expect(dto.actor.passwordHash).toBeUndefined();
    });

    it('handles null actor gracefully (e.g. deleted user)', () => {
      const rawActivity = {
        id: 'act-2',
        taskId: 't-1',
        eventType: 'UNASSIGNED',
        metadata: { unassignedUserId: 'u-old' },
        createdAt: '2026-11-23T11:00:00.000Z',
        actor: null,
      };

      const dto = toTaskActivityDTO(rawActivity);
      expect(dto.actor).toBeNull();
      expect(dto.eventType).toBe('UNASSIGNED');
    });
  });
});

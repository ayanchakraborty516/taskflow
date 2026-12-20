import { describe, it, expect } from 'vitest';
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
} from '../../../src/modules/tasks/task.validation.js';

describe('Unit: Task Input Validation', () => {
  describe('createTaskSchema', () => {
    it('accepts valid minimal payload and defaults priority to MEDIUM', () => {
      const parsed = createTaskSchema.parse({
        title: 'Implement Authentication',
      });
      expect(parsed.title).toBe('Implement Authentication');
      expect(parsed.priority).toBe('MEDIUM');
      expect(parsed.dueDate).toBeNull();
      expect(parsed.description).toBeUndefined();
    });

    it('accepts full payload with valid dueDate and priority', () => {
      const parsed = createTaskSchema.parse({
        title: '  Fix Bug #104  ',
        description: '  Detailed description of bug.  ',
        priority: 'URGENT',
        dueDate: '2026-12-31T23:59:59.000Z',
      });
      expect(parsed.title).toBe('Fix Bug #104');
      expect(parsed.description).toBe('Detailed description of bug.');
      expect(parsed.priority).toBe('URGENT');
      expect(parsed.dueDate instanceof Date).toBe(true);
      expect(parsed.dueDate.toISOString()).toBe('2026-12-31T23:59:59.000Z');
    });

    it('rejects empty or whitespace-only title', () => {
      expect(() => createTaskSchema.parse({ title: '' })).toThrow();
      expect(() => createTaskSchema.parse({ title: '   ' })).toThrow();
    });

    it('rejects title exceeding 200 characters', () => {
      const longTitle = 'a'.repeat(201);
      expect(() => createTaskSchema.parse({ title: longTitle })).toThrow();
    });

    it('rejects description exceeding 10000 characters', () => {
      const longDesc = 'a'.repeat(10001);
      expect(() =>
        createTaskSchema.parse({ title: 'Valid', description: longDesc })
      ).toThrow();
    });

    it('rejects invalid priority enum', () => {
      expect(() =>
        createTaskSchema.parse({ title: 'Valid', priority: 'CRITICAL' })
      ).toThrow();
    });

    it('rejects invalid dueDate string', () => {
      expect(() =>
        createTaskSchema.parse({ title: 'Valid', dueDate: 'invalid-date' })
      ).toThrow();
    });

    it('strictly rejects forbidden system fields', () => {
      expect(() => createTaskSchema.parse({ title: 'Valid', id: 'some-uuid' })).toThrow();
      expect(() =>
        createTaskSchema.parse({ title: 'Valid', workspaceId: 'ws-uuid' })
      ).toThrow();
      expect(() =>
        createTaskSchema.parse({ title: 'Valid', projectId: 'proj-uuid' })
      ).toThrow();
      expect(() =>
        createTaskSchema.parse({ title: 'Valid', reporterId: 'user-uuid' })
      ).toThrow();
      expect(() => createTaskSchema.parse({ title: 'Valid', taskNumber: 10 })).toThrow();
      expect(() => createTaskSchema.parse({ title: 'Valid', key: 'PROJ-10' })).toThrow();
      expect(() =>
        createTaskSchema.parse({ title: 'Valid', status: 'IN_PROGRESS' })
      ).toThrow();
      expect(() => createTaskSchema.parse({ title: 'Valid', position: 100 })).toThrow();
      expect(() =>
        createTaskSchema.parse({ title: 'Valid', creatorId: 'user-uuid' })
      ).toThrow();
    });
  });

  describe('updateTaskSchema', () => {
    it('accepts partial updates for allowed fields', () => {
      const p1 = updateTaskSchema.parse({ title: 'New Title' });
      expect(p1.title).toBe('New Title');

      const p2 = updateTaskSchema.parse({ status: 'DONE' });
      expect(p2.status).toBe('DONE');

      const p3 = updateTaskSchema.parse({ priority: 'HIGH' });
      expect(p3.priority).toBe('HIGH');

      const p4 = updateTaskSchema.parse({ dueDate: null });
      expect(p4.dueDate).toBeNull();
    });

    it('rejects empty update object', () => {
      expect(() => updateTaskSchema.parse({})).toThrowError(/At least one field/);
    });

    it('strictly rejects non-updatable fields', () => {
      expect(() => updateTaskSchema.parse({ id: 'uuid' })).toThrow();
      expect(() => updateTaskSchema.parse({ workspaceId: 'uuid' })).toThrow();
      expect(() => updateTaskSchema.parse({ projectId: 'uuid' })).toThrow();
      expect(() => updateTaskSchema.parse({ reporterId: 'uuid' })).toThrow();
      expect(() => updateTaskSchema.parse({ taskNumber: 5 })).toThrow();
      expect(() => updateTaskSchema.parse({ key: 'KEY-5' })).toThrow();
      expect(() => updateTaskSchema.parse({ position: 2 })).toThrow();
      expect(() => updateTaskSchema.parse({ createdAt: new Date() })).toThrow();
    });
  });

  describe('listTasksQuerySchema', () => {
    it('applies standard defaults', () => {
      const parsed = listTasksQuerySchema.parse({});
      expect(parsed.page).toBe(1);
      expect(parsed.limit).toBe(20);
      expect(parsed.sortBy).toBe('createdAt');
      expect(parsed.sortOrder).toBe('desc');
    });

    it('coerces strings and enforces limit boundaries', () => {
      const parsed = listTasksQuerySchema.parse({
        page: '2',
        limit: '50',
        status: 'IN_PROGRESS',
        priority: 'URGENT',
        sortBy: 'taskNumber',
        sortOrder: 'asc',
      });
      expect(parsed.page).toBe(2);
      expect(parsed.limit).toBe(50);
      expect(parsed.status).toBe('IN_PROGRESS');
      expect(parsed.priority).toBe('URGENT');
      expect(parsed.sortBy).toBe('taskNumber');
      expect(parsed.sortOrder).toBe('asc');
    });

    it('rejects invalid limit exceeding 100', () => {
      expect(() => listTasksQuerySchema.parse({ limit: 101 })).toThrow();
    });
  });

  describe('params schemas', () => {
    it('validates taskProjectParamsSchema', () => {
      const valid = {
        workspaceId: '123e4567-e89b-12d3-a456-426614174000',
        projectId: '123e4567-e89b-12d3-a456-426614174001',
      };
      expect(taskProjectParamsSchema.parse(valid)).toEqual(valid);
      expect(() =>
        taskProjectParamsSchema.parse({ workspaceId: 'bad', projectId: 'bad' })
      ).toThrow();
    });

    it('validates taskParamsSchema', () => {
      const valid = {
        workspaceId: '123e4567-e89b-12d3-a456-426614174000',
        projectId: '123e4567-e89b-12d3-a456-426614174001',
        taskId: '123e4567-e89b-12d3-a456-426614174002',
      };
      expect(taskParamsSchema.parse(valid)).toEqual(valid);
    });

    it('validates taskAssigneeParamsSchema', () => {
      const valid = {
        workspaceId: '123e4567-e89b-12d3-a456-426614174000',
        projectId: '123e4567-e89b-12d3-a456-426614174001',
        taskId: '123e4567-e89b-12d3-a456-426614174002',
        userId: '123e4567-e89b-12d3-a456-426614174003',
      };
      expect(taskAssigneeParamsSchema.parse(valid)).toEqual(valid);
      expect(() =>
        taskAssigneeParamsSchema.parse({ ...valid, userId: 'invalid' })
      ).toThrow();
    });

    it('validates taskSubtaskParamsSchema', () => {
      const valid = {
        workspaceId: '123e4567-e89b-12d3-a456-426614174000',
        projectId: '123e4567-e89b-12d3-a456-426614174001',
        taskId: '123e4567-e89b-12d3-a456-426614174002',
        subtaskId: '123e4567-e89b-12d3-a456-426614174003',
      };
      expect(taskSubtaskParamsSchema.parse(valid)).toEqual(valid);
      expect(() =>
        taskSubtaskParamsSchema.parse({ ...valid, subtaskId: 'bad' })
      ).toThrow();
    });

    it('validates taskCommentParamsSchema', () => {
      const valid = {
        workspaceId: '123e4567-e89b-12d3-a456-426614174000',
        projectId: '123e4567-e89b-12d3-a456-426614174001',
        taskId: '123e4567-e89b-12d3-a456-426614174002',
        commentId: '123e4567-e89b-12d3-a456-426614174003',
      };
      expect(taskCommentParamsSchema.parse(valid)).toEqual(valid);
      expect(() =>
        taskCommentParamsSchema.parse({ ...valid, commentId: 'bad' })
      ).toThrow();
    });
  });

  describe('createSubtaskSchema', () => {
    it('accepts valid title and trims whitespace', () => {
      const parsed = createSubtaskSchema.parse({ title: '  Review PR #42  ' });
      expect(parsed.title).toBe('Review PR #42');
    });

    it('rejects empty or whitespace-only title', () => {
      expect(() => createSubtaskSchema.parse({ title: '' })).toThrow();
      expect(() => createSubtaskSchema.parse({ title: '   ' })).toThrow();
    });

    it('rejects title longer than 200 characters', () => {
      expect(() => createSubtaskSchema.parse({ title: 'a'.repeat(201) })).toThrow();
    });

    it('strictly rejects client-supplied id, position, or timestamps', () => {
      expect(() =>
        createSubtaskSchema.parse({
          title: 'Valid',
          position: 500,
        })
      ).toThrow();
      expect(() =>
        createSubtaskSchema.parse({
          title: 'Valid',
          id: '123e4567-e89b-12d3-a456-426614174000',
        })
      ).toThrow();
    });
  });

  describe('updateSubtaskSchema', () => {
    it('accepts title update only', () => {
      const parsed = updateSubtaskSchema.parse({ title: 'Updated Title' });
      expect(parsed.title).toBe('Updated Title');
      expect(parsed.isCompleted).toBeUndefined();
    });

    it('accepts isCompleted update only', () => {
      const parsed = updateSubtaskSchema.parse({ isCompleted: true });
      expect(parsed.isCompleted).toBe(true);
      expect(parsed.title).toBeUndefined();
    });

    it('accepts both title and isCompleted', () => {
      const parsed = updateSubtaskSchema.parse({
        title: 'Finished',
        isCompleted: true,
      });
      expect(parsed.title).toBe('Finished');
      expect(parsed.isCompleted).toBe(true);
    });

    it('rejects empty payload with zero fields', () => {
      expect(() => updateSubtaskSchema.parse({})).toThrow();
    });

    it('rejects invalid isCompleted type', () => {
      expect(() => updateSubtaskSchema.parse({ isCompleted: 'yes' })).toThrow();
    });

    it('strictly rejects arbitrary position changes', () => {
      expect(() =>
        updateSubtaskSchema.parse({ title: 'Move', position: 2000 })
      ).toThrow();
    });
  });

  describe('createCommentSchema & updateCommentSchema', () => {
    it('accepts valid comment content and trims whitespace', () => {
      const parsed = createCommentSchema.parse({ content: '  Looks great!  ' });
      expect(parsed.content).toBe('Looks great!');
    });

    it('rejects empty or whitespace-only comment', () => {
      expect(() => createCommentSchema.parse({ content: '' })).toThrow();
      expect(() => createCommentSchema.parse({ content: '   ' })).toThrow();
    });

    it('rejects comment exceeding 5000 characters', () => {
      expect(() => createCommentSchema.parse({ content: 'x'.repeat(5001) })).toThrow();
    });

    it('rejects null byte in comment content', () => {
      expect(() => createCommentSchema.parse({ content: 'Malicious\0string' })).toThrow();
    });

    it('strictly rejects extra fields such as authorId or taskId', () => {
      expect(() =>
        createCommentSchema.parse({
          content: 'Hello',
          authorId: '123e4567-e89b-12d3-a456-426614174000',
        })
      ).toThrow();
    });
  });

  describe('updateCommentSchema', () => {
    it('accepts valid content update', () => {
      const parsed = updateCommentSchema.parse({ content: 'Updated content' });
      expect(parsed.content).toBe('Updated content');
    });

    it('rejects empty content update', () => {
      expect(() => updateCommentSchema.parse({ content: '' })).toThrow();
    });

    it('rejects content exceeding 5000 characters', () => {
      expect(() => updateCommentSchema.parse({ content: 'x'.repeat(5001) })).toThrow();
    });

    it('rejects null byte in content update', () => {
      expect(() => updateCommentSchema.parse({ content: 'Malicious\0update' })).toThrow();
    });

    it('rejects unrecognized extra fields', () => {
      expect(() =>
        updateCommentSchema.parse({ content: 'Valid', authorId: 'hack' })
      ).toThrow();
    });
  });

  describe('listCommentsQuerySchema', () => {
    it('defaults page to 1 and limit to 20', () => {
      const parsed = listCommentsQuerySchema.parse({});
      expect(parsed.page).toBe(1);
      expect(parsed.limit).toBe(20);
    });

    it('coerces and validates positive page and limit bounds', () => {
      const parsed = listCommentsQuerySchema.parse({ page: '2', limit: '50' });
      expect(parsed.page).toBe(2);
      expect(parsed.limit).toBe(50);
    });

    it('rejects limit exceeding 100', () => {
      expect(() => listCommentsQuerySchema.parse({ limit: 101 })).toThrow();
    });
  });

  describe('assignUserSchema', () => {
    it('accepts valid UUID userId', () => {
      const valid = { userId: '123e4567-e89b-12d3-a456-426614174000' };
      expect(assignUserSchema.parse(valid)).toEqual(valid);
    });

    it('rejects invalid UUID format', () => {
      expect(() => assignUserSchema.parse({ userId: 'not-a-uuid' })).toThrow();
    });

    it('strictly rejects additional properties', () => {
      expect(() =>
        assignUserSchema.parse({
          userId: '123e4567-e89b-12d3-a456-426614174000',
          role: 'ADMIN',
        })
      ).toThrow();
    });
  });

  describe('listActivitiesQuerySchema', () => {
    it('defaults page to 1 and limit to 20', () => {
      const parsed = listActivitiesQuerySchema.parse({});
      expect(parsed.page).toBe(1);
      expect(parsed.limit).toBe(20);
    });

    it('coerces string numbers and validates positive bounds', () => {
      const parsed = listActivitiesQuerySchema.parse({ page: '3', limit: '50' });
      expect(parsed.page).toBe(3);
      expect(parsed.limit).toBe(50);
    });

    it('rejects limit exceeding 100', () => {
      expect(() => listActivitiesQuerySchema.parse({ limit: 101 })).toThrow();
    });

    it('rejects negative or zero page and limit', () => {
      expect(() => listActivitiesQuerySchema.parse({ page: 0 })).toThrow();
      expect(() => listActivitiesQuerySchema.parse({ limit: 0 })).toThrow();
    });
  });

  describe('reorderTaskSchema', () => {
    it('accepts empty object (optional fields)', () => {
      const parsed = reorderTaskSchema.parse({});
      expect(parsed.targetStatus).toBeUndefined();
      expect(parsed.afterTaskId).toBeUndefined();
    });

    it('accepts valid targetStatus and null afterTaskId (move to top of column)', () => {
      const parsed = reorderTaskSchema.parse({
        targetStatus: 'IN_PROGRESS',
        afterTaskId: null,
      });
      expect(parsed.targetStatus).toBe('IN_PROGRESS');
      expect(parsed.afterTaskId).toBeNull();
    });

    it('accepts valid targetStatus and valid UUID afterTaskId', () => {
      const parsed = reorderTaskSchema.parse({
        targetStatus: 'DONE',
        afterTaskId: '123e4567-e89b-12d3-a456-426614174000',
      });
      expect(parsed.targetStatus).toBe('DONE');
      expect(parsed.afterTaskId).toBe('123e4567-e89b-12d3-a456-426614174000');
    });

    it('rejects invalid enum values for targetStatus', () => {
      expect(() =>
        reorderTaskSchema.parse({
          targetStatus: 'COMPLETED',
        })
      ).toThrow();
    });

    it('rejects non-UUID afterTaskId', () => {
      expect(() =>
        reorderTaskSchema.parse({
          afterTaskId: 'not-a-valid-uuid',
        })
      ).toThrow();
    });

    it('strictly rejects unrecognized properties', () => {
      expect(() =>
        reorderTaskSchema.parse({
          targetStatus: 'TODO',
          position: 1500,
        })
      ).toThrow();
    });
  });
});

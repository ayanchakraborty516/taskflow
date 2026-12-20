import { describe, it, expect } from 'vitest';
import {
  TaskStatuses,
  TaskPriorities,
  validateTaskTitle,
  validateTaskDescription,
  validateSubtaskTitle,
  validateCommentContent,
  validateCreateTaskForm,
  validateUpdateTaskForm,
} from '../features/tasks/utils/taskValidation.js';

describe('Task Validation Helpers', () => {
  describe('Constants', () => {
    it('1. defines standard statuses and priorities', () => {
      expect(TaskStatuses.TODO).toBe('TODO');
      expect(TaskStatuses.IN_PROGRESS).toBe('IN_PROGRESS');
      expect(TaskStatuses.IN_REVIEW).toBe('IN_REVIEW');
      expect(TaskStatuses.DONE).toBe('DONE');
      expect(TaskStatuses.CANCELLED).toBe('CANCELLED');

      expect(TaskPriorities.LOW).toBe('LOW');
      expect(TaskPriorities.MEDIUM).toBe('MEDIUM');
      expect(TaskPriorities.HIGH).toBe('HIGH');
      expect(TaskPriorities.URGENT).toBe('URGENT');
    });
  });

  describe('validateTaskTitle', () => {
    it('1. rejects empty or whitespace-only titles', () => {
      expect(validateTaskTitle('')).toBe('Task title is required');
      expect(validateTaskTitle('   ')).toBe('Task title is required');
      expect(validateTaskTitle(null)).toBe('Task title is required');
    });

    it('2. rejects titles exceeding 200 characters', () => {
      const longTitle = 'a'.repeat(201);
      expect(validateTaskTitle(longTitle)).toBe(
        'Task title cannot exceed 200 characters'
      );
    });

    it('3. accepts valid titles within 1-200 characters', () => {
      expect(validateTaskTitle('Implement oauth2')).toBeNull();
      expect(validateTaskTitle('a'.repeat(200))).toBeNull();
    });
  });

  describe('validateTaskDescription', () => {
    it('1. accepts empty or null descriptions', () => {
      expect(validateTaskDescription('')).toBeNull();
      expect(validateTaskDescription(null)).toBeNull();
      expect(validateTaskDescription(undefined)).toBeNull();
    });

    it('2. rejects descriptions exceeding 10000 characters', () => {
      const longDesc = 'a'.repeat(10001);
      expect(validateTaskDescription(longDesc)).toBe(
        'Description cannot exceed 10000 characters'
      );
    });

    it('3. accepts valid descriptions up to 10000 characters', () => {
      expect(validateTaskDescription('Valid description content.')).toBeNull();
      expect(validateTaskDescription('a'.repeat(10000))).toBeNull();
    });
  });

  describe('validateSubtaskTitle', () => {
    it('1. rejects empty or whitespace-only subtask titles', () => {
      expect(validateSubtaskTitle('')).toBe('Subtask title is required');
      expect(validateSubtaskTitle('   ')).toBe('Subtask title is required');
    });

    it('2. rejects subtask titles exceeding 200 characters', () => {
      expect(validateSubtaskTitle('s'.repeat(201))).toBe(
        'Subtask title cannot exceed 200 characters'
      );
    });

    it('3. accepts valid subtask titles', () => {
      expect(validateSubtaskTitle('Write unit test')).toBeNull();
    });
  });

  describe('validateCommentContent', () => {
    it('1. rejects empty comments', () => {
      expect(validateCommentContent('')).toBe('Comment cannot be empty');
      expect(validateCommentContent('   ')).toBe('Comment cannot be empty');
    });

    it('2. rejects comments exceeding 5000 characters', () => {
      expect(validateCommentContent('c'.repeat(5001))).toBe(
        'Comment cannot exceed 5000 characters'
      );
    });

    it('3. rejects comments with null bytes', () => {
      expect(validateCommentContent('Invalid\0character')).toBe(
        'Comment content cannot contain null bytes'
      );
    });

    it('4. accepts valid comments', () => {
      expect(validateCommentContent('Looks great, ready for QA.')).toBeNull();
    });
  });

  describe('validateCreateTaskForm', () => {
    it('1. returns errors for invalid create form values', () => {
      const { isValid, errors } = validateCreateTaskForm({
        title: '',
        description: 'a'.repeat(10001),
        priority: 'SUPER_URGENT',
      });

      expect(isValid).toBe(false);
      expect(errors.title).toBe('Task title is required');
      expect(errors.description).toBe('Description cannot exceed 10000 characters');
      expect(errors.priority).toBe('Invalid priority value');
    });

    it('2. returns isValid true for complete valid form', () => {
      const { isValid, errors } = validateCreateTaskForm({
        title: 'Deploy to staging',
        description: 'Coordinate with devops',
        priority: 'HIGH',
      });

      expect(isValid).toBe(true);
      expect(Object.keys(errors)).toHaveLength(0);
    });
  });

  describe('validateUpdateTaskForm', () => {
    it('1. validates update form with status and priority', () => {
      const invalid = validateUpdateTaskForm({
        title: 'x'.repeat(205),
        status: 'NON_EXISTENT_STATUS',
      });
      expect(invalid.isValid).toBe(false);
      expect(invalid.errors.title).toBe('Task title cannot exceed 200 characters');
      expect(invalid.errors.status).toBe('Invalid status value');

      const valid = validateUpdateTaskForm({
        title: 'New Title',
        status: 'IN_PROGRESS',
        priority: 'MEDIUM',
      });
      expect(valid.isValid).toBe(true);
    });
  });
});

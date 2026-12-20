import { describe, it, expect } from 'vitest';
import {
  generateProjectKey,
  validateProjectName,
  validateProjectKey,
  validateProjectDescription,
  validateCreateProjectForm,
  validateUpdateProjectForm,
} from '../features/projects/validation/projectValidation.js';

describe('Project Validation & Key Generation', () => {
  describe('generateProjectKey', () => {
    it('1. generates initials for multi-word project names', () => {
      expect(generateProjectKey('Mobile App')).toBe('MA');
      expect(generateProjectKey('Customer Portal Redesign')).toBe('CPR');
      expect(generateProjectKey('Task Flow 2.0')).toBe('TF2');
    });

    it('2. generates condensed alphanumeric key for single word names', () => {
      expect(generateProjectKey('Alpha')).toBe('ALPHA');
      expect(generateProjectKey('Backend')).toBe('BACKEN');
    });

    it('3. pads single-character candidate to meet 2-character minimum', () => {
      expect(generateProjectKey('X')).toBe('X1');
    });

    it('4. caps key length at 10 characters', () => {
      const key = generateProjectKey('A B C D E F G H I J K L M N');
      expect(key.length).toBeLessThanOrEqual(10);
      expect(key).toBe('ABCDEFGHIJ');
    });

    it('5. returns empty string for empty or non-string input', () => {
      expect(generateProjectKey('')).toBe('');
      expect(generateProjectKey(null)).toBe('');
      expect(generateProjectKey(undefined)).toBe('');
    });
  });

  describe('validateProjectName', () => {
    it('1. rejects empty or whitespace-only name', () => {
      expect(validateProjectName('')).toBe('Project name is required');
      expect(validateProjectName('   ')).toBe('Project name is required');
    });

    it('2. rejects name exceeding 100 characters', () => {
      const longName = 'A'.repeat(101);
      expect(validateProjectName(longName)).toBe(
        'Project name cannot exceed 100 characters'
      );
    });

    it('3. accepts valid project name', () => {
      expect(validateProjectName('A')).toBeNull();
      expect(validateProjectName('TaskFlow Core Engine')).toBeNull();
      expect(validateProjectName('A'.repeat(100))).toBeNull();
    });
  });

  describe('validateProjectKey', () => {
    it('1. rejects empty or whitespace-only key', () => {
      expect(validateProjectKey('')).toBe('Project key is required');
      expect(validateProjectKey('   ')).toBe('Project key is required');
    });

    it('2. rejects key shorter than 2 characters', () => {
      expect(validateProjectKey('A')).toBe('Project key must be at least 2 characters');
    });

    it('3. rejects key longer than 10 characters', () => {
      expect(validateProjectKey('ABCDEFGHIJK')).toBe(
        'Project key cannot exceed 10 characters'
      );
    });

    it('4. rejects lowercase or invalid characters', () => {
      expect(validateProjectKey('abc')).toBe(
        'Project key must contain only uppercase letters and digits'
      );
      expect(validateProjectKey('KEY-1')).toBe(
        'Project key must contain only uppercase letters and digits'
      );
      expect(validateProjectKey('KEY_1')).toBe(
        'Project key must contain only uppercase letters and digits'
      );
    });

    it('5. accepts valid uppercase alphanumeric keys', () => {
      expect(validateProjectKey('TF')).toBeNull();
      expect(validateProjectKey('MAR2')).toBeNull();
      expect(validateProjectKey('12345')).toBeNull();
      expect(validateProjectKey('ABCDEFGHIJ')).toBeNull();
    });
  });

  describe('validateProjectDescription', () => {
    it('1. accepts optional null or empty description', () => {
      expect(validateProjectDescription('')).toBeNull();
      expect(validateProjectDescription(null)).toBeNull();
      expect(validateProjectDescription(undefined)).toBeNull();
    });

    it('2. rejects description exceeding 1000 characters', () => {
      const longDesc = 'A'.repeat(1001);
      expect(validateProjectDescription(longDesc)).toBe(
        'Description cannot exceed 1000 characters'
      );
    });

    it('3. accepts valid description within 1000 characters', () => {
      expect(validateProjectDescription('A brief description')).toBeNull();
      expect(validateProjectDescription('A'.repeat(1000))).toBeNull();
    });
  });

  describe('validateCreateProjectForm', () => {
    it('1. validates complete valid form', () => {
      const result = validateCreateProjectForm({
        name: 'TaskFlow',
        key: 'TF',
        description: 'New generation SaaS',
      });
      expect(result.isValid).toBe(true);
      expect(result.errors).toEqual({});
    });

    it('2. aggregates invalid field errors', () => {
      const result = validateCreateProjectForm({
        name: '',
        key: 't',
        description: 'A'.repeat(1001),
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.name).toBe('Project name is required');
      expect(result.errors.key).toBe('Project key must be at least 2 characters');
      expect(result.errors.description).toBe('Description cannot exceed 1000 characters');
    });
  });

  describe('validateUpdateProjectForm', () => {
    it('1. requires at least one field', () => {
      const result = validateUpdateProjectForm({});
      expect(result.isValid).toBe(false);
      expect(result.errors.general).toBe(
        'At least one field (name or description) must be provided'
      );
    });

    it('2. validates provided fields', () => {
      const result = validateUpdateProjectForm({ name: 'Valid Name' });
      expect(result.isValid).toBe(true);
      expect(result.errors).toEqual({});
    });
  });
});

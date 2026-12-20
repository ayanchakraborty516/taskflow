import { describe, it, expect } from 'vitest';
import {
  generateSlug,
  validateWorkspaceName,
  validateWorkspaceSlug,
  validateWorkspaceForm,
  SLUG_REGEX,
} from '../features/workspaces/validation/workspaceValidation.js';

describe('Workspace Validation & Slug Generation', () => {
  describe('generateSlug', () => {
    it('1. converts normal name to lowercase hyphenated slug', () => {
      expect(generateSlug('Acme Corporation')).toBe('acme-corporation');
    });

    it('2. collapses multiple non-alphanumeric characters and trims hyphens', () => {
      expect(generateSlug('  --- Hello & World!! ---  ')).toBe('hello-world');
    });

    it('3. preserves numbers and existing hyphens', () => {
      expect(generateSlug('Team 42 Alpha-Beta')).toBe('team-42-alpha-beta');
    });

    it('4. truncates slugs longer than 48 characters', () => {
      const longName =
        'This is a very long workspace name that exceeds the maximum slug length';
      const slug = generateSlug(longName);
      expect(slug.length).toBeLessThanOrEqual(48);
      expect(slug).toBe('this-is-a-very-long-workspace-name-that-exceeds');
    });

    it('5. returns empty string for empty or non-string input', () => {
      expect(generateSlug('')).toBe('');
      expect(generateSlug(null)).toBe('');
      expect(generateSlug(undefined)).toBe('');
    });
  });

  describe('validateWorkspaceName', () => {
    it('1. rejects empty or whitespace-only name', () => {
      expect(validateWorkspaceName('')).toBe('Workspace name is required');
      expect(validateWorkspaceName('   ')).toBe('Workspace name is required');
    });

    it('2. rejects name exceeding 64 characters', () => {
      const longName = 'A'.repeat(65);
      expect(validateWorkspaceName(longName)).toBe(
        'Workspace name cannot exceed 64 characters'
      );
    });

    it('3. accepts valid workspace name', () => {
      expect(validateWorkspaceName('A')).toBeNull();
      expect(validateWorkspaceName('Engineering')).toBeNull();
      expect(validateWorkspaceName('A'.repeat(64))).toBeNull();
    });
  });

  describe('validateWorkspaceSlug', () => {
    it('1. rejects empty or whitespace-only slug', () => {
      expect(validateWorkspaceSlug('')).toBe('Workspace slug is required');
      expect(validateWorkspaceSlug('   ')).toBe('Workspace slug is required');
    });

    it('2. rejects slug shorter than 3 characters', () => {
      expect(validateWorkspaceSlug('ab')).toBe(
        'Workspace slug must be at least 3 characters'
      );
    });

    it('3. rejects slug longer than 48 characters', () => {
      const longSlug = 'a'.repeat(49);
      expect(validateWorkspaceSlug(longSlug)).toBe(
        'Workspace slug cannot exceed 48 characters'
      );
    });

    it('4. rejects slugs with leading, trailing, or consecutive hyphens', () => {
      const expectedMsg =
        'Workspace slug must contain only lowercase alphanumeric characters and single hyphens, and cannot start or end with a hyphen';

      expect(validateWorkspaceSlug('-team')).toBe(expectedMsg);
      expect(validateWorkspaceSlug('team-')).toBe(expectedMsg);
      expect(validateWorkspaceSlug('team--alpha')).toBe(expectedMsg);
      expect(validateWorkspaceSlug('team_alpha')).toBe(expectedMsg);
      expect(validateWorkspaceSlug('team alpha')).toBe(expectedMsg);
      expect(validateWorkspaceSlug('team@alpha')).toBe(expectedMsg);
    });

    it('5. accepts valid slugs', () => {
      expect(validateWorkspaceSlug('dev')).toBeNull();
      expect(validateWorkspaceSlug('acme-corp')).toBeNull();
      expect(validateWorkspaceSlug('project-123-prod')).toBeNull();
      expect(validateWorkspaceSlug('a'.repeat(48))).toBeNull();
    });

    it('6. regex matches expected pattern', () => {
      expect(SLUG_REGEX.test('valid-slug')).toBe(true);
      expect(SLUG_REGEX.test('val1d-slug-2')).toBe(true);
      expect(SLUG_REGEX.test('-invalid')).toBe(false);
      expect(SLUG_REGEX.test('invalid-')).toBe(false);
      expect(SLUG_REGEX.test('in--valid')).toBe(false);
    });
  });

  describe('validateWorkspaceForm', () => {
    it('1. returns isValid: true when all fields are valid', () => {
      const result = validateWorkspaceForm({
        name: 'TaskFlow HQ',
        slug: 'taskflow-hq',
      });
      expect(result.isValid).toBe(true);
      expect(result.errors).toEqual({});
    });

    it('2. returns isValid: false with specific errors when invalid', () => {
      const result = validateWorkspaceForm({
        name: '',
        slug: 'ab',
      });
      expect(result.isValid).toBe(false);
      expect(result.errors.name).toBe('Workspace name is required');
      expect(result.errors.slug).toBe('Workspace slug must be at least 3 characters');
    });
  });
});

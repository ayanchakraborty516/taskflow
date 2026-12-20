/**
 * TaskFlow 2.0 — Workspace Validation & Slug Helpers
 *
 * Enforces client-side validation mirroring backend schema rules:
 * - Name: trimmed, 1-64 characters
 * - Slug: trimmed, lowercase, 3-48 characters, lowercase alphanumeric and single hyphens
 *   Regex: /^[a-z0-9]+(?:-[a-z0-9]+)*$/
 */

export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Generates a valid slug suggestion from a workspace name string.
 *
 * @param {string} name
 * @returns {string} Clean URL-friendly slug
 */
export const generateSlug = (name = '') => {
  if (typeof name !== 'string') return '';
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-') // Replace non-alphanumeric with hyphen
    .replace(/--+/g, '-') // Collapse consecutive hyphens
    .replace(/^-+|-+$/g, '') // Trim leading/trailing hyphens
    .slice(0, 48) // Enforce max 48 characters
    .replace(/-+$/, ''); // Trim any trailing hyphen created by slice truncation
};

/**
 * Validates workspace name input.
 *
 * @param {string} name
 * @returns {string|null} Error message or null if valid
 */
export const validateWorkspaceName = (name = '') => {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (!trimmed) {
    return 'Workspace name is required';
  }
  if (trimmed.length > 64) {
    return 'Workspace name cannot exceed 64 characters';
  }
  return null;
};

/**
 * Validates workspace slug input.
 *
 * @param {string} slug
 * @returns {string|null} Error message or null if valid
 */
export const validateWorkspaceSlug = (slug = '') => {
  const trimmed = typeof slug === 'string' ? slug.trim().toLowerCase() : '';
  if (!trimmed) {
    return 'Workspace slug is required';
  }
  if (trimmed.length < 3) {
    return 'Workspace slug must be at least 3 characters';
  }
  if (trimmed.length > 48) {
    return 'Workspace slug cannot exceed 48 characters';
  }
  if (!SLUG_REGEX.test(trimmed)) {
    return 'Workspace slug must contain only lowercase alphanumeric characters and single hyphens, and cannot start or end with a hyphen';
  }
  return null;
};

/**
 * Validates complete workspace form data.
 *
 * @param {Object} form - { name: string, slug: string }
 * @returns {{ isValid: boolean, errors: { name?: string, slug?: string } }}
 */
export const validateWorkspaceForm = ({ name, slug }) => {
  const nameError = validateWorkspaceName(name);
  const slugError = validateWorkspaceSlug(slug);

  const errors = {};
  if (nameError) errors.name = nameError;
  if (slugError) errors.slug = slugError;

  return {
    isValid: !nameError && !slugError,
    errors,
  };
};

export default {
  SLUG_REGEX,
  generateSlug,
  validateWorkspaceName,
  validateWorkspaceSlug,
  validateWorkspaceForm,
};

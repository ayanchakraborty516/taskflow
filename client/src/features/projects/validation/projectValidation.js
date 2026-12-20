/**
 * TaskFlow 2.0 — Project Validation & Key Helpers
 *
 * Enforces client-side validation mirroring backend schema rules:
 * - Name: trimmed, 1-100 characters
 * - Key: trimmed, uppercase alphanumeric, 2-10 characters (/^[A-Z0-9]+$/)
 * - Description: optional, trimmed, max 1000 characters
 */

export const PROJECT_KEY_REGEX = /^[A-Z0-9]+$/;

/**
 * Generates an uppercase alphanumeric project key suggestion from a project name.
 *
 * @param {string} name - Raw project name
 * @returns {string} Suggested key (2-10 chars, uppercase alphanumeric)
 */
export const generateProjectKey = (name = '') => {
  if (typeof name !== 'string') return '';

  const clean = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s_-]/g, '');
  if (!clean) return '';

  const words = clean.split(/[\s_-]+/).filter(Boolean);

  let candidate = '';
  if (words.length >= 2) {
    // Take initial letters of each word
    const initials = words.map(w => w[0]).join('');
    if (initials.length >= 2) {
      candidate = initials.slice(0, 10);
    }
  }

  if (candidate.length < 2) {
    // Fall back to alphanumeric string without spaces
    const condensed = clean.replace(/[^A-Z0-9]/g, '');
    candidate = condensed.slice(0, 6);
  }

  // Ensure minimum length of 2 characters if candidate is only 1 char
  if (candidate.length === 1) {
    candidate = `${candidate}1`;
  }

  return candidate.slice(0, 10);
};

/**
 * Validates project name input.
 *
 * @param {string} name
 * @returns {string|null} Error message or null if valid
 */
export const validateProjectName = (name = '') => {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (!trimmed) {
    return 'Project name is required';
  }
  if (trimmed.length > 100) {
    return 'Project name cannot exceed 100 characters';
  }
  return null;
};

/**
 * Validates project key input.
 *
 * @param {string} key
 * @returns {string|null} Error message or null if valid
 */
export const validateProjectKey = (key = '') => {
  const trimmed = typeof key === 'string' ? key.trim() : '';
  if (!trimmed) {
    return 'Project key is required';
  }
  if (trimmed.length < 2) {
    return 'Project key must be at least 2 characters';
  }
  if (trimmed.length > 10) {
    return 'Project key cannot exceed 10 characters';
  }
  if (!PROJECT_KEY_REGEX.test(trimmed)) {
    return 'Project key must contain only uppercase letters and digits';
  }
  return null;
};

/**
 * Validates project description input.
 *
 * @param {string} [description]
 * @returns {string|null} Error message or null if valid
 */
export const validateProjectDescription = (description = '') => {
  if (description === undefined || description === null || description === '') {
    return null;
  }
  const trimmed = typeof description === 'string' ? description.trim() : '';
  if (trimmed.length > 1000) {
    return 'Description cannot exceed 1000 characters';
  }
  return null;
};

/**
 * Validates complete create-project form data.
 *
 * @param {Object} form - { name: string, key: string, description?: string }
 * @returns {{ isValid: boolean, errors: { name?: string, key?: string, description?: string } }}
 */
export const validateCreateProjectForm = ({ name, key, description }) => {
  const nameError = validateProjectName(name);
  const keyError = validateProjectKey(key);
  const descError = validateProjectDescription(description);

  const errors = {};
  if (nameError) errors.name = nameError;
  if (keyError) errors.key = keyError;
  if (descError) errors.description = descError;

  return {
    isValid: !nameError && !keyError && !descError,
    errors,
  };
};

/**
 * Validates update-project form data.
 *
 * @param {Object} form - { name?: string, description?: string }
 * @returns {{ isValid: boolean, errors: { name?: string, description?: string, general?: string } }}
 */
export const validateUpdateProjectForm = ({ name, description }) => {
  const errors = {};

  if (name === undefined && description === undefined) {
    errors.general = 'At least one field (name or description) must be provided';
    return { isValid: false, errors };
  }

  let nameError = null;
  if (name !== undefined) {
    nameError = validateProjectName(name);
    if (nameError) errors.name = nameError;
  }

  let descError = null;
  if (description !== undefined) {
    descError = validateProjectDescription(description);
    if (descError) errors.description = descError;
  }

  return {
    isValid: !nameError && !descError && !errors.general,
    errors,
  };
};

export default {
  PROJECT_KEY_REGEX,
  generateProjectKey,
  validateProjectName,
  validateProjectKey,
  validateProjectDescription,
  validateCreateProjectForm,
  validateUpdateProjectForm,
};

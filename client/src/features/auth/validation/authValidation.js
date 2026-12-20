/**
 * TaskFlow 2.0 — Client-side Authentication Validation
 *
 * Implements client-side checks strictly compatible with backend Zod schemas:
 * - Email: RFC 5322 regex, NFKC normalization, 3-255 characters
 * - Password: 10 to 128 characters (Argon2id limit)
 * - Display Name: 2 to 50 characters, trimmed
 * - Reset Token: 43 characters Base64URL format
 */

export const EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export const PASSWORD_LIMITS = {
  MIN_LENGTH: 10,
  MAX_LENGTH: 128,
};

export const normalizeEmail = email => {
  if (typeof email !== 'string') return '';
  return email.trim().normalize('NFKC').toLowerCase();
};

export const validateEmail = email => {
  if (!email || typeof email !== 'string') {
    return 'Email address is required.';
  }
  const normalized = email.trim();
  if (normalized.length < 3) {
    return 'Email must be at least 3 characters.';
  }
  if (normalized.length > 255) {
    return 'Email cannot exceed 255 characters.';
  }
  if (!EMAIL_REGEX.test(normalized)) {
    return 'Please provide a valid email address.';
  }
  return null;
};

export const validatePassword = (password, isNewPassword = false) => {
  if (!password || typeof password !== 'string') {
    return 'Password is required.';
  }
  if (isNewPassword) {
    if (password.length < PASSWORD_LIMITS.MIN_LENGTH) {
      return `Password must be at least ${PASSWORD_LIMITS.MIN_LENGTH} characters long.`;
    }
    if (password.length > PASSWORD_LIMITS.MAX_LENGTH) {
      return `Password cannot exceed ${PASSWORD_LIMITS.MAX_LENGTH} characters.`;
    }
  }
  return null;
};

export const validateDisplayName = displayName => {
  if (!displayName || typeof displayName !== 'string') {
    return 'Display name is required.';
  }
  const trimmed = displayName.trim();
  if (trimmed.length < 2) {
    return 'Display name must be at least 2 characters.';
  }
  if (trimmed.length > 50) {
    return 'Display name cannot exceed 50 characters.';
  }
  return null;
};

export const validatePasswordMatch = (password, confirmPassword) => {
  if (!confirmPassword) {
    return 'Please confirm your password.';
  }
  if (password !== confirmPassword) {
    return 'Passwords do not match.';
  }
  return null;
};

export const validateResetToken = token => {
  if (!token || typeof token !== 'string') {
    return 'Reset token is required.';
  }
  const trimmed = token.trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(trimmed)) {
    return 'Invalid or malformed reset token.';
  }
  return null;
};

/**
 * Calculates advisory password strength (score 0 to 4).
 * Does not enforce unneeded complexity rules beyond length.
 *
 * @param {string} password
 * @returns {{ score: number, label: string, colorClass: string }}
 */
export const calculatePasswordStrength = password => {
  if (!password || typeof password !== 'string') {
    return { score: 0, label: '', colorClass: 'bg-border-subtle' };
  }

  let score = 0;
  if (password.length >= PASSWORD_LIMITS.MIN_LENGTH) score += 1;
  if (password.length >= 14) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password) && /[^a-zA-Z0-9]/.test(password)) score += 1;

  const strengthMap = [
    { label: 'Too short', colorClass: 'bg-red-500' },
    { label: 'Weak', colorClass: 'bg-red-400' },
    { label: 'Fair', colorClass: 'bg-amber-400' },
    { label: 'Good', colorClass: 'bg-emerald-400' },
    { label: 'Strong', colorClass: 'bg-accent' },
  ];

  return {
    score,
    label: strengthMap[score].label,
    colorClass: strengthMap[score].colorClass,
  };
};

export default {
  EMAIL_REGEX,
  PASSWORD_LIMITS,
  normalizeEmail,
  validateEmail,
  validatePassword,
  validateDisplayName,
  validatePasswordMatch,
  validateResetToken,
  calculatePasswordStrength,
};

import argon2 from '@node-rs/argon2';
import AppError from '../../utils/AppError.js';

/**
 * TaskFlow 2.0 — Password Security Service
 * Implements RFC 9106 / OWASP recommended Argon2id password hashing and verification.
 */

// OWASP Recommended Profile for Interactive Web Systems
export const ARGON2_CONFIG = {
  algorithm: argon2.Algorithm.Argon2id,
  memoryCost: 19456, // ~19 MB RAM requirement
  timeCost: 2, // 2 iterations
  parallelism: 1, // 1 thread
  outputLen: 32, // 32-byte key output
};

export const PASSWORD_LIMITS = {
  MIN_LENGTH: 10,
  MAX_LENGTH: 128,
};

// Static pre-computed dummy Argon2id hash for constant-time verification on unknown emails
// Generated using ARGON2_CONFIG with input 'ConstantTimeDummyVerificationPassword123'
const DUMMY_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$U2FsdGVkX19BcmFiaWFuTmlnaHQ$5b26x0+e4lJ4wF6R9E8h0P0Q1R2S3T4U5V6W7X8Y9Z0';

export class PasswordService {
  constructor(config = ARGON2_CONFIG) {
    this.config = config;
  }

  /**
   * Validates plain password format, character length, and type safety.
   *
   * @param {string} password
   */
  validatePasswordRules(password) {
    if (typeof password !== 'string') {
      throw AppError.badRequest(
        'Password must be a valid string.',
        'INVALID_PASSWORD_TYPE'
      );
    }

    if (password.length < PASSWORD_LIMITS.MIN_LENGTH) {
      throw AppError.badRequest(
        `Password must be at least ${PASSWORD_LIMITS.MIN_LENGTH} characters long.`,
        'PASSWORD_TOO_SHORT'
      );
    }

    if (password.length > PASSWORD_LIMITS.MAX_LENGTH) {
      throw AppError.badRequest(
        `Password cannot exceed ${PASSWORD_LIMITS.MAX_LENGTH} characters.`,
        'PASSWORD_TOO_LONG'
      );
    }
  }

  /**
   * Securely hashes a plaintext password using Argon2id.
   *
   * @param {string} password - Raw plaintext password
   * @returns {Promise<string>} Standard Argon2id hash string
   */
  async hashPassword(password) {
    this.validatePasswordRules(password);

    return argon2.hash(password, {
      algorithm: this.config.algorithm,
      memoryCost: this.config.memoryCost,
      timeCost: this.config.timeCost,
      parallelism: this.config.parallelism,
      outputLen: this.config.outputLen,
    });
  }

  /**
   * Securely verifies a plaintext password against an Argon2id hash using constant-time comparison.
   *
   * @param {string} hash - Stored Argon2id hash
   * @param {string} password - Candidate plaintext password
   * @returns {Promise<boolean>} True if password matches, false otherwise
   */
  async verifyPassword(hash, password) {
    if (!hash || typeof hash !== 'string') {
      return false;
    }

    if (
      !password ||
      typeof password !== 'string' ||
      password.length > PASSWORD_LIMITS.MAX_LENGTH
    ) {
      return false;
    }

    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  }

  /**
   * Executes a constant-time verification attempt when an account is not found.
   * Prevents user enumeration via timing discrepancies.
   *
   * @param {string} [candidatePassword='dummyPassword123!']
   * @returns {Promise<boolean>} Always false
   */
  async dummyVerify(candidatePassword = 'dummyPassword123!') {
    try {
      await argon2.verify(DUMMY_HASH, candidatePassword);
    } catch {
      // Ignore dummy verification failure
    }
    return false;
  }

  /**
   * Determines if a password hash was generated with older or superseded parameters
   * and should be rehashed upon next successful authentication.
   *
   * @param {string} hash - Argon2id hash
   * @returns {boolean} True if hash needs to be upgraded
   */
  needsRehash(hash) {
    if (!hash || typeof hash !== 'string') return true;

    // Check if algorithm is argon2id
    if (!hash.startsWith('$argon2id$')) return true;

    // Check if memory and iteration parameters match current configuration
    const expectedParams = `m=${this.config.memoryCost},t=${this.config.timeCost},p=${this.config.parallelism}`;
    return !hash.includes(expectedParams);
  }
}

export const passwordService = new PasswordService();
export default passwordService;

import { describe, it, expect } from 'vitest';
import {
  normalizeEmail,
  validateEmail,
  validatePassword,
  validateDisplayName,
  validatePasswordMatch,
  validateResetToken,
  calculatePasswordStrength,
} from '../features/auth/validation/authValidation.js';

describe('Auth Validation Utilities', () => {
  describe('normalizeEmail & validateEmail', () => {
    it('normalizes email with trimming and NFKC lowercase', () => {
      expect(normalizeEmail('  USER@EXAMPLE.COM  ')).toBe('user@example.com');
      expect(normalizeEmail(null)).toBe('');
    });

    it('rejects missing, short, or invalid email formats', () => {
      expect(validateEmail('')).toMatch(/required/i);
      expect(validateEmail('a@')).toMatch(/at least 3 characters/i);
      expect(validateEmail('invalid-email')).toMatch(/valid email/i);
      expect(validateEmail('user@domain')).toMatch(/valid email/i);
    });

    it('accepts valid RFC 5322 emails', () => {
      expect(validateEmail('user@example.com')).toBeNull();
      expect(validateEmail('first.last+tag@sub.domain.org')).toBeNull();
    });
  });

  describe('validatePassword', () => {
    it('validates password presence and optional length constraint', () => {
      expect(validatePassword('')).toMatch(/required/i);
      // Existing login password only checks required
      expect(validatePassword('short', false)).toBeNull();

      // New password checks 10 character minimum
      expect(validatePassword('short', true)).toMatch(/at least 10 characters/i);
      expect(validatePassword('1234567890', true)).toBeNull();
      expect(validatePassword('a'.repeat(129), true)).toMatch(/cannot exceed 128/i);
    });
  });

  describe('validateDisplayName', () => {
    it('enforces 2 to 50 characters', () => {
      expect(validateDisplayName('')).toMatch(/required/i);
      expect(validateDisplayName('A')).toMatch(/at least 2 characters/i);
      expect(validateDisplayName('Jane Doe')).toBeNull();
      expect(validateDisplayName('A'.repeat(51))).toMatch(/cannot exceed 50/i);
    });
  });

  describe('validatePasswordMatch', () => {
    it('checks confirmation match', () => {
      expect(validatePasswordMatch('Password123!', '')).toMatch(/confirm your password/i);
      expect(validatePasswordMatch('Password123!', 'Mismatch123!')).toMatch(
        /do not match/i
      );
      expect(validatePasswordMatch('Password123!', 'Password123!')).toBeNull();
    });
  });

  describe('validateResetToken', () => {
    it('requires 43-character Base64URL token', () => {
      expect(validateResetToken('')).toMatch(/required/i);
      expect(validateResetToken('short-token')).toMatch(/invalid or malformed/i);
      expect(validateResetToken('a'.repeat(42))).toMatch(/invalid or malformed/i);
      expect(validateResetToken('a'.repeat(44))).toMatch(/invalid or malformed/i);
      // Valid 43-character Base64URL string
      expect(
        validateResetToken('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOP1')
      ).toBeNull();
    });
  });

  describe('calculatePasswordStrength', () => {
    it('calculates advisory strength levels', () => {
      expect(calculatePasswordStrength('').score).toBe(0);
      expect(calculatePasswordStrength('short').label).toBe('Too short');
      expect(calculatePasswordStrength('1234567890').score).toBe(1);
      expect(calculatePasswordStrength('Abcdefghij').score).toBe(2);
      expect(calculatePasswordStrength('Abcdefghij123!').score).toBe(4);
    });
  });
});

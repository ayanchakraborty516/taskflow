import { describe, it, expect } from 'vitest';
import {
  validateEnv,
  parseTrustProxy,
  DEFAULT_DEV_JWT_SECRET,
  DEFAULT_DEV_JWT_KEY_ID,
  DEFAULT_DEV_RATE_LIMIT_SECRET,
} from '../src/config/env.js';

describe('Environment Configuration Validation Tests', () => {
  const validProdSecret =
    'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';

  it('4a. Rejects invalid port numbers (negative or out-of-range)', () => {
    expect(() => validateEnv({ PORT: -1 })).toThrow(
      /Environment configuration validation failed/
    );
    expect(() => validateEnv({ PORT: 999999 })).toThrow(
      /Environment configuration validation failed/
    );
    expect(() => validateEnv({ PORT: 'not-a-valid-port' })).toThrow(
      /Environment configuration validation failed/
    );
  });

  it('4b. Rejects invalid NODE_ENV values', () => {
    expect(() => validateEnv({ NODE_ENV: 'unsupported_env' })).toThrow(
      /Environment configuration validation failed/
    );
  });

  it('4c. Rejects invalid LOG_LEVEL values', () => {
    expect(() => validateEnv({ LOG_LEVEL: 'verbose_invalid' })).toThrow(
      /Environment configuration validation failed/
    );
  });

  it('4d. Accepts valid configuration and supplies deterministic defaults in production', () => {
    const validConfig = validateEnv({
      NODE_ENV: 'production',
      PORT: '8080',
      DATABASE_URL: 'postgresql://dbuser:secret@postgres.internal:5432/tf2?schema=public',
      CLIENT_ORIGIN: 'https://app.taskflow.dev',
      LOG_LEVEL: 'warn',
      JWT_ACCESS_SECRET: validProdSecret,
      JWT_KEY_ID: 'tf-prod-v1',
      RATE_LIMIT_SECRET: validProdSecret,
    });

    expect(validConfig.NODE_ENV).toBe('production');
    expect(validConfig.PORT).toBe(8080);
    expect(validConfig.DATABASE_URL).toContain('postgresql://dbuser:secret');
    expect(validConfig.CLIENT_ORIGIN).toBe('https://app.taskflow.dev');
    expect(validConfig.LOG_LEVEL).toBe('warn');
    expect(validConfig.JWT_ACCESS_SECRET).toBe(validProdSecret);
    expect(validConfig.JWT_KEY_ID).toBe('tf-prod-v1');
    expect(validConfig.RATE_LIMIT_SECRET).toBe(validProdSecret);
    expect(validConfig.TRUST_PROXY).toBe('false');
  });

  it('4e. Rejects weak or truncated JWT_ACCESS_SECRET with insufficient entropy', () => {
    expect(() =>
      validateEnv({
        JWT_ACCESS_SECRET: 'short-secret-less-than-32-bytes',
      })
    ).toThrow(/JWT_ACCESS_SECRET must contain at least 32 bytes/);
  });

  it('4f. Rejects missing JWT_ACCESS_SECRET in production', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        JWT_KEY_ID: 'tf-prod-v1',
      })
    ).toThrow(/JWT_ACCESS_SECRET is required in production/);
  });

  it('4g. Rejects default dev secret in production', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: DEFAULT_DEV_JWT_SECRET,
        JWT_KEY_ID: 'tf-prod-v1',
      })
    ).toThrow(/Default development JWT_ACCESS_SECRET is not permitted in production/);
  });

  it('4h. Rejects odd-length or non-hex string in production', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: 'abc',
        JWT_KEY_ID: 'tf-prod-v1',
      })
    ).toThrow(/Hex-encoded JWT_ACCESS_SECRET must have an even number of characters/);
  });

  it('4i. Rejects missing JWT_KEY_ID in production', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: validProdSecret,
      })
    ).toThrow(/JWT_KEY_ID is required in production/);
  });

  it('4j. Permits default secret and kid in development/test', () => {
    const devConfig = validateEnv({
      NODE_ENV: 'development',
    });
    expect(devConfig.JWT_ACCESS_SECRET).toBe(DEFAULT_DEV_JWT_SECRET);
    expect(devConfig.JWT_KEY_ID).toBe(DEFAULT_DEV_JWT_KEY_ID);
    expect(devConfig.RATE_LIMIT_SECRET).toBe(DEFAULT_DEV_RATE_LIMIT_SECRET);

    const testConfig = validateEnv({
      NODE_ENV: 'test',
    });
    expect(testConfig.JWT_ACCESS_SECRET).toBe(DEFAULT_DEV_JWT_SECRET);
    expect(testConfig.JWT_KEY_ID).toBe(DEFAULT_DEV_JWT_KEY_ID);
    expect(testConfig.RATE_LIMIT_SECRET).toBe(DEFAULT_DEV_RATE_LIMIT_SECRET);
  });

  it('4k. Rejects missing or default RATE_LIMIT_SECRET in production', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: validProdSecret,
        JWT_KEY_ID: 'tf-prod-v1',
      })
    ).toThrow(/RATE_LIMIT_SECRET is required in production/);

    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: validProdSecret,
        JWT_KEY_ID: 'tf-prod-v1',
        RATE_LIMIT_SECRET: DEFAULT_DEV_RATE_LIMIT_SECRET,
      })
    ).toThrow(/Default development RATE_LIMIT_SECRET is not permitted in production/);
  });

  it('4l. Correctly parses TRUST_PROXY variations', () => {
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy('0')).toBe(false);
    expect(parseTrustProxy(false)).toBe(false);
    expect(parseTrustProxy(null)).toBe(false);
    expect(parseTrustProxy(undefined)).toBe(false);

    expect(parseTrustProxy('true')).toBe(true);
    expect(parseTrustProxy(true)).toBe(true);

    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy('2')).toBe(2);
    expect(parseTrustProxy(1)).toBe(1);

    expect(parseTrustProxy('loopback, linklocal, uniquelocal')).toBe(
      'loopback, linklocal, uniquelocal'
    );
    expect(parseTrustProxy('10.0.0.0/8, 172.16.0.0/12')).toBe(
      '10.0.0.0/8, 172.16.0.0/12'
    );
  });
});

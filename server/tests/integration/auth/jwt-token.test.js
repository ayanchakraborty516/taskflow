import { describe, it, expect } from 'vitest';
import jwt from 'jsonwebtoken';
import {
  tokenService,
  TokenService,
  JWT_CONFIG,
} from '../../../src/modules/auth/token.service.js';

describe('Unit & Integration: Token Service & JWT Security', () => {
  const sampleUserId = 'c1f7a220-c5e3-4f93-b67e-3c2242139266';
  const sampleSessionId = '7b8d4e92-3a1b-4f5c-9d8e-1a2b3c4d5e6f';

  it('1. generates access token with minimal claims and valid kid header', () => {
    const token = tokenService.generateAccessToken({
      userId: sampleUserId,
      sessionId: sampleSessionId,
    });

    expect(typeof token).toBe('string');

    // Decode header without verifying
    const decoded = jwt.decode(token, { complete: true });
    expect(decoded).toBeDefined();
    expect(decoded.header.typ).toBe('JWT');
    expect(decoded.header.alg).toBe('HS256');
    expect(decoded.header.kid).toBeDefined();

    // Verify minimal claims (no sensitive data)
    expect(decoded.payload.sub).toBe(sampleUserId);
    expect(decoded.payload.sid).toBe(sampleSessionId);
    expect(decoded.payload.iss).toBe('taskflow-api');
    expect(decoded.payload.aud).toBe('taskflow-client');
    expect(decoded.payload.iat).toBeDefined();
    expect(decoded.payload.exp).toBeDefined();
    expect(decoded.payload.exp - decoded.payload.iat).toBe(900); // 15 minutes
    expect(decoded.payload.email).toBeUndefined();
    expect(decoded.payload.role).toBeUndefined();
  });

  it('2. successfully verifies a valid access token', () => {
    const token = tokenService.generateAccessToken({
      userId: sampleUserId,
      sessionId: sampleSessionId,
    });

    const payload = tokenService.verifyAccessToken(token);
    expect(payload.sub).toBe(sampleUserId);
    expect(payload.sid).toBe(sampleSessionId);
  });

  it('3. rejects access token with invalid or tampered signature', () => {
    const token = tokenService.generateAccessToken({
      userId: sampleUserId,
      sessionId: sampleSessionId,
    });

    // Tamper with payload
    const parts = token.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        ...JSON.parse(Buffer.from(parts[1], 'base64url').toString()),
        sub: 'tampered-user-id',
      })
    ).toString('base64url');
    const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;

    expect(() => tokenService.verifyAccessToken(tamperedToken)).toThrow();
  });

  it('4. rejects access token with unknown key identifier (kid)', () => {
    // Sign token with unknown kid
    const foreignSecret =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const foreignToken = jwt.sign(
      {
        sub: sampleUserId,
        sid: sampleSessionId,
        iss: JWT_CONFIG.issuer,
        aud: JWT_CONFIG.audience,
      },
      foreignSecret,
      { algorithm: 'HS256', header: { typ: 'JWT', alg: 'HS256', kid: 'unknown-key-99' } }
    );

    expect(() => tokenService.verifyAccessToken(foreignToken)).toThrow(
      /Unknown signing key identifier/
    );
  });

  it('5. rejects expired access token with TOKEN_EXPIRED code', () => {
    const expiredSecret =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const svc = new TokenService(expiredSecret, 'test-key');

    const expiredToken = jwt.sign(
      {
        sub: sampleUserId,
        sid: sampleSessionId,
        iss: JWT_CONFIG.issuer,
        aud: JWT_CONFIG.audience,
        exp: Math.floor(Date.now() / 1000) - 30, // 30s in the past
      },
      expiredSecret,
      { algorithm: 'HS256', header: { typ: 'JWT', alg: 'HS256', kid: 'test-key' } }
    );

    expect(() => svc.verifyAccessToken(expiredToken)).toThrow(/Access token has expired/);
  });

  it('6. accepts token signed with secondary key registered for rotation', () => {
    const key1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const key2 = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

    const svc = new TokenService(key1, 'key-primary');
    svc.registerKey('key-secondary', key2);

    const tokenSignedWithKey2 = jwt.sign(
      {
        sub: sampleUserId,
        sid: sampleSessionId,
        iss: JWT_CONFIG.issuer,
        aud: JWT_CONFIG.audience,
      },
      key2,
      {
        algorithm: 'HS256',
        expiresIn: 900,
        header: { typ: 'JWT', alg: 'HS256', kid: 'key-secondary' },
      }
    );

    const payload = svc.verifyAccessToken(tokenSignedWithKey2);
    expect(payload.sub).toBe(sampleUserId);
  });

  it('7. generates 256-bit cryptographically secure refresh token and SHA-256 hash', () => {
    const rawToken = tokenService.generateRefreshToken();
    expect(typeof rawToken).toBe('string');
    // 32 bytes base64url = 43 characters
    expect(rawToken.length).toBe(43);

    const hash1 = tokenService.hashRefreshToken(rawToken);
    const hash2 = tokenService.hashRefreshToken(rawToken);
    // Hash is deterministic 64 hex characters
    expect(hash1).toBe(hash2);
    expect(hash1.length).toBe(64);
    expect(/^[0-9a-f]{64}$/.test(hash1)).toBe(true);
  });

  it('8. rejects access token missing key identifier (kid) in header', () => {
    const validSecret =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const tokenWithoutKid = jwt.sign(
      {
        sub: sampleUserId,
        sid: sampleSessionId,
        iss: JWT_CONFIG.issuer,
        aud: JWT_CONFIG.audience,
      },
      validSecret,
      { algorithm: 'HS256', header: { typ: 'JWT', alg: 'HS256' } }
    );

    expect(() => tokenService.verifyAccessToken(tokenWithoutKid)).toThrow(
      /Access token is missing key identifier \(kid\)/
    );
  });
});

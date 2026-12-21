import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import env from '../../config/env.js';
import AppError from '../../utils/AppError.js';

export const JWT_CONFIG = {
  issuer: 'taskflow-api',
  audience: 'taskflow-client',
  algorithm: 'HS256',
  expiresInSeconds: 15 * 60, // 15 minutes
  clockToleranceSeconds: 5,
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class TokenService {
  constructor(secret = env.JWT_ACCESS_SECRET, currentKeyId = env.JWT_KEY_ID) {
    this.keys = new Map();
    this.currentKeyId = currentKeyId;
    this.keys.set(currentKeyId, secret);
    if (env.JWT_PREVIOUS_KEY_ID && env.JWT_PREVIOUS_SECRET) {
      this.keys.set(env.JWT_PREVIOUS_KEY_ID, env.JWT_PREVIOUS_SECRET);
    }
  }

  /**
   * Registers a secondary/rotation key for verification during transition windows.
   *
   * @param {string} kid - Key Identifier
   * @param {string} secret - Key secret
   */
  registerKey(kid, secret) {
    if (typeof kid === 'string' && typeof secret === 'string') {
      this.keys.set(kid, secret);
    }
  }

  /**
   * Generates a 256-bit cryptographically secure opaque refresh token.
   *
   * @returns {string} URL-safe Base64 encoded token (43 chars)
   */
  generateRefreshToken() {
    return crypto.randomBytes(32).toString('base64url');
  }

  /**
   * Computes a SHA-256 digest of a raw refresh token for safe persistence.
   *
   * @param {string} rawToken
   * @returns {string} 64-character lowercase hex hash
   */
  hashRefreshToken(rawToken) {
    if (typeof rawToken !== 'string' || !rawToken) {
      throw AppError.badRequest('Invalid refresh token.', 'INVALID_TOKEN_FORMAT');
    }
    return crypto.createHash('sha256').update(rawToken).digest('hex');
  }

  /**
   * Signs a short-lived access token with minimal claims and Key Identifier (kid) in header.
   *
   * @param {Object} params - { userId, sessionId, expiresAt? } (Unix seconds)
   * @returns {string} Signed JWT string
   */
  generateAccessToken({ userId, sessionId, expiresAt }) {
    if (!userId || !sessionId) {
      throw AppError.internal(
        'Cannot sign JWT without sub (userId) and sid (sessionId).'
      );
    }

    const payload = {
      sub: userId,
      sid: sessionId,
      iss: JWT_CONFIG.issuer,
      aud: JWT_CONFIG.audience,
    };

    const secret = this.keys.get(this.currentKeyId);
    const issuedAt = Math.floor(Date.now() / 1000);
    const expiresIn =
      expiresAt === undefined
        ? JWT_CONFIG.expiresInSeconds
        : Math.min(JWT_CONFIG.expiresInSeconds, expiresAt - issuedAt);
    if (!Number.isInteger(expiresIn) || expiresIn <= 0) {
      throw AppError.unauthorized('Access token has expired.', 'TOKEN_EXPIRED');
    }

    return jwt.sign({ ...payload, iat: issuedAt }, secret, {
      algorithm: JWT_CONFIG.algorithm,
      expiresIn,
      keyid: this.currentKeyId,
      header: {
        typ: 'JWT',
        alg: JWT_CONFIG.algorithm,
        kid: this.currentKeyId,
      },
    });
  }

  /**
   * Verifies and decodes a JWT access token strictly validating algorithm, issuer,
   * audience, signature, expiration, and key identifier.
   *
   * @param {string} token
   * @returns {Object} Decoded payload
   */
  verifyAccessToken(token) {
    if (!token || typeof token !== 'string') {
      throw AppError.unauthorized('Access token is missing.', 'UNAUTHORIZED');
    }

    const decoded = jwt.decode(token, { complete: true });
    if (!decoded || !decoded.header) {
      throw AppError.unauthorized('Malformed access token.', 'INVALID_TOKEN');
    }

    const kid = decoded.header.kid;
    if (!kid || typeof kid !== 'string') {
      throw AppError.unauthorized(
        'Access token is missing key identifier (kid).',
        'INVALID_TOKEN'
      );
    }

    const secret = this.keys.get(kid);

    if (!secret) {
      throw AppError.unauthorized(
        'Unknown signing key identifier.',
        'UNKNOWN_KEY_IDENTIFIER'
      );
    }

    try {
      const payload = jwt.verify(token, secret, {
        algorithms: [JWT_CONFIG.algorithm],
        issuer: JWT_CONFIG.issuer,
        audience: JWT_CONFIG.audience,
        clockTolerance: JWT_CONFIG.clockToleranceSeconds,
      });

      if (
        typeof payload.sub !== 'string' ||
        !UUID_REGEX.test(payload.sub) ||
        typeof payload.sid !== 'string' ||
        !UUID_REGEX.test(payload.sid)
      ) {
        throw AppError.unauthorized(
          'Invalid access token subject or session identifier.',
          'INVALID_TOKEN'
        );
      }

      return payload;
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      if (err.name === 'TokenExpiredError') {
        throw AppError.unauthorized('Access token has expired.', 'TOKEN_EXPIRED');
      }
      if (err.name === 'JsonWebTokenError') {
        throw AppError.unauthorized(
          'Invalid access token signature or claims.',
          'INVALID_TOKEN'
        );
      }
      throw AppError.unauthorized('Authentication failed.', 'UNAUTHORIZED');
    }
  }
}

export const tokenService = new TokenService();
export default tokenService;

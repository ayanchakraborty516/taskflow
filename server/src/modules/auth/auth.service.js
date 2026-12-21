import crypto from 'crypto';
import userRepository from '../users/user.repository.js';
import passwordService from './password.service.js';
import tokenService, { JWT_CONFIG } from './token.service.js';
import emailService, { maskEmail } from './email.service.js';
import { normalizeEmail } from './auth.validation.js';
import { toPublicUser } from './auth.dto.js';
import { executeTransaction } from '../../database/transaction.js';
import AppError from '../../utils/AppError.js';
import logger from '../../config/logger.js';
import {
  disconnectUserSockets,
  disconnectSessionFamilySockets,
} from '../../realtime/socket.js';

const maskIp = ip => {
  if (!ip || typeof ip !== 'string') return null;
  if (ip.includes('.')) {
    const parts = ip.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.xxx`;
  }
  if (ip.includes(':')) {
    const parts = ip.split(':');
    return `${parts.slice(0, 3).join(':')}:...:xxxx`;
  }
  return '[REDACTED_IP]';
};

export class AuthService {
  constructor(
    userRepo = userRepository,
    pwdService = passwordService,
    tokService = tokenService,
    mailService = emailService
  ) {
    this.userRepo = userRepo;
    this.pwdService = pwdService;
    this.tokService = tokService;
    this.mailService = mailService;
  }

  /**
   * Registers a new user account with secure Argon2id password hashing.
   *
   * @param {Object} params - { email, displayName, password }
   * @returns {Promise<{ user: Object }>} Public user DTO
   */
  async register({ email, displayName, password }) {
    const normalizedEmail = normalizeEmail(email);

    // Validate password rules before hashing
    this.pwdService.validatePasswordRules(password);

    // Hash password using Argon2id
    const passwordHash = await this.pwdService.hashPassword(password);

    try {
      const user = await this.userRepo.createUser({
        email: normalizedEmail,
        displayName: displayName.trim(),
        passwordHash,
      });

      logger.info(
        { userId: user.id, email: maskEmail(user.email) },
        'User registered successfully'
      );

      return {
        user: toPublicUser(user),
      };
    } catch (error) {
      // Check for Prisma or PostgreSQL unique constraint violation (email already exists)
      const isUniqueConflict =
        error.code === 'P2002' ||
        error.rawCode === '23505' ||
        error.message?.includes('users_email_lower_idx') ||
        error.message?.includes('users_email_key');

      if (isUniqueConflict) {
        throw new AppError(
          'An account with this email address already exists.',
          409,
          'EMAIL_ALREADY_EXISTS',
          { field: 'email' }
        );
      }

      throw error;
    }
  }

  /**
   * Verifies user credentials securely.
   * Defends against account enumeration via constant-time dummy verification on unknown emails.
   * Rejects deactivated / inactive accounts.
   *
   * @param {string} email
   * @param {string} password
   * @returns {Promise<{ user: Object, needsRehash: boolean }>} Minimal internal verification result
   */
  async verifyCredentials(email, password) {
    const normalizedEmail = normalizeEmail(email);

    if (!normalizedEmail || !password || typeof password !== 'string') {
      await this.pwdService.dummyVerify(password || 'dummy');
      throw AppError.unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
    }

    const authUser = await this.userRepo.findAuthUserByEmail(normalizedEmail);

    // User not found -> run constant-time dummy verification to mitigate timing attacks
    if (!authUser) {
      await this.pwdService.dummyVerify(password);
      throw AppError.unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
    }

    // Account has no password set (e.g. OAuth-only account)
    if (!authUser.passwordHash) {
      await this.pwdService.dummyVerify(password);
      throw AppError.unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
    }

    // Verify Argon2id password hash BEFORE revealing account deactivation status
    const isValid = await this.pwdService.verifyPassword(authUser.passwordHash, password);

    if (!isValid) {
      throw AppError.unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
    }

    // Account deactivated -> block authentication only after password proof
    if (!authUser.isActive) {
      throw AppError.forbidden(
        'Account has been deactivated. Please contact support.',
        'ACCOUNT_DEACTIVATED'
      );
    }

    const needsRehash = this.pwdService.needsRehash(authUser.passwordHash);

    return {
      user: toPublicUser(authUser),
      passwordHash: authUser.passwordHash,
      needsRehash,
    };
  }

  /**
   * Authenticates user credentials, atomically initializes SessionFamily and initial Session,
   * and issues a signed access token and raw refresh token.
   *
   * @param {Object} params - { email, password, ipAddress, userAgent }
   * @returns {Promise<{ accessToken: string, expiresIn: number, user: Object, rawRefreshToken: string }>}
   */
  async login({ email, password, ipAddress = null, userAgent = null }) {
    // 1. Verify credentials (handles timing-safe dummy verify and isActive check)
    const {
      user,
      passwordHash: verifiedPasswordHash,
      needsRehash,
    } = await this.verifyCredentials(email, password);

    // If password hash was generated with older parameters, precompute rehash outside transaction
    // to keep CPU-intensive Argon2 computation outside database locks.
    let upgradedPasswordHash = null;
    if (needsRehash) {
      try {
        upgradedPasswordHash = await this.pwdService.hashPassword(password);
      } catch (err) {
        logger.warn({ userId: user.id, err }, 'Failed to precompute rehash on login');
      }
    }

    // 2. Generate cryptographically secure refresh token
    const rawRefreshToken = this.tokService.generateRefreshToken();
    const refreshTokenHash = this.tokService.hashRefreshToken(rawRefreshToken);

    // 3. Atomically create SessionFamily and initial Session
    const sessionResult = await executeTransaction(async tx => {
      // Lock user row first to serialize with logout-all, password reset, and account deactivation
      await tx.$queryRaw`
        SELECT id FROM "users" WHERE id = ${user.id}::uuid FOR UPDATE
      `;

      const clockRows = await tx.$queryRaw`SELECT clock_timestamp() AS now`;
      const now = new Date(clockRows[0].now);
      const familyExpiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000); // 30 days absolute
      const sessionExpiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000); // 7 days sliding

      const activeUser = await tx.user.findUnique({
        where: { id: user.id },
        select: { id: true, isActive: true, passwordHash: true },
      });

      if (!activeUser || !activeUser.isActive) {
        throw AppError.forbidden(
          'Account has been deactivated. Please contact support.',
          'ACCOUNT_DEACTIVATED'
        );
      }

      // Concurrency race guard: if password was changed, reset, or rehashed concurrently
      // between credential verification and transaction execution, reject as stale.
      if (activeUser.passwordHash !== verifiedPasswordHash) {
        throw AppError.unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
      }

      // If password hash was generated with older parameters, upgrade it safely under the user row lock
      if (upgradedPasswordHash) {
        await tx.user.update({
          where: { id: user.id },
          data: { passwordHash: upgradedPasswordHash },
        });
        logger.info(
          { userId: user.id },
          'Password hash upgraded to latest security profile'
        );
      }

      const family = await tx.sessionFamily.create({
        data: {
          userId: user.id,
          createdAt: now,
          expiresAt: familyExpiresAt,
        },
      });

      const session = await tx.session.create({
        data: {
          userId: user.id,
          refreshTokenHash,
          familyId: family.id,
          expiresAt: sessionExpiresAt,
          ipAddress,
          userAgent,
          createdAt: now,
          lastUsedAt: now,
        },
      });

      return {
        familyId: family.id,
        sessionId: session.id,
      };
    });

    // 4. Sign short-lived JWT access token
    const accessToken = this.tokService.generateAccessToken({
      userId: user.id,
      sessionId: sessionResult.sessionId,
    });

    logger.info(
      { userId: user.id, sessionId: sessionResult.sessionId },
      'User logged in successfully'
    );

    return {
      accessToken,
      expiresIn: JWT_CONFIG.expiresInSeconds,
      user,
      rawRefreshToken,
    };
  }

  /**
   * Another tab rotated our session. Rebind the still-valid JWT to the current
   * cookie without consuming that cookie or extending the JWT's lifetime.
   */
  async syncSession({ userId, sessionId, expiresAt, rawRefreshToken }) {
    if (
      !rawRefreshToken ||
      typeof rawRefreshToken !== 'string' ||
      !Number.isInteger(expiresAt)
    ) {
      throw AppError.unauthorized('Session is no longer active.', 'SESSION_REVOKED');
    }

    const hash = this.tokService.hashRefreshToken(rawRefreshToken);
    const [active] = await this.userRepo.prisma.$queryRaw`
      SELECT successor.id
      FROM sessions AS prior
      JOIN session_families AS family ON family.id = prior.family_id AND family.user_id = prior.user_id
      JOIN sessions AS successor ON successor.family_id = family.id AND successor.user_id = prior.user_id
      JOIN users AS account ON account.id = prior.user_id
      WHERE prior.id = ${sessionId}::uuid AND prior.user_id = ${userId}::uuid
        AND prior.revoked_at = prior.last_used_at AND prior.expires_at > clock_timestamp()
        AND successor.refresh_token_hash = ${hash} AND successor.created_at >= prior.revoked_at
        AND successor.revoked_at IS NULL AND successor.expires_at > clock_timestamp()
        AND family.revoked_at IS NULL AND family.expires_at > clock_timestamp()
        AND account.is_active
    `;
    if (!active) {
      throw AppError.unauthorized('Session is no longer active.', 'SESSION_REVOKED');
    }

    const accessToken = this.tokService.generateAccessToken({
      userId,
      sessionId: active.id,
      expiresAt,
    });
    const expiresIn = Math.min(
      JWT_CONFIG.expiresInSeconds,
      expiresAt - Math.floor(Date.now() / 1000)
    );
    return { accessToken, expiresIn };
  }

  /**
   * Rotates a refresh token atomically with strict lock ordering, replay detection,
   * absolute family expiration capping, and anti-rollback error handling.
   *
   * Lock ordering:
   * 1. users row lock (SELECT id FROM users WHERE id = $1 FOR UPDATE)
   * 2. session_families row lock (SELECT ... FROM session_families WHERE id = $1 FOR UPDATE)
   * 3. sessions update/check
   * 4. sessions insert (successor)
   *
   * @param {Object} params - { rawRefreshToken, ipAddress, userAgent }
   * @returns {Promise<{ accessToken: string, expiresIn: number, rawRefreshToken: string }>}
   */
  async rotateRefreshToken({ rawRefreshToken, ipAddress = null, userAgent = null }) {
    if (!rawRefreshToken || typeof rawRefreshToken !== 'string') {
      throw AppError.unauthorized('Refresh token is required.', 'MISSING_REFRESH_TOKEN');
    }

    const refreshTokenHash = this.tokService.hashRefreshToken(rawRefreshToken);

    // Initial pre-transaction lookup to find the candidate session
    const candidateSession = await this.userRepo.prisma.session.findUnique({
      where: { refreshTokenHash },
    });

    if (!candidateSession) {
      logger.warn('Refresh attempted with unknown refresh token hash');
      throw AppError.unauthorized(
        'Invalid or expired refresh token.',
        'INVALID_REFRESH_TOKEN'
      );
    }

    // Execute atomic rotation inside transaction with strict lock ordering
    const result = await executeTransaction(async tx => {
      // 1. Acquire exclusive lock on users row FIRST (Level 1 in universal hierarchy)
      // This enforces a strict monotonic lock hierarchy across login, logoutAll, deactivateUser, and rotateRefreshToken:
      // Level 1: users -> Level 2: session_families -> Level 3: sessions
      // This completely eliminates lock-order inversion and foreign-key key-share deadlocks when inserting into sessions.
      await tx.$queryRaw`
        SELECT id FROM "users" WHERE id = ${candidateSession.userId}::uuid FOR UPDATE
      `;

      const clockRows = await tx.$queryRaw`SELECT clock_timestamp() AS now`;
      const now = new Date(clockRows[0].now);

      // 2. Acquire exclusive row lock on session_families (Level 2 in hierarchy)
      const families = await tx.$queryRaw`
        SELECT id, "user_id" AS "userId", "created_at" AS "createdAt", "expires_at" AS "expiresAt", "revoked_at" AS "revokedAt"
        FROM "session_families"
        WHERE id = ${candidateSession.familyId}::uuid
        FOR UPDATE
      `;

      if (!families || families.length === 0) {
        return { outcome: 'INVALID_TOKEN' };
      }

      const family = families[0];

      // 3. Check if the session family was already revoked
      if (family.revokedAt) {
        return { outcome: 'FAMILY_REVOKED', familyId: family.id };
      }

      // 4. Check absolute family expiration (30 days maximum lifetime)
      if (new Date(family.expiresAt) <= now) {
        return { outcome: 'FAMILY_EXPIRED', familyId: family.id };
      }

      // 5. Fetch the authoritative current state of the candidate session inside the lock
      const currentSession = await tx.session.findUnique({
        where: { id: candidateSession.id },
      });

      if (!currentSession) {
        return { outcome: 'INVALID_TOKEN' };
      }

      // 6. Check if the candidate session was already revoked (Token Reuse / Race Condition)
      if (currentSession.revokedAt !== null) {
        const elapsedMs = now.getTime() - new Date(currentSession.revokedAt).getTime();

        const sessionIp = currentSession.ipAddress ?? null;
        const sessionUa = currentSession.userAgent ?? null;
        const incomingIp = ipAddress ?? null;
        const incomingUa = userAgent ?? null;

        // User-Agent comparison:
        // A differing User-Agent within the grace window strongly indicates an alien client process
        // (e.g. automated scraper, curl, or another device) attempting to replay the consumed token.
        const isUserAgentMismatch = Boolean(
          sessionUa && incomingUa && sessionUa !== incomingUa
        );

        // IP address comparison:
        // IP addresses are untrusted network signals that legitimately fluctuate during mobile
        // cellular/Wi-Fi handover, multi-homed routing, or round-robin proxy pools.
        // Therefore, IP mismatch is logged as an anomaly but does NOT by itself invalidate an in-flight grace window.
        const isIpMismatch = Boolean(sessionIp && incomingIp && sessionIp !== incomingIp);

        // Grace/collision window for concurrent in-flight requests (<= 3 seconds):
        // If within 3 seconds and User-Agent does not contradict the recorded session, treat as a concurrent
        // collision (e.g. React StrictMode, multi-tab race, or mobile network handover retry).
        // CRITICAL INVARIANT: Returning CONCURRENT_COLLISION returns HTTP 409 and NEVER issues new credentials.
        if (elapsedMs <= 3000 && !isUserAgentMismatch) {
          logger.warn(
            {
              sessionId: currentSession.id,
              familyId: family.id,
              elapsedMs,
              isIpMismatch,
              sessionIp: maskIp(sessionIp),
              incomingIp: maskIp(incomingIp),
            },
            'Concurrent refresh collision detected within grace window'
          );
          return { outcome: 'CONCURRENT_COLLISION' };
        }

        // Token reuse / confirmed replay detected (> 3 seconds or contradictory User-Agent) -> Revoke the entire session family!
        logger.warn(
          {
            sessionId: currentSession.id,
            familyId: family.id,
            elapsedMs,
            isUserAgentMismatch,
            isIpMismatch,
            sessionIp: maskIp(sessionIp),
            incomingIp: maskIp(incomingIp),
          },
          'Refresh token replay detected. Revoking entire session family.'
        );

        await tx.sessionFamily.update({
          where: { id: family.id },
          data: { revokedAt: now },
        });

        await tx.session.updateMany({
          where: { familyId: family.id, revokedAt: null },
          data: { revokedAt: now },
        });

        return { outcome: 'SUSPECTED_REPLAY', familyId: family.id };
      }

      // 6. Check sliding session expiration (e.g. 7 days without refresh)
      if (new Date(currentSession.expiresAt) <= now) {
        return { outcome: 'SESSION_EXPIRED' };
      }

      // 7. Atomically consume the predecessor session
      const updateResult = await tx.session.updateMany({
        where: { id: currentSession.id, revokedAt: null },
        data: { revokedAt: now, lastUsedAt: now },
      });

      if (updateResult.count === 0) {
        // Fallback in case of an unforeseen race
        return { outcome: 'CONCURRENT_COLLISION' };
      }

      // 8. Verify the user exists and is active
      const user = await tx.user.findUnique({
        where: { id: family.userId },
        select: { id: true, isActive: true },
      });

      if (!user || !user.isActive) {
        return { outcome: 'ACCOUNT_DEACTIVATED' };
      }

      // 9. Successor session expiration capped by family's absolute expiration
      const slidingExpiry = now.getTime() + 7 * 24 * 60 * 60 * 1000;
      const absoluteExpiry = new Date(family.expiresAt).getTime();
      const successorExpiresAt = new Date(Math.min(slidingExpiry, absoluteExpiry));

      // 10. Generate cryptographically secure replacement refresh token
      const newRawRefreshToken = this.tokService.generateRefreshToken();
      const newRefreshTokenHash = this.tokService.hashRefreshToken(newRawRefreshToken);

      // 11. Create successor session record
      const successorSession = await tx.session.create({
        data: {
          userId: user.id,
          familyId: family.id,
          refreshTokenHash: newRefreshTokenHash,
          expiresAt: successorExpiresAt,
          ipAddress,
          userAgent,
          createdAt: now,
          lastUsedAt: now,
        },
      });

      return {
        outcome: 'SUCCESS',
        userId: user.id,
        sessionId: successorSession.id,
        rawRefreshToken: newRawRefreshToken,
      };
    });

    // Handle post-commit outcome dispatch (errors thrown outside transaction prevent rollback trap)
    switch (result.outcome) {
      case 'SUCCESS': {
        const accessToken = this.tokService.generateAccessToken({
          userId: result.userId,
          sessionId: result.sessionId,
        });

        logger.info(
          { userId: result.userId, sessionId: result.sessionId },
          'Refresh token rotated successfully'
        );

        return {
          accessToken,
          expiresIn: JWT_CONFIG.expiresInSeconds,
          rawRefreshToken: result.rawRefreshToken,
        };
      }

      case 'CONCURRENT_COLLISION':
        throw new AppError(
          'A concurrent refresh request is already in progress.',
          409,
          'CONCURRENT_REFRESH_IN_PROGRESS'
        );

      case 'SUSPECTED_REPLAY':
        disconnectSessionFamilySockets(
          result.familyId,
          'SESSION_REVOKED_REPLAY_DETECTED'
        );
        throw AppError.unauthorized(
          'Session revoked due to detected token reuse.',
          'SESSION_REVOKED_REPLAY_DETECTED'
        );

      case 'FAMILY_REVOKED':
        disconnectSessionFamilySockets(result.familyId, 'SESSION_FAMILY_REVOKED');
        throw AppError.unauthorized(
          'Session family has been revoked.',
          'SESSION_FAMILY_REVOKED'
        );

      case 'FAMILY_EXPIRED':
      case 'SESSION_EXPIRED':
        throw AppError.unauthorized(
          'Session has expired. Please log in again.',
          'SESSION_EXPIRED'
        );

      case 'ACCOUNT_DEACTIVATED':
        disconnectUserSockets(candidateSession.userId, 'ACCOUNT_DEACTIVATED');
        throw AppError.forbidden(
          'Account has been deactivated. Please contact support.',
          'ACCOUNT_DEACTIVATED'
        );

      case 'INVALID_TOKEN':
      default:
        throw AppError.unauthorized(
          'Invalid or expired refresh token.',
          'INVALID_REFRESH_TOKEN'
        );
    }
  }

  /**
   * Idempotently revokes the session family and associated child sessions
   * for the given refresh token.
   *
   * @param {Object} params - { rawRefreshToken }
   * @returns {Promise<{ success: boolean }>}
   */
  async logout({ rawRefreshToken }) {
    if (!rawRefreshToken || typeof rawRefreshToken !== 'string') {
      return { success: true };
    }

    let refreshTokenHash;
    try {
      refreshTokenHash = this.tokService.hashRefreshToken(rawRefreshToken);
    } catch {
      return { success: true };
    }

    const candidateSession = await this.userRepo.prisma.session.findUnique({
      where: { refreshTokenHash },
      select: { id: true, familyId: true },
    });

    if (!candidateSession) {
      return { success: true };
    }

    await executeTransaction(
      async tx => {
        // Lock the specific SessionFamily row
        const families = await tx.$queryRaw`
          SELECT id, "revoked_at" AS "revokedAt"
          FROM "session_families"
          WHERE id = ${candidateSession.familyId}::uuid
          FOR UPDATE
        `;

        if (!families || families.length === 0) {
          return;
        }

        const family = families[0];

        // If already revoked, operation is idempotent
        if (family.revokedAt) {
          return;
        }

        const clockRows = await tx.$queryRaw`SELECT clock_timestamp() AS now`;
        const now = new Date(clockRows[0].now);

        // Atomically revoke the session family
        await tx.sessionFamily.update({
          where: { id: family.id },
          data: { revokedAt: now },
        });

        // Invalidate all active child sessions in this family
        await tx.session.updateMany({
          where: { familyId: family.id, revokedAt: null },
          data: { revokedAt: now },
        });
      },
      { retryOnTransient: true }
    );

    disconnectSessionFamilySockets(candidateSession.familyId, 'LOGOUT');

    logger.info(
      { familyId: candidateSession.familyId },
      'Session family revoked successfully on logout'
    );

    return { success: true };
  }

  /**
   * Atomically revokes all active session families and active sessions
   * belonging to the authenticated user.
   *
   * @param {Object} params - { userId }
   * @returns {Promise<{ success: boolean }>}
   */
  async logoutAll({ userId }) {
    if (!userId || typeof userId !== 'string') {
      throw AppError.unauthorized('User identity is required.', 'UNAUTHORIZED');
    }

    const result = await executeTransaction(
      async tx => {
        // 1. Lock user row to serialize with concurrent logins, logouts, and deactivations
        const users = await tx.$queryRaw`
          SELECT id, "is_active" AS "isActive"
          FROM "users"
          WHERE id = ${userId}::uuid
          FOR UPDATE
        `;

        if (!users || users.length === 0) {
          return { outcome: 'USER_NOT_FOUND' };
        }

        if (!users[0].isActive) {
          return { outcome: 'ACCOUNT_DEACTIVATED' };
        }

        const clockRows = await tx.$queryRaw`SELECT clock_timestamp() AS now`;
        const now = new Date(clockRows[0].now);

        // 2. Revoke all active session families belonging to this user
        const familyResult = await tx.sessionFamily.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now },
        });

        // 3. Invalidate all active sessions belonging to this user
        const sessionResult = await tx.session.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now },
        });

        return {
          outcome: 'SUCCESS',
          revokedFamiliesCount: familyResult.count,
          revokedSessionsCount: sessionResult.count,
        };
      },
      { retryOnTransient: true }
    );

    if (result.outcome === 'ACCOUNT_DEACTIVATED') {
      throw AppError.forbidden(
        'Account has been deactivated. Please contact support.',
        'ACCOUNT_DEACTIVATED'
      );
    }

    if (result.outcome === 'USER_NOT_FOUND') {
      throw AppError.unauthorized('User not found.', 'UNAUTHORIZED');
    }

    disconnectUserSockets(userId, 'LOGOUT_ALL');

    logger.info(
      {
        userId,
        revokedFamiliesCount: result.revokedFamiliesCount,
        revokedSessionsCount: result.revokedSessionsCount,
      },
      'All active sessions revoked successfully on logout-all'
    );

    return { success: true };
  }

  /**
   * Generates a cryptographically secure, 32-byte (256-bit) base64url-encoded reset token.
   * Exactly 43 URL-safe characters.
   *
   * @returns {string}
   */
  generatePasswordResetToken() {
    return crypto.randomBytes(32).toString('base64url');
  }

  /**
   * Generates a deterministic SHA-256 hex digest of a raw reset token for secure storage.
   *
   * @param {string} rawToken
   * @returns {string}
   */
  hashPasswordResetToken(rawToken) {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
  }

  /**
   * Requests a password reset for an account.
   * Always returns a generic, privacy-preserving success response regardless of whether
   * the email exists, is deactivated, or lacks credentials (anti-enumeration).
   *
   * If an active account exists:
   * 1. Monotonic transaction: locks user row (Level 1), invalidates prior reset tokens (Level 2),
   *    and creates a new unconsumed token record.
   * 2. Post-commit ephemeral dispatch: sends email with raw token link.
   *
   * @param {Object} params - { email, ipAddress }
   * @returns {Promise<{ message: string }>}
   */
  async requestPasswordReset({ email }) {
    const normalizedEmail = normalizeEmail(email);

    if (!normalizedEmail || typeof normalizedEmail !== 'string') {
      return {
        message:
          'If an active account exists for that email address, password reset instructions have been sent.',
      };
    }

    // Lookup user using safe internal projection
    const user = await this.userRepo.findByEmail(normalizedEmail, undefined, {
      id: true,
      email: true,
      isActive: true,
    });

    // If account does not exist or is deactivated, return identical generic response
    if (!user || !user.isActive) {
      logger.info(
        { email: normalizedEmail ? '[REDACTED_EMAIL]' : null },
        'Password reset requested for non-existent or inactive account'
      );
      return {
        message:
          'If an active account exists for that email address, password reset instructions have been sent.',
      };
    }

    const rawToken = this.generatePasswordResetToken();
    const tokenHash = this.hashPasswordResetToken(rawToken);

    // Atomically invalidate prior tokens and persist new token with Level 1 -> Level 2 lock ordering
    await executeTransaction(
      async tx => {
        // Level 1: Lock user row
        await tx.$queryRaw`
          SELECT id FROM "users" WHERE id = ${user.id}::uuid FOR UPDATE
        `;

        const activeUser = await tx.user.findUnique({
          where: { id: user.id },
          select: { id: true, isActive: true },
        });

        if (!activeUser || !activeUser.isActive) {
          return;
        }

        // Level 2: Invalidate all existing unconsumed reset tokens for this user using database clock
        await tx.$executeRaw`
          UPDATE "password_reset_tokens"
          SET used_at = clock_timestamp()
          WHERE user_id = ${user.id}::uuid AND used_at IS NULL
        `;

        // Level 2: Create new reset token using database clock (15-minute validity window)
        const tokenId = crypto.randomUUID();
        await tx.$executeRaw`
          INSERT INTO "password_reset_tokens" ("id", "user_id", "token_hash", "expires_at", "created_at")
          VALUES (${tokenId}::uuid, ${user.id}::uuid, ${tokenHash}, clock_timestamp() + INTERVAL '15 minutes', clock_timestamp())
        `;
      },
      { retryOnTransient: true }
    );

    // Post-Commit Ephemeral Dispatch: Raw token exists only in memory
    try {
      await this.mailService.sendPasswordResetEmail({
        to: user.email,
        rawToken,
      });
    } catch (mailError) {
      logger.error(
        { err: mailError, userId: user.id },
        'Failed to dispatch password reset email post-commit'
      );
      // Fail open to client: do not reveal internal mail dispatch failure to client
    }

    return {
      message:
        'If an active account exists for that email address, password reset instructions have been sent.',
    };
  }

  /**
   * Resets a user's password using a valid, unconsumed password reset token.
   *
   * Architectural invariants:
   * 1. Validate token format (43 chars, base64url).
   * 2. Non-locking lookup to discover candidate userId and reject consumed/expired tokens before Argon2.
   * 3. Pre-hash proposed password outside transaction using Argon2id.
   * 4. Interactive transaction strictly following universal monotonic lock ordering:
   *    Level 1: users (FOR UPDATE)
   *    Level 2: password_reset_tokens (FOR UPDATE)
   *    Level 3: session_families (revocation)
   *    Level 4: sessions (revocation)
   * 5. Atomically consumes token, invalidates siblings, updates password hash, and revokes all sessions.
   *
   * @param {Object} params - { token, password }
   * @returns {Promise<{ message: string }>}
   */
  async resetPassword({ token: rawToken, password }) {
    if (
      !rawToken ||
      typeof rawToken !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(rawToken)
    ) {
      throw AppError.badRequest(
        'Invalid or expired password reset token.',
        'INVALID_OR_EXPIRED_TOKEN'
      );
    }

    this.pwdService.validatePasswordRules(password);

    const tokenHash = this.hashPasswordResetToken(rawToken);

    // Non-locking discovery lookup evaluating expiration via PostgreSQL clock_timestamp()
    const existingToken = await this.userRepo.findPasswordResetToken(tokenHash);

    if (
      !existingToken ||
      existingToken.isUsed ||
      existingToken.isExpired ||
      existingToken.usedAt !== null
    ) {
      throw AppError.badRequest(
        'Invalid or expired password reset token.',
        'INVALID_OR_EXPIRED_TOKEN'
      );
    }

    const targetUserId = existingToken.userId;

    // Pre-hash password with Argon2id outside transaction to protect database pool
    const newPasswordHash = await this.pwdService.hashPassword(password);

    // Execute atomic transaction with strictly monotonic lock order
    await executeTransaction(
      async tx => {
        // Level 1: Acquire lock on User row
        await tx.$queryRaw`
          SELECT id FROM "users" WHERE id = ${targetUserId}::uuid FOR UPDATE
        `;

        const user = await tx.user.findUnique({
          where: { id: targetUserId },
          select: { id: true, isActive: true },
        });

        if (!user || !user.isActive) {
          throw AppError.badRequest(
            'Invalid or expired password reset token.',
            'INVALID_OR_EXPIRED_TOKEN'
          );
        }

        // Level 2: Acquire lock on PasswordResetToken row and evaluate expiration under lock via clock_timestamp()
        const lockedTokens = await tx.$queryRaw`
          SELECT id, user_id AS "userId", expires_at AS "expiresAt", used_at AS "usedAt",
                 (expires_at <= clock_timestamp()) AS "isExpired",
                 (used_at IS NOT NULL) AS "isUsed"
          FROM "password_reset_tokens"
          WHERE id = ${existingToken.id}::uuid
          FOR UPDATE
        `;

        const lockedToken = lockedTokens[0];

        if (
          !lockedToken ||
          lockedToken.isUsed ||
          lockedToken.isExpired ||
          lockedToken.usedAt !== null
        ) {
          throw AppError.badRequest(
            'Invalid or expired password reset token.',
            'INVALID_OR_EXPIRED_TOKEN'
          );
        }

        // Consume the reset token using PostgreSQL database clock
        await tx.$executeRaw`
          UPDATE "password_reset_tokens"
          SET used_at = clock_timestamp()
          WHERE id = ${lockedToken.id}::uuid
        `;

        // Invalidate any other unconsumed reset tokens for this user using PostgreSQL database clock
        await tx.$executeRaw`
          UPDATE "password_reset_tokens"
          SET used_at = clock_timestamp()
          WHERE user_id = ${targetUserId}::uuid AND used_at IS NULL
        `;

        // Update the user's password hash
        await tx.user.update({
          where: { id: targetUserId },
          data: { passwordHash: newPasswordHash },
        });

        // Level 3 & Level 4: Revoke all existing session families and child sessions using PostgreSQL clock
        await tx.$executeRaw`
          UPDATE "session_families"
          SET revoked_at = clock_timestamp()
          WHERE user_id = ${targetUserId}::uuid AND revoked_at IS NULL
        `;

        await tx.$executeRaw`
          UPDATE "sessions"
          SET revoked_at = clock_timestamp()
          WHERE user_id = ${targetUserId}::uuid AND revoked_at IS NULL
        `;
      },
      { retryOnTransient: true }
    );

    disconnectUserSockets(targetUserId, 'PASSWORD_RESET');

    logger.info(
      { userId: targetUserId },
      'Password reset completed successfully; all existing sessions revoked'
    );

    return {
      message:
        'Your password has been successfully reset. Please log in with your new password.',
    };
  }

  /**
   * Authenticated password change.
   *
   * Invariants:
   * 1. Rejects identical password reuse (HTTP 400 PASSWORD_REUSE_FORBIDDEN).
   * 2. Pre-verifies current password and pre-hashes new password outside transaction.
   * 3. Interactive transaction with Level 1 -> Level 2 -> Level 3/4 lock order.
   * 4. Stale-credential check under row lock to prevent concurrent mutation overwrite.
   * 5. Revokes all active session families and child sessions.
   *
   * @param {Object} params - { userId, currentPassword, newPassword }
   * @returns {Promise<{ message: string }>}
   */
  async changePassword({ userId, currentPassword, newPassword }) {
    if (!userId) {
      throw AppError.unauthorized('Authentication required.', 'AUTHENTICATION_REQUIRED');
    }

    if (!currentPassword || typeof currentPassword !== 'string') {
      throw AppError.badRequest('Current password is required.', 'VALIDATION_ERROR');
    }

    if (!newPassword || typeof newPassword !== 'string') {
      throw AppError.badRequest('New password is required.', 'VALIDATION_ERROR');
    }

    if (currentPassword === newPassword) {
      throw AppError.badRequest(
        'New password cannot be identical to current password.',
        'PASSWORD_REUSE_FORBIDDEN'
      );
    }

    this.pwdService.validatePasswordRules(newPassword);

    const authUser = await this.userRepo.findById(userId, undefined, {
      id: true,
      passwordHash: true,
      isActive: true,
    });

    if (!authUser || !authUser.isActive || !authUser.passwordHash) {
      throw AppError.unauthorized('Invalid current password.', 'INVALID_CREDENTIALS');
    }

    // Verify current password with Argon2id outside transaction
    const isValid = await this.pwdService.verifyPassword(
      authUser.passwordHash,
      currentPassword
    );
    if (!isValid) {
      throw AppError.unauthorized('Invalid current password.', 'INVALID_CREDENTIALS');
    }

    const snapshotHash = authUser.passwordHash;

    // Pre-hash new password with Argon2id outside transaction
    const newPasswordHash = await this.pwdService.hashPassword(newPassword);

    await executeTransaction(
      async tx => {
        // Level 1: Acquire lock on user row
        await tx.$queryRaw`
          SELECT id FROM "users" WHERE id = ${userId}::uuid FOR UPDATE
        `;

        const lockedUser = await tx.user.findUnique({
          where: { id: userId },
          select: { id: true, isActive: true, passwordHash: true },
        });

        if (!lockedUser || !lockedUser.isActive) {
          throw AppError.forbidden(
            'Account has been deactivated. Please contact support.',
            'ACCOUNT_DEACTIVATED'
          );
        }

        // Stale credential guard: ensure password was not changed concurrently
        if (lockedUser.passwordHash !== snapshotHash) {
          throw new AppError(
            'Your password was recently modified in another session. Please refresh and try again.',
            409,
            'CONCURRENT_CREDENTIAL_MUTATION'
          );
        }

        // Update password hash
        await tx.user.update({
          where: { id: userId },
          data: { passwordHash: newPasswordHash },
        });

        // Level 2: Invalidate all outstanding reset tokens using PostgreSQL clock
        await tx.$executeRaw`
          UPDATE "password_reset_tokens"
          SET used_at = clock_timestamp()
          WHERE user_id = ${userId}::uuid AND used_at IS NULL
        `;

        // Level 3 & Level 4: Revoke all active session families and child sessions using PostgreSQL clock
        await tx.$executeRaw`
          UPDATE "session_families"
          SET revoked_at = clock_timestamp()
          WHERE user_id = ${userId}::uuid AND revoked_at IS NULL
        `;

        await tx.$executeRaw`
          UPDATE "sessions"
          SET revoked_at = clock_timestamp()
          WHERE user_id = ${userId}::uuid AND revoked_at IS NULL
        `;
      },
      { retryOnTransient: true }
    );

    disconnectUserSockets(userId, 'PASSWORD_CHANGED');

    logger.info({ userId }, 'Password changed successfully; all active sessions revoked');

    return {
      message:
        'Your password has been changed successfully. All active sessions have been revoked.',
    };
  }
}

export const authService = new AuthService();
export default authService;

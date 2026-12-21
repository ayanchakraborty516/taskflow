import { getPrismaClient } from '../../database/prisma.js';
import { disconnectUserSockets } from '../../realtime/socket.js';

/**
 * Public User Projection: Safe for API responses, client payloads, and public lookups.
 * Guaranteed to never expose password hashes or revocation timestamps.
 */
export const PUBLIC_USER_SELECT = {
  id: true,
  email: true,
  displayName: true,
  avatarUrl: true,
  createdAt: true,
};

/**
 * Internal Authentication Projection: Exclusively used by AuthService for credential verification.
 */
export const AUTH_USER_SELECT = {
  id: true,
  email: true,
  displayName: true,
  avatarUrl: true,
  passwordHash: true,
  isActive: true,
  deactivatedAt: true,
  createdAt: true,
};

export class UserRepository {
  constructor(prisma = getPrismaClient()) {
    this.prisma = prisma;
  }

  /**
   * Type-safe email normalization applying trimming, Unicode NFKC normalization,
   * and lowercasing.
   */
  normalizeEmail(email) {
    if (typeof email !== 'string') {
      return '';
    }
    return email.trim().normalize('NFKC').toLowerCase();
  }

  /**
   * Atomically creates a new user, returning the sanitized public projection.
   *
   * @param {Object} data - { email, displayName, passwordHash, avatarUrl }
   * @param {Object} [tx] - Optional transaction client
   * @returns {Promise<Object>} Public user record
   */
  async createUser(data, tx = this.prisma) {
    const normalizedEmail = this.normalizeEmail(data.email);

    return tx.user.create({
      data: {
        email: normalizedEmail,
        displayName: data.displayName ? data.displayName.trim() : '',
        passwordHash: data.passwordHash || null,
        avatarUrl: data.avatarUrl || null,
        isActive: data.isActive !== undefined ? data.isActive : true,
      },
      select: PUBLIC_USER_SELECT,
    });
  }

  /**
   * Finds a user by ID using safe public projection by default.
   */
  async findById(id, tx = this.prisma, select = PUBLIC_USER_SELECT) {
    return tx.user.findUnique({
      where: { id },
      select,
    });
  }

  /**
   * Finds a user by email using safe public projection.
   */
  async findByEmail(email, tx = this.prisma, select = PUBLIC_USER_SELECT) {
    return tx.user.findUnique({
      where: { email: this.normalizeEmail(email) },
      select,
    });
  }

  /**
   * Internal-only query: Retrieves user credentials specifically for authentication verification.
   * Must NEVER be exposed directly in API controllers.
   */
  async findAuthUserByEmail(email, tx = this.prisma) {
    return tx.user.findUnique({
      where: { email: this.normalizeEmail(email) },
      select: AUTH_USER_SELECT,
    });
  }

  /**
   * Hardened profile update with mass-assignment protection.
   * Only permits updating displayName, avatarUrl, and email.
   */
  async updateUser(id, data, tx = this.prisma) {
    const updatePayload = {};

    if (data.displayName !== undefined && typeof data.displayName === 'string') {
      updatePayload.displayName = data.displayName.trim();
    }

    if (data.avatarUrl !== undefined) {
      updatePayload.avatarUrl = data.avatarUrl;
    }

    if (data.email !== undefined && typeof data.email === 'string') {
      updatePayload.email = this.normalizeEmail(data.email);
    }

    return tx.user.update({
      where: { id },
      data: updatePayload,
      select: PUBLIC_USER_SELECT,
    });
  }

  /**
   * Deactivates a user and atomically revokes all existing active sessions.
   */
  async deactivateUser(id, tx = this.prisma) {
    const executeDeactivation = async clientTx => {
      const now = new Date();

      const user = await clientTx.user.update({
        where: { id },
        data: {
          isActive: false,
          deactivatedAt: now,
        },
        select: PUBLIC_USER_SELECT,
      });

      // Atomically revoke all active session families and child sessions for this user
      await clientTx.sessionFamily.updateMany({
        where: {
          userId: id,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
        },
      });

      await clientTx.session.updateMany({
        where: {
          userId: id,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
        },
      });

      return user;
    };

    if (tx !== this.prisma) {
      return executeDeactivation(tx);
    }

    const user = await this.prisma.$transaction(executeDeactivation);
    disconnectUserSockets(id, 'ACCOUNT_DEACTIVATED');
    return user;
  }

  async createSessionFamily(familyData, tx = this.prisma) {
    return tx.sessionFamily.create({
      data: familyData,
    });
  }

  async findSessionFamilyById(id, tx = this.prisma) {
    return tx.sessionFamily.findUnique({
      where: { id },
    });
  }

  async createSession(sessionData, tx = this.prisma) {
    if (sessionData.familyId) {
      const familyExists = await tx.sessionFamily.findUnique({
        where: { id: sessionData.familyId },
      });
      if (!familyExists) {
        await tx.sessionFamily.create({
          data: {
            id: sessionData.familyId,
            userId: sessionData.userId,
            expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          },
        });
      }
    }
    return tx.session.create({
      data: sessionData,
    });
  }

  async findSessionByTokenHash(refreshTokenHash, tx = this.prisma) {
    return tx.session.findUnique({
      where: { refreshTokenHash },
      include: {
        family: true,
        user: {
          select: PUBLIC_USER_SELECT,
        },
      },
    });
  }

  async revokeSession(id, tx = this.prisma) {
    return tx.session.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
  }

  async revokeSessionFamily(familyId, tx = this.prisma) {
    const now = new Date();
    await tx.sessionFamily.updateMany({
      where: { id: familyId, revokedAt: null },
      data: { revokedAt: now },
    });
    return tx.session.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: now },
    });
  }

  async updatePasswordHash(userId, newPasswordHash, tx = this.prisma) {
    return tx.user.update({
      where: { id: userId },
      data: { passwordHash: newPasswordHash },
      select: PUBLIC_USER_SELECT,
    });
  }

  async createPasswordResetToken(tokenData, tx = this.prisma) {
    return tx.passwordResetToken.create({
      data: tokenData,
    });
  }

  async findPasswordResetToken(tokenHash, tx = this.prisma) {
    const rows = await tx.$queryRaw`
      SELECT id, user_id AS "userId", token_hash AS "tokenHash",
             expires_at AS "expiresAt", used_at AS "usedAt",
             (expires_at <= clock_timestamp()) AS "isExpired",
             (used_at IS NOT NULL) AS "isUsed"
      FROM "password_reset_tokens"
      WHERE token_hash = ${tokenHash}
      LIMIT 1
    `;
    return rows[0] || null;
  }

  async findPasswordResetTokenByHash(tokenHash, tx = this.prisma) {
    return this.findPasswordResetToken(tokenHash, tx);
  }

  async markTokenUsed(id, tx = this.prisma) {
    return tx.$executeRaw`
      UPDATE "password_reset_tokens"
      SET used_at = clock_timestamp()
      WHERE id = ${id}::uuid
    `;
  }

  async invalidateUserResetTokens(userId, tx = this.prisma) {
    return tx.$executeRaw`
      UPDATE "password_reset_tokens"
      SET used_at = clock_timestamp()
      WHERE user_id = ${userId}::uuid AND used_at IS NULL
    `;
  }
}

export const userRepository = new UserRepository();
export default userRepository;

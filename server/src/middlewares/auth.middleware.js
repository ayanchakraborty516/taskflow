import { verifyAccessToken, sanitizeUser } from '../utils/token.util.js';
import { UnauthorizedError } from '../utils/api-error.util.js';
import prisma from '../database/prisma.client.js';

export const authenticateToken = async (token) => {
  const decoded = verifyAccessToken(token);
  if (!decoded.sid || !decoded.id) throw new UnauthorizedError('Invalid session. Please log in again.');
  const session = await prisma.refreshToken.findFirst({
    where: { id: decoded.sid, userId: decoded.id, revokedAt: null, expiresAt: { gt: new Date() } },
    include: { user: true },
  });
  if (!session?.user?.isActive) throw new UnauthorizedError('Session expired. Please log in again.');
  return sanitizeUser(session.user);
};

/**
 * Extracts and verifies JWT credentials from HTTP-only cookie or Bearer header.
 * Validates that the referenced user exists and is active.
 */
export const authenticate = async (req, res, next) => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  } else if (req.cookies && req.cookies.token) {
    token = req.cookies.token;
  }

  if (!token) {
    return next(new UnauthorizedError('Not authorized to access this resource. Please log in.'));
  }

  try {
    const user = await authenticateToken(token);

    if (!user || !user.isActive) {
      return next(new UnauthorizedError('The user belonging to this token no longer exists or is inactive.'));
    }

    const sanitized = sanitizeUser(user);
    sanitized._id = sanitized.id;
    req.user = sanitized;

    next();
  } catch (error) {
    if (!['TokenExpiredError', 'JsonWebTokenError', 'NotBeforeError'].includes(error.name) && !(error instanceof UnauthorizedError)) return next(error);
    if (error.name === 'TokenExpiredError') {
      return next(new UnauthorizedError('Session expired. Please log in again.'));
    }
    return next(new UnauthorizedError('Invalid or expired session. Please log in again.'));
  }
};

export const authMiddleware = authenticate;
export default authenticate;

import authService from './auth.service.js';
import {
  REFRESH_COOKIE_NAME,
  getRefreshCookieOptions,
  getClearCookieOptions,
} from './cookie.config.js';
import { toPublicUser } from './auth.dto.js';
import AppError from '../../utils/AppError.js';

/**
 * TaskFlow 2.0 — Authentication Controller
 * Handles HTTP transport, status codes, and delegates to AuthService.
 */

export const register = async (req, res, next) => {
  try {
    const { email, displayName, password } = req.body;

    const result = await authService.register({
      email,
      displayName,
      password,
    });

    return res.status(201).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const ipAddress = req.ip || req.socket?.remoteAddress || null;
    const userAgent = req.headers['user-agent'] || null;

    const result = await authService.login({
      email,
      password,
      ipAddress,
      userAgent,
    });

    // Set secure HttpOnly refresh cookie
    res.cookie(REFRESH_COOKIE_NAME, result.rawRefreshToken, getRefreshCookieOptions());

    // Return accessToken and public user DTO (rawRefreshToken is excluded from JSON payload)
    return res.status(200).json({
      success: true,
      data: {
        accessToken: result.accessToken,
        expiresIn: result.expiresIn,
        user: result.user,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const refresh = async (req, res, next) => {
  try {
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
    if (!rawRefreshToken) {
      throw AppError.unauthorized('Refresh token is required.', 'MISSING_REFRESH_TOKEN');
    }

    const ipAddress = req.ip || req.socket?.remoteAddress || null;
    const userAgent = req.headers['user-agent'] || null;

    const result = await authService.rotateRefreshToken({
      rawRefreshToken,
      ipAddress,
      userAgent,
    });

    // Set rotated secure HttpOnly refresh cookie
    res.cookie(REFRESH_COOKIE_NAME, result.rawRefreshToken, getRefreshCookieOptions());

    return res.status(200).json({
      success: true,
      data: {
        accessToken: result.accessToken,
        expiresIn: result.expiresIn,
      },
    });
  } catch (error) {
    if (
      error.code === 'SESSION_REVOKED_REPLAY_DETECTED' ||
      error.code === 'SESSION_FAMILY_REVOKED' ||
      error.code === 'SESSION_EXPIRED'
    ) {
      res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());
    }
    next(error);
  }
};

export const syncSession = async (req, res, next) => {
  try {
    const data = await authService.syncSession({
      userId: req.user.id,
      sessionId: req.user.sessionId,
      expiresAt: req.accessTokenExpiry,
      rawRefreshToken: req.cookies?.[REFRESH_COOKIE_NAME],
    });
    res.set('Cache-Control', 'no-store').status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const logout = async (req, res, next) => {
  try {
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];

    if (rawRefreshToken && typeof rawRefreshToken === 'string') {
      await authService.logout({ rawRefreshToken });
    }

    // Always clear the refresh cookie using exact matching attributes
    res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());

    return res.status(200).json({
      success: true,
      data: {
        message: 'Logged out successfully.',
      },
    });
  } catch (error) {
    // If database revocation fails, still attempt to clear cookie, but propagate error
    res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());
    next(error);
  }
};

export const logoutAll = async (req, res, next) => {
  try {
    // req.user is guaranteed and validated by authenticateToken + requireActiveSession
    const userId = req.user.id;

    await authService.logoutAll({ userId });

    // Clear current browser refresh cookie
    res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());

    return res.status(200).json({
      success: true,
      data: {
        message: 'All active sessions have been revoked successfully.',
      },
    });
  } catch (error) {
    if (error?.statusCode === 401 || error?.statusCode === 403) {
      res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());
    }
    next(error);
  }
};

export const getMe = async (req, res, next) => {
  try {
    // req.user is fully validated and hydrated by requireActiveSession
    return res.status(200).json({
      success: true,
      data: {
        user: toPublicUser(req.user),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;
    const ipAddress = req.ip || req.socket?.remoteAddress || null;

    const result = await authService.requestPasswordReset({
      email,
      ipAddress,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const resetPassword = async (req, res, next) => {
  try {
    const { token, password } = req.body;

    const result = await authService.resetPassword({
      token,
      password,
    });

    // Clear any existing refresh cookie on this browser since all sessions are revoked
    res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const changePassword = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { currentPassword, newPassword } = req.body;

    const result = await authService.changePassword({
      userId,
      currentPassword,
      newPassword,
    });

    // Clear current browser refresh cookie since all sessions are revoked
    res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export default {
  register,
  login,
  refresh,
  syncSession,
  logout,
  logoutAll,
  getMe,
  forgotPassword,
  resetPassword,
  changePassword,
};

import env from '../../config/env.js';

/**
 * Returns environment-tailored cookie configuration for the refresh token.
 *
 * Topologies supported:
 * 1. 'local': HTTP localhost (Secure=false, SameSite=Lax, Path=/api/v1/auth)
 * 2. 'same-site': HTTPS production on shared site (Name=__Host-taskflow_rt, Secure=true, SameSite=Lax, Path=/)
 * 3. 'cross-site': HTTPS production cross-site (Name=taskflow_rt, Secure=true, SameSite=None, Path=/api/v1/auth, Partitioned=true)
 *
 * @param {string} [topologyOverride]
 * @returns {{ name: string, options: Object }}
 */
export const getCookieConfig = (topologyOverride = null) => {
  const topology =
    topologyOverride ||
    env.COOKIE_TOPOLOGY ||
    (env.NODE_ENV === 'production' ? 'same-site' : 'local');

  if (topology === 'same-site') {
    return {
      name: '__Host-taskflow_rt',
      options: {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days in ms
      },
    };
  }

  if (topology === 'cross-site') {
    return {
      name: 'taskflow_rt',
      options: {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        path: '/api/v1/auth',
        maxAge: 7 * 24 * 60 * 60 * 1000,
        partitioned: true,
      },
    };
  }

  // Default: local development (HTTP localhost)
  return {
    name: 'taskflow_rt',
    options: {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/api/v1/auth',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  };
};

export const getRefreshCookieConfig = topologyOverride =>
  getCookieConfig(topologyOverride);

export const getRefreshCookieOptions = topologyOverride =>
  getCookieConfig(topologyOverride).options;

export const getClearCookieConfig = topologyOverride => {
  const conf = getCookieConfig(topologyOverride);
  return {
    name: conf.name,
    options: {
      httpOnly: conf.options.httpOnly,
      secure: conf.options.secure,
      sameSite: conf.options.sameSite,
      path: conf.options.path,
      ...(conf.options.partitioned ? { partitioned: true } : {}),
    },
  };
};

export const getClearCookieOptions = topologyOverride =>
  getClearCookieConfig(topologyOverride).options;

export const REFRESH_COOKIE_NAME = getCookieConfig().name;

export default {
  getCookieConfig,
  getRefreshCookieConfig,
  getRefreshCookieOptions,
  getClearCookieConfig,
  getClearCookieOptions,
  REFRESH_COOKIE_NAME,
};

import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../../src/app.js';
import { cleanTestDatabase, disconnectTestPrisma } from '../../helpers/db-test-client.js';
import { disconnectPrisma } from '../../../src/database/prisma.js';
import { userRepository } from '../../../src/modules/users/user.repository.js';
import { passwordService } from '../../../src/modules/auth/password.service.js';
import {
  getCookieConfig,
  getRefreshCookieConfig,
  getClearCookieConfig,
  REFRESH_COOKIE_NAME,
} from '../../../src/modules/auth/cookie.config.js';

describe('Integration: Cookie Security & CSRF Topologies (cookie-security.test.js)', () => {
  const testPassword = 'StrongPassword123!';
  let testUser;

  beforeEach(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await cleanTestDatabase();

    const passwordHash = await passwordService.hashPassword(testPassword);
    testUser = await userRepository.createUser({
      email: 'alex.cookies@example.com',
      displayName: 'Alex Cookies',
      passwordHash,
    });
  });

  afterAll(async () => {
    delete process.env.TEST_RATE_LIMIT;
    await disconnectTestPrisma();
    await disconnectPrisma();
  });

  const loginHelper = async () => {
    const res = await request(app).post('/api/v1/auth/login').send({
      email: testUser.email,
      password: testPassword,
    });

    const cookies = res.headers['set-cookie'];
    const refreshCookie = cookies?.find(c => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    const rawRefreshToken = refreshCookie.match(
      new RegExp(`${REFRESH_COOKIE_NAME}=([^;]+)`)
    )[1];

    return {
      accessToken: res.body.data.accessToken,
      rawRefreshToken,
      cookieHeader: `${REFRESH_COOKIE_NAME}=${rawRefreshToken}`,
      user: res.body.data.user,
    };
  };

  it('1. verifies cookie issuance and clearing attributes across all three topologies', () => {
    // 1. Local topology
    const localIssuance = getRefreshCookieConfig('local');
    const localClear = getClearCookieConfig('local');
    expect(localIssuance.name).toBe('taskflow_rt');
    expect(localClear.name).toBe('taskflow_rt');
    expect(localIssuance.options.httpOnly).toBe(true);
    expect(localIssuance.options.secure).toBe(false);
    expect(localIssuance.options.sameSite).toBe('lax');
    expect(localIssuance.options.path).toBe('/api/v1/auth');
    expect(localClear.options.path).toBe('/api/v1/auth');
    expect(localClear.options.maxAge).toBeUndefined(); // Max-Age omitted on clear

    // 2. Same-Site production topology (__Host- prefix)
    const sameSiteIssuance = getRefreshCookieConfig('same-site');
    const sameSiteClear = getClearCookieConfig('same-site');
    expect(sameSiteIssuance.name).toBe('__Host-taskflow_rt');
    expect(sameSiteClear.name).toBe('__Host-taskflow_rt');
    expect(sameSiteIssuance.options.httpOnly).toBe(true);
    expect(sameSiteIssuance.options.secure).toBe(true);
    expect(sameSiteIssuance.options.sameSite).toBe('lax');
    expect(sameSiteIssuance.options.path).toBe('/'); // Mandated by __Host-
    expect(sameSiteClear.options.path).toBe('/');
    expect(sameSiteIssuance.options.domain).toBeUndefined(); // Mandated by __Host-
    expect(sameSiteClear.options.domain).toBeUndefined();

    // 3. Cross-Site production topology (Partitioned / CHIPS)
    const crossSiteIssuance = getRefreshCookieConfig('cross-site');
    const crossSiteClear = getClearCookieConfig('cross-site');
    expect(crossSiteIssuance.name).toBe('taskflow_rt');
    expect(crossSiteClear.name).toBe('taskflow_rt');
    expect(crossSiteIssuance.options.httpOnly).toBe(true);
    expect(crossSiteIssuance.options.secure).toBe(true);
    expect(crossSiteIssuance.options.sameSite).toBe('none');
    expect(crossSiteIssuance.options.partitioned).toBe(true);
    expect(crossSiteClear.options.partitioned).toBe(true);
  });

  it('2. cookie clearing matches cookie name, path, and security in HTTP response', async () => {
    const login = await loginHelper();

    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web');

    expect(res.status).toBe(200);

    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();

    const expectedConfig = getCookieConfig();
    const clearedCookie = cookies.find(c => c.startsWith(`${expectedConfig.name}=`));
    expect(clearedCookie).toBeDefined();
    expect(clearedCookie).toContain(`Path=${expectedConfig.options.path}`);
  });

  it('3. rejects cookie-authenticated logout when custom CSRF header is missing (HTTP 400)', async () => {
    const login = await loginHelper();

    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', login.cookieHeader);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MISSING_REQUIRED_HEADER');
  });

  it('4. rejects cookie-authenticated logout when custom CSRF header is incorrect (HTTP 400)', async () => {
    const login = await loginHelper();

    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'invalid-client');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MISSING_REQUIRED_HEADER');
  });

  it('5. rejects logout request originating from an untrusted Origin (HTTP 403)', async () => {
    const login = await loginHelper();

    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web')
      .set('Origin', 'https://untrusted-cross-site-attacker.com');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('6. accepts logout request originating from the configured frontend origin', async () => {
    const login = await loginHelper();

    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', login.cookieHeader)
      .set('X-TaskFlow-Client', 'web')
      .set('Origin', 'http://localhost:5173');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

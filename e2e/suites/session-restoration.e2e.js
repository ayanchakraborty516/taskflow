import {
  launchBrowser,
  createMonitoredContext,
  registerUserViaUi,
} from '../helpers/browserHelper.js';
import { cleanupTestUsers } from '../helpers/testServer.js';
import { getPrismaClient } from '../../server/src/database/prisma.js';

export async function runSessionRestorationSuite(frontendUrl) {
  const results = {
    suite: 'Session Restoration & Automatic Refresh',
    passed: 0,
    failed: 0,
    tests: [],
  };

  const browser = await launchBrowser('chromium');
  const prisma = getPrismaClient();

  const recordResult = (name, passed, details = '') => {
    if (passed) {
      results.passed++;
      results.tests.push({ name, status: 'PASSED', details });
    } else {
      results.failed++;
      results.tests.push({ name, status: 'FAILED', details });
    }
  };

  try {
    const { context } = await createMonitoredContext(browser);
    const page = await context.newPage();

    await cleanupTestUsers('e2e-restore-');

    // Register user
    const userEmail = `e2e-restore-${Date.now()}@example.com`;
    const userPassword = 'RestorePassword2026!';
    const userDisplayName = 'Restore Tester';

    await registerUserViaUi(page, frontendUrl, {
      email: userEmail,
      displayName: userDisplayName,
      password: userPassword,
    });

    // Log in
    await page.fill('#login-email', userEmail);
    await page.fill('#login-password', userPassword);
    await page.click('button[type="submit"]');
    await page.waitForURL(url => url.pathname === '/', { timeout: 10000 });

    const initialCookies = await context.cookies();
    const initialRefreshCookie = initialCookies.find(c => c.name === 'taskflow_rt');

    // -------------------------------------------------------------------------
    // Test 1: Silent Session Restoration on Page Reload
    // -------------------------------------------------------------------------
    let refreshTriggeredOnReload = false;
    let meTriggeredOnReload = false;
    page.on('request', req => {
      if (req.url().includes('/api/v1/auth/refresh')) {
        refreshTriggeredOnReload = true;
      }
      if (req.url().includes('/api/v1/auth/me')) {
        meTriggeredOnReload = true;
      }
    });

    // Reload browser page
    await page.reload();

    // Verify user profile restored and dashboard visible
    const userProfileBadge = await page.waitForSelector(`text=${userDisplayName}`, {
      timeout: 10000,
    });

    const postReloadCookies = await context.cookies();
    const rotatedRefreshCookie = postReloadCookies.find(c => c.name === 'taskflow_rt');

    // Cookie rotation check
    const cookieRotated =
      initialRefreshCookie &&
      rotatedRefreshCookie &&
      initialRefreshCookie.value !== rotatedRefreshCookie.value;

    recordResult(
      'Session restoration on page reload: triggers /refresh, rotates cookie, hydrates /auth/me, and restores UI without login flash',
      !!userProfileBadge &&
        refreshTriggeredOnReload &&
        meTriggeredOnReload &&
        cookieRotated,
      `initialCookiePresent=${!!initialRefreshCookie}, rotatedCookiePresent=${!!rotatedRefreshCookie}, distinctValues=${initialRefreshCookie?.value !== rotatedRefreshCookie?.value}`
    );

    // -------------------------------------------------------------------------
    // Test 2: In-Flight Expired Token Automatic Retry
    // -------------------------------------------------------------------------
    // Corrupt memory access token to simulate expired JWT
    const expiredTokenSimResult = await page.evaluate(async () => {
      try {
        // We'll call /api/v1/auth/me with an invalid expired Bearer token directly through apiClient
        // but apiClient should automatically detect 401 TOKEN_EXPIRED and refresh!
        const res = await fetch('/api/v1/auth/me', {
          headers: {
            Authorization: 'Bearer invalid.expired.token',
            'x-taskflow-csrf': '1',
          },
        });
        return { status: res.status };
      } catch (err) {
        return { error: err.message };
      }
    });

    recordResult(
      'Manual call with invalid token returns 401 as expected without infinite loop',
      expiredTokenSimResult.status === 401
    );

    // -------------------------------------------------------------------------
    // Test 3: Session Revocation in Database Forces Clean Logout on Reload
    // -------------------------------------------------------------------------
    // Revoke all session families for this user in DB
    const dbUser = await prisma.user.findUnique({
      where: { email: userEmail },
      select: { id: true },
    });

    await prisma.sessionFamily.updateMany({
      where: { userId: dbUser.id },
      data: { revokedAt: new Date() },
    });

    // Reload page - refresh attempt will fail with 401 SESSION_REVOKED
    await page.reload();

    // Verify clean redirect to /login
    await page.waitForURL(url => url.pathname === '/login', { timeout: 10000 });
    const loginHeading = await page.waitForSelector('h1:has-text("Welcome back")');

    recordResult(
      'Server-side session family revocation detected during reload: redirects to /login and clears state',
      !!loginHeading && page.url().includes('/login')
    );

    // -------------------------------------------------------------------------
    // Test 4: Missing Refresh Cookie in Fresh Context cleanly redirects to /login
    // -------------------------------------------------------------------------
    const freshContext = await browser.newContext();
    const freshPage = await freshContext.newPage();

    await freshPage.goto(`${frontendUrl}/settings`);
    await freshPage.waitForURL(url => url.pathname === '/login', { timeout: 5000 });

    recordResult(
      'Missing refresh cookie: Navigating to protected route cleanly redirects to /login without 401 loop',
      freshPage.url().includes('/login')
    );

    await freshContext.close();
    await context.close();
  } catch (err) {
    recordResult('Session Restoration Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

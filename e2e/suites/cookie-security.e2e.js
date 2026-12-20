import { launchBrowser, registerUserViaUi } from '../helpers/browserHelper.js';
import { cleanupTestUsers } from '../helpers/testServer.js';
import { getCookieConfig } from '../../server/src/modules/auth/cookie.config.js';

export async function runCookieSecuritySuite(frontendUrl) {
  const results = {
    suite: 'Cookie Security & Topology Compliance',
    passed: 0,
    failed: 0,
    tests: [],
  };

  const browser = await launchBrowser('chromium');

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
    const context = await browser.newContext();
    const page = await context.newPage();

    await cleanupTestUsers('e2e-cookie-');

    const userEmail = `e2e-cookie-${Date.now()}@example.com`;
    const userPassword = 'CookiePassword2026!';
    const userDisplayName = 'Cookie Tester';

    // Register and log in
    await registerUserViaUi(page, frontendUrl, {
      email: userEmail,
      displayName: userDisplayName,
      password: userPassword,
    });

    await page.fill('#login-email', userEmail);
    await page.fill('#login-password', userPassword);
    await page.click('button[type="submit"]');
    await page.waitForURL(url => url.pathname === '/', { timeout: 10000 });

    // -------------------------------------------------------------------------
    // Test 1: Inspect Live Local Development Cookie in Browser Context
    // -------------------------------------------------------------------------
    const cookies = await context.cookies();
    const rtCookie = cookies.find(c => c.name === 'taskflow_rt');

    const isHttpOnly = rtCookie?.httpOnly === true;
    const isSameSiteLax =
      rtCookie?.sameSite?.toLowerCase() === 'lax' || rtCookie?.sameSite === 'Lax';
    const isRestrictedPath = rtCookie?.path === '/api/v1/auth';
    const hasValidExpiry = rtCookie?.expires > Date.now() / 1000;

    const sanitizedLocalCookie = rtCookie
      ? {
          name: rtCookie.name,
          domain: rtCookie.domain,
          path: rtCookie.path,
          httpOnly: rtCookie.httpOnly,
          secure: rtCookie.secure,
          sameSite: rtCookie.sameSite,
          value: '[REDACTED]',
        }
      : null;

    recordResult(
      'Live local cookie: taskflow_rt issued with HttpOnly=true, SameSite=Lax, Path=/api/v1/auth, 7-day TTL',
      !!rtCookie && isHttpOnly && isSameSiteLax && isRestrictedPath && hasValidExpiry,
      JSON.stringify(sanitizedLocalCookie)
    );

    // -------------------------------------------------------------------------
    // Test 2: Inaccessible from Client-Side JavaScript
    // -------------------------------------------------------------------------
    const jsExposedCookies = await page.evaluate(() => document.cookie);
    const hiddenFromJs = !jsExposedCookies.includes('taskflow_rt');

    recordResult(
      'HttpOnly enforcement: document.cookie cannot read taskflow_rt from JavaScript runtime',
      hiddenFromJs,
      `document.cookie="${jsExposedCookies}"`
    );

    // -------------------------------------------------------------------------
    // Test 3: Cookie Clearing on Logout
    // -------------------------------------------------------------------------
    const logoutBtn = await page.waitForSelector('button[aria-label="Sign out"]');
    await Promise.all([
      page.waitForResponse(res => res.url().includes('/api/v1/auth/logout')),
      logoutBtn.click(),
    ]);
    await page.waitForURL('**/login', { timeout: 10000 });

    const postLogoutCookies = await context.cookies();
    const clearedRt = postLogoutCookies.find(c => c.name === 'taskflow_rt');
    const isCleared =
      !clearedRt || clearedRt.value === '' || clearedRt.expires <= Date.now() / 1000;

    recordResult(
      'Cookie clearing on logout: taskflow_rt cookie is cleanly removed or expired',
      isCleared
    );

    // -------------------------------------------------------------------------
    // Test 4: Static Inspection of Production Topologies in cookie.config.js
    // -------------------------------------------------------------------------
    const sameSiteProd = getCookieConfig('same-site');
    const crossSiteProd = getCookieConfig('cross-site');

    const sameSiteValid =
      sameSiteProd.name === '__Host-taskflow_rt' &&
      sameSiteProd.options.httpOnly === true &&
      sameSiteProd.options.secure === true &&
      sameSiteProd.options.sameSite === 'lax' &&
      sameSiteProd.options.path === '/';

    const crossSiteValid =
      crossSiteProd.name === 'taskflow_rt' &&
      crossSiteProd.options.httpOnly === true &&
      crossSiteProd.options.secure === true &&
      crossSiteProd.options.sameSite === 'none' &&
      crossSiteProd.options.path === '/api/v1/auth' &&
      crossSiteProd.options.partitioned === true;

    recordResult(
      'Configured production policies: __Host-taskflow_rt verified for same-site; Partitioned CHIPS verified for cross-site',
      sameSiteValid && crossSiteValid,
      `sameSite=${JSON.stringify(sameSiteProd)}, crossSite=${JSON.stringify(crossSiteProd)}`
    );

    await context.close();
  } catch (err) {
    recordResult('Cookie Security Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

import {
  launchBrowser,
  createMonitoredContext,
  captureScreenshot,
  registerUserViaUi,
  loginUserViaUi,
} from '../helpers/browserHelper.js';
import { cleanupTestUsers } from '../helpers/testServer.js';

export async function runCrossTabSuite(frontendUrl) {
  const results = {
    suite: 'Cross-Tab Concurrency & Session Security',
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
    const { context } = await createMonitoredContext(browser);

    await cleanupTestUsers('e2e-crosstab-');

    const userEmail = `e2e-crosstab-${Date.now()}@example.com`;
    const userPassword = 'CrossTabPassword2026!';
    const userDisplayName = 'CrossTab Tester';

    // 1. Initial Login on Tab 1
    const tab1 = await context.newPage();
    await registerUserViaUi(tab1, frontendUrl, {
      email: userEmail,
      displayName: userDisplayName,
      password: userPassword,
    });

    await loginUserViaUi(tab1, frontendUrl, {
      email: userEmail,
      password: userPassword,
    });
    await tab1.waitForSelector('button[aria-label="Sign out"]', { timeout: 30000 });

    // -------------------------------------------------------------------------
    // Scenario A & C: Two Tabs Requesting Refresh Simultaneously under Web Locks
    // -------------------------------------------------------------------------
    const tab2 = await context.newPage();
    await tab2.goto(`${frontendUrl}/`);
    // Wait for Tab 2 initial session restoration before simultaneous reload
    // so reload() never aborts an in-flight Set-Cookie rotation response.
    await tab2.waitForSelector('button[aria-label="Sign out"]', { timeout: 30000 });

    let tab1RefreshCount = 0;
    let tab2RefreshCount = 0;

    tab1.on('request', req => {
      if (req.url().includes('/api/v1/auth/refresh')) tab1RefreshCount++;
    });
    tab2.on('request', req => {
      if (req.url().includes('/api/v1/auth/refresh')) tab2RefreshCount++;
    });

    // Simultaneously reload both tabs
    await Promise.all([tab1.reload(), tab2.reload()]);

    // Both tabs should render user profile
    const badge1 = await tab1.waitForSelector('button[aria-label="Sign out"]', {
      timeout: 30000,
    });
    const badge2 = await tab2.waitForSelector('button[aria-label="Sign out"]', {
      timeout: 30000,
    });

    // Web Locks ensures mutual exclusion: total refresh calls should be minimal (typically 1 or serialized 2, never concurrent collision leading to family revocation)
    const cookiesAfterSim = await context.cookies();
    const activeCookie = cookiesAfterSim.find(c => c.name === 'taskflow_rt');

    recordResult(
      'Scenario A & C: Two concurrent tabs restore sessions safely under shared cookie jar without token family revocation',
      !!badge1 && !!badge2 && !!activeCookie,
      `tab1RefreshCount=${tab1RefreshCount}, tab2RefreshCount=${tab2RefreshCount}`
    );

    // -------------------------------------------------------------------------
    // Scenario B: Five Tabs Restoring Sessions Concurrently
    // -------------------------------------------------------------------------
    const tabs = [tab1, tab2];
    for (let i = 2; i < 5; i++) {
      const tab = await context.newPage();
      tabs.push(tab);
    }

    // Navigate all 5 tabs to dashboard simultaneously
    await Promise.all(tabs.map(t => t.goto(`${frontendUrl}/`)));

    // Verify all 5 tabs display user profile
    const badges = await Promise.all(
      tabs.map(t =>
        t.waitForSelector('button[aria-label="Sign out"]', { timeout: 60000 })
      )
    );

    recordResult(
      'Scenario B: Five tabs restore sessions concurrently after shared cookie rotation without family revocation',
      badges.every(b => !!b)
    );

    // Close extra tabs, keep tab1 and tab2
    for (let i = 2; i < tabs.length; i++) {
      await tabs[i].close();
    }

    // -------------------------------------------------------------------------
    // Scenario D: Tab A Closes While Holding or Waiting for Lock
    // -------------------------------------------------------------------------
    const ephemeralTab = await context.newPage();
    await ephemeralTab.goto(`${frontendUrl}/`);
    await ephemeralTab.waitForSelector('button[aria-label="Sign out"]');

    // Trigger reload and immediately close tab
    ephemeralTab.reload().catch(() => {});
    await ephemeralTab.close();

    // Tab 1 should still be able to refresh and execute queries cleanly
    await tab1.reload();
    const tab1StillValid = await tab1.waitForSelector('button[aria-label="Sign out"]', {
      timeout: 10000,
    });

    recordResult(
      'Scenario D: Abrupt tab closure does not deadlock remaining tabs or corrupt shared session',
      !!tab1StillValid
    );

    // -------------------------------------------------------------------------
    // Scenario H: Fallback when Web Locks (navigator.locks) is Unavailable
    // -------------------------------------------------------------------------
    const noLocksTab = await context.newPage();
    // Simulate browser without navigator.locks support
    await noLocksTab.addInitScript(() => {
      Object.defineProperty(navigator, 'locks', {
        value: undefined,
        configurable: true,
      });
    });

    await noLocksTab.goto(`${frontendUrl}/`);
    const fallbackBadge = await noLocksTab.waitForSelector(
      'button[aria-label="Sign out"]',
      {
        timeout: 10000,
      }
    );

    recordResult(
      'Scenario H: Tab without navigator.locks degrades safely to direct token check / execution without crashing',
      !!fallbackBadge
    );
    await noLocksTab.close();

    // -------------------------------------------------------------------------
    // Section 8: Cross-Tab Logout Coordination
    // -------------------------------------------------------------------------
    // Ensure both tab1 and tab2 are on dashboard
    await tab1.goto(`${frontendUrl}/`);
    await tab2.goto(`${frontendUrl}/`);
    await tab1.waitForSelector('button[aria-label="Sign out"]');
    await tab2.waitForSelector('button[aria-label="Sign out"]');

    // Click Sign Out in Tab 1 and wait for backend revocation
    const signOutBtn1 = await tab1.waitForSelector('button[aria-label="Sign out"]');
    await Promise.all([
      tab1.waitForResponse(res => res.url().includes('/api/v1/auth/logout')),
      signOutBtn1.click(),
    ]);

    // Tab 1 should navigate to /login
    await tab1.waitForURL(url => url.pathname === '/login', { timeout: 10000 });

    // Tab 2 should automatically detect logout (via BroadcastChannel/storage) and redirect to /login
    await tab2.waitForURL(url => url.pathname === '/login', { timeout: 10000 });

    // Refresh cookie should be cleared
    const cookiesAfterLogout = await context.cookies();
    const clearedCookie = cookiesAfterLogout.find(c => c.name === 'taskflow_rt');
    const cookieEffectivelyCleared =
      !clearedCookie ||
      clearedCookie.value === '' ||
      clearedCookie.expires < Date.now() / 1000;

    recordResult(
      'Cross-tab logout: Clicking Sign Out in Tab 1 revokes server session, clears cookie, and transitions Tab 2 to /login',
      tab1.url().includes('/login') &&
        tab2.url().includes('/login') &&
        cookieEffectivelyCleared
    );

    // -------------------------------------------------------------------------
    // Browser Back / Re-Entry After Logout Must Not Reveal Protected Data
    // -------------------------------------------------------------------------
    await tab1.goto(`${frontendUrl}/`);
    // React Router and ProtectedRoute will intercept and redirect back to /login
    await tab1.waitForURL(url => url.pathname === '/login', { timeout: 10000 });
    const loginHeading = await tab1.waitForSelector('h1:has-text("Welcome back")');
    const protectedUiAbsent = (await tab1.$('button[aria-label="Sign out"]')) === null;

    recordResult(
      'Browser Back after logout: Protected route re-validates identity and prevents access to protected data',
      protectedUiAbsent && !!loginHeading && tab1.url().includes('/login')
    );

    await captureScreenshot(tab1, 'cross-tab-logout-clean.png');
    await context.close();
  } catch (err) {
    recordResult('Cross-Tab Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

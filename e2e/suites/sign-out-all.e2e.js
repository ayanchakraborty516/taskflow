import {
  launchBrowser,
  captureScreenshot,
  registerUserViaUi,
} from '../helpers/browserHelper.js';
import { cleanupTestUsers } from '../helpers/testServer.js';

export async function runSignOutAllSuite(frontendUrl) {
  const results = {
    suite: 'Sign Out All Devices (Multi-Device Revocation)',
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
    await cleanupTestUsers('e2e-logoutall-');

    const userEmail = `e2e-logoutall-${Date.now()}@example.com`;
    const userPassword = 'LogoutAllPassword2026!';
    const userDisplayName = 'MultiDevice User';

    // -------------------------------------------------------------------------
    // Setup: Create Two Isolated Browser Contexts (Simulating 2 Independent Devices)
    // -------------------------------------------------------------------------
    const device1Context = await browser.newContext();
    const device2Context = await browser.newContext();

    const device1Page = await device1Context.newPage();
    const device2Page = await device2Context.newPage();

    // Register user on Device 1
    await registerUserViaUi(device1Page, frontendUrl, {
      email: userEmail,
      displayName: userDisplayName,
      password: userPassword,
    });

    // Log in on Device 1
    await device1Page.fill('#login-email', userEmail);
    await device1Page.fill('#login-password', userPassword);
    await device1Page.click('button[type="submit"]');
    await device1Page.waitForURL(url => url.pathname === '/', { timeout: 10000 });
    const d1Badge = await device1Page.waitForSelector(`text=${userDisplayName}`);

    // Log in on Device 2
    await device2Page.goto(`${frontendUrl}/login`);
    await device2Page.waitForSelector('#login-email');
    await device2Page.fill('#login-email', userEmail);
    await device2Page.fill('#login-password', userPassword);
    await device2Page.click('button[type="submit"]');
    await device2Page.waitForURL(url => url.pathname === '/', { timeout: 10000 });
    const d2Badge = await device2Page.waitForSelector(`text=${userDisplayName}`);

    recordResult(
      'Setup: Two independent devices authenticate with separate session families in isolated cookie jars',
      !!d1Badge && !!d2Badge
    );

    // -------------------------------------------------------------------------
    // Device 1: Navigate to /settings and Click "Sign out all devices"
    // -------------------------------------------------------------------------
    await device1Page.goto(`${frontendUrl}/settings`);
    await device1Page.waitForSelector('text=Account Security');

    const logoutAllButton = await device1Page.waitForSelector(
      'button:has-text("Sign out all devices")'
    );
    await logoutAllButton.click();

    // Device 1 should redirect to /login
    await device1Page.waitForURL(url => url.pathname === '/login', { timeout: 10000 });
    const d1LoginHeading = await device1Page.waitForSelector(
      'h1:has-text("Welcome back")'
    );

    recordResult(
      'Device 1 executes "Sign out all devices", revokes session families, clears cookie, and redirects to /login',
      !!d1LoginHeading && device1Page.url().includes('/login')
    );

    // -------------------------------------------------------------------------
    // Device 2: Attempting action or page reload must be rejected by revoked session
    // -------------------------------------------------------------------------
    // Device 2 reloads - silent refresh will hit backend with Device 2's refresh token
    await device2Page.reload();

    // Backend identifies that Device 2's SessionFamily was revoked -> returns 401 SESSION_REVOKED, redirecting to /login
    const d2LoginHeading = await device2Page.waitForSelector(
      'h1:has-text("Welcome back")',
      { timeout: 15000 }
    );

    // Attempting /api/v1/auth/me on Device 2 directly returns 401
    const d2MeCheck = await device2Page.evaluate(async () => {
      try {
        const res = await fetch('/api/v1/auth/me');
        return { status: res.status };
      } catch (err) {
        return { error: err.message };
      }
    });

    recordResult(
      'Device 2 is completely invalidated: Subsequent refresh and protected requests reject with 401, redirecting to /login',
      !!d2LoginHeading && d2MeCheck.status === 401
    );

    await captureScreenshot(device1Page, 'logout-all-device1.png');
    await captureScreenshot(device2Page, 'logout-all-device2.png');

    await device1Context.close();
    await device2Context.close();
  } catch (err) {
    recordResult('Sign Out All Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

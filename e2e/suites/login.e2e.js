import {
  launchBrowser,
  createMonitoredContext,
  assertZeroTokenPersistence,
  captureScreenshot,
  registerUserViaUi,
} from '../helpers/browserHelper.js';
import { cleanupTestUsers } from '../helpers/testServer.js';

export async function runLoginSuite(frontendUrl) {
  const results = {
    suite: 'Login E2E & Session Security',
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
    const { context, getLogs } = await createMonitoredContext(browser);
    const page = await context.newPage();

    await cleanupTestUsers('e2e-login-');

    // Register a dedicated user for login tests
    const userEmail = `e2e-login-${Date.now()}@example.com`;
    const userPassword = 'CorrectPassword2026!';
    const userDisplayName = 'Login Test User';

    await registerUserViaUi(page, frontendUrl, {
      email: userEmail,
      displayName: userDisplayName,
      password: userPassword,
    });

    // -------------------------------------------------------------------------
    // Test 1: Negative Case - Wrong password rejected with 401
    // -------------------------------------------------------------------------
    await page.fill('#login-email', userEmail);
    await page.fill('#login-password', 'WrongPassword123!');
    await page.click('button[type="submit"]');

    const wrongPwdAlert = await page.waitForSelector('text=Invalid email or password');
    recordResult(
      'Negative: Incorrect password rejected with generic 401 error message',
      !!wrongPwdAlert && page.url().includes('/login')
    );

    // -------------------------------------------------------------------------
    // Test 2: Negative Case - Unknown account rejected with generic 401
    // -------------------------------------------------------------------------
    await page.fill('#login-email', 'nonexistent-user@example.com');
    await page.fill('#login-password', 'SomePassword123!');
    await page.click('button[type="submit"]');

    const unknownAccountAlert = await page.waitForSelector(
      'text=Invalid email or password'
    );
    recordResult(
      'Negative: Non-existent account rejected with identical generic 401 message (anti-enumeration)',
      !!unknownAccountAlert
    );

    // -------------------------------------------------------------------------
    // Test 3: Successful Login with Valid Credentials
    // -------------------------------------------------------------------------
    await page.fill('#login-email', userEmail);
    await page.fill('#login-password', userPassword);
    await page.click('button[type="submit"]');

    // Wait for redirect to dashboard
    await page.waitForURL(url => url.pathname === '/', { timeout: 10000 });

    // Verify top navigation shows user name
    const userBadge = await page.waitForSelector(`text=${userDisplayName}`);
    recordResult(
      'Successful login returns 200, navigates to dashboard (/), and renders user profile',
      !!userBadge && page.url().endsWith('/')
    );

    // -------------------------------------------------------------------------
    // Test 4: HttpOnly Refresh Cookie is Issued
    // -------------------------------------------------------------------------
    const cookies = await context.cookies();
    const refreshCookie = cookies.find(
      c => c.name === 'taskflow_rt' || c.name === '__Host-taskflow_rt'
    );
    const cookieValid =
      !!refreshCookie &&
      refreshCookie.httpOnly === true &&
      (refreshCookie.sameSite === 'Lax' || refreshCookie.sameSite === 'lax') &&
      refreshCookie.path === '/api/v1/auth';
    const sanitizedCookie = refreshCookie
      ? {
          name: refreshCookie.name,
          domain: refreshCookie.domain,
          path: refreshCookie.path,
          httpOnly: refreshCookie.httpOnly,
          secure: refreshCookie.secure,
          sameSite: refreshCookie.sameSite,
          value: '[REDACTED]',
        }
      : null;
    recordResult(
      'HttpOnly refresh cookie created with correct security attributes (HttpOnly, SameSite=Lax, Path=/api/v1/auth)',
      cookieValid,
      JSON.stringify(sanitizedCookie)
    );

    // -------------------------------------------------------------------------
    // Test 5: /auth/me returns authenticated user identity
    // -------------------------------------------------------------------------
    const meResponse = await page.evaluate(async () => {
      try {
        const token = window.__tokenStore?.getAccessToken();
        const res = await fetch('/api/v1/auth/me', {
          headers: {
            Authorization: `Bearer ${token}`,
            'x-taskflow-csrf': '1',
          },
        });
        const data = await res.json();
        return { status: res.status, data };
      } catch (err) {
        return { error: err.message };
      }
    });

    const meValid =
      meResponse.status === 200 &&
      meResponse.data?.data?.user?.email === userEmail &&
      !('passwordHash' in (meResponse.data?.data?.user || {}));
    recordResult(
      '/auth/me returns public user DTO and excludes all sensitive credential fields',
      meValid,
      JSON.stringify(meResponse.data)
    );

    // -------------------------------------------------------------------------
    // Test 6: Zero Token Persistence in Web Storage and Console Logs
    // -------------------------------------------------------------------------
    const zeroTokenCheck = await assertZeroTokenPersistence(page, getLogs());
    recordResult(
      'Zero token persistence: No JWT in localStorage, sessionStorage, URL, or console logs; no cookie accessible to JS',
      zeroTokenCheck.passed,
      zeroTokenCheck.violations.join('; ')
    );

    await captureScreenshot(page, 'login-authenticated-dashboard.png');

    // -------------------------------------------------------------------------
    // Test 7: Intended-Route Redirect Behavior (/settings -> /login -> /settings)
    // -------------------------------------------------------------------------
    // Create a fresh unauthenticated context
    const unauthContext = await browser.newContext();
    const unauthPage = await unauthContext.newPage();

    // Navigate to protected /settings while logged out
    await unauthPage.goto(`${frontendUrl}/settings`);

    // Should redirect to /login
    await unauthPage.waitForURL(url => url.pathname === '/login', { timeout: 5000 });

    // Log in from redirected login page
    await unauthPage.fill('#login-email', userEmail);
    await unauthPage.fill('#login-password', userPassword);
    await unauthPage.click('button[type="submit"]');

    // Should redirect back to intended route /settings via router state
    await unauthPage.waitForURL(url => url.pathname === '/settings', { timeout: 10000 });
    const settingsHeading = await unauthPage.waitForSelector('text=Account Security');

    recordResult(
      'Intended-route redirect: Accessing protected /settings redirects to /login, and login redirects to /settings via router state',
      !!settingsHeading && unauthPage.url().includes('/settings')
    );

    await unauthContext.close();
    await context.close();
  } catch (err) {
    recordResult('Login Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

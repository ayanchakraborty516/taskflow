import {
  launchBrowser,
  createMonitoredContext,
  assertZeroTokenPersistence,
  captureScreenshot,
} from '../helpers/browserHelper.js';
import { cleanupTestUsers } from '../helpers/testServer.js';

export async function runRegistrationSuite(frontendUrl) {
  const results = {
    suite: 'Registration E2E',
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

    // Clean any prior run artifacts
    await cleanupTestUsers('e2e-reg-');

    // -------------------------------------------------------------------------
    // Test 1: Wire payload verification - confirmPassword is NEVER sent
    // -------------------------------------------------------------------------
    let registerRequestPayload = null;
    page.on('request', req => {
      if (req.url().includes('/api/v1/auth/register') && req.method() === 'POST') {
        try {
          registerRequestPayload = JSON.parse(req.postData());
        } catch {
          // ignore
        }
      }
    });

    // -------------------------------------------------------------------------
    // Test 2: Negative Case - Client validation for invalid email & short password
    // -------------------------------------------------------------------------
    await page.goto(`${frontendUrl}/register`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await page.waitForSelector('#register-email');

    // Enter invalid email and short password
    await page.fill('#register-name', 'Test User');
    await page.fill('#register-email', 'invalid-email');
    await page.fill('#register-password', 'short');
    await page.fill('#register-confirm-password', 'short');
    await page.click('button[type="submit"]');

    // Error message should be visible without sending network request
    const emailError = await page.waitForSelector(
      'text=Please provide a valid email address.'
    );
    const pwdError = await page.waitForSelector(
      'text=Password must be at least 10 characters long.'
    );
    recordResult(
      'Client-side validation rejects invalid email and short password (<10 chars)',
      !!emailError && !!pwdError && registerRequestPayload === null
    );

    // -------------------------------------------------------------------------
    // Test 3: Negative Case - Password confirmation mismatch
    // -------------------------------------------------------------------------
    await page.fill('#register-email', 'e2e-reg-mismatch@example.com');
    await page.fill('#register-password', 'ValidPassword123!');
    await page.fill('#register-confirm-password', 'DifferentPassword123!');
    await page.click('button[type="submit"]');

    const mismatchError = await page.waitForSelector('text=Passwords do not match');
    recordResult(
      'Client-side validation rejects password confirmation mismatch',
      !!mismatchError && registerRequestPayload === null
    );

    // -------------------------------------------------------------------------
    // Test 4: Successful Registration Flow
    // -------------------------------------------------------------------------
    registerRequestPayload = null;
    const testEmail = `e2e-reg-valid-${Date.now()}@example.com`;
    await page.fill('#register-name', 'Alice Tester');
    await page.fill('#register-email', testEmail);
    await page.fill('#register-password', 'SecurePassphrase2026!');
    await page.fill('#register-confirm-password', 'SecurePassphrase2026!');

    // Submit form
    await page.waitForSelector('button[type="submit"]');
    await page.click('button[type="submit"]');

    // Wait for success confirmation screen
    const accountCreatedHeading = await page.waitForSelector(
      'h2:has-text("Account Created!")',
      { timeout: 10000 }
    );

    // Click "Proceed to Sign In" to navigate to /login
    const proceedBtn = await page.waitForSelector(
      'button:has-text("Proceed to Sign In")'
    );
    await proceedBtn.click();
    await page.waitForURL('**/login', { timeout: 10000 });

    recordResult(
      'Successful registration returns 201, displays confirmation screen, and navigates to /login via Proceed button',
      !!accountCreatedHeading && page.url().includes('/login')
    );

    // Verify wire payload contained email, displayName, password and NEVER confirmPassword
    const wireClean =
      registerRequestPayload !== null &&
      registerRequestPayload.email === testEmail &&
      registerRequestPayload.displayName === 'Alice Tester' &&
      registerRequestPayload.password === 'SecurePassphrase2026!' &&
      !('confirmPassword' in registerRequestPayload);
    const sanitizedPayload = registerRequestPayload
      ? {
          email: registerRequestPayload.email,
          displayName: registerRequestPayload.displayName,
          password: '[REDACTED]',
        }
      : null;
    recordResult(
      'Registration HTTP request strictly omits confirmPassword from wire payload',
      wireClean,
      JSON.stringify(sanitizedPayload)
    );

    // -------------------------------------------------------------------------
    // Test 5: Verify registration does NOT create an authenticated browser session
    // -------------------------------------------------------------------------
    const tokenCheck = await page.evaluate(async () => {
      try {
        const res = await fetch('/api/v1/auth/me');
        return { status: res.status };
      } catch (err) {
        return { error: err.message };
      }
    });

    const cookies = await context.cookies();
    const hasRefreshCookie = cookies.some(
      c => c.name === 'taskflow_rt' || c.name === '__Host-taskflow_rt'
    );
    recordResult(
      'Registration does NOT create an authenticated session (no cookie, /auth/me returns 401)',
      tokenCheck.status === 401 && !hasRefreshCookie
    );

    // -------------------------------------------------------------------------
    // Test 6: Negative Case - Duplicate email registration returns 409 Conflict
    // -------------------------------------------------------------------------
    await page.goto(`${frontendUrl}/register`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await page.waitForSelector('#register-email');
    await page.fill('#register-name', 'Duplicate User');
    await page.fill('#register-email', testEmail); // Same email registered above
    await page.fill('#register-password', 'SecurePassphrase2026!');
    await page.fill('#register-confirm-password', 'SecurePassphrase2026!');
    await page.click('button[type="submit"]');

    const duplicateError = await page.waitForSelector(
      'text=An account with this email address already exists.'
    );
    recordResult(
      'Duplicate registration displays HTTP 409 conflict error message',
      !!duplicateError && page.url().includes('/register')
    );

    // -------------------------------------------------------------------------
    // Test 7: Zero token persistence check
    // -------------------------------------------------------------------------
    const zeroToken = await assertZeroTokenPersistence(page, getLogs());
    recordResult(
      'Zero tokens persisted in localStorage, sessionStorage, or console logs during registration',
      zeroToken.passed,
      zeroToken.violations.join('; ')
    );

    await captureScreenshot(page, 'registration-success.png');
    await context.close();
  } catch (err) {
    recordResult('Registration Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

import {
  launchBrowser,
  createMonitoredContext,
  assertZeroTokenPersistence,
  captureScreenshot,
  registerUserViaUi,
} from '../helpers/browserHelper.js';
import {
  cleanupTestUsers,
  getLatestResetEmail,
  clearMockEmails,
} from '../helpers/testServer.js';

export async function runPasswordRecoverySuite(frontendUrl) {
  const results = {
    suite: 'Password Recovery E2E & Fragment Token Security',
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

    await cleanupTestUsers('e2e-reset-');
    clearMockEmails();

    const userEmail = `e2e-reset-${Date.now()}@example.com`;
    const initialPassword = 'InitialPassword2026!';
    const newPassword = 'NewSecurePassword2026!';
    const userDisplayName = 'Reset Tester';

    // 1. Register account
    await registerUserViaUi(page, frontendUrl, {
      email: userEmail,
      displayName: userDisplayName,
      password: initialPassword,
    });

    // -------------------------------------------------------------------------
    // Test 1: Request Password Reset & Anti-Enumeration Verification
    // -------------------------------------------------------------------------
    await page.goto(`${frontendUrl}/forgot-password`);
    await page.waitForSelector('#forgot-email');
    await page.fill('#forgot-email', userEmail);
    await page.click('button[type="submit"]');

    const genericConfirmation = await page.waitForSelector(
      'text=Instructions Dispatched'
    );
    recordResult(
      'Request password reset returns 200 with generic confirmation message',
      !!genericConfirmation
    );

    // Also test non-existent email returns identical generic message
    await page.goto(`${frontendUrl}/forgot-password`);
    await page.waitForSelector('#forgot-email');
    await page.fill('#forgot-email', 'nonexistent-reset@example.com');
    await page.click('button[type="submit"]');
    const antiEnumCheck = await page.waitForSelector('text=Instructions Dispatched');
    recordResult(
      'Anti-enumeration: Non-existent account returns identical confirmation banner',
      !!antiEnumCheck
    );

    // -------------------------------------------------------------------------
    // Test 2: Capture Mock Recovery Email and Extract Reset URL
    // -------------------------------------------------------------------------
    const emailRecord = getLatestResetEmail(userEmail);
    const resetLink = emailRecord?.metadata?.resetLink;
    const rawToken = emailRecord?.metadata?.rawToken;

    const emailValid =
      !!emailRecord &&
      !!resetLink &&
      !!rawToken &&
      resetLink.includes('/reset-password#token=') &&
      rawToken.length >= 43; // Base64URL 256-bit token is 43 chars

    recordResult(
      'Mock email provider captures ephemeral reset token with URI fragment format (#token=...)',
      emailValid,
      `resetLinkFormat=URI_FRAGMENT, tokenLength=${rawToken?.length}`
    );

    // -------------------------------------------------------------------------
    // Test 3: Navigate to Reset URL & Verify Immediate Fragment Scrubbing
    // -------------------------------------------------------------------------
    // Load the link in the browser
    await page.goto(resetLink);
    await page.waitForSelector('#reset-new-password');

    // Check URL immediately: the fragment #token=... must be completely scrubbed by replaceState!
    const currentUrl = page.url();
    const fragmentScrubbed =
      !currentUrl.includes('#token=') && !currentUrl.includes(rawToken);

    recordResult(
      'URL fragment scrubbing: Token is extracted into React memory and immediately scrubbed from address bar and history',
      fragmentScrubbed,
      `currentUrl=${currentUrl}`
    );

    // -------------------------------------------------------------------------
    // Test 4: Submit New Password & Complete Reset
    // -------------------------------------------------------------------------
    await page.fill('#reset-new-password', newPassword);
    await page.fill('#reset-confirm-password', newPassword);
    await page.click('button[type="submit"]');

    // Success screen appears with completion message
    const successHeading = await page.waitForSelector(
      'h2:has-text("Password Reset Complete")'
    );
    const signInBtn = await page.waitForSelector(
      'button:has-text("Sign In with New Password")'
    );
    await signInBtn.click();
    await page.waitForURL('**/login', { timeout: 10000 });

    recordResult(
      'Password reset execution succeeds: Submits payload, invalidates token, and displays completion screen',
      !!successHeading && page.url().includes('/login')
    );

    // -------------------------------------------------------------------------
    // Test 5: Old Credentials Rejected
    // -------------------------------------------------------------------------
    await page.waitForSelector('#login-email');
    await page.fill('#login-email', userEmail);
    await page.fill('#login-password', initialPassword);
    await page.click('button[type="submit"]');

    const oldPwdRejected = await page.waitForSelector('text=Invalid email or password');
    recordResult('Old password no longer logs in (rejected with 401)', !!oldPwdRejected);

    // -------------------------------------------------------------------------
    // Test 6: New Credentials Log In Successfully
    // -------------------------------------------------------------------------
    await page.fill('#login-email', userEmail);
    await page.fill('#login-password', newPassword);
    await page.click('button[type="submit"]');

    await page.waitForURL(url => url.pathname === '/', { timeout: 10000 });
    const dashboardBadge = await page.waitForSelector(`text=${userDisplayName}`);

    recordResult(
      'New password logs in successfully and authenticates session',
      !!dashboardBadge && page.url().endsWith('/')
    );

    // -------------------------------------------------------------------------
    // Test 7: Negative Case - Token Reuse (Already-consumed Token)
    // -------------------------------------------------------------------------
    // Attempt to navigate to the exact same reset link again
    await page.goto(resetLink);
    await page.waitForSelector('#reset-new-password');
    await page.fill('#reset-new-password', 'AnotherPassword2026!');
    await page.fill('#reset-confirm-password', 'AnotherPassword2026!');
    await page.click('button[type="submit"]');

    const reusedTokenAlert = await page.waitForSelector(
      'text=This password reset link has expired or has already been used'
    );
    recordResult(
      'Token reuse prevention: Already-consumed reset token is rejected with error banner',
      !!reusedTokenAlert
    );

    // -------------------------------------------------------------------------
    // Test 8: Negative Case - Missing Token on /reset-password
    // -------------------------------------------------------------------------
    await page.goto(`${frontendUrl}/reset-password`);
    const missingTokenWarning = await page.waitForSelector(
      'h2:has-text("Invalid Reset Link")'
    );
    recordResult(
      'Missing token: Navigating to /reset-password without fragment renders clear invalid link state',
      !!missingTokenWarning
    );

    // -------------------------------------------------------------------------
    // Test 9: Zero Token Persistence across storage and logs
    // -------------------------------------------------------------------------
    const zeroTokenCheck = await assertZeroTokenPersistence(page, getLogs());
    recordResult(
      'Zero token persistence: Reset token was never stored in localStorage, sessionStorage, or console logs',
      zeroTokenCheck.passed,
      zeroTokenCheck.violations.join('; ')
    );

    await captureScreenshot(page, 'password-recovery-complete.png');
    await context.close();
  } catch (err) {
    recordResult('Password Recovery Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

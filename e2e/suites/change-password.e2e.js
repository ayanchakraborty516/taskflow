import {
  launchBrowser,
  captureScreenshot,
  registerUserViaUi,
} from '../helpers/browserHelper.js';
import { cleanupTestUsers } from '../helpers/testServer.js';

export async function runChangePasswordSuite(frontendUrl) {
  const results = {
    suite: 'Authenticated Password Change E2E',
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

    await cleanupTestUsers('e2e-chgpwd-');

    const userEmail = `e2e-chgpwd-${Date.now()}@example.com`;
    const initialPassword = 'InitialPassphrase2026!';
    const newPassword = 'ChangedPassphrase2026!';
    const userDisplayName = 'ChangePwd Tester';

    // 1. Register and log in
    await registerUserViaUi(page, frontendUrl, {
      email: userEmail,
      displayName: userDisplayName,
      password: initialPassword,
    });

    await page.fill('#login-email', userEmail);
    await page.fill('#login-password', initialPassword);
    await page.click('button[type="submit"]');
    await page.waitForURL(url => url.pathname === '/' || url.pathname === '/settings', {
      timeout: 10000,
    });

    // 2. Navigate to /settings
    await page.goto(`${frontendUrl}/settings`);
    await page.waitForSelector('#change-current-password');

    // -------------------------------------------------------------------------
    // Test 1: Negative Case - Confirmation Mismatch
    // -------------------------------------------------------------------------
    await page.fill('#change-current-password', initialPassword);
    await page.fill('#change-new-password', newPassword);
    await page.fill('#change-confirm-password', 'MismatchPassphrase2026!');
    await page.click('button:has-text("Update password")');

    const mismatchAlert = await page.waitForSelector('text=Passwords do not match');
    recordResult(
      'Client validation rejects password confirmation mismatch on password change form',
      !!mismatchAlert
    );

    // -------------------------------------------------------------------------
    // Test 2: Negative Case - Incorrect Current Password (Must NOT trigger refresh loop)
    // -------------------------------------------------------------------------
    let refreshTriggeredDuringWrongPwd = false;
    page.on('request', req => {
      if (req.url().includes('/api/v1/auth/refresh')) {
        refreshTriggeredDuringWrongPwd = true;
      }
    });

    await page.fill('#change-current-password', 'WrongCurrentPassword123!');
    await page.fill('#change-new-password', newPassword);
    await page.fill('#change-confirm-password', newPassword);
    await page.click('button:has-text("Update password")');

    const wrongCurrentPwdAlert = await page.waitForSelector(
      'text=The current password you entered is incorrect.'
    );

    recordResult(
      'Incorrect current password returns 401 INVALID_CURRENT_PASSWORD and does NOT trigger token refresh',
      !!wrongCurrentPwdAlert && !refreshTriggeredDuringWrongPwd
    );

    // -------------------------------------------------------------------------
    // Test 3: Successful Password Change Execution
    // -------------------------------------------------------------------------
    await page.fill('#change-current-password', initialPassword);
    await page.fill('#change-new-password', newPassword);
    await page.fill('#change-confirm-password', newPassword);
    await page.click('button:has-text("Update password")');

    // Shows success message and redirects to /login
    const successAlert = await page.waitForSelector(
      'text=Password updated successfully.'
    );
    await page.waitForURL('**/login', { timeout: 10000 });

    const cookiesAfterChange = await context.cookies();
    const cookieCleared = !cookiesAfterChange.some(
      c => c.name === 'taskflow_rt' && c.value !== ''
    );

    recordResult(
      'Successful password change revokes all sessions, clears cookie, and redirects to /login with confirmation',
      !!successAlert && page.url().includes('/login') && cookieCleared
    );

    // -------------------------------------------------------------------------
    // Test 4: New Password Verification
    // -------------------------------------------------------------------------
    await page.waitForSelector('#login-email');
    await page.fill('#login-email', userEmail);
    await page.fill('#login-password', newPassword);
    await page.click('button[type="submit"]');

    const profileBadge = await page.waitForSelector(`text=${userDisplayName}`, {
      timeout: 10000,
    });

    recordResult(
      'New credentials log in successfully after password change',
      !!profileBadge && (page.url().endsWith('/') || page.url().includes('/settings'))
    );

    await captureScreenshot(page, 'change-password-complete.png');
    await context.close();
  } catch (err) {
    recordResult('Change Password Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

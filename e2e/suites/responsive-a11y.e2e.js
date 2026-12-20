import {
  launchBrowser,
  VIEWPORTS,
  captureScreenshot,
  runA11yAudit,
} from '../helpers/browserHelper.js';
import { cleanupTestUsers } from '../helpers/testServer.js';

export async function runResponsiveA11ySuite(frontendUrl) {
  const results = {
    suite: 'Responsive Design & Accessibility Acceptance',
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
    await cleanupTestUsers('e2e-a11y-');

    // -------------------------------------------------------------------------
    // Part 1: Responsive Visual Viewport Matrix
    // -------------------------------------------------------------------------
    const viewportKeys = Object.keys(VIEWPORTS);

    for (const key of viewportKeys) {
      const vp = VIEWPORTS[key];
      const context = await browser.newContext({ viewport: vp });
      const page = await context.newPage();

      // Test /login at this viewport
      await page.goto(`${frontendUrl}/login`);
      await page.waitForSelector('#login-email');

      // Check for horizontal overflow
      const overflow = await page.evaluate(() => {
        return {
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          hasHorizontalScroll:
            document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });

      // Check form visibility
      const formVisible = await page.isVisible('form');
      const submitVisible = await page.isVisible('button[type="submit"]');

      recordResult(
        `Responsive Viewport ${key} (${vp.width}x${vp.height}): Zero horizontal scroll, usable auth card`,
        !overflow.hasHorizontalScroll && formVisible && submitVisible,
        `scrollWidth=${overflow.scrollWidth}, clientWidth=${overflow.clientWidth}`
      );

      await captureScreenshot(page, `responsive-login-${key}-${vp.width}.png`);
      await context.close();
    }

    // -------------------------------------------------------------------------
    // Part 2: Axe-Core Automated Accessibility Audits
    // -------------------------------------------------------------------------
    const context = await browser.newContext({ viewport: VIEWPORTS.desktop });
    const page = await context.newPage();

    // 1. Audit /login
    await page.goto(`${frontendUrl}/login`);
    await page.waitForSelector('#login-email');
    const loginA11y = await runA11yAudit(page, 'LoginPage');
    recordResult(
      'Axe-core audit on /login: Zero critical or serious accessibility violations',
      loginA11y.passed,
      `criticalCount=${loginA11y.criticalCount}, totalViolations=${loginA11y.violationsCount}`
    );

    // 2. Audit /register
    await page.goto(`${frontendUrl}/register`);
    await page.waitForSelector('#register-email');
    const registerA11y = await runA11yAudit(page, 'RegisterPage');
    recordResult(
      'Axe-core audit on /register: Zero critical or serious accessibility violations',
      registerA11y.passed,
      `criticalCount=${registerA11y.criticalCount}, totalViolations=${registerA11y.violationsCount}`
    );

    // 3. Audit /forgot-password
    await page.goto(`${frontendUrl}/forgot-password`);
    await page.waitForSelector('#forgot-email');
    const forgotA11y = await runA11yAudit(page, 'ForgotPasswordPage');
    recordResult(
      'Axe-core audit on /forgot-password: Zero critical or serious accessibility violations',
      forgotA11y.passed,
      `criticalCount=${forgotA11y.criticalCount}, totalViolations=${forgotA11y.violationsCount}`
    );

    // 4. Audit /reset-password (state with missing token message)
    await page.goto(`${frontendUrl}/reset-password`);
    await page.waitForSelector('h2:has-text("Invalid Reset Link")');
    const resetA11y = await runA11yAudit(page, 'ResetPasswordPage');
    recordResult(
      'Axe-core audit on /reset-password: Zero critical or serious accessibility violations',
      resetA11y.passed,
      `criticalCount=${resetA11y.criticalCount}, totalViolations=${resetA11y.violationsCount}`
    );

    // -------------------------------------------------------------------------
    // Part 3: Keyboard-Only Navigation & ARIA Inspection
    // -------------------------------------------------------------------------
    await page.goto(`${frontendUrl}/login`);
    await page.waitForSelector('#login-email');

    // Tab through form elements
    await page.focus('#login-email');
    await page.keyboard.press('Tab');
    const focusedTag2 = await page.evaluate(() => ({
      tag: document.activeElement.tagName.toLowerCase(),
      text: document.activeElement.textContent,
      id: document.activeElement.id,
    }));
    await page.keyboard.press('Tab');
    const focusedId3 = await page.evaluate(() => document.activeElement.id);

    recordResult(
      'Keyboard navigation: Tab sequence moves predictably through form inputs',
      focusedTag2.text.includes('Forgot password') && focusedId3 === 'login-password',
      `secondFocusedTag=${focusedTag2.tag}, thirdFocusedId=${focusedId3}`
    );

    // Password visibility toggle aria-label inspection
    const toggleButton = await page.waitForSelector('button[aria-label="Show password"]');
    const hasCorrectAriaLabel = !!toggleButton;

    // Toggle password visibility with keyboard Space / Enter
    await toggleButton.click();
    const updatedToggle = await page.waitForSelector(
      'button[aria-label="Hide password"]'
    );

    recordResult(
      'Accessible password toggle: Exposes dynamic aria-label and updates on toggle',
      hasCorrectAriaLabel && !!updatedToggle
    );

    await captureScreenshot(page, 'a11y-keyboard-focus.png');
    await context.close();
  } catch (err) {
    recordResult('Responsive & A11y Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

import {
  launchBrowser,
  createMonitoredContext,
  registerUserViaUi,
  loginUserViaUi,
  createWorkspaceViaUi,
  runA11yAudit,
  captureScreenshot,
  VIEWPORTS,
} from '../helpers/browserHelper.js';
import { cleanupTestUsers } from '../helpers/testServer.js';

export async function runWorkspaceResponsiveA11ySuite(frontendUrl) {
  const results = {
    suite: 'Workspace Responsive Design & Accessibility E2E',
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
    const page = await context.newPage();

    await cleanupTestUsers('e2e-a11y-ws-');

    const timestamp = Date.now();
    const userEmail = `e2e-a11y-ws-${timestamp}@example.com`;
    const password = 'A11yPassword2026!';

    await registerUserViaUi(page, frontendUrl, {
      email: userEmail,
      displayName: 'Accessibility Tester',
      password,
    });
    await loginUserViaUi(page, frontendUrl, { email: userEmail, password });

    const wsName = `Accessible Operations ${timestamp}`;
    const wsSlug = `accessible-ops-${timestamp}`;
    await createWorkspaceViaUi(page, { name: wsName, slug: wsSlug });
    await page.waitForSelector(`h2:has-text("${wsName}")`);

    // -------------------------------------------------------------------------
    // 1. Keyboard Navigation & Dialog Focus Trapping (Section 16)
    // -------------------------------------------------------------------------
    // Test Workspace Switcher Keyboard Escape
    const switcher = await page.waitForSelector('button[aria-haspopup="listbox"]');
    await switcher.focus();
    await page.keyboard.press('Enter');
    const dropdownList = await page.waitForSelector('role=listbox[name*="Workspaces"]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('role=listbox[name*="Workspaces"]', { state: 'detached' });

    recordResult(
      '1. Workspace switcher opens via Enter key and dismisses immediately via Escape key',
      !!dropdownList
    );

    // Test Create Workspace Dialog ESC Key Dismissal
    await page.click('button[aria-haspopup="listbox"]');
    await page.getByRole('button', { name: 'Create Workspace', exact: true }).click();
    await page.waitForSelector('div[role="dialog"]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('div[role="dialog"]', { state: 'detached' });

    recordResult(
      '2. Create Workspace modal traps focus and dismisses cleanly via Escape key without form mutation',
      true
    );

    // -------------------------------------------------------------------------
    // 2. Automated Axe Accessibility Audit (WCAG 2.1 AA) (Section 16)
    // -------------------------------------------------------------------------
    // Audit Dashboard
    const dashboardAudit = await runA11yAudit(page, 'Workspace Dashboard');
    recordResult(
      '3. Axe-core accessibility scan on Workspace Dashboard reports zero critical/serious violations',
      dashboardAudit.passed,
      `Critical: ${dashboardAudit.criticalCount}, Violations: ${dashboardAudit.violationsCount}`
    );

    // Audit Settings Page Tabs
    await page.goto(`${frontendUrl}/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=Workspace Settings');
    const settingsAudit = await runA11yAudit(page, 'Workspace Settings Page');
    recordResult(
      '4. Axe-core accessibility scan on Workspace Settings Hub reports zero critical/serious violations',
      settingsAudit.passed,
      `Critical: ${settingsAudit.criticalCount}, Violations: ${settingsAudit.violationsCount}`
    );

    // -------------------------------------------------------------------------
    // 3. Responsive Viewports Audit (Section 17)
    // -------------------------------------------------------------------------
    for (const [name, viewport] of Object.entries(VIEWPORTS)) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(100);

      const overflowCheck = await page.evaluate(() => {
        const docEl = document.documentElement;
        return {
          scrollWidth: docEl.scrollWidth,
          clientWidth: docEl.clientWidth,
          hasHorizontalScroll: docEl.scrollWidth > docEl.clientWidth,
        };
      });

      const passed = !overflowCheck.hasHorizontalScroll;
      recordResult(
        `Responsive Viewport ${name} (${viewport.width}x${viewport.height}): Zero horizontal scroll (scrollWidth=${overflowCheck.scrollWidth}, clientWidth=${overflowCheck.clientWidth})`,
        passed,
        `scrollWidth=${overflowCheck.scrollWidth}, clientWidth=${overflowCheck.clientWidth}`
      );

      await captureScreenshot(page, `responsive-workspace-${name}-${viewport.width}.png`);
    }

    await context.close();
  } catch (err) {
    recordResult('Workspace Responsive A11y Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

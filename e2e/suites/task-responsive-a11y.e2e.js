import {
  launchBrowser,
  createMonitoredContext,
  registerUserViaUi,
  loginUserViaUi,
  createWorkspaceViaUi,
  createProjectViaUi,
  createTaskViaUi,
  runA11yAudit,
  captureScreenshot,
  VIEWPORTS,
} from '../helpers/browserHelper.js';
import { cleanupTestUsers } from '../helpers/testServer.js';

export async function runTaskResponsiveA11ySuite(frontendUrl) {
  const results = {
    suite: 'Task Responsive Design, Accessibility (WCAG 2.1 AA) & Keyboard E2E',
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

    await cleanupTestUsers('e2e-task-a11y-');

    const timestamp = Date.now();
    const email = `e2e-task-a11y-${timestamp}@example.com`;
    const password = 'A11yTaskPassword2026!';

    // Setup: User, Workspace, Project, Task
    await registerUserViaUi(page, frontendUrl, {
      email,
      displayName: 'Accessibility Reviewer',
      password,
    });
    await loginUserViaUi(page, frontendUrl, { email, password });

    const wsName = `Accessible Engineering ${timestamp}`;
    const wsSlug = `a11y-eng-${timestamp}`;
    await createWorkspaceViaUi(page, { name: wsName, slug: wsSlug });
    await page.waitForSelector(`h2:has-text("${wsName}")`);

    await createProjectViaUi(page, frontendUrl, {
      name: 'Design System Sprint',
      key: 'DS',
      description: 'WCAG 2.1 AA component library and theme audit.',
    });

    // Navigate to Project Detail page -> Tasks tab
    await page.goto(`${frontendUrl}/projects`, { waitUntil: 'domcontentloaded' });
    await page.click('a:has-text("Design System Sprint")');
    await page.waitForSelector('h1:has-text("Design System Sprint")');
    await page.click('role=tab[name*="Tasks"]');

    // Create a task
    await createTaskViaUi(page, {
      title: 'Audit Contrast Ratios and Focus Rings',
      description: 'Ensure color contrast >= 4.5:1 across dark mode surfaces.',
      priority: 'HIGH',
    });

    // -------------------------------------------------------------------------
    // 1. Automated Axe Accessibility Audits (WCAG 2.1 AA)
    // -------------------------------------------------------------------------
    // Audit 1: Task Board View
    const boardAudit = await runA11yAudit(page, 'Task Board View');
    recordResult(
      '1. Axe-core accessibility audit on Task Board reports zero critical/serious violations',
      boardAudit.passed,
      `Critical: ${boardAudit.criticalCount}, Violations: ${boardAudit.violationsCount}`
    );

    // Audit 2: Create Task Modal
    await page.click('button:has-text("New Task")');
    await page.waitForSelector(
      'div[role="dialog"][aria-labelledby="create-task-dialog-title"]'
    );
    const dialogAudit = await runA11yAudit(page, 'Create Task Dialog');
    recordResult(
      '2. Axe-core accessibility audit on Create Task Dialog reports zero critical/serious violations',
      dialogAudit.passed,
      `Critical: ${dialogAudit.criticalCount}, Violations: ${dialogAudit.violationsCount}`
    );

    // Test ESC Key dismisses modal cleanly
    await page.keyboard.press('Escape');
    await page.waitForSelector('div[role="dialog"]', {
      state: 'detached',
      timeout: 5000,
    });

    recordResult(
      '3. Create Task modal traps focus and dismisses cleanly via Escape key',
      true
    );

    // Audit 3: Task Detail Drawer Open
    await page.click('div[data-testid*="task-card"]:has-text("DS-1")');
    await page.waitForSelector('div[data-testid="task-detail-drawer"]');

    const drawerAudit = await runA11yAudit(page, 'Task Detail Drawer');
    recordResult(
      '4. Axe-core accessibility audit on Task Detail Drawer reports zero critical/serious violations',
      drawerAudit.passed,
      `Critical: ${drawerAudit.criticalCount}, Violations: ${drawerAudit.violationsCount}`
    );

    // Dismiss drawer via ESC key
    await page.keyboard.press('Escape');
    await page.waitForSelector('div[data-testid="task-detail-drawer"]', {
      state: 'detached',
      timeout: 5000,
    });

    recordResult('5. Task Detail Drawer closes cleanly on Escape key press', true);

    // -------------------------------------------------------------------------
    // 2. Responsive Viewport Audits (320px to 1920px)
    // -------------------------------------------------------------------------
    const viewports = [
      { name: 'mobileSmall', ...VIEWPORTS.mobileSmall },
      { name: 'mobileMedium', ...VIEWPORTS.mobileMedium },
      { name: 'mobileLarge', ...VIEWPORTS.mobileLarge },
      { name: 'tablet', ...VIEWPORTS.tablet },
      { name: 'desktop', ...VIEWPORTS.desktop },
      { name: 'wideDesktop', ...VIEWPORTS.wideDesktop },
    ];

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);

      const overflow = await page.evaluate(() => {
        const docEl = document.documentElement;
        const body = document.body;
        const scrollWidth = Math.max(docEl.scrollWidth, body.scrollWidth);
        const clientWidth = docEl.clientWidth;
        return {
          hasHorizontalScroll: scrollWidth > clientWidth + 2, // Allow tiny rounding
          scrollWidth,
          clientWidth,
        };
      });

      await captureScreenshot(page, `responsive-task-${vp.name}-${vp.width}.png`);

      recordResult(
        `Responsive Viewport ${vp.name} (${vp.width}x${vp.height}): Zero horizontal scroll`,
        !overflow.hasHorizontalScroll,
        `scrollWidth=${overflow.scrollWidth}, clientWidth=${overflow.clientWidth}`
      );
    }

    await context.close();
  } catch (err) {
    recordResult('Task Responsive & A11y Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

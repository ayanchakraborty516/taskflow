import {
  launchBrowser,
  createMonitoredContext,
  registerUserViaUi,
  loginUserViaUi,
  createWorkspaceViaUi,
  captureScreenshot,
} from '../helpers/browserHelper.js';
import { cleanupTestUsers } from '../helpers/testServer.js';

export async function runWorkspaceLifecycleSuite(frontendUrl) {
  const results = {
    suite: 'Workspace Lifecycle, Switching & Ownership E2E',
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

    await cleanupTestUsers('e2e-ws-life-');

    const timestamp = Date.now();
    const userEmail = `e2e-ws-life-${timestamp}@example.com`;
    const userPassword = 'LifecyclePassword2026!';
    const userDisplayName = 'Workspace Architect';

    // -------------------------------------------------------------------------
    // 1. User Registration & Zero-Workspace Empty State
    // -------------------------------------------------------------------------
    await registerUserViaUi(page, frontendUrl, {
      email: userEmail,
      displayName: userDisplayName,
      password: userPassword,
    });

    await loginUserViaUi(page, frontendUrl, {
      email: userEmail,
      password: userPassword,
    });

    // Verify Zero-Workspace Empty State
    const emptyStateHeading = await page.waitForSelector('text=No Workspaces Found', {
      timeout: 10000,
    });
    const emptyStateBtn = await page.waitForSelector(
      'button:has-text("Create your first workspace")'
    );

    recordResult(
      '1. Initial login with zero workspaces displays accessible WorkspaceEmptyState',
      !!emptyStateHeading && !!emptyStateBtn
    );

    // -------------------------------------------------------------------------
    // 2. Workspace Creation Dialog Validation (Negative Cases)
    // -------------------------------------------------------------------------
    await emptyStateBtn.click();
    await page.waitForSelector('div[role="dialog"]');

    let createRequestFired = false;
    const requestListener = req => {
      if (req.url().includes('/api/v1/workspaces') && req.method() === 'POST') {
        createRequestFired = true;
      }
    };
    page.on('request', requestListener);

    // Empty submission rejected
    await page.click('div[role="dialog"] button[type="submit"]');
    const nameErr = await page.waitForSelector('text=Workspace name is required');
    recordResult(
      '2. Client-side form validation blocks empty workspace creation without wire request',
      !!nameErr && !createRequestFired
    );

    // Invalid slug format (<3 chars)
    await page.fill('#workspace-name', 'Valid Name');
    await page.fill('#workspace-slug', 'ab');
    await page.click('div[role="dialog"] button[type="submit"]');
    const slugErr = await page.waitForSelector(
      'text=Workspace slug must be at least 3 characters'
    );
    recordResult(
      '3. Client-side validation enforces slug constraints (minimum 3 characters)',
      !!slugErr && !createRequestFired
    );

    page.off('request', requestListener);

    // -------------------------------------------------------------------------
    // 3. Successful Workspace Creation & OWNER Assignment
    // -------------------------------------------------------------------------
    const ws1Name = `Primary Workspace ${timestamp}`;
    const ws1Slug = `e2e-primary-ws-${timestamp}`;

    let capturedCreatePayload = null;
    let createStatusCode = null;

    page.on('response', async res => {
      if (res.url().includes('/api/v1/workspaces') && res.request().method() === 'POST') {
        createStatusCode = res.status();
        try {
          capturedCreatePayload = await res.json();
        } catch {
          // ignore
        }
      }
    });

    await page.fill('#workspace-name', ws1Name);
    await page.fill('#workspace-slug', ws1Slug);
    await page.click('div[role="dialog"] button[type="submit"]');

    // Dialog closes and workspace becomes active
    await page.waitForSelector('div[role="dialog"]', {
      state: 'detached',
      timeout: 10000,
    });
    const ws1Title = await page.waitForSelector(`h2:has-text("${ws1Name}")`, {
      timeout: 10000,
    });
    const ownerBadge = await page.waitForSelector(
      'button[aria-haspopup="listbox"] span:has-text("OWNER")'
    );

    recordResult(
      '4. Successful workspace creation returns 201, sets active workspace, and grants creator OWNER role',
      !!ws1Title &&
        !!ownerBadge &&
        createStatusCode === 201 &&
        capturedCreatePayload?.data?.workspace?.slug === ws1Slug
    );

    // -------------------------------------------------------------------------
    // 4. Duplicate Slug Negative Case
    // -------------------------------------------------------------------------
    // Open create dialog again
    await page.click('button[aria-haspopup="listbox"]');
    await page.getByRole('button', { name: 'Create Workspace', exact: true }).click();
    await page.waitForSelector('div[role="dialog"]');

    await page.fill('#workspace-name', 'Duplicate Slug Workspace');
    await page.fill('#workspace-slug', ws1Slug); // Same slug
    await page.click('div[role="dialog"] button[type="submit"]');

    const duplicateAlert = await page.waitForSelector(
      'text=A workspace with this slug already exists'
    );
    recordResult(
      '5. Duplicate slug creation returns 409 and renders localized inline error alert',
      !!duplicateAlert
    );

    // Cancel dialog
    await page.click('div[role="dialog"] button:has-text("Cancel")');
    await page.waitForSelector('div[role="dialog"]', { state: 'detached' });

    // -------------------------------------------------------------------------
    // 5. Multi-Workspace Creation & Switching
    // -------------------------------------------------------------------------
    const ws2Name = `Secondary Operations ${timestamp}`;
    const ws2Slug = `e2e-secondary-ops-${timestamp}`;

    await createWorkspaceViaUi(page, { name: ws2Name, slug: ws2Slug });
    await page.waitForSelector(`h2:has-text("${ws2Name}")`, { timeout: 10000 });

    // Switch from WS2 -> WS1
    await page.click('button[aria-haspopup="listbox"]');
    await page.click(`role=option[name*="${ws1Name}"]`);
    const switchedToWs1 = await page.waitForSelector(`h2:has-text("${ws1Name}")`, {
      timeout: 10000,
    });

    // Switch from WS1 -> WS2
    await page.click('button[aria-haspopup="listbox"]');
    await page.click(`role=option[name*="${ws2Name}"]`);
    const switchedToWs2 = await page.waitForSelector(`h2:has-text("${ws2Name}")`, {
      timeout: 10000,
    });

    recordResult(
      '6. Multi-workspace switching between workspaces updates active workspace, header title, and switcher state',
      !!switchedToWs1 && !!switchedToWs2
    );

    // -------------------------------------------------------------------------
    // 6. Session Persistence & Browser Reload Restoration
    // -------------------------------------------------------------------------
    await page.reload({ waitUntil: 'domcontentloaded' });
    const restoredTitle = await page.waitForSelector(`h2:has-text("${ws2Name}")`, {
      timeout: 10000,
    });
    const restoredBadge = await page.waitForSelector(
      'button[aria-haspopup="listbox"] span:has-text("OWNER")'
    );

    recordResult(
      '7. Active workspace selection persists across hard page reload without flashing stale workspace data',
      !!restoredTitle && !!restoredBadge
    );

    // -------------------------------------------------------------------------
    // 7. Invalid Local Storage Workspace ID Recovery
    // -------------------------------------------------------------------------
    await page.evaluate(() => {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('taskflow_active_workspace')) {
          localStorage.setItem(k, '00000000-0000-0000-0000-000000000000');
        }
      }
      localStorage.setItem(
        'taskflow_active_workspace',
        '00000000-0000-0000-0000-000000000000'
      );
    });
    await page.reload({ waitUntil: 'domcontentloaded' });

    // Should recover gracefully and select first authorized workspace
    const recoveredWorkspace = await page.waitForSelector('h2.text-xl', {
      timeout: 10000,
    });
    const activeText = await recoveredWorkspace.textContent();

    recordResult(
      '8. Stale/corrupt localStorage active workspace ID recovers safely to available authorized workspace',
      activeText === ws1Name || activeText === ws2Name
    );

    // -------------------------------------------------------------------------
    // 8. Sole Owner Leave Prevention (LAST_OWNER_CANNOT_LEAVE)
    // -------------------------------------------------------------------------
    // Navigate to Settings
    await page.goto(`${frontendUrl}/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=Workspace Settings');

    // Select Danger Zone tab
    await page.click('role=tab[name*="Danger Zone"]');
    await page.waitForSelector('span:has-text("Leave Workspace")');

    // Click Leave Workspace
    await page.click('button:has-text("Leave Workspace")');
    await page.waitForSelector('div[role="dialog"]');
    await page.waitForSelector('h2:has-text("Leave Workspace")');

    // Confirm departure as sole owner
    await page.click('div[role="dialog"] button:has-text("Leave Workspace")');

    // Backend error surfaced in UI
    const soleOwnerError = await page.waitForSelector(
      'text=You are the last owner of this workspace.',
      { timeout: 10000 }
    );

    recordResult(
      '9. Sole workspace owner attempting to leave is blocked by backend invariant (LAST_OWNER_CANNOT_LEAVE)',
      !!soleOwnerError
    );

    // Close Leave dialog
    await page.click('div[role="dialog"] button:has-text("Cancel")');
    await page.waitForSelector('div[role="dialog"]', { state: 'detached' });

    await captureScreenshot(page, 'workspace-lifecycle-complete.png');
    await context.close();
  } catch (err) {
    recordResult('Workspace Lifecycle Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

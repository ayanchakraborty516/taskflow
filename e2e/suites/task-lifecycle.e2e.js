import {
  launchBrowser,
  createMonitoredContext,
  registerUserViaUi,
  loginUserViaUi,
  createWorkspaceViaUi,
  createProjectViaUi,
  createTaskViaUi,
  captureScreenshot,
} from '../helpers/browserHelper.js';
import { cleanupTestUsers } from '../helpers/testServer.js';

export async function runTaskLifecycleSuite(frontendUrl) {
  const results = {
    suite: 'Task Core Lifecycle, Atomic Keys & Drawer E2E',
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

    await cleanupTestUsers('e2e-task-life-');

    const timestamp = Date.now();
    const email = `e2e-task-life-${timestamp}@example.com`;
    const password = 'TaskLifecyclePassword2026!';

    // Setup: User, Workspace, Project
    await registerUserViaUi(page, frontendUrl, {
      email,
      displayName: 'Task Specialist',
      password,
    });
    await loginUserViaUi(page, frontendUrl, { email, password });

    const wsName = `Task Ops Space ${timestamp}`;
    const wsSlug = `task-ops-${timestamp}`;
    await createWorkspaceViaUi(page, { name: wsName, slug: wsSlug });
    await page.waitForSelector(`h2:has-text("${wsName}")`);

    await createProjectViaUi(page, frontendUrl, {
      name: 'Authentication Pipeline',
      key: 'AUTH',
      description: 'Centralized OAuth & OpenID integration project.',
    });

    // Navigate to Project Detail page
    await page.goto(`${frontendUrl}/projects`, { waitUntil: 'domcontentloaded' });
    await page.click('a:has-text("Authentication Pipeline")');
    await page.waitForSelector('h1:has-text("Authentication Pipeline")');

    // Switch to Tasks Tab
    await page.click('role=tab[name*="Tasks"]');
    await page.waitForSelector('text=No tasks in this project');

    // -------------------------------------------------------------------------
    // 1. Task Creation & Form Validation (Negative: Empty Title)
    // -------------------------------------------------------------------------
    const newTaskBtn = page.locator('button:has-text("New Task")');
    const emptyTaskBtn = page.locator('button:has-text("Create First Task")');
    if (await newTaskBtn.isVisible()) {
      await newTaskBtn.click();
    } else {
      await emptyTaskBtn.click();
    }
    await page.waitForSelector(
      'div[role="dialog"][aria-labelledby="create-task-dialog-title"]'
    );

    // Submit with empty title
    await page.click('div[role="dialog"] button[type="submit"]');
    const titleError = await page.waitForSelector('text=Task title is required');
    recordResult(
      '1. Client-side validation blocks empty task creation with inline error message',
      !!titleError
    );

    // -------------------------------------------------------------------------
    // 2. Successful Task Creation with Auto-Generated Key "AUTH-1"
    // -------------------------------------------------------------------------
    await page.fill('input[name="title"]', 'Implement OAuth2 Token Refresh Flow');
    await page.fill(
      '#create-task-description',
      'Add secure token rotation and multi-tab sync.'
    );
    await page.selectOption('#create-task-priority', 'HIGH');
    await page.fill('#create-task-due-date', '2026-12-31');
    await page.click('div[role="dialog"] button[type="submit"]');
    await page.waitForSelector('div[role="dialog"]', {
      state: 'detached',
      timeout: 10000,
    });

    // Check Task Card on Kanban Board
    const task1Card = await page.waitForSelector('text=AUTH-1', { timeout: 10000 });
    const task1Title = await page.waitForSelector(
      'text=Implement OAuth2 Token Refresh Flow'
    );
    const highBadge = await page.waitForSelector('span:has-text("High")');

    recordResult(
      '2. Creating task generates atomic project-scoped key "AUTH-1" with High priority',
      !!task1Card && !!task1Title && !!highBadge
    );

    // -------------------------------------------------------------------------
    // 3. Sequential Atomic Key Increment: "AUTH-2"
    // -------------------------------------------------------------------------
    await createTaskViaUi(page, {
      title: 'Setup Web Locks Coordinator',
      description: 'Prevent concurrent token refresh requests across browser tabs.',
      priority: 'MEDIUM',
    });

    const task2Card = await page.waitForSelector('text=AUTH-2', { timeout: 10000 });
    recordResult(
      '3. Creating second task generates sequential atomic key "AUTH-2"',
      !!task2Card
    );

    // -------------------------------------------------------------------------
    // 4. Task Detail Drawer Inspection & Inline Metadata Editing
    // -------------------------------------------------------------------------
    // Click on card "AUTH-1" to open drawer
    await page.click('div[data-testid*="task-card"]:has-text("AUTH-1")');
    await page.waitForSelector('div[data-testid="task-detail-drawer"]');

    const drawerKey = await page.waitForSelector(
      'div[data-testid="task-detail-drawer"] span:has-text("AUTH-1")'
    );
    const drawerTitleInput = await page.waitForSelector('#task-drawer-title');

    // Edit Title, Priority to Urgent, and Description
    await page.fill('#task-drawer-title', 'Implement OAuth2 Flow with PKCE');
    await page.selectOption('#task-drawer-priority', 'URGENT');
    await page.fill(
      '#task-drawer-description',
      'Enhanced with RFC 7636 PKCE code challenge and verifier.'
    );
    await page.click('button:has-text("Save Details")');

    const saveToast = await page.waitForSelector('text=Changes saved successfully!');
    recordResult(
      '4. Task Detail Drawer loads task metadata and saves inline edits cleanly',
      !!drawerKey && !!drawerTitleInput && !!saveToast
    );

    // -------------------------------------------------------------------------
    // 5. Update Task Status from Drawer (TODO -> IN_PROGRESS)
    // -------------------------------------------------------------------------
    await page.selectOption('#task-drawer-status', 'IN_PROGRESS');
    await Promise.all([
      page.waitForResponse(
        res =>
          res.url().includes('/tasks/') &&
          res.request().method() === 'PATCH' &&
          res.status() === 200
      ),
      page.click('button:has-text("Save Details")'),
    ]);
    await page.waitForSelector('text=Changes saved successfully!');

    // Close drawer via Escape key
    await page.keyboard.press('Escape');
    await page.waitForSelector('div[data-testid="task-detail-drawer"]', {
      state: 'detached',
      timeout: 5000,
    });

    // Verify card is now in IN_PROGRESS column
    const inProgressColumn = page.locator('div[data-testid="task-column-IN_PROGRESS"]');
    const cardInColumn = inProgressColumn.locator('text=AUTH-1');
    const urgentBadge = inProgressColumn.locator('span:has-text("Urgent")');
    await cardInColumn.waitFor({ state: 'visible', timeout: 10000 });

    recordResult(
      '5. Updating task status from Drawer moves card to IN_PROGRESS column with Urgent badge',
      (await cardInColumn.count()) > 0 && (await urgentBadge.count()) > 0
    );

    // -------------------------------------------------------------------------
    // 6. Anti-Enumeration & Not Found Handling
    // -------------------------------------------------------------------------
    // Test API direct request for non-existent task returns 404
    const notFoundCheck = await page.evaluate(async () => {
      const activeWsKey = Object.keys(localStorage).find(k =>
        k.startsWith('taskflow_active_workspace')
      );
      const wsId = localStorage.getItem(activeWsKey);
      const token = window.__tokenStore?.getAccessToken();
      const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
      const fakeTaskId = '00000000-0000-0000-0000-000000000000';
      const fakeProjectId = '00000000-0000-0000-0000-000000000000';
      const res = await fetch(
        `/api/v1/workspaces/${wsId}/projects/${fakeProjectId}/tasks/${fakeTaskId}`,
        { headers: authHeaders }
      );
      return { status: res.status };
    });

    recordResult(
      '6. Anti-enumeration: Direct request for nonexistent task ID returns HTTP 404',
      notFoundCheck.status === 404
    );

    await captureScreenshot(page, 'task-lifecycle-complete.png');
    await context.close();
  } catch (err) {
    recordResult('Task Lifecycle Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

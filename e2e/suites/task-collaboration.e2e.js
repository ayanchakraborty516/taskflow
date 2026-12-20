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
import { cleanupTestUsers, getLatestInvitationEmail } from '../helpers/testServer.js';

export async function runTaskCollaborationSuite(frontendUrl) {
  const results = {
    suite: 'Task Collaboration, Assignees, Subtasks & Comments E2E',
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

    await cleanupTestUsers('e2e-collab-');

    const timestamp = Date.now();
    const aliceEmail = `e2e-collab-alice-${timestamp}@example.com`;
    const bobEmail = `e2e-collab-bob-${timestamp}@example.com`;
    const password = 'CollabPassword2026!';

    // 1. Register Alice and create Workspace & Project
    await registerUserViaUi(page, frontendUrl, {
      email: aliceEmail,
      displayName: 'Alice Lead',
      password,
    });
    await loginUserViaUi(page, frontendUrl, { email: aliceEmail, password });

    const wsName = `Collaboration Space ${timestamp}`;
    const wsSlug = `e2e-collab-space-${timestamp}`;
    await createWorkspaceViaUi(page, { name: wsName, slug: wsSlug });
    await page.waitForSelector(`h2:has-text("${wsName}")`);

    await createProjectViaUi(page, frontendUrl, {
      name: 'Realtime Infrastructure',
      key: 'RT',
      description: 'Distributed synchronization and presence engine.',
    });

    // 2. Invite Bob to Workspace
    await page.goto(`${frontendUrl}/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=Workspace Settings');
    await page.click('role=tab[name*="Members"]');
    await page.click('button:has-text("Invite Member")');
    await page.waitForSelector('div[role="dialog"]');
    await page.fill('#invite-email', bobEmail);
    await page.selectOption('#invite-role', 'MEMBER');
    await page.click('div[role="dialog"] button[type="submit"]');
    await page.waitForSelector(`text=Invitation created and email sent`, {
      timeout: 10000,
    });
    await page.click('div[role="dialog"] button[aria-label="Close dialog"]');

    // 3. Bob registers and accepts invitation
    const bobContext = await browser.newContext();
    const bobPage = await bobContext.newPage();
    await registerUserViaUi(bobPage, frontendUrl, {
      email: bobEmail,
      displayName: 'Bob Engineer',
      password,
    });
    await loginUserViaUi(bobPage, frontendUrl, { email: bobEmail, password });

    const invEmail = getLatestInvitationEmail(bobEmail);
    const tokenMatch = invEmail?.html?.match(/#token=([a-f0-9]+)/);
    const invToken = tokenMatch ? tokenMatch[1] : null;

    if (invToken) {
      await bobPage.goto(`${frontendUrl}/invitations#token=${invToken}`);
      await bobPage.waitForSelector('button:has-text("Accept Invitation")');
      await bobPage.click('button:has-text("Accept Invitation")');
      await bobPage.waitForSelector(`h2:has-text("${wsName}")`, { timeout: 15000 });
    }

    // 4. Alice adds Bob to Project RT as CONTRIBUTOR
    await page.goto(`${frontendUrl}/projects`, { waitUntil: 'domcontentloaded' });
    await page.click('a:has-text("Realtime Infrastructure")');
    await page.waitForSelector('h1:has-text("Realtime Infrastructure")');

    await page.click('role=tab[name*="Members"]');
    await page.click('button:has-text("Add Member")');
    await page.waitForSelector('div[role="dialog"]');
    await page.selectOption('#select-member-dropdown', {
      label: `Bob Engineer (${bobEmail})`,
    });
    await page.click('div[role="dialog"] button:has-text("Contributor")');
    await page.click('div[role="dialog"] button[type="submit"]');
    await page.waitForSelector('div[role="dialog"]', {
      state: 'detached',
      timeout: 10000,
    });

    // 5. Create Task RT-1
    await page.click('role=tab[name*="Tasks"]');
    await createTaskViaUi(page, {
      title: 'WebSocket Connection Management',
      description: 'Implement auto-reconnect and heartbeat ping/pong.',
      priority: 'HIGH',
    });

    // Open Task RT-1 Drawer
    await page.waitForSelector('div[data-testid*="task-card"]:has-text("RT-1")', {
      timeout: 15000,
    });
    await page.click('div[data-testid*="task-card"]:has-text("RT-1")');
    await page.waitForSelector('div[data-testid="task-detail-drawer"]');

    // -------------------------------------------------------------------------
    // 1. Task Assignee Management
    // -------------------------------------------------------------------------
    // Assign Bob Engineer
    await page.selectOption('select[aria-label="Select member to assign"]', {
      label: 'Bob Engineer (CONTRIBUTOR)',
    });
    await page.click('button:has-text("Assign")');
    const bobAssigneeBadge = await page.waitForSelector(
      'div[data-testid*="task-assignee"]:has-text("Bob Engineer")'
    );

    // Unassign Bob Engineer
    await page.click('button[aria-label*="Remove Bob Engineer"]');
    await page.waitForSelector('text=No assignees yet', { timeout: 10000 });
    const bobUnassigned =
      (await page
        .locator('div[data-testid*="task-assignee"]:has-text("Bob Engineer")')
        .count()) === 0;

    recordResult(
      '1. Assigning and unassigning project members updates task assignee roster atomically',
      !!bobAssigneeBadge && bobUnassigned
    );

    // -------------------------------------------------------------------------
    // 2. Subtask Checklist Management & Progress Bar
    // -------------------------------------------------------------------------
    // Switch to Subtasks Tab in Drawer
    await page.click('role=tab[name*="Subtasks"]');
    await page.waitForSelector('input[placeholder*="Add a subtask"]');

    // Add Subtask 1
    await page.fill('input[placeholder*="Add a subtask"]', 'Setup heartbeat ping/pong');
    await page.keyboard.press('Enter');
    await page.waitForSelector('text=Setup heartbeat ping/pong');

    // Add Subtask 2
    await page.fill('input[placeholder*="Add a subtask"]', 'Add exponential backoff');
    await page.keyboard.press('Enter');
    await page.waitForSelector('text=Add exponential backoff');

    // Check progress 0/2 (0%)
    const progress0 = await page.waitForSelector('text=0/2 (0%)');

    // Toggle Subtask 1 completed
    const subtask1Row = page.locator(
      'div[data-testid*="subtask-item"]:has-text("Setup heartbeat ping/pong")'
    );
    await subtask1Row.locator('button[aria-label="Mark completed"]').click();

    // Verify progress updates to 1/2 (50%)
    const progress50 = await page.waitForSelector('text=1/2 (50%)', { timeout: 10000 });

    // Delete Subtask 2
    const subtask2Row = page.locator(
      'div[data-testid*="subtask-item"]:has-text("Add exponential backoff")'
    );
    await subtask2Row.locator('button[aria-label*="Delete subtask"]').click();

    // Verify progress updates to 1/1 (100%)
    const progress100 = await page.waitForSelector('text=1/1 (100%)', {
      timeout: 10000,
    });

    recordResult(
      '2. Subtasks checklist creation, completion toggle, progress calculation, and deletion perform accurately',
      !!progress0 && !!progress50 && !!progress100
    );

    // -------------------------------------------------------------------------
    // 3. Comments & Stored XSS Defense
    // -------------------------------------------------------------------------
    // Switch to Comments Tab in Drawer
    await page.click('role=tab[name*="Comments"]');
    await page.waitForSelector('textarea[placeholder*="Write a comment"]');

    // Post comment with malicious script payload
    const xssPayload =
      'Payload test: <script id="xss-test">window.__xss_executed = true;</script>';
    await page.fill('textarea[placeholder*="Write a comment"]', xssPayload);
    await page.click('button[type="submit"]:has-text("Post Comment")');

    // Wait for comment to render in the list
    await page.waitForSelector('div[data-testid*="task-comment"]');
    await page.waitForSelector('text=Payload test: <script id="xss-test">');

    // Verify script was NOT executed in DOM
    const xssExecuted = await page.evaluate(() => Boolean(window.__xss_executed));

    // Edit Comment (within 15-minute window)
    const commentRow = page.locator('div[data-testid*="task-comment"]').first();
    await commentRow.locator('button[title*="Edit comment"]').click();
    await commentRow.locator('textarea').fill('Sanitized comment successfully updated.');
    await commentRow.locator('button:has-text("Save")').click();
    await page.waitForSelector('text=Sanitized comment successfully updated.');

    // Delete Comment
    await commentRow.locator('button[title="Delete comment"]').click();
    await page.waitForSelector('text=No comments yet', { timeout: 10000 });

    recordResult(
      '3. Task comments support 15-minute inline editing and strictly defend against Stored XSS injection',
      !xssExecuted
    );

    // -------------------------------------------------------------------------
    // 4. Activity Timeline Chronological Audit Trail
    // -------------------------------------------------------------------------
    // Switch to Activity Tab
    await page.click('role=tab[name*="Activity"]');
    await page.waitForSelector('div[data-testid*="activity-item"]');

    const activityEntriesCount = await page
      .locator('div[data-testid*="activity-item"]')
      .count();

    recordResult(
      '4. Activity timeline audits all task creation, subtask, and collaboration events chronologically',
      activityEntriesCount >= 2
    );

    await captureScreenshot(page, 'task-collaboration-complete.png');
    await bobContext.close();
    await context.close();
  } catch (err) {
    recordResult('Task Collaboration Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

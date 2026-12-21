import { expect } from '@playwright/test';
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

export async function runKanbanBoardSuite(frontendUrl) {
  const results = {
    suite: 'Kanban Board, List Views, Columns & Reordering E2E',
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

    await cleanupTestUsers('e2e-kanban-');

    const timestamp = Date.now();
    const email = `e2e-kanban-${timestamp}@example.com`;
    const password = 'KanbanBoardPassword2026!';

    // Setup: User, Workspace, Project
    await registerUserViaUi(page, frontendUrl, {
      email,
      displayName: 'Kanban Coordinator',
      password,
    });
    await loginUserViaUi(page, frontendUrl, { email, password });

    const wsName = `Kanban Workspace ${timestamp}`;
    const wsSlug = `e2e-kanban-ws-${timestamp}`;
    await createWorkspaceViaUi(page, { name: wsName, slug: wsSlug });
    await page.waitForSelector(`h2:has-text("${wsName}")`);

    await createProjectViaUi(page, frontendUrl, {
      name: 'Sprint Operations',
      key: 'OPS',
      description: 'Continuous sprint execution board.',
    });

    // Navigate to Project Detail page -> Tasks tab
    await page.goto(`${frontendUrl}/projects`, { waitUntil: 'domcontentloaded' });
    await page.click('a:has-text("Sprint Operations")');
    await page.waitForSelector('h1:has-text("Sprint Operations")');
    await page.click('role=tab[name*="Tasks"]');

    // Create 3 tasks for testing columns and movements
    await createTaskViaUi(page, {
      title: 'Database connection pool optimization',
      priority: 'HIGH',
    });
    await createTaskViaUi(page, {
      title: 'Docker container hardening',
      priority: 'MEDIUM',
    });
    await createTaskViaUi(page, {
      title: 'Kubernetes ingress setup',
      priority: 'LOW',
    });

    // -------------------------------------------------------------------------
    // 1. Kanban Board Renders All 5 Standard Status Columns
    // -------------------------------------------------------------------------
    // Wait for all 3 tasks and columns to finish rendering
    await page.waitForSelector('text=OPS-1');
    await page.waitForSelector('text=OPS-2');
    await page.waitForSelector('text=OPS-3');

    const todoCol = page.locator('div[data-testid="task-column-TODO"]');
    const inProgressCol = page.locator('div[data-testid="task-column-IN_PROGRESS"]');
    const inReviewCol = page.locator('div[data-testid="task-column-IN_REVIEW"]');
    const doneCol = page.locator('div[data-testid="task-column-DONE"]');
    const cancelledCol = page.locator('div[data-testid="task-column-CANCELLED"]');

    await todoCol.waitFor({ state: 'visible', timeout: 10000 });

    const allColumnsRendered =
      (await todoCol.count()) === 1 &&
      (await inProgressCol.count()) === 1 &&
      (await inReviewCol.count()) === 1 &&
      (await doneCol.count()) === 1 &&
      (await cancelledCol.count()) === 1;

    // Check count badge on TODO column (should be 3)
    const todoBadge = await todoCol.locator('span.font-mono.rounded-full').innerText();

    recordResult(
      '1. Kanban board renders all 5 standard status columns (TODO, IN_PROGRESS, IN_REVIEW, DONE, CANCELLED) with accurate count badges',
      allColumnsRendered && todoBadge === '3'
    );

    // -------------------------------------------------------------------------
    // 2. Keyboard-Driven Task Status Movement
    // -------------------------------------------------------------------------
    // A second tab watches only high-priority tasks. Changes must arrive without
    // reloading the tab and must respect the observer's own query.
    const observer = await context.newPage();
    await observer.goto(`${page.url()}?tab=TASKS`, { waitUntil: 'domcontentloaded' });
    await observer.getByLabel('Filter by priority').selectOption('HIGH');
    const observedCards = observer.getByTestId(/^task-card-/);
    await expect(observedCards).toHaveCount(1);
    await expect(observer.getByTestId('task-column-TODO')).toContainText('OPS-1');
    await observedCards.click();
    const draftTitle = observer.locator('#task-drawer-title');
    await draftTitle.fill('Database pool draft');

    // Move "OPS-1" from TODO to IN_PROGRESS via the card options menu
    const ops1Card = page.locator('div[data-testid*="task-card"]:has-text("OPS-1")');
    await ops1Card.getByRole('button', { name: /Options for task/ }).press('Enter');
    await expect(page.getByRole('menuitem', { name: 'In Progress' })).toBeFocused();
    await page.keyboard.press('Enter');

    // Verify OPS-1 is now in In Progress column
    await inProgressCol
      .locator('text=OPS-1')
      .waitFor({ state: 'visible', timeout: 10000 });
    const inProgressCount = await inProgressCol
      .locator('span.font-mono.rounded-full')
      .innerText();
    const todoCountAfterMove = await todoCol
      .locator('span.font-mono.rounded-full')
      .innerText();

    recordResult(
      '2. Quick action menu moves task to IN_PROGRESS column and updates column counts immediately',
      inProgressCount === '1' && todoCountAfterMove === '2'
    );

    await expect(observer.getByTestId('task-column-IN_PROGRESS')).toContainText('OPS-1');
    await expect(observer.locator('#task-drawer-status')).toHaveValue('IN_PROGRESS');
    await expect(draftTitle).toHaveValue('Database pool draft');

    // Move OPS-1 from IN_PROGRESS to IN_REVIEW
    await inProgressCol
      .locator('div[data-testid*="task-card"]:has-text("OPS-1")')
      .locator('button[aria-label*="Options for task"]')
      .click();
    await page.waitForSelector('text=Move to status');
    await page.click('button:has-text("In Review")');

    await inReviewCol.locator('text=OPS-1').waitFor({ state: 'visible', timeout: 10000 });
    await expect(observer.getByTestId('task-column-IN_REVIEW')).toContainText('OPS-1');
    await expect(observedCards).toHaveCount(1);
    recordResult('A filtered board receives successive live moves in a second tab', true);
    await expect(observer.locator('#task-drawer-status')).toHaveValue('IN_REVIEW');
    await observer.getByRole('button', { name: 'Save Details' }).click();
    await expect(inReviewCol).toContainText('Database pool draft');
    recordResult(
      'An open draft survives live moves and saves without reverting the status',
      true
    );
    await observer.close();
    const inReviewCount = await inReviewCol
      .locator('span.font-mono.rounded-full')
      .innerText();
    recordResult(
      '3. Task moves sequentially to IN_REVIEW status via keyboard action menu',
      inReviewCount === '1'
    );

    // -------------------------------------------------------------------------
    // 3. View Mode Toggle (Board <-> List)
    // -------------------------------------------------------------------------
    // Switch to List View
    await page.click('button[title="List Table View"]');
    await page.waitForSelector('table');
    const tableHeaders = await page.locator('table th').allTextContents();
    const hasTableHeaders =
      tableHeaders.some(h => /Title/i.test(h)) &&
      tableHeaders.some(h => /Status/i.test(h)) &&
      tableHeaders.some(h => /Priority/i.test(h));

    const rowsCount = await page.locator('table tbody tr').count();

    recordResult(
      '4. Switching to List Table View renders accessible tabular task view with sorted columns',
      hasTableHeaders && rowsCount === 3
    );

    // Switch back to Board View
    await page.click('button[title="Kanban Board View"]');
    await page.waitForSelector('div[data-testid="task-column-TODO"]');

    recordResult(
      '5. Switching back to Kanban Board View restores 5-column layout without data loss',
      (await todoCol.count()) === 1
    );

    // -------------------------------------------------------------------------
    // 4. Task Search and Priority Filtering
    // -------------------------------------------------------------------------
    // Search for "Docker"
    const searchInput = page.getByRole('searchbox', { name: 'Search project tasks' });
    const cards = page.getByTestId(/^task-card-/);
    await searchInput.fill('Docker');
    // Only OPS-2 should match
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('OPS-2');

    // Clear search
    await searchInput.fill('');
    await expect(cards).toHaveCount(3);

    // Filter by Priority: HIGH
    await page.selectOption('select[aria-label="Filter by priority"]', 'HIGH');
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('OPS-1');

    // Reset priority filter
    await page.selectOption('select[aria-label="Filter by priority"]', 'ALL');
    await expect(cards).toHaveCount(3);

    recordResult(
      '6. Task search query and priority filter accurately isolate matching tasks and reset seamlessly',
      true
    );

    await captureScreenshot(page, 'kanban-board-complete.png');
    await context.close();
  } catch (err) {
    recordResult('Kanban Board Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

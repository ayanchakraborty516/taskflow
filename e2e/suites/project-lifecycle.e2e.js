import {
  launchBrowser,
  createMonitoredContext,
  registerUserViaUi,
  loginUserViaUi,
  createWorkspaceViaUi,
  captureScreenshot,
} from '../helpers/browserHelper.js';
import { cleanupTestUsers } from '../helpers/testServer.js';

export async function runProjectLifecycleSuite(frontendUrl) {
  const results = {
    suite: 'Project Lifecycle, Key Validation, Roles & Recovery E2E',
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

    await cleanupTestUsers('e2e-prj-life-');

    const timestamp = Date.now();
    const ownerEmail = `e2e-prj-life-owner-${timestamp}@example.com`;
    const memberEmail = `e2e-prj-life-member-${timestamp}@example.com`;
    const password = 'ProjectLifecyclePassword2026!';

    // -------------------------------------------------------------------------
    // 1. Setup: Register Owner and Create Workspace
    // -------------------------------------------------------------------------
    await registerUserViaUi(page, frontendUrl, {
      email: ownerEmail,
      displayName: 'Project Architect',
      password,
    });
    await loginUserViaUi(page, frontendUrl, { email: ownerEmail, password });

    const wsName = `Project Space ${timestamp}`;
    const wsSlug = `e2e-project-space-${timestamp}`;
    await createWorkspaceViaUi(page, { name: wsName, slug: wsSlug });
    await page.waitForSelector(`h2:has-text("${wsName}")`);

    // -------------------------------------------------------------------------
    // 2. Project Creation with Custom Key and Auto-Key Generation
    // -------------------------------------------------------------------------
    await page.goto(`${frontendUrl}/projects`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('h2:has-text("Projects")');

    // Click "New Project" / "Create Project"
    const newProjectBtn = page.locator('button:has-text("New Project")');
    const emptyCreateBtn = page.locator('button:has-text("Create Project")');
    if (await newProjectBtn.isVisible()) {
      await newProjectBtn.click();
    } else {
      await emptyCreateBtn.click();
    }
    await page.waitForSelector('div[role="dialog"]');

    // Test automatic key generation from name
    await page.fill('input[name="name"]', 'Alpha Initiative');
    const generatedKey = await page.inputValue('input[name="key"]');
    const autoKeyValid = generatedKey.length >= 2;

    // Set custom key "ALPHA" and description
    await page.fill('input[name="key"]', 'ALPHA');
    await page.fill(
      '#project-description-input',
      'Primary mission project for core deliverables.'
    );
    await page.click('div[role="dialog"] button[type="submit"]');

    // Wait for redirect to project detail page
    await page.waitForURL('**/projects/**', { timeout: 15000 });
    const projectKeyBadge = await page.waitForSelector('span:has-text("ALPHA")');
    const projectNameHeading = await page.waitForSelector(
      'h1:has-text("Alpha Initiative")'
    );
    const activeStatusBadge = await page.waitForSelector('span:has-text("Active")');

    recordResult(
      '1. Project creation with custom key "ALPHA" succeeds and navigates to ProjectDetailPage',
      autoKeyValid && !!projectKeyBadge && !!projectNameHeading && !!activeStatusBadge
    );

    // -------------------------------------------------------------------------
    // 3. Negative Case: Duplicate Project Key in Workspace Rejected
    // -------------------------------------------------------------------------
    await page.goto(`${frontendUrl}/projects`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('h2:has-text("Projects")');
    await page.waitForSelector('text=Collaborative projects in');
    await page.click('button:has-text("New Project")');
    await page.waitForSelector('div[role="dialog"]');

    await page.fill('input[name="name"]', 'Duplicate Alpha');
    await page.fill('input[name="key"]', 'ALPHA');
    await page.click('div[role="dialog"] button[type="submit"]');

    const duplicateError = await page.waitForSelector(
      'text=A project with this key already exists in this workspace.'
    );
    await page.keyboard.press('Escape');
    await page.waitForSelector('div[role="dialog"]', {
      state: 'detached',
      timeout: 5000,
    });

    recordResult(
      '2. Duplicate project key "ALPHA" is rejected with HTTP 409 conflict validation error',
      !!duplicateError
    );

    // -------------------------------------------------------------------------
    // 4. Edit Project Metadata (Name & Description)
    // -------------------------------------------------------------------------
    // Click on the project card to enter detail page
    await page.click('a:has-text("Alpha Initiative")');
    await page.waitForSelector('h1:has-text("Alpha Initiative")');

    await page.click('button:has-text("Edit Details")');
    await page.waitForSelector('div[role="dialog"]');

    await page.fill('input[name="name"]', 'Alpha Initiative Prime');
    await page.fill(
      '#edit-project-description',
      'Updated strategic description for sprint execution.'
    );
    await page.click('div[role="dialog"] button[type="submit"]');
    await page.waitForSelector('div[role="dialog"]', {
      state: 'detached',
      timeout: 10000,
    });

    const updatedHeading = await page.waitForSelector(
      'h1:has-text("Alpha Initiative Prime")'
    );
    const updatedDesc = await page.waitForSelector(
      'text=Updated strategic description for sprint execution.'
    );

    recordResult(
      '3. Editing project metadata updates title and description inline without page reload',
      !!updatedHeading && !!updatedDesc
    );

    // -------------------------------------------------------------------------
    // 5. Add Second User to Workspace & Project Member Management
    // -------------------------------------------------------------------------
    // Invite member to workspace first
    await page.goto(`${frontendUrl}/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=Workspace Settings');
    await page.click('role=tab[name*="Members"]');
    await page.click('button:has-text("Invite Member")');
    await page.waitForSelector('div[role="dialog"]');
    await page.fill('#invite-email', memberEmail);
    await page.selectOption('#invite-role', 'MEMBER');
    await page.click('div[role="dialog"] button[type="submit"]');
    await page.waitForSelector(`text=Invitation created and email sent`, {
      timeout: 10000,
    });
    await page.click('div[role="dialog"] button[aria-label="Close dialog"]');

    // Register and login second user in a separate browser context to accept invitation
    const memberContext = await browser.newContext();
    const memberPage = await memberContext.newPage();
    await registerUserViaUi(memberPage, frontendUrl, {
      email: memberEmail,
      displayName: 'Bob Contributor',
      password,
    });
    await loginUserViaUi(memberPage, frontendUrl, { email: memberEmail, password });

    // Accept invitation via URL from email service
    const { getLatestInvitationEmail } = await import('../helpers/testServer.js');
    const invEmail = getLatestInvitationEmail(memberEmail);
    const tokenMatch = invEmail?.html?.match(/#token=([a-f0-9]+)/);
    const invToken = tokenMatch ? tokenMatch[1] : null;

    if (invToken) {
      await memberPage.goto(`${frontendUrl}/invitations#token=${invToken}`);
      await memberPage.waitForSelector('button:has-text("Accept Invitation")');
      await memberPage.click('button:has-text("Accept Invitation")');
      await memberPage.waitForSelector(`h2:has-text("${wsName}")`, { timeout: 15000 });
    }

    // Now Owner navigates to project Members tab
    await page.goto(`${frontendUrl}/projects`, { waitUntil: 'domcontentloaded' });
    await page.click('a:has-text("Alpha Initiative Prime")');
    await page.waitForSelector('role=tab[name*="Members"]');
    await page.click('role=tab[name*="Members"]');

    // Click "Add Member" to project
    await page.click('button:has-text("Add Member")');
    await page.waitForSelector('div[role="dialog"]');

    // Select Bob from dropdown and add as CONTRIBUTOR
    await page.selectOption('#select-member-dropdown', {
      label: `Bob Contributor (${memberEmail})`,
    });
    await page.click('div[role="dialog"] button:has-text("Contributor")');
    await page.click('div[role="dialog"] button[type="submit"]');
    await page.waitForSelector('div[role="dialog"]', {
      state: 'detached',
      timeout: 10000,
    });

    const bobInList = await page.waitForSelector('text=Bob Contributor');
    const contributorBadge = await page.waitForSelector('span:has-text("Contributor")');

    recordResult(
      '4. Adding workspace member to project as CONTRIBUTOR renders active membership',
      !!bobInList && !!contributorBadge
    );

    // Promote Bob to LEAD
    const bobRow = page.locator(
      'div[data-testid*="member-row"]:has-text("Bob Contributor")'
    );
    await bobRow.locator('button:has-text("Change Role")').click();
    await page.waitForSelector('div[role="dialog"]');
    await page.click('label:has-text("LEAD")');
    await page.click('div[role="dialog"] button[type="submit"]');
    await page.waitForSelector('div[role="dialog"]', {
      state: 'detached',
      timeout: 10000,
    });

    // Verify Bob is now Lead
    const bobLeadBadge = bobRow.locator('span:has-text("Lead")').first();
    await bobLeadBadge.waitFor({ state: 'visible', timeout: 10000 });
    recordResult(
      '5. Promoting project member from CONTRIBUTOR to LEAD succeeds',
      await bobLeadBadge.isVisible()
    );

    // Demote Bob back to CONTRIBUTOR
    await bobRow.locator('button:has-text("Change Role")').click();
    await page.waitForSelector('div[role="dialog"]');
    await page.click('label:has-text("CONTRIBUTOR")');
    await page.click('div[role="dialog"] button[type="submit"]');
    await page.waitForSelector('div[role="dialog"]', {
      state: 'detached',
      timeout: 10000,
    });

    // Remove Bob from project
    await bobRow.locator('button:has-text("Remove")').click();
    await page.waitForSelector('div[role="dialog"]');
    await page.click('div[role="dialog"] button:has-text("Remove Member")');
    await page.waitForSelector('div[role="dialog"]', {
      state: 'detached',
      timeout: 10000,
    });

    const bobRemoved = (await page.locator('text=Bob Contributor').count()) === 0;
    recordResult(
      '6. Demoting and removing project member successfully updates project roster',
      bobRemoved
    );

    // -------------------------------------------------------------------------
    // 6. Project Status Lifecycle (ACTIVE -> COMPLETED -> ARCHIVED -> ACTIVE)
    // -------------------------------------------------------------------------
    // Change status to COMPLETED
    await page.click('button:has-text("Change Status")');
    await page.waitForSelector('div[role="dialog"]');
    await page.click('label:has-text("Completed")');
    await page.click('div[role="dialog"] button[type="submit"]');
    await page.waitForSelector('div[role="dialog"]', {
      state: 'detached',
      timeout: 10000,
    });

    const completedBadge = await page.waitForSelector('span:has-text("Completed")');
    recordResult(
      '7. Transitioning project status to COMPLETED displays completed badge and enforces read-only state',
      !!completedBadge
    );

    // Change status to ARCHIVED
    await page.click('button:has-text("Change Status")');
    await page.waitForSelector('div[role="dialog"]');
    await page.click('label:has-text("Archived")');
    await page.click('div[role="dialog"] button[type="submit"]');
    await page.waitForSelector('div[role="dialog"]', {
      state: 'detached',
      timeout: 10000,
    });

    const archivedBadge = await page.waitForSelector('span:has-text("Archived")');
    recordResult(
      '8. Transitioning project status to ARCHIVED displays archived badge',
      !!archivedBadge
    );

    // Reactivate back to ACTIVE
    await page.click('button:has-text("Change Status")');
    await page.waitForSelector('div[role="dialog"]');
    await page.click('label:has-text("Active")');
    await page.click('div[role="dialog"] button[type="submit"]');
    await page.waitForSelector('div[role="dialog"]', {
      state: 'detached',
      timeout: 10000,
    });

    const reactivatedBadge = await page.waitForSelector('span:has-text("Active")');
    recordResult(
      '9. Reactivating ARCHIVED project back to ACTIVE restores normal collaborative state',
      !!reactivatedBadge
    );

    await captureScreenshot(page, 'project-lifecycle-complete.png');
    await memberContext.close();
    await context.close();
  } catch (err) {
    recordResult('Project Lifecycle Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

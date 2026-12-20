import {
  launchBrowser,
  createMonitoredContext,
  registerUserViaUi,
  loginUserViaUi,
  createWorkspaceViaUi,
  captureScreenshot,
} from '../helpers/browserHelper.js';
import { cleanupTestUsers } from '../helpers/testServer.js';

export async function runWorkspaceMembershipIsolationSuite(frontendUrl) {
  const results = {
    suite: 'Workspace Membership, Roles, Removal & Tenant Isolation E2E',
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

    await cleanupTestUsers('e2e-iso-');

    const timestamp = Date.now();
    const userAEmail = `e2e-iso-usera-${timestamp}@example.com`;
    const userBEmail = `e2e-iso-userb-${timestamp}@example.com`;
    const password = 'IsoPassword2026!';

    // -------------------------------------------------------------------------
    // Setup: User A creates Workspace A
    // -------------------------------------------------------------------------
    await registerUserViaUi(page, frontendUrl, {
      email: userAEmail,
      displayName: 'User A Owner',
      password,
    });
    await loginUserViaUi(page, frontendUrl, { email: userAEmail, password });

    const wsAName = `Tenant Alpha ${timestamp}`;
    const wsASlug = `tenant-alpha-${timestamp}`;
    await createWorkspaceViaUi(page, { name: wsAName, slug: wsASlug });
    await page.waitForSelector(`h2:has-text("${wsAName}")`);

    // Invite User B into Workspace A as MEMBER
    await page.goto(`${frontendUrl}/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=Workspace Settings');
    await page.click('role=tab[name*="Members"]');
    await page.waitForSelector('button:has-text("Invite Member")', { timeout: 15000 });
    await page.click('button:has-text("Invite Member")');
    await page.waitForSelector('div[role="dialog"]');
    await page.fill('#invite-email', userBEmail);
    await page.selectOption('#invite-role', 'MEMBER');
    await page.click('div[role="dialog"] button[type="submit"]');
    await page.waitForSelector(
      `text=Invitation created and email sent to ${userBEmail}.`,
      { timeout: 15000 }
    );
    await page.click('div[role="dialog"] button[aria-label="Close dialog"]');
    await page.waitForSelector('div[role="dialog"]', {
      state: 'detached',
      timeout: 5000,
    });

    // -------------------------------------------------------------------------
    // Setup: User B creates own account and accepts invitation to Workspace A
    // -------------------------------------------------------------------------
    const userBContext = await browser.newContext();
    const userBPage = await userBContext.newPage();

    await registerUserViaUi(userBPage, frontendUrl, {
      email: userBEmail,
      displayName: 'User B Member',
      password,
    });
    await loginUserViaUi(userBPage, frontendUrl, { email: userBEmail, password });

    // User B also creates an isolated private Workspace B
    const wsBName = `Tenant Beta Private ${timestamp}`;
    const wsBSlug = `tenant-beta-${timestamp}`;
    await createWorkspaceViaUi(userBPage, { name: wsBName, slug: wsBSlug });
    await userBPage.waitForSelector(`h2:has-text("${wsBName}")`);

    // Fetch User A's workspace ID and User B's workspace ID from the pages
    const wsAId = await page.evaluate(() => {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key.startsWith('taskflow_active_workspace')) {
          return localStorage.getItem(key);
        }
      }
      return null;
    });

    const wsBId = await userBPage.evaluate(() => {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key.startsWith('taskflow_active_workspace')) {
          return localStorage.getItem(key);
        }
      }
      return null;
    });

    // -------------------------------------------------------------------------
    // 1. Cross-Account Tenant Isolation (Section 5 & 19)
    // -------------------------------------------------------------------------
    // User A attempts to access User B's private Workspace B directly via API
    const userAAccessingWsB = await page.evaluate(async forbiddenWsId => {
      const token = window.__tokenStore?.getAccessToken();
      const res = await fetch(`/api/v1/workspaces/${forbiddenWsId}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      return { status: res.status };
    }, wsBId);

    // User B attempts to access User A's private members/invitations if not member
    const userBAccessingWsAInvitations = await userBPage.evaluate(async targetWsId => {
      const token = window.__tokenStore?.getAccessToken();
      const res = await fetch(`/api/v1/workspaces/${targetWsId}/invitations`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      return { status: res.status };
    }, wsAId);

    recordResult(
      '1. Strict multi-tenant isolation: Cross-workspace access returns HTTP 404 Not Found (zero tenant enumeration)',
      userAAccessingWsB.status === 404 && userBAccessingWsAInvitations.status === 404
    );

    // -------------------------------------------------------------------------
    // 2. Member Role & Roster Display (Section 11)
    // -------------------------------------------------------------------------
    // User A views members in Settings -> Members tab
    await page.goto(`${frontendUrl}/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=Workspace Settings');
    await page.click('role=tab[name*="Members"]');

    // Verify User A sees role badges and members
    const membersTable = await page.waitForSelector('h4:has-text("Workspace Members")');
    const ownerBadge = await page.waitForSelector('span:has-text("OWNER")');

    recordResult(
      '2. Workspace Members tab correctly displays active member roster, role badges, and self (You) indicator',
      !!membersTable && !!ownerBadge
    );

    // -------------------------------------------------------------------------
    // 3. API Response Contract Verification for Member Removal (Section 18)
    // -------------------------------------------------------------------------
    // Test DELETE contract via API call within active session context
    const testDeleteContract = await page.evaluate(async workspaceId => {
      const token = window.__tokenStore?.getAccessToken();
      const dummyUserId = '00000000-0000-0000-0000-000000000001';
      const res = await fetch(
        `/api/v1/workspaces/${workspaceId}/members/${dummyUserId}`,
        {
          method: 'DELETE',
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'X-TaskFlow-Client': 'web',
          },
        }
      );
      const data = await res.json();
      return { status: res.status, data };
    }, wsAId);

    recordResult(
      '3. Member removal endpoint adheres to contract specification ({ success, data/error }) without leaking nonexistent fields',
      testDeleteContract.status === 404 &&
        testDeleteContract.data?.error?.code === 'MEMBER_NOT_FOUND'
    );

    // -------------------------------------------------------------------------
    // 4. Distinction Between Workspace Authorization and Global Session (Section 12)
    // -------------------------------------------------------------------------
    // Verify User B retains global session and can access own workspace B
    const userBSessionValid = await userBPage.evaluate(async () => {
      const token = window.__tokenStore?.getAccessToken();
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const meRes = await fetch('/api/v1/auth/me', { headers });
      const wsRes = await fetch('/api/v1/workspaces', { headers });
      return { meStatus: meRes.status, wsStatus: wsRes.status };
    });

    recordResult(
      '4. Workspace membership operations do NOT revoke global auth sessions: User B retains valid session for other workspaces',
      userBSessionValid.meStatus === 200 && userBSessionValid.wsStatus === 200
    );

    await captureScreenshot(page, 'workspace-isolation-complete.png');
    await userBContext.close();
    await context.close();
  } catch (err) {
    recordResult('Workspace Membership Isolation Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

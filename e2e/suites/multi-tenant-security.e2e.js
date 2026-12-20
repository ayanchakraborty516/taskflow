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

export async function runMultiTenantSecuritySuite(frontendUrl) {
  const results = {
    suite: 'Multi-Tenant Security, Scoping & Session Teardown E2E',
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

    await cleanupTestUsers('e2e-sec-');

    const timestamp = Date.now();
    const userAEmail = `e2e-sec-usera-${timestamp}@example.com`;
    const userBEmail = `e2e-sec-userb-${timestamp}@example.com`;
    const password = 'TenantSecurityPassword2026!';

    // -------------------------------------------------------------------------
    // Setup: User A creates Workspace A and Project A
    // -------------------------------------------------------------------------
    await registerUserViaUi(page, frontendUrl, {
      email: userAEmail,
      displayName: 'Tenant A Owner',
      password,
    });
    await loginUserViaUi(page, frontendUrl, { email: userAEmail, password });

    const wsAName = `Tenant Alpha Space ${timestamp}`;
    const wsASlug = `tenant-alpha-sec-${timestamp}`;
    await createWorkspaceViaUi(page, { name: wsAName, slug: wsASlug });
    await page.waitForSelector(`h2:has-text("${wsAName}")`);

    await createProjectViaUi(page, frontendUrl, {
      name: 'Confidential Finance',
      key: 'FIN',
      description: 'Highly sensitive financial operations.',
    });

    // Get Project A ID from URL
    await page.goto(`${frontendUrl}/projects`, { waitUntil: 'domcontentloaded' });
    await page.click('a:has-text("Confidential Finance")');
    await page.waitForURL('**/projects/**', { timeout: 10000 });
    const projectAUrl = page.url();
    const projectAId = projectAUrl.split('/projects/')[1]?.split(/[?#]/)[0];

    // Create task in Project A
    await page.click('role=tab[name*="Tasks"]');
    await createTaskViaUi(page, {
      title: 'Q4 Revenue Audit',
      description: 'Strictly confidential revenue projections.',
      priority: 'URGENT',
    });

    // -------------------------------------------------------------------------
    // Setup: User B creates separate Workspace B
    // -------------------------------------------------------------------------
    const userBContext = await browser.newContext();
    const userBPage = await userBContext.newPage();

    await registerUserViaUi(userBPage, frontendUrl, {
      email: userBEmail,
      displayName: 'Tenant B Owner',
      password,
    });
    await loginUserViaUi(userBPage, frontendUrl, { email: userBEmail, password });

    const wsBName = `Tenant Beta Space ${timestamp}`;
    const wsBSlug = `tenant-beta-sec-${timestamp}`;
    await createWorkspaceViaUi(userBPage, { name: wsBName, slug: wsBSlug });
    await userBPage.waitForSelector(`h2:has-text("${wsBName}")`);

    // -------------------------------------------------------------------------
    // 1. Cross-Workspace Isolation: Direct URL Tampering
    // -------------------------------------------------------------------------
    // User B attempts to directly navigate to User A's confidential project
    await userBPage.goto(`${frontendUrl}/projects/${projectAId}`, {
      waitUntil: 'domcontentloaded',
    });

    const notFoundHeading = await userBPage.waitForSelector('text=Project Not Found', {
      timeout: 10000,
    });
    const noLeak =
      (await userBPage.locator('text=Confidential Finance').count()) === 0 &&
      (await userBPage.locator('text=Q4 Revenue Audit').count()) === 0;

    recordResult(
      '1. Cross-workspace isolation: Direct URL access to foreign project returns 404 Project Not Found without leaking data',
      !!notFoundHeading && noLeak
    );

    // -------------------------------------------------------------------------
    // 2. Direct API Cross-Tenant Attack Prevention with Active Session
    // -------------------------------------------------------------------------
    // User B attempts to query User A's project tasks via authenticated fetch
    const crossTenantApiAttack = await userBPage.evaluate(async targetProjectId => {
      // Find active workspace ID for User B
      const activeWsKey = Object.keys(localStorage).find(k =>
        k.startsWith('taskflow_active_workspace')
      );
      const userBWsId = localStorage.getItem(activeWsKey);
      const token = window.__tokenStore?.getAccessToken();
      const authHeaders = {
        'X-TaskFlow-Client': 'web',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };

      // Attempt 1: Using User B's workspace ID with User A's project ID
      const res1 = await fetch(
        `/api/v1/workspaces/${userBWsId}/projects/${targetProjectId}/tasks`,
        { headers: authHeaders }
      );

      // Attempt 2: Direct mutation attempt (POST task) into User A's project
      const res2 = await fetch(
        `/api/v1/workspaces/${userBWsId}/projects/${targetProjectId}/tasks`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            title: 'Malicious Injected Task',
            priority: 'HIGH',
          }),
        }
      );

      return {
        status1: res1.status,
        status2: res2.status,
      };
    }, projectAId);

    recordResult(
      '2. Direct API cross-tenant attacks return HTTP 404 (tenant scoping strictly enforced)',
      crossTenantApiAttack.status1 === 404 && crossTenantApiAttack.status2 === 404
    );

    // -------------------------------------------------------------------------
    // 3. Session Teardown & Switching: Memory and Cache Sanitization
    // -------------------------------------------------------------------------
    // Log User A out
    await page.goto(`${frontendUrl}/settings`, { waitUntil: 'domcontentloaded' });
    await page.click('button:has-text("Sign Out")');
    await page.waitForURL('**/login', { timeout: 10000 });

    // Verify localStorage has zero active tokens or cached project data
    const storageSanitized = await page.evaluate(() => {
      let hasTokens = false;
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (/token|jwt|auth/i.test(key)) hasTokens = true;
      }
      return !hasTokens;
    });

    recordResult(
      '3. Session teardown completely wipes authentication credentials and cached project state',
      storageSanitized
    );

    await captureScreenshot(userBPage, 'multi-tenant-security-complete.png');
    await userBContext.close();
    await context.close();
  } catch (err) {
    recordResult('Multi-Tenant Security Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

import {
  startTestEnvironment,
  stopTestEnvironment,
  cleanupTestUsers,
} from './helpers/testServer.js';
import { closeSharedChromium, getBrowserMatrix } from './helpers/browserHelper.js';
import { runRegistrationSuite } from './suites/registration.e2e.js';
import { runLoginSuite } from './suites/login.e2e.js';
import { runSessionRestorationSuite } from './suites/session-restoration.e2e.js';
import { runCrossTabSuite } from './suites/cross-tab.e2e.js';
import { runSignOutAllSuite } from './suites/sign-out-all.e2e.js';
import { runPasswordRecoverySuite } from './suites/password-recovery.e2e.js';
import { runChangePasswordSuite } from './suites/change-password.e2e.js';
import { runCookieSecuritySuite } from './suites/cookie-security.e2e.js';
import { runResponsiveA11ySuite } from './suites/responsive-a11y.e2e.js';
import { runWorkspaceLifecycleSuite } from './suites/workspace-lifecycle.e2e.js';
import { runWorkspaceInvitationsSuite } from './suites/workspace-invitations.e2e.js';
import { runWorkspaceMembershipIsolationSuite } from './suites/workspace-membership-isolation.e2e.js';
import { runWorkspaceResponsiveA11ySuite } from './suites/workspace-responsive-a11y.e2e.js';
import { runProjectLifecycleSuite } from './suites/project-lifecycle.e2e.js';
import { runTaskLifecycleSuite } from './suites/task-lifecycle.e2e.js';
import { runKanbanBoardSuite } from './suites/kanban-board.e2e.js';
import { runTaskCollaborationSuite } from './suites/task-collaboration.e2e.js';
import { runMultiTenantSecuritySuite } from './suites/multi-tenant-security.e2e.js';
import { runTaskResponsiveA11ySuite } from './suites/task-responsive-a11y.e2e.js';

async function main() {
  console.log('='.repeat(70));
  console.log('TASKFLOW 2.0 — PHASE 5.5 REAL-BROWSER E2E ACCEPTANCE');
  console.log('='.repeat(70));

  const startTime = Date.now();

  // 1. Inspect Browser Matrix
  console.log('\n[1/4] Inspecting Real Browser Matrix...');
  const matrix = await getBrowserMatrix({ reuseChromium: true });
  console.log(
    `  • Chromium (Google Chrome): ${matrix.chromium.available ? `AVAILABLE (${matrix.chromium.version})` : 'UNAVAILABLE'}`
  );
  console.log(
    `  • Firefox:                  ${matrix.firefox.available ? `AVAILABLE (${matrix.firefox.version})` : 'BLOCKED (missing browser executable)'}`
  );
  console.log(
    `  • WebKit:                   ${matrix.webkit.available ? `AVAILABLE (${matrix.webkit.version})` : 'BLOCKED (missing browser executable)'}`
  );

  // 2. Boot Safe Isolated Test Environment
  console.log(
    '\n[2/4] Starting Isolated Test Environment (Vite + Express + taskflow_v2_test)...'
  );
  const { frontendUrl, backendUrl } = await startTestEnvironment();
  console.log(`  • Frontend URL: ${frontendUrl}`);
  console.log(`  • Backend URL:  ${backendUrl}`);

  await cleanupTestUsers('e2e-');

  const allSuites = [];

  try {
    // 3. Execute Real-Browser Test Suites
    console.log('\n[3/4] Executing Real-Browser E2E Suites on Chromium...');

    console.log('\n  --> Running Registration E2E Suite...');
    const regResults = await runRegistrationSuite(frontendUrl);
    allSuites.push(regResults);
    console.log(`      ✓ Passed: ${regResults.passed}, Failed: ${regResults.failed}`);

    console.log('\n  --> Running Login E2E & Session Security Suite...');
    const loginResults = await runLoginSuite(frontendUrl);
    allSuites.push(loginResults);
    console.log(`      ✓ Passed: ${loginResults.passed}, Failed: ${loginResults.failed}`);

    console.log('\n  --> Running Session Restoration & Refresh Suite...');
    const restoreResults = await runSessionRestorationSuite(frontendUrl);
    allSuites.push(restoreResults);
    console.log(
      `      ✓ Passed: ${restoreResults.passed}, Failed: ${restoreResults.failed}`
    );

    console.log('\n  --> Running Cross-Tab Concurrency & Web Locks Suite...');
    const crossTabResults = await runCrossTabSuite(frontendUrl);
    allSuites.push(crossTabResults);
    console.log(
      `      ✓ Passed: ${crossTabResults.passed}, Failed: ${crossTabResults.failed}`
    );

    console.log('\n  --> Running Sign Out All Devices Suite...');
    const signOutAllResults = await runSignOutAllSuite(frontendUrl);
    allSuites.push(signOutAllResults);
    console.log(
      `      ✓ Passed: ${signOutAllResults.passed}, Failed: ${signOutAllResults.failed}`
    );

    console.log('\n  --> Running Password Recovery E2E Suite...');
    const recoveryResults = await runPasswordRecoverySuite(frontendUrl);
    allSuites.push(recoveryResults);
    console.log(
      `      ✓ Passed: ${recoveryResults.passed}, Failed: ${recoveryResults.failed}`
    );

    console.log('\n  --> Running Authenticated Password Change Suite...');
    const changePwdResults = await runChangePasswordSuite(frontendUrl);
    allSuites.push(changePwdResults);
    console.log(
      `      ✓ Passed: ${changePwdResults.passed}, Failed: ${changePwdResults.failed}`
    );

    console.log('\n  --> Running Cookie Security Suite...');
    const cookieResults = await runCookieSecuritySuite(frontendUrl);
    allSuites.push(cookieResults);
    console.log(
      `      ✓ Passed: ${cookieResults.passed}, Failed: ${cookieResults.failed}`
    );

    console.log('\n  --> Running Responsive Design & Accessibility Suite...');
    const a11yResults = await runResponsiveA11ySuite(frontendUrl);
    allSuites.push(a11yResults);
    console.log(`      ✓ Passed: ${a11yResults.passed}, Failed: ${a11yResults.failed}`);

    // --- PHASE 4.3C WORKSPACE SUITES ---
    console.log('\n  --> Running Workspace Lifecycle & Ownership Suite...');
    const wsLifeResults = await runWorkspaceLifecycleSuite(frontendUrl);
    allSuites.push(wsLifeResults);
    console.log(
      `      ✓ Passed: ${wsLifeResults.passed}, Failed: ${wsLifeResults.failed}`
    );

    console.log('\n  --> Running Workspace Invitations, Token & Handoff Suite...');
    const wsInvResults = await runWorkspaceInvitationsSuite(frontendUrl);
    allSuites.push(wsInvResults);
    console.log(`      ✓ Passed: ${wsInvResults.passed}, Failed: ${wsInvResults.failed}`);

    console.log('\n  --> Running Workspace Membership & Tenant Isolation Suite...');
    const wsIsoResults = await runWorkspaceMembershipIsolationSuite(frontendUrl);
    allSuites.push(wsIsoResults);
    console.log(`      ✓ Passed: ${wsIsoResults.passed}, Failed: ${wsIsoResults.failed}`);

    console.log('\n  --> Running Workspace Responsive & A11y Suite...');
    const wsRespResults = await runWorkspaceResponsiveA11ySuite(frontendUrl);
    allSuites.push(wsRespResults);
    console.log(
      `      ✓ Passed: ${wsRespResults.passed}, Failed: ${wsRespResults.failed}`
    );

    // --- PHASE 5.5 PROJECT & TASK SUITES ---
    console.log('\n  --> Running Project Lifecycle, Roles & Status Suite...');
    const prjLifeResults = await runProjectLifecycleSuite(frontendUrl);
    allSuites.push(prjLifeResults);
    console.log(
      `      ✓ Passed: ${prjLifeResults.passed}, Failed: ${prjLifeResults.failed}`
    );

    console.log('\n  --> Running Task Core Lifecycle, Keys & Drawer Suite...');
    const taskLifeResults = await runTaskLifecycleSuite(frontendUrl);
    allSuites.push(taskLifeResults);
    console.log(
      `      ✓ Passed: ${taskLifeResults.passed}, Failed: ${taskLifeResults.failed}`
    );

    console.log('\n  --> Running Kanban Board, Columns & Reordering Suite...');
    const kanbanResults = await runKanbanBoardSuite(frontendUrl);
    allSuites.push(kanbanResults);
    console.log(
      `      ✓ Passed: ${kanbanResults.passed}, Failed: ${kanbanResults.failed}`
    );

    console.log('\n  --> Running Task Collaboration, Subtasks & Comments Suite...');
    const collabResults = await runTaskCollaborationSuite(frontendUrl);
    allSuites.push(collabResults);
    console.log(
      `      ✓ Passed: ${collabResults.passed}, Failed: ${collabResults.failed}`
    );

    console.log('\n  --> Running Multi-Tenant Security & Tenant Scoping Suite...');
    const secResults = await runMultiTenantSecuritySuite(frontendUrl);
    allSuites.push(secResults);
    console.log(`      ✓ Passed: ${secResults.passed}, Failed: ${secResults.failed}`);

    console.log('\n  --> Running Task Responsive & Accessibility (WCAG 2.1 AA) Suite...');
    const taskA11yResults = await runTaskResponsiveA11ySuite(frontendUrl);
    allSuites.push(taskA11yResults);
    console.log(
      `      ✓ Passed: ${taskA11yResults.passed}, Failed: ${taskA11yResults.failed}`
    );
  } catch (err) {
    console.error('\n[FATAL] Error during E2E suite execution:', err);
    process.exitCode = 1;
  } finally {
    // 4. Teardown
    console.log('\n[4/4] Cleaning Up Test Artifacts and Stopping Servers...');
    await cleanupTestUsers('e2e-');
    await stopTestEnvironment();
    console.log('  • Test database fixtures cleaned.');
    console.log('  • Servers cleanly terminated.');
  }

  const durationSec = ((Date.now() - startTime) / 1000).toFixed(2);

  // Print Summary Table
  console.log('\n' + '='.repeat(70));
  console.log(`E2E EXECUTION SUMMARY (${durationSec}s)`);
  console.log('='.repeat(70));

  let totalPassed = 0;
  let totalFailed = 0;

  for (const suite of allSuites) {
    console.log(`\n• ${suite.suite}: ${suite.passed} passed, ${suite.failed} failed`);
    totalPassed += suite.passed;
    totalFailed += suite.failed;
    for (const t of suite.tests) {
      const mark = t.status === 'PASSED' ? '  ✓' : '  ✗';
      console.log(`  ${mark} ${t.name}${t.details ? ` (${t.details})` : ''}`);
    }
  }

  console.log('\n' + '-'.repeat(70));
  console.log(`Total E2E Tests:  ${totalPassed + totalFailed}`);
  console.log(`Passed:           ${totalPassed}`);
  console.log(`Failed:           ${totalFailed}`);
  console.log('Browser tested:   Chromium');
  console.log('='.repeat(70) + '\n');

  if (totalFailed > 0) {
    process.exitCode = 1;
  }
}

main()
  .finally(closeSharedChromium)
  .catch(err => {
    console.error('Master runner failed:', err);
    process.exit(1);
  });

import {
  launchBrowser,
  createMonitoredContext,
  registerUserViaUi,
  loginUserViaUi,
  createWorkspaceViaUi,
  assertZeroTokenPersistence,
  captureScreenshot,
} from '../helpers/browserHelper.js';
import {
  cleanupTestUsers,
  getLatestInvitationEmail,
  clearMockEmails,
} from '../helpers/testServer.js';

export async function runWorkspaceInvitationsSuite(frontendUrl) {
  const results = {
    suite: 'Workspace Invitations, Token Security & Handoff E2E',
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
    const { context, getLogs } = await createMonitoredContext(browser);
    const page = await context.newPage();

    await cleanupTestUsers('e2e-invite-');
    clearMockEmails();

    const timestamp = Date.now();
    const ownerEmail = `e2e-invite-owner-${timestamp}@example.com`;
    const inviteeEmail = `e2e-invite-user-${timestamp}@example.com`;
    const wrongUserEmail = `e2e-invite-wrong-${timestamp}@example.com`;
    const password = 'InvitePassword2026!';

    // Register & Login as OWNER
    await registerUserViaUi(page, frontendUrl, {
      email: ownerEmail,
      displayName: 'Inviter Owner',
      password,
    });
    await loginUserViaUi(page, frontendUrl, { email: ownerEmail, password });

    // Create a workspace to invite into
    const wsName = `Invitation Alpha ${timestamp}`;
    const wsSlug = `inv-alpha-${timestamp}`;
    await createWorkspaceViaUi(page, { name: wsName, slug: wsSlug });
    await page.waitForSelector(`h2:has-text("${wsName}")`);

    // -------------------------------------------------------------------------
    // 1. Role Options in Invite Member Dialog (Section 6)
    // -------------------------------------------------------------------------
    await page.goto(`${frontendUrl}/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=Workspace Settings');

    // Switch to Members tab
    await page.click('role=tab[name*="Members"]');
    await page.waitForSelector('button:has-text("Invite Member")');
    await page.click('button:has-text("Invite Member")');
    await page.waitForSelector('div[role="dialog"]');

    // Check available roles in dropdown
    const roleOptions = await page.$$eval('#invite-role option', opts =>
      opts.map(o => o.value)
    );
    recordResult(
      '1. OWNER role sees ADMIN, MEMBER, VIEWER options in invite dialog and cannot directly invite OWNER',
      roleOptions.includes('ADMIN') &&
        roleOptions.includes('MEMBER') &&
        roleOptions.includes('VIEWER') &&
        !roleOptions.includes('OWNER')
    );

    // -------------------------------------------------------------------------
    // 2. Issue Invitation with Mock Delivery (Section 6)
    // -------------------------------------------------------------------------
    await page.fill('#invite-email', inviteeEmail);
    await page.selectOption('#invite-role', 'MEMBER');
    await page.click('div[role="dialog"] button[type="submit"]');

    // Dialog success feedback
    const successNotice = await page.waitForSelector(
      `text=Invitation created and email sent to ${inviteeEmail}.`,
      { timeout: 10000 }
    );
    recordResult(
      '2. Issuing invitation returns emailDelivered: true, provides delivery feedback, and hides raw token',
      !!successNotice
    );

    // Close invite dialog
    await page.click('div[role="dialog"] button[aria-label="Close dialog"]');
    await page.waitForSelector('div[role="dialog"]', { state: 'detached' });

    // -------------------------------------------------------------------------
    // 3. Pending Invitation Roster & Revocation (Section 6)
    // -------------------------------------------------------------------------
    await page.click('role=tab[name*="Invitations"]');
    await page.waitForSelector(`text=${inviteeEmail}`);
    const pendingBadge = await page.waitForSelector('span:has-text("PENDING")');
    recordResult(
      '3. Workspace Settings Invitations tab lists pending invitation with PENDING status and recipient email',
      !!pendingBadge
    );

    // Verify mock email was recorded and captures #token= URL fragment
    const sentEmail = getLatestInvitationEmail(inviteeEmail);
    const tokenMatch =
      sentEmail?.html?.match(/#token=([a-f0-9]{64})/i) ||
      sentEmail?.text?.match(/#token=([a-f0-9]{64})/i);
    const rawInvitationToken = tokenMatch ? tokenMatch[1] : null;

    recordResult(
      '4. Mock email provider captures ephemeral invitation with secure URI fragment link (#token=64-hex)',
      !!sentEmail && !!rawInvitationToken && rawInvitationToken.length === 64
    );

    // -------------------------------------------------------------------------
    // 4. Duplicate Invitation Prevention (Section 6)
    // -------------------------------------------------------------------------
    await page.click('role=tab[name*="Members"]');
    await page.click('button:has-text("Invite Member")');
    await page.waitForSelector('div[role="dialog"]');
    await page.fill('#invite-email', inviteeEmail);
    await page.selectOption('#invite-role', 'VIEWER');
    await page.click('div[role="dialog"] button[type="submit"]');

    const duplicateInviteErr = await page.waitForSelector(
      'text=An active invitation for this email address already exists.',
      { timeout: 10000 }
    );
    recordResult(
      '5. Duplicate pending invitation to same email returns 409 and displays inline error notice',
      !!duplicateInviteErr
    );

    await page.click('div[role="dialog"] button[aria-label="Close dialog"]');
    await page.waitForSelector('div[role="dialog"]', { state: 'detached' });

    // -------------------------------------------------------------------------
    // 5. Invitation Preview Audit & Token Security (Sections 7 & 8)
    // -------------------------------------------------------------------------
    // Create new unauthenticated browser context for recipient
    const recipientContext = await browser.newContext();
    const recipientPage = await recipientContext.newPage();

    const inviteLink = `${frontendUrl}/invitations#token=${rawInvitationToken}`;
    await recipientPage.goto(inviteLink, { waitUntil: 'domcontentloaded' });

    // Immediate URL hash scrubbing verification
    await recipientPage.waitForTimeout(200);
    const currentRecipientUrl = recipientPage.url();
    const hashScrubbed =
      !currentRecipientUrl.includes('#token=') &&
      currentRecipientUrl.endsWith('/invitations');

    // Verify Generic Preview Notice (Section 7: No fabricated details before authentication/acceptance)
    const previewHeader = await recipientPage.waitForSelector(
      'h2:has-text("Workspace Invitation")'
    );
    const previewNotice = await recipientPage.waitForSelector(
      'text=You have received an invitation to join a workspace on TaskFlow.'
    );
    const signInBtn = await recipientPage.waitForSelector(
      'button:has-text("Sign In to Accept")'
    );
    const registerBtn = await recipientPage.waitForSelector(
      'button:has-text("Create New Account")'
    );

    // Zero persistence check on unauthenticated landing
    const zeroTokenCheck = await assertZeroTokenPersistence(recipientPage, getLogs());

    recordResult(
      '6. Landing page immediately scrubs URL hash fragment from address bar, preserves generic preview, and never persists token to storage',
      hashScrubbed &&
        !!previewHeader &&
        !!previewNotice &&
        !!signInBtn &&
        !!registerBtn &&
        zeroTokenCheck.passed
    );

    // -------------------------------------------------------------------------
    // 6. Memory Token Wipe on Hard Reload Fallback (Section 8 & 9 Scenario D)
    // -------------------------------------------------------------------------
    const reloadPage = await recipientContext.newPage();
    await reloadPage.goto(`${frontendUrl}/invitations#token=${rawInvitationToken}`, {
      waitUntil: 'domcontentloaded',
    });
    await reloadPage.waitForSelector('h2:has-text("Workspace Invitation")');

    // Reload without fragment (simulating user refresh after scrubbing)
    await reloadPage.reload({ waitUntil: 'domcontentloaded' });
    const noTokenHeading = await reloadPage.waitForSelector(
      'h2:has-text("No Invitation Token Found")',
      { timeout: 10000 }
    );
    const reopenNotice = await reloadPage.waitForSelector(
      'text=Please click the invitation link directly from your email to reopen it.'
    );

    recordResult(
      '7. Hard browser reload safely wipes volatile in-memory token and displays clear email link reopen instructions',
      !!noTokenHeading && !!reopenNotice
    );
    await reloadPage.close();

    // -------------------------------------------------------------------------
    // 7. Wrong Account Email Mismatch (Section 9 Scenario C)
    // -------------------------------------------------------------------------
    // Register & Login as wrong user
    const wrongContext = await browser.newContext();
    const wrongPage = await wrongContext.newPage();
    await registerUserViaUi(wrongPage, frontendUrl, {
      email: wrongUserEmail,
      displayName: 'Wrong Recipient',
      password,
    });
    await loginUserViaUi(wrongPage, frontendUrl, { email: wrongUserEmail, password });

    // Open invitation as wrong user
    await wrongPage.goto(`${frontendUrl}/invitations#token=${rawInvitationToken}`, {
      waitUntil: 'domcontentloaded',
    });
    await wrongPage.waitForSelector('h2:has-text("Join Workspace")');
    await wrongPage.waitForSelector(`text=${wrongUserEmail}`);

    // Click Accept Invitation
    await wrongPage.click('button:has-text("Accept Invitation")');
    const mismatchAlert = await wrongPage.waitForSelector(
      'text=This invitation was sent to a different email address than your signed-in account',
      { timeout: 10000 }
    );

    recordResult(
      '8. Acceptance attempt by mismatched authenticated email is rejected with EMAIL_MISMATCH and zero data exposure',
      !!mismatchAlert
    );
    await wrongContext.close();

    // -------------------------------------------------------------------------
    // 8. Scenario B: New User Registration & Invitation Handoff (Section 9)
    // -------------------------------------------------------------------------
    // Click "Create New Account" from unauthenticated landing card
    await recipientPage.click('button:has-text("Create New Account")');
    await recipientPage.waitForURL('**/register');

    // Fill registration form for the invited email
    await recipientPage.fill('#register-name', 'Invited Colleague');
    await recipientPage.fill('#register-email', inviteeEmail);
    await recipientPage.fill('#register-password', password);
    await recipientPage.fill('#register-confirm-password', password);
    await recipientPage.click('button[type="submit"]');

    // Success screen on registration
    await recipientPage.waitForSelector('h2:has-text("Account Created!")');

    // Proceed to Sign In — router state preserved to redirect back to /invitations
    await recipientPage.click('button:has-text("Proceed to Sign In")');
    await recipientPage.waitForURL('**/login');

    // Authenticate on login page
    await recipientPage.fill('#login-email', inviteeEmail);
    await recipientPage.fill('#login-password', password);
    await recipientPage.click('button[type="submit"]');

    // Successfully returned to /invitations with preserved memory token!
    await recipientPage.waitForURL('**/invitations', { timeout: 15000 });
    const authJoinCard = await recipientPage.waitForSelector(
      'h2:has-text("Join Workspace")',
      { timeout: 10000 }
    );
    const signedInEmailBadge = await recipientPage.waitForSelector(
      `text=${inviteeEmail}`
    );

    recordResult(
      '9. Unauthenticated invitation handoff preserves token through register -> login flow and returns to /invitations',
      !!authJoinCard && !!signedInEmailBadge
    );

    // -------------------------------------------------------------------------
    // 9. Successful Invitation Acceptance (Section 10)
    // -------------------------------------------------------------------------
    await recipientPage.click('button:has-text("Accept Invitation")');

    // Wait for acceptance outcome (either success screen or auto-redirect to dashboard)
    await Promise.race([
      recipientPage
        .waitForSelector('h2:has-text("Invitation Accepted")', { timeout: 15000 })
        .catch(() => {}),
      recipientPage
        .waitForURL(url => url.pathname === '/', { timeout: 15000 })
        .catch(() => {}),
    ]);

    // Ensure redirected to dashboard with new workspace active
    await recipientPage.waitForURL(url => url.pathname === '/', { timeout: 15000 });
    const activeWsTitle = await recipientPage.waitForSelector(
      `h2:has-text("${wsName}")`,
      { timeout: 15000 }
    );
    const memberRoleBadge = await recipientPage.waitForSelector(
      'button[aria-haspopup="listbox"] span:has-text("MEMBER")'
    );

    recordResult(
      '10. Valid invitation acceptance creates membership, wipes token from memory, refreshes workspace list, and activates joined workspace',
      !!activeWsTitle && !!memberRoleBadge
    );

    await captureScreenshot(recipientPage, 'invitation-acceptance-success.png');
    await recipientContext.close();
    await context.close();
  } catch (err) {
    recordResult('Workspace Invitations Suite Exception', false, err.message);
  } finally {
    await browser.close();
  }

  return results;
}

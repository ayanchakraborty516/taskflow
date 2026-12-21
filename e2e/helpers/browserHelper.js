import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { chromium, firefox, webkit } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const screenshotsDir = path.resolve(__dirname, '../screenshots');
let sharedChromium;

// Ensure screenshots directory exists
if (!fs.existsSync(screenshotsDir)) {
  fs.mkdirSync(screenshotsDir, { recursive: true });
}

export const VIEWPORTS = {
  mobileSmall: { width: 320, height: 568 },
  mobileMedium: { width: 375, height: 667 },
  mobileLarge: { width: 430, height: 932 },
  tablet: { width: 768, height: 1024 },
  desktop: { width: 1280, height: 800 },
  wideDesktop: { width: 1920, height: 1080 },
};

/**
 * Checks availability of browser engines on the current system.
 */
export async function getBrowserMatrix({ reuseChromium = false } = {}) {
  const matrix = {
    chromium: {
      available: false,
      channel: 'chrome',
      version: null,
      error: null,
    },
    firefox: {
      available: false,
      version: null,
      error: null,
    },
    webkit: {
      available: false,
      version: null,
      error: null,
    },
  };

  // Test Chromium (Google Chrome)
  try {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    matrix.chromium.available = true;
    matrix.chromium.version = browser.version();
    if (reuseChromium) sharedChromium = browser;
    else await browser.close();
  } catch (err) {
    matrix.chromium.error = err.message;
  }

  // Test Firefox
  try {
    const browser = await firefox.launch({ headless: true });
    matrix.firefox.available = true;
    matrix.firefox.version = browser.version();
    await browser.close();
  } catch (err) {
    matrix.firefox.error = err.message;
  }

  // Test WebKit
  try {
    const browser = await webkit.launch({ headless: true });
    matrix.webkit.available = true;
    matrix.webkit.version = browser.version();
    await browser.close();
  } catch (err) {
    matrix.webkit.error = err.message;
  }

  return matrix;
}

export async function closeSharedChromium() {
  const browser = sharedChromium;
  sharedChromium = null;
  await browser?.close();
}

/**
 * In a full run, reuse the Chrome process while keeping a separate set of
 * isolated contexts per suite. Standalone runs still launch their own browser.
 */
export async function launchBrowser(engine = 'chromium', options = {}) {
  if (engine === 'chromium') {
    if (sharedChromium?.isConnected() && Object.keys(options).length === 0) {
      const contexts = new Set();
      return {
        async newContext(settings) {
          const context = await sharedChromium.newContext(settings);
          contexts.add(context);
          context.once('close', () => contexts.delete(context));
          return context;
        },
        async close() {
          await Promise.all([...contexts].map(context => context.close()));
        },
      };
    }
    return await chromium.launch({
      channel: 'chrome',
      headless: options.headless !== false,
      ...options,
    });
  }

  if (engine === 'firefox') {
    return await firefox.launch({
      headless: options.headless !== false,
      ...options,
    });
  }

  if (engine === 'webkit') {
    return await webkit.launch({
      headless: options.headless !== false,
      ...options,
    });
  }

  throw new Error(`Unsupported browser engine: ${engine}`);
}

/**
 * Creates a browser context with console monitoring and custom viewport.
 */
export async function createMonitoredContext(browser, options = {}) {
  const context = await browser.newContext({
    viewport: options.viewport || VIEWPORTS.desktop,
    ...options,
  });

  const consoleLogs = [];
  const networkRequests = [];

  context.on('page', page => {
    page.on('console', msg => {
      consoleLogs.push({
        type: msg.type(),
        text: msg.text(),
        location: msg.location(),
        time: new Date(),
      });
    });

    page.on('request', req => {
      networkRequests.push({
        url: req.url(),
        method: req.method(),
        postData: req.postData(),
        headers: req.headers(),
      });
    });
  });

  return {
    context,
    getLogs: () => [...consoleLogs],
    getRequests: () => [...networkRequests],
    clearLogs: () => {
      consoleLogs.length = 0;
    },
  };
}

/**
 * Validates zero token persistence across browser storage and console logs.
 */
export async function assertZeroTokenPersistence(page, contextLogs = []) {
  const storageData = await page.evaluate(() => {
    const local = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      local[key] = localStorage.getItem(key);
    }
    const session = {};
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      session[key] = sessionStorage.getItem(key);
    }
    const cookies = document.cookie;
    return { local, session, cookies };
  });

  const violations = [];

  // Check localStorage
  for (const [key, val] of Object.entries(storageData.local)) {
    if (/token|jwt|auth|secret/i.test(key) || /ey[A-Za-z0-9-_]{20,}/.test(String(val))) {
      violations.push(
        `localStorage contains potential token: key="${key}", val="${val}"`
      );
    }
  }

  // Check sessionStorage
  for (const [key, val] of Object.entries(storageData.session)) {
    if (/token|jwt|auth|secret/i.test(key) || /ey[A-Za-z0-9-_]{20,}/.test(String(val))) {
      violations.push(
        `sessionStorage contains potential token: key="${key}", val="${val}"`
      );
    }
  }

  // Check document.cookie (HttpOnly cookies are inaccessible to JS, so document.cookie should NOT contain refresh token)
  if (/taskflow_rt|__Host-taskflow_rt/.test(storageData.cookies)) {
    violations.push(
      `document.cookie exposed HttpOnly refresh token to JS: "${storageData.cookies}"`
    );
  }

  // Check console logs for JWT pattern (header.payload.signature)
  for (const log of contextLogs) {
    if (/ey[A-Za-z0-9-_]{20,}\.ey[A-Za-z0-9-_]{20,}\.[A-Za-z0-9-_]{20,}/.test(log.text)) {
      violations.push(`Console log leaked JWT: "${log.text}"`);
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    storageData,
  };
}

/**
 * Runs an Axe accessibility audit on the given page.
 */
export async function runA11yAudit(page, _pageName = 'Page') {
  try {
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();

    const criticalViolations = results.violations.filter(
      v => v.impact === 'critical' || v.impact === 'serious'
    );

    if (criticalViolations.length > 0) {
      console.log(
        `[A11y VIOLATION in ${_pageName}]:`,
        JSON.stringify(
          criticalViolations.map(v => ({
            id: v.id,
            impact: v.impact,
            description: v.description,
            nodes: v.nodes.map(n => n.target),
          })),
          null,
          2
        )
      );
    }

    return {
      passed: criticalViolations.length === 0,
      violationsCount: results.violations.length,
      criticalCount: criticalViolations.length,
      violations: results.violations.map(v => ({
        id: v.id,
        impact: v.impact,
        description: v.description,
        helpUrl: v.helpUrl,
        nodesCount: v.nodes.length,
        nodeTargets: v.nodes.map(n => n.target.join(' ')),
      })),
    };
  } catch (err) {
    return {
      passed: false,
      error: err.message,
      violationsCount: -1,
      criticalCount: -1,
      violations: [],
    };
  }
}

/**
 * Takes a screenshot and saves it to e2e/screenshots/.
 */
export async function captureScreenshot(page, filename) {
  const filepath = path.resolve(screenshotsDir, filename);
  await page.screenshot({ path: filepath, fullPage: true });
  return filepath;
}

/**
 * Registers a user via the full real UI flow and navigates to /login.
 */
export async function registerUserViaUi(
  page,
  frontendUrl,
  { email, displayName, password }
) {
  await page.goto(`${frontendUrl}/register`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  await page.waitForSelector('#register-email');
  await page.fill('#register-name', displayName);
  await page.fill('#register-email', email);
  await page.fill('#register-password', password);
  await page.fill('#register-confirm-password', password);
  await page.click('button[type="submit"]');

  await page.waitForSelector('h2:has-text("Account Created!")');
  const proceedBtn = await page.waitForSelector('button:has-text("Proceed to Sign In")');
  await proceedBtn.click();
  await page.waitForURL('**/login', { timeout: 10000 });
}

/**
 * Logs in a user via the UI form and waits for redirect to dashboard.
 */
export async function loginUserViaUi(page, frontendUrl, { email, password }) {
  await page.goto(`${frontendUrl}/login`);
  await page.waitForSelector('#login-email');
  await page.fill('#login-email', email);
  await page.fill('#login-password', password);
  await page.click('button[type="submit"]');
  await page.waitForURL(url => url.pathname === '/', { timeout: 15000 });
}

/**
 * Creates a workspace via the UI dialog.
 */
export async function createWorkspaceViaUi(page, { name, slug }) {
  // The sidebar mounts before the membership query finishes. Wait for the
  // dashboard to resolve before choosing the appropriate creation dialog.
  const emptyStateBtn = page.getByRole('button', { name: 'Create your first workspace' });
  const switcher = page.getByTestId('workspace-switcher-button');
  await emptyStateBtn
    .or(page.locator('main h2').filter({ hasNotText: 'Workspace Overview' }))
    .first()
    .waitFor({ state: 'visible', timeout: 20000 });

  if (await emptyStateBtn.isVisible()) {
    await emptyStateBtn.click();
  } else {
    // Open switcher dropdown
    await switcher.click();
    await page.getByRole('button', { name: 'Create Workspace', exact: true }).click();
  }

  await page.waitForSelector('#workspace-name');
  await page.fill('#workspace-name', name);
  if (slug) {
    await page.fill('#workspace-slug', slug);
  }
  await page.click('div[role="dialog"] button[type="submit"]');
  await page.waitForSelector('div[role="dialog"]', { state: 'detached', timeout: 10000 });
}

/**
 * Creates a project via the UI dialog from /projects.
 */
export async function createProjectViaUi(page, frontendUrl, { name, key, description }) {
  await page.goto(`${frontendUrl}/projects`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('h2:has-text("Projects")');

  const newProjectBtn = page.locator('button:has-text("New Project")');
  const emptyStateBtn = page.locator('button:has-text("Create Project")');

  await Promise.race([
    newProjectBtn.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {}),
    emptyStateBtn.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {}),
  ]);

  if (await newProjectBtn.isVisible()) {
    await newProjectBtn.click();
  } else if (await emptyStateBtn.isVisible()) {
    await emptyStateBtn.click();
  }

  await page.waitForSelector('div[role="dialog"]');
  await page.fill('input[name="name"]', name);
  if (key) {
    await page.fill('input[name="key"]', key);
  }
  if (description) {
    await page.fill('#project-description-input', description);
  }

  await page.click('div[role="dialog"] button[type="submit"]');
  await page.waitForSelector('div[role="dialog"]', { state: 'detached', timeout: 10000 });
}

/**
 * Creates a task via the UI dialog from /projects/:projectId.
 */
export async function createTaskViaUi(page, { title, description, priority, dueDate }) {
  const tasksTab = page.locator('role=tab[name*="Tasks"]');
  if (await tasksTab.isVisible()) {
    await tasksTab.click();
  }

  const newTaskBtn = page.locator('button:has-text("New Task")');
  const emptyStateBtn = page.locator('button:has-text("Create First Task")');

  await Promise.race([
    newTaskBtn.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {}),
    emptyStateBtn.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {}),
  ]);

  if (await newTaskBtn.isVisible()) {
    await newTaskBtn.click();
  } else if (await emptyStateBtn.isVisible()) {
    await emptyStateBtn.click();
  }

  await page.waitForSelector(
    'div[role="dialog"][aria-labelledby="create-task-dialog-title"]'
  );
  await page.fill('input[name="title"]', title);
  if (description) {
    await page.fill('#create-task-description', description);
  }
  if (priority) {
    await page.selectOption('#create-task-priority', priority);
  }
  if (dueDate) {
    await page.fill('#create-task-due-date', dueDate);
  }

  await page.click('div[role="dialog"] button[type="submit"]');
  await page.waitForSelector('div[role="dialog"]', { state: 'detached', timeout: 10000 });
}

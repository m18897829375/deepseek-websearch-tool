/**
 * US-004 Playwright Verification Script
 *
 * Opens the local mock DeepSeek composer page in Chromium, injects the extension's
 * content script, and verifies that user-message text nodes containing the
 * [SEARCH_RESULTS_BEGIN]...[SEARCH_RESULTS_END] block are stripped down to the
 * original query in a real browser.
 *
 * Usage:
 *   node scripts/us-004-playwright-verify.js
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const EXTENSION_DIR = path.resolve(__dirname, '..');
const ARTIFACTS_DIR = path.resolve(EXTENSION_DIR, 'artifacts');
const LOG_FILE = path.join(ARTIFACTS_DIR, 'us-004-playwright-log.txt');
const SCREENSHOT_FILE = path.join(ARTIFACTS_DIR, 'us-004-playwright-screenshot.png');
const MOCK_PAGE_URL = `file://${path.join(EXTENSION_DIR, 'test-page', 'index.html')}`;

/** @type {string[]} */
const failures = [];
/** @type {string[]} */
const logs = [];

/**
 * @param {string} message
 */
function log(message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  console.log(line);
  logs.push(line);
}

/**
 * @param {string} message
 */
function fail(message) {
  failures.push(message);
  log(`FAIL: ${message}`);
}

/**
 * @param {() => boolean | Promise<boolean>} condition
 * @param {number} timeoutMs
 * @param {number} intervalMs
 */
async function waitFor(condition, timeoutMs = 10000, intervalMs = 200) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await condition()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`waitFor timeout after ${timeoutMs}ms`);
}

/**
 * @param {string} relativePath
 * @returns {string}
 */
function readExtFile(relativePath) {
  return fs.readFileSync(path.join(EXTENSION_DIR, relativePath), 'utf8');
}

function buildInitScript() {
  const searchFormatJs = readExtFile('utils/search-format.js');
  const contentJs = readExtFile('content.js');

  return `
(function () {
  'use strict';

  // Mock chrome APIs so the content script runs without the extension context
  window.chrome = window.chrome || {};
  window.chrome.storage = {
    sync: { get: function (keys, callback) { callback({ exaApiKey: '' }); } },
    onChanged: { addListener: function () {} }
  };
  window.chrome.runtime = {
    lastError: null,
    sendMessage: function (message, sendResponse) {
      if (message && message.action === 'SEARCH_REQUEST') {
        setTimeout(function () { sendResponse({ results: [] }); }, 100);
      }
    }
  };

  ${searchFormatJs}
  ${contentJs}
})();
`;
}

async function main() {
  log('Starting US-004 Playwright verification');
  log(`Mock page URL: ${MOCK_PAGE_URL}`);

  if (!fs.existsSync(ARTIFACTS_DIR)) {
    fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
  }

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  page.on('console', (msg) => {
    log(`[console.${msg.type()}] ${msg.text()}`);
  });
  page.on('pageerror', (error) => {
    log(`[pageerror] ${error.toString()}`);
  });

  await page.addInitScript(buildInitScript());

  try {
    log('Navigating to mock composer page');
    await page.goto(MOCK_PAGE_URL, { waitUntil: 'networkidle' });

    // Wait for the smart-search button to be injected as a proxy for init() completion
    await waitFor(async () => {
      return (await page.locator('button[data-ralph-web-search]').count()) > 0;
    }, 15000, 300);

    const query = 'what is the latest AI agent framework';
    const fullText = await page.evaluate((q) => {
      return formatSearchResults([
        { title: 'AI Agents 2026', url: 'https://example.com/ai', text: 'The latest AI agent frameworks in 2026 are...' }
      ], q);
    }, query);

    // Simulate a re-opened conversation: a user message containing the full formatted block
    await page.evaluate((messageText) => {
      const container = document.createElement('div');
      container.className = 'conversation-message user-message';
      const textNode = document.createTextNode(messageText);
      container.appendChild(textNode);
      document.body.appendChild(container);

      // Trigger the mutation handler by calling it directly (mutation events are deprecated)
      if (typeof handleDomMutation === 'function') {
        handleDomMutation();
      }

      // Also call the stripper directly for synchronous stripping
      if (typeof stripSearchContentFromMessages === 'function') {
        stripSearchContentFromMessages(document.body);
      }
    }, fullText);

    // Wait for any scheduled debounce
    await page.waitForTimeout(500);

    const renderedText = await page.evaluate(() => {
      const message = document.querySelector('.conversation-message.user-message');
      return message ? message.textContent || '' : '';
    });

    log(`Rendered message text: ${JSON.stringify(renderedText)}`);

    if (renderedText.indexOf('[SEARCH_RESULTS_BEGIN]') !== -1) {
      fail('Rendered message should not contain [SEARCH_RESULTS_BEGIN]');
    } else {
      log('PASS: Rendered message does not contain [SEARCH_RESULTS_BEGIN]');
    }

    if (renderedText.indexOf('AI Agents 2026') !== -1) {
      fail('Rendered message should not show search result content');
    } else {
      log('PASS: Rendered message does not show search result content');
    }

    if (renderedText.trim() !== query) {
      fail(`Rendered message should equal the original query, got: ${JSON.stringify(renderedText)}`);
    } else {
      log('PASS: Rendered message equals the original query');
    }

    await page.screenshot({ path: SCREENSHOT_FILE, fullPage: true });
    log(`Screenshot saved: ${SCREENSHOT_FILE}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    fail(`Unexpected error during verification: ${message}`);
  } finally {
    await context.close();
    await browser.close();
  }

  log('='.repeat(60));
  if (failures.length === 0) {
    log('US-004 PLAYWRIGHT VERIFICATION PASSED');
  } else {
    log(`US-004 PLAYWRIGHT VERIFICATION FAILED (${failures.length} issue(s))`);
    failures.forEach((f) => log(`  - ${f}`));
  }
  log('='.repeat(60));

  fs.writeFileSync(LOG_FILE, logs.join('\n'), 'utf8');
  console.log(`\nLog written to: ${LOG_FILE}`);

  process.exit(failures.length > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

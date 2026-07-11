/**
 * US-006 Playwright Verification Script
 *
 * Opens the local mock old-expert DeepSeek page in Chromium, injects the extension's
 * content script, and verifies that the smart-search button is injected in the
 * inactive state on a no-radio old expert session.
 *
 * Usage:
 *   node scripts/us-006-playwright-verify.js
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const htmlPath = path.join(__dirname, '..', 'test-page', 'old-expert.html');
const contentJsPath = path.join(__dirname, '..', 'workspace', 'deepseek-websearch-extension', 'content.js');

const htmlUrl = 'file:///' + htmlPath.replace(/\\/g, '/');

const results = [];
function assert(condition, message) {
  if (condition) {
    results.push('PASS: ' + message);
  } else {
    results.push('FAIL: ' + message);
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 }
  });
  const page = await context.newPage();

  await page.goto(htmlUrl);

  // Inject chrome mock then content.js
  const contentScript = await fs.promises.readFile(contentJsPath, 'utf8');
  await page.evaluate(function () {
    window.chrome = {
      storage: {
        sync: { get: function (_keys, cb) { cb({ exaApiKey: 'fake-key' }); }, onChanged: { addListener: function () {} } },
        onChanged: { addListener: function () {} }
      },
      runtime: {
        sendMessage: function (_msg, cb) { cb(); },
        onMessage: { addListener: function () {} },
        lastError: null,
      }
    };
  });
  await page.addScriptTag({ content: contentScript });

  // Wait for the button to be injected
  await page.waitForSelector('[data-ralph-web-search]', { timeout: 5000 });
  const btn = page.locator('[data-ralph-web-search]').first();

  const hasActiveClass = await btn.evaluate(function (el) { return el.classList.contains('active'); });
  const ariaPressed = await btn.getAttribute('aria-pressed');
  const bodyDataset = await page.evaluate(function () { return document.body.dataset.ralphSmartSearch; });

  assert((await btn.count()) === 1, 'button is injected on old expert page');
  assert(!hasActiveClass, 'button starts without .active class');
  assert(ariaPressed === 'false', 'button starts with aria-pressed="false"');
  assert(bodyDataset !== 'active', 'document.body.dataset.ralphSmartSearch is not active');
  assert(bodyDataset === '', 'document.body.dataset.ralphSmartSearch is empty');

  // Click to activate and confirm the active state (sanity check that the button still works)
  await btn.click();
  const hasActiveClassAfter = await btn.evaluate(function (el) { return el.classList.contains('active'); });
  const ariaPressedAfter = await btn.getAttribute('aria-pressed');
  const bodyDatasetAfter = await page.evaluate(function () { return document.body.dataset.ralphSmartSearch; });
  assert(hasActiveClassAfter, 'button has .active after click');
  assert(ariaPressedAfter === 'true', 'button aria-pressed is true after click');
  assert(bodyDatasetAfter === 'active', 'document.body.dataset.ralphSmartSearch is active after click');

  await browser.close();

  console.log(results.join('\n'));
  const fails = results.filter(function (r) { return r.startsWith('FAIL'); });
  if (fails.length > 0) {
    console.error('\n' + fails.length + ' check(s) failed');
    process.exit(1);
  }
  console.log('\nAll US-006 browser checks passed');
  process.exit(0);
})();

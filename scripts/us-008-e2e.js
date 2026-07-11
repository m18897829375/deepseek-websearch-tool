const { chromium } = require('playwright');

const TEST_PAGE = 'file:///C:/Users/ASUS/Desktop/deepseek_websearch_tool/test-page/us-008-e2e.html';
const CONTENT_SCRIPT = 'C:/Users/ASUS/Desktop/deepseek_websearch_tool/workspace/deepseek-websearch-extension/content.js';

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  try {
    await page.goto(TEST_PAGE, { waitUntil: 'domcontentloaded' });

    // Inject minimal chrome.runtime / chrome.storage polyfills before content.js
    await page.evaluate(() => {
      window.chrome = {
        runtime: {
          sendMessage: (message, callback) => {
            if (typeof callback === 'function') {
              callback(null);
            }
          },
          lastError: null,
        },
        storage: {
          sync: {
            get: (keys, callback) => {
              if (typeof callback === 'function') {
                callback({});
              }
            },
          },
          onChanged: {
            addListener: () => {},
          },
        },
      };
    });

    // Inject content.js into the main world
    await page.addScriptTag({ path: CONTENT_SCRIPT });

    // Wait for the auto-init and the debounced citation processing (300ms)
    await page.waitForTimeout(600);

    // Explicitly trigger init() as required by the scenario
    await page.evaluate(() => {
      if (typeof init === 'function') {
        init();
      }
    });

    await page.waitForTimeout(600);

    const result = await page.evaluate(() => {
      const links = document.querySelectorAll('[data-citation-link]');
      const firstHref = links.length > 0 ? (/** @type {HTMLAnchorElement} */ (links[0])).href : null;
      return {
        count: links.length,
        firstHref,
        aiMessageText: document.querySelector('[data-testid="ai-message"]')?.innerHTML || null,
      };
    });

    const pass = result.count > 0 && result.firstHref === 'https://example.com/source';

    console.log('--- US-008 Citation Persistence E2E Result ---');
    console.log(`Citation link count: ${result.count}`);
    console.log(`First citation href: ${result.firstHref}`);
    console.log(`Expected href:       https://example.com/source`);
    console.log(`AI message HTML:     ${result.aiMessageText}`);
    console.log(`Status:              ${pass ? 'PASS' : 'FAIL'}`);

    if (consoleErrors.length > 0) {
      console.log('Console errors:');
      consoleErrors.forEach((e) => console.log('  -', e));
    }

    if (pageErrors.length > 0) {
      console.log('Page errors:');
      pageErrors.forEach((e) => console.log('  -', e));
    }

    await browser.close();
    process.exit(pass ? 0 : 1);
  } catch (error) {
    console.error('Test threw an error:', error);
    await browser.close();
    process.exit(1);
  }
})();

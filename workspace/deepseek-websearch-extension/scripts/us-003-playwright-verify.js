/**
 * US-003 Playwright verification: citation link opens the correct URL in a new tab.
 *
 * Loads the extension's content.js in a local test page, mocks chrome APIs and
 * formatSearchResults, then drives the citation link end-to-end.
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const EXT_DIR = path.resolve(__dirname, '..');
const CONTENT_PATH = path.join(EXT_DIR, 'content.js');
const TEST_PAGE_PATH = path.join(EXT_DIR, 'test-page', 'index.html');

async function run() {
  const contentSource = fs.readFileSync(CONTENT_PATH, 'utf8');
  const testPageUrl = 'file://' + TEST_PAGE_PATH;

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
  });
  const page = await context.newPage();

  try {
    await page.goto(testPageUrl);

    // Mock chrome APIs and formatSearchResults before loading the content script.
    await page.evaluate(() => {
      window.formatSearchResults = function () {
        return 'formatted results';
      };
      window.chrome = {
        storage: {
          sync: {
            get: (_keys, callback) => callback && callback({}),
            onChanged: { addListener: () => {} },
          },
          onChanged: { addListener: () => {} },
        },
        runtime: {
          sendMessage: (_msg, callback) => callback && callback(),
          onMessage: { addListener: () => {} },
          lastError: null,
        },
      };
    });

    await page.addScriptTag({ content: contentSource });
    await page.waitForTimeout(500);

    // Add a reply containing citation markers after init.
    await page.evaluate(() => {
      const reply = document.createElement('div');
      reply.id = 'ai-reply';
      reply.innerHTML = '<p>See [citation:1] for the source.</p>';
      document.body.appendChild(reply);
    });

    // Simulate search results and process citations.
    const mockResults = [{ title: 'Example', url: 'https://example.com/citation', text: 'Example content' }];
    await page.evaluate((results) => {
      window.storeCitationMap(results);
      window.processCitationLinks(document.body);
    }, mockResults);

    const link = await page.locator('a[data-citation-link]').first();
    await link.waitFor({ state: 'visible' });

    const href = await link.getAttribute('href');
    const text = await link.textContent();
    const target = await link.getAttribute('target');
    const rel = await link.getAttribute('rel');

    const failures = [];
    if (href !== 'https://example.com/citation') failures.push(`href expected https://example.com/citation, got ${href}`);
    if (text !== '[1]') failures.push(`text expected [1], got ${text}`);
    if (target !== '_blank') failures.push(`target expected _blank, got ${target}`);
    if (rel !== 'noopener noreferrer') failures.push(`rel expected noopener noreferrer, got ${rel}`);

    if (failures.length > 0) {
      console.error('FAIL: US-003 Playwright verification');
      for (const f of failures) console.error('  -', f);
      process.exit(1);
    }

    console.log('PASS: US-003 Playwright verification');
    console.log('Link attributes:', { href, text, target, rel });
  } finally {
    await browser.close();
  }
}

run().catch((error) => {
  console.error('FAIL: unexpected error', error);
  process.exit(1);
});

/**
 * US-008 JSDOM self-check: citation URL recovery from DOM webpage blocks.
 */

const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const contentPath = path.join(__dirname, '../workspace/deepseek-websearch-extension/content.js');
const contentCode = fs.readFileSync(contentPath, 'utf-8');

const userHtml = `
  <div data-testid="user-message">
    [SEARCH_RESULTS_BEGIN]
    [webpage 1 begin]
    Title: Example
    URL: https://example.com/source
    Content: An example page.
    [webpage 1 end]
    [webpage 2 begin]
    Title: Second
    URL: javascript:alert(1)
    Content: Bad.
    [webpage 2 end]
    [SEARCH_RESULTS_END]
    Original question
  </div>
  <div data-testid="ai-message">The answer is based on [citation:1] and [citation:2].</div>
`;

const dom = new JSDOM(`<!DOCTYPE html><html><body>${userHtml}</body></html>`, {
  runScripts: 'dangerously',
  url: 'https://chat.deepseek.com/',
});
const window = dom.window;
const document = window.document;

// Minimal chrome polyfills so content.js loads without error.
window.chrome = {
  runtime: {
    sendMessage: () => {},
    lastError: null,
  },
  storage: {
    sync: {
      get: () => {},
      onChanged: { addListener: () => {} },
    },
  },
};

// Evaluate the content script in the JSDOM context.
const script = document.createElement('script');
script.textContent = contentCode;
document.head.appendChild(script);

// Initialize via the global init function exposed by the script.
if (typeof window.init !== 'function') {
  console.error('FAIL: init function not exposed');
  process.exit(1);
}

window.init();

// JSDOM does not fire MutationObserver callbacks the same way a browser does,
// so drive the debounced citation processing manually for a deterministic test.
window.processCitationLinks(document.body);

runChecks();

function runChecks() {
  const links = document.querySelectorAll('[data-citation-link]');
  let pass = true;

  if (links.length !== 1) {
    console.error(`FAIL: expected 1 citation link, found ${links.length}`);
    pass = false;
  } else {
    const link = links[0];
    if (link.href !== 'https://example.com/source') {
      console.error(`FAIL: expected href https://example.com/source, found ${link.href}`);
      pass = false;
    } else if (link.textContent !== '[1]') {
      console.error(`FAIL: expected link text [1], found ${link.textContent}`);
      pass = false;
    } else if (link.target !== '_blank') {
      console.error(`FAIL: expected target _blank, found ${link.target}`);
      pass = false;
    }
  }

  // Citation 2 should remain as plain text because javascript: URL is rejected.
  const aiMessage = document.querySelector('[data-testid="ai-message"]');
  if (aiMessage && aiMessage.textContent.indexOf('[citation:2]') === -1) {
    console.error('FAIL: expected [citation:2] to remain as plain text');
    pass = false;
  }

  if (pass) {
    console.log('PASS: US-008 JSDOM citation persistence check');
    process.exit(0);
  } else {
    process.exit(1);
  }
}

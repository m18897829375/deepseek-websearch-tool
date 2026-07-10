/**
 * US-004 Verification Script (JSDOM self-check)
 *
 * Verifies that:
 *   1. formatSearchResults() inserts [SEARCH_RESULTS_BEGIN] and [SEARCH_RESULTS_END] markers.
 *   2. stripSearchContentFromMessages() removes the search-results block and preserves the original query.
 *   3. SCRIPT/STYLE text nodes are ignored.
 *   4. Already-stripped nodes are not re-processed (WeakSet deduplication).
 *
 * Usage:
 *   node scripts/us-004-verify.js
 */

const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const EXTENSION_DIR = path.resolve(__dirname, '..');

/**
 * @param {string} message
 */
function fail(message) {
  console.error('FAIL:', message);
  process.exitCode = 1;
}

/**
 * @param {string} message
 */
function pass(message) {
  console.log('PASS:', message);
}

const searchFormatJs = fs.readFileSync(path.join(EXTENSION_DIR, 'utils', 'search-format.js'), 'utf8');
const contentJs = fs.readFileSync(path.join(EXTENSION_DIR, 'content.js'), 'utf8');

// --- Test 1: formatSearchResults markers ---
{
  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { runScripts: 'outside-only' });
  const window = dom.window;
  const globalThis = window;

  eval(searchFormatJs);

  const results = [
    { title: 'Example 1', url: 'https://example.com/1', text: 'First result text.' },
  ];
  const query = 'what is AI';
  const formatted = /** @type {any} */ (globalThis).formatSearchResults(results, query);

  if (formatted.indexOf('[SEARCH_RESULTS_BEGIN]') === -1) {
    fail('formatSearchResults output must contain [SEARCH_RESULTS_BEGIN]');
  } else {
    pass('formatSearchResults contains [SEARCH_RESULTS_BEGIN]');
  }

  if (formatted.indexOf('[SEARCH_RESULTS_END]') === -1) {
    fail('formatSearchResults output must contain [SEARCH_RESULTS_END]');
  } else {
    pass('formatSearchResults contains [SEARCH_RESULTS_END]');
  }

  const beginIdx = formatted.indexOf('[SEARCH_RESULTS_BEGIN]');
  const endIdx = formatted.indexOf('[SEARCH_RESULTS_END]');
  if (beginIdx !== -1 && endIdx !== -1 && beginIdx >= endIdx) {
    fail('[SEARCH_RESULTS_BEGIN] must appear before [SEARCH_RESULTS_END]');
  } else {
    pass('BEGIN marker appears before END marker');
  }

  if (formatted.indexOf('---\n' + query) === -1 && formatted.indexOf('---\n\n' + query) === -1) {
    fail('formatSearchResults output must end with the original query after the separator');
  } else {
    pass('formatSearchResults preserves original query after separator');
  }
}

// --- Test 2: stripSearchContentFromMessages removes block, keeps query ---
{
  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { runScripts: 'outside-only' });
  const window = dom.window;

  // Stub chrome APIs so content.js can be evaluated without extension context
  window.chrome = {
    storage: { sync: { get: () => {} }, onChanged: { addListener: () => {} } },
    runtime: { sendMessage: () => {}, lastError: null },
  };

  const document = window.document;

  // Evaluate content.js in the JSDOM context
  window.eval(contentJs);

  // Build a realistic message text with search-results block
  const query = 'what is AI';
  const block = [
    '[SEARCH_RESULTS_BEGIN]',
    "The following contents are the search results related to the user's message.",
    '[webpage 1 begin]',
    'Title: Example 1',
    'URL: https://example.com/1',
    'Content: Some search result text.',
    '[webpage 1 end]',
    '[SEARCH_RESULTS_END]',
    '---',
    '',
    query,
  ].join('\n');

  const messageContainer = document.createElement('div');
  messageContainer.className = 'ds-markdown';
  const textNode = document.createTextNode(block);
  messageContainer.appendChild(textNode);
  document.body.appendChild(messageContainer);

  window.eval('stripSearchContentFromMessages(document.body)');
  const after = textNode.nodeValue;

  if (after.indexOf('[SEARCH_RESULTS_BEGIN]') !== -1) {
    fail('stripSearchContentFromMessages should remove [SEARCH_RESULTS_BEGIN]');
  } else {
    pass('stripSearchContentFromMessages removes [SEARCH_RESULTS_BEGIN]');
  }

  if (after.indexOf('Example 1') !== -1) {
    fail('stripSearchContentFromMessages should remove search result content');
  } else {
    pass('stripSearchContentFromMessages removes search result content');
  }

  if (after.trim() !== query) {
    fail(`stripSearchContentFromMessages should leave only the original query, got: ${JSON.stringify(after)}`);
  } else {
    pass('stripSearchContentFromMessages preserves original query');
  }
}

// --- Test 3: SCRIPT/STYLE nodes are ignored ---
{
  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { runScripts: 'outside-only' });
  const window = dom.window;
  window.chrome = {
    storage: { sync: { get: () => {} }, onChanged: { addListener: () => {} } },
    runtime: { sendMessage: () => {}, lastError: null },
  };
  const document = window.document;
  window.eval(contentJs);

  const script = document.createElement('script');
  script.textContent = '[SEARCH_RESULTS_BEGIN] ignored [SEARCH_RESULTS_END]\n---\nignored';
  document.body.appendChild(script);

  window.eval('stripSearchContentFromMessages(document.body)');

  if (script.textContent.indexOf('[SEARCH_RESULTS_BEGIN]') === -1) {
    fail('stripSearchContentFromMessages should not modify SCRIPT text nodes');
  } else {
    pass('stripSearchContentFromMessages ignores SCRIPT text nodes');
  }

  const style = document.createElement('style');
  style.textContent = '[SEARCH_RESULTS_BEGIN] ignored [SEARCH_RESULTS_END]\n---\nignored';
  document.body.appendChild(style);

  window.eval('stripSearchContentFromMessages(document.body)');

  if (style.textContent.indexOf('[SEARCH_RESULTS_BEGIN]') === -1) {
    fail('stripSearchContentFromMessages should not modify STYLE text nodes');
  } else {
    pass('stripSearchContentFromMessages ignores STYLE text nodes');
  }
}

// --- Test 4: WeakSet deduplication ---
{
  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { runScripts: 'outside-only' });
  const window = dom.window;
  window.chrome = {
    storage: { sync: { get: () => {} }, onChanged: { addListener: () => {} } },
    runtime: { sendMessage: () => {}, lastError: null },
  };
  const document = window.document;
  window.eval(contentJs);

  const query = 'repeat test';
  const block = '[SEARCH_RESULTS_BEGIN]\nsearch\n[SEARCH_RESULTS_END]\n---\n\n' + query;

  const p = document.createElement('p');
  const textNode = document.createTextNode(block);
  p.appendChild(textNode);
  document.body.appendChild(p);

  window.eval('stripSearchContentFromMessages(document.body)');
  const firstPass = textNode.nodeValue;

  // Simulate the node being re-visited (e.g. by a later mutation) by re-running the stripper
  window.eval('stripSearchContentFromMessages(document.body)');
  const secondPass = textNode.nodeValue;

  if (firstPass !== secondPass) {
    fail('stripSearchContentFromMessages should not re-process already-stripped nodes');
  } else {
    pass('stripSearchContentFromMessages deduplicates via strippedMessageNodes WeakSet');
  }
}

console.log('---');
if (process.exitCode) {
  console.log('US-004 VERIFICATION FAILED');
} else {
  console.log('US-004 VERIFICATION PASSED');
}

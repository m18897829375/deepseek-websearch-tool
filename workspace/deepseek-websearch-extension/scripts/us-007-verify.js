/**
 * US-007 Verification Script (JSDOM regex/format self-check)
 *
 * Verifies that:
 *   1. formatSearchResults() output ends with [SEARCH_RESULTS_END] and contains no '---' separator or query.
 *   2. SEARCH_RESULTS_STRIP_REGEX strips the new format ([SEARCH_RESULTS_END]\n\nquery) down to a single query.
 *   3. SEARCH_RESULTS_STRIP_REGEX strips the old format ([SEARCH_RESULTS_END]\n---\nquery) down to a single query (backward compatible).
 *   4. Duplicate query does not appear after stripping.
 *
 * Usage:
 *   node scripts/us-007-verify.js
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

// --- Test 1: formatSearchResults() ends with [SEARCH_RESULTS_END] and contains no --- or query ---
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

  if (formatted.indexOf('---') !== -1) {
    fail('formatSearchResults output must not contain --- separator');
  } else {
    pass('formatSearchResults does not contain --- separator');
  }

  if (formatted.indexOf(query) !== -1) {
    fail('formatSearchResults output must not contain the original query');
  } else {
    pass('formatSearchResults does not contain original query');
  }

  const lastMarker = formatted.lastIndexOf('[SEARCH_RESULTS_END]');
  if (lastMarker === -1 || formatted.slice(lastMarker).trim() !== '[SEARCH_RESULTS_END]') {
    fail('formatSearchResults output must end with [SEARCH_RESULTS_END]');
  } else {
    pass('formatSearchResults ends with [SEARCH_RESULTS_END]');
  }
}

/**
 * @param {() => { document: Document, window: Window }} makeDom
 * @param {(window: Window, document: Document) => void} fn
 */
function withDom(makeDom, fn) {
  const dom = makeDom();
  const window = dom.window;
  window.chrome = {
    storage: { sync: { get: () => {} }, onChanged: { addListener: () => {} } },
    runtime: { sendMessage: () => {}, lastError: null },
  };
  window.eval(contentJs);
  fn(window, window.document);
}

// --- Test 2: new format strips down to a single query ---
withDom(
  () => new JSDOM('<!DOCTYPE html><html><body></body></html>', { runScripts: 'outside-only' }),
  (window, document) => {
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
      '',
      query,
    ].join('\n');

    const messageContainer = document.createElement('div');
    messageContainer.className = 'ds-markdown';
    const textNode = document.createTextNode(block);
    messageContainer.appendChild(textNode);
    document.body.appendChild(messageContainer);

    window.eval('stripSearchContentFromMessages(document.body)');
    const after = messageContainer.textContent || '';

    if (after.indexOf('[SEARCH_RESULTS_BEGIN]') !== -1) {
      fail('new-format: stripSearchContentFromMessages should remove [SEARCH_RESULTS_BEGIN]');
    } else {
      pass('new-format: stripSearchContentFromMessages removes [SEARCH_RESULTS_BEGIN]');
    }

    if (after.trim() !== query) {
      fail(`new-format: stripSearchContentFromMessages should leave only the original query, got: ${JSON.stringify(after)}`);
    } else {
      pass('new-format: stripSearchContentFromMessages preserves a single original query');
    }
  }
);

// --- Test 3: old format strips down to a single query (backward compatible) ---
withDom(
  () => new JSDOM('<!DOCTYPE html><html><body></body></html>', { runScripts: 'outside-only' }),
  (window, document) => {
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
    const after = messageContainer.textContent || '';

    if (after.indexOf('[SEARCH_RESULTS_BEGIN]') !== -1) {
      fail('old-format: stripSearchContentFromMessages should remove [SEARCH_RESULTS_BEGIN]');
    } else {
      pass('old-format: stripSearchContentFromMessages removes [SEARCH_RESULTS_BEGIN]');
    }

    if (after.trim() !== query) {
      fail(`old-format: stripSearchContentFromMessages should leave only the original query, got: ${JSON.stringify(after)}`);
    } else {
      pass('old-format: stripSearchContentFromMessages preserves a single original query');
    }
  }
);

// --- Test 4: duplicate query does not appear ---
withDom(
  () => new JSDOM('<!DOCTYPE html><html><body></body></html>', { runScripts: 'outside-only' }),
  (window, document) => {
    const query = 'what is AI';
    // Simulate the duplicate scenario: search results block followed by originalPrompt query
    const block = [
      '[SEARCH_RESULTS_BEGIN]',
      '[SEARCH_RESULTS_END]',
      '',
      query,
    ].join('\n');

    const messageContainer = document.createElement('div');
    messageContainer.className = 'ds-markdown';
    const textNode = document.createTextNode(block);
    messageContainer.appendChild(textNode);
    document.body.appendChild(messageContainer);

    window.eval('stripSearchContentFromMessages(document.body)');
    const after = messageContainer.textContent || '';

    const matches = after.split(query).length - 1;
    if (matches !== 1) {
      fail(`duplicate-query: should contain exactly one instance of the query, found ${matches}: ${JSON.stringify(after)}`);
    } else {
      pass('duplicate-query: exactly one instance of the query remains');
    }
  }
);

console.log('---');
if (process.exitCode) {
  console.log('US-007 VERIFICATION FAILED');
} else {
  console.log('US-007 VERIFICATION PASSED');
}

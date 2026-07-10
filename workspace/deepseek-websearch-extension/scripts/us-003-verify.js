/**
 * US-003 self-check: Citation markers become clickable links.
 *
 * Runs in JSDOM with content.js loaded as a script so the private functions
 * become globals on window.
 */

const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const contentPath = path.join(__dirname, '..', 'content.js');
const contentSource = fs.readFileSync(contentPath, 'utf8');

function createPage(html) {
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://chat.deepseek.com/a/chat/s/123' });
  const { window } = dom;
  global.document = window.document;
  global.window = window;

  // Mock chrome APIs used by content.js during init
  window.chrome = {
    storage: {
      sync: {
        get: () => {},
        onChanged: { addListener: () => {} },
      },
      onChanged: { addListener: () => {} },
    },
    runtime: {
      sendMessage: () => {},
      onMessage: { addListener: () => {} },
      lastError: null,
    },
  };

  // Mock the global formatSearchResults helper that content.js depends on
  window.formatSearchResults = function (results, query) {
    return 'formatted results for ' + query;
  };

  const script = window.document.createElement('script');
  script.textContent = contentSource;
  window.document.body.appendChild(script);

  return { window, document: window.document };
}

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    console.error(`FAIL: ${label} — expected ${expected}, got ${actual}`);
    process.exit(1);
  }
  console.log(`PASS: ${label}`);
}

function assertTrue(condition, label) {
  if (!condition) {
    console.error(`FAIL: ${label}`);
    process.exit(1);
  }
  console.log(`PASS: ${label}`);
}

const mockResults = [
  { title: 'Result One', url: 'https://example.com/1', text: 'First result text' },
  { title: 'Result Two', url: 'https://example.com/2', text: 'Second result text' },
];

// 1. storeCitationMap populates citationUrlMap and lastSearchResults
{
  const { window } = createPage(`
    <html><body>
      <textarea placeholder="DeepSeek"></textarea>
    </body></html>
  `);
  window.storeCitationMap(mockResults);

  assertTrue(Array.isArray(window.lastSearchResults), 'lastSearchResults is an array after storeCitationMap');
  assertEqual(window.lastSearchResults.length, 2, 'lastSearchResults has two entries');
  assertEqual(window.citationUrlMap['1'], 'https://example.com/1', 'citationUrlMap[1] maps to first URL');
  assertEqual(window.citationUrlMap['2'], 'https://example.com/2', 'citationUrlMap[2] maps to second URL');
}

// 1b. storeCitationMap rejects non-http(s) URLs
{
  const { window } = createPage(`
    <html><body></body></html>
  `);
  window.storeCitationMap([
    { title: 'Bad', url: 'javascript:alert(1)', text: 'xss' },
    { title: 'Bad', url: 'data:text/html,<script>alert(1)</script>', text: 'xss' },
    { title: 'Bad', url: '', text: 'empty' },
    { title: 'Bad', url: 'not-a-url', text: 'invalid' },
    { title: 'Good', url: 'https://safe.example.com', text: 'safe' },
  ]);

  assertEqual(window.citationUrlMap['1'], undefined, 'javascript: URL is rejected');
  assertEqual(window.citationUrlMap['2'], undefined, 'data: URL is rejected');
  assertEqual(window.citationUrlMap['3'], undefined, 'empty URL is rejected');
  assertEqual(window.citationUrlMap['4'], undefined, 'invalid URL is rejected');
  assertEqual(window.citationUrlMap['5'], 'https://safe.example.com/', 'https URL is stored and normalized');
}

// 1c. storeCitationMap resets processedCitationNodes so stale nodes can be relinked
{
  const { document } = createPage(`
    <html><body><div id="reply"><p>[citation:1]</p></div></body></html>
  `);
  window.storeCitationMap(mockResults);
  window.processCitationLinks(document.getElementById('reply'));
  assertEqual(document.querySelectorAll('a[data-citation-link]').length, 1, 'first result set links once');
  assertEqual(document.querySelector('a[data-citation-link]').href, 'https://example.com/1', 'first link uses first result URL');

  // Simulate the original text node being re-inserted (e.g. new AI reply render).
  const reply = document.getElementById('reply');
  reply.innerHTML = '<p>[citation:1]</p>';

  window.storeCitationMap([
    { title: 'Updated', url: 'https://updated.example.com', text: 'updated' },
  ]);
  window.processCitationLinks(reply);
  assertEqual(document.querySelectorAll('a[data-citation-link]').length, 1, 'after reset and re-render, node is relinked');
  assertEqual(document.querySelector('a[data-citation-link]').href, 'https://updated.example.com/', 'href reflects new result set');
}

// 2. processCitationLinks replaces [citation:N] with anchor links
{
  const { document } = createPage(`
    <html><body>
      <div id="reply">
        <p>According to the search [citation:1] and another source [citation:2].</p>
      </div>
    </body></html>
  `);
  // Simulate prior search results stored
  global.window.storeCitationMap(mockResults);
  global.window.processCitationLinks(document.getElementById('reply'));

  const links = document.querySelectorAll('a[data-citation-link]');
  assertEqual(links.length, 2, 'two citation links rendered');
  assertEqual(links[0].href, 'https://example.com/1', 'first link href is correct');
  assertEqual(links[0].textContent, '[1]', 'first link text is [1]');
  assertEqual(links[0].target, '_blank', 'first link target is _blank');
  assertEqual(links[0].rel, 'noopener noreferrer', 'first link rel is correct');
  assertEqual(links[0].style.color, 'rgb(91, 108, 249)', 'first link color is #5b6cf9');
  assertEqual(links[1].href, 'https://example.com/2', 'second link href is correct');
  assertEqual(links[1].textContent, '[2]', 'second link text is [2]');
}

// 3. processCitationLinks does not process SCRIPT / STYLE / CODE / PRE / A tags
{
  const { document } = createPage(`
    <html><body>
      <div id="reply"></div>
    </body></html>
  `);
  const reply = document.getElementById('reply');

  const tags = ['script', 'style', 'code', 'pre', 'a'];
  for (let i = 0; i < tags.length; i++) {
    const el = document.createElement(tags[i]);
    if (tags[i] === 'a') {
      el.href = '#';
    }
    if (tags[i] === 'script' || tags[i] === 'style') {
      el.type = 'text/template';
    }
    el.textContent = '[citation:1]';
    reply.appendChild(el);
  }

  global.window.storeCitationMap(mockResults);
  global.window.processCitationLinks(reply);

  const links = document.querySelectorAll('a[data-citation-link]');
  assertEqual(links.length, 0, 'excluded tag contents are not converted to links');
}

// 4. processedCitationNodes prevents duplicate processing
{
  const { document } = createPage(`
    <html><body>
      <div id="reply"><p>[citation:1]</p></div>
    </body></html>
  `);
  global.window.storeCitationMap(mockResults);
  const node = document.querySelector('p');
  global.window.processCitationLinks(document.getElementById('reply'));
  const firstPassCount = node.querySelectorAll('a[data-citation-link]').length;
  assertEqual(firstPassCount, 1, 'first pass creates one link');

  // Second pass should not create additional links
  global.window.processCitationLinks(document.getElementById('reply'));
  const secondPassCount = node.querySelectorAll('a[data-citation-link]').length;
  assertEqual(secondPassCount, 1, 'second pass does not duplicate links');
}

// 5. handleWebSearch stores the citation map before dispatching results-ready event
{
  const { window, document } = createPage(`
    <html><body>
      <button data-ralph-web-search=""></button>
      <textarea placeholder="DeepSeek">test query</textarea>
    </body></html>
  `);
  window.hasApiKey = true;
  window.webSearchButton = document.querySelector('[data-ralph-web-search]');

  let storedBeforeDispatch = false;
  let eventDispatched = false;

  window.chrome.runtime.sendMessage = function (message, callback) {
    callback({ results: mockResults });
  };

  window.document.addEventListener('ralph-web-search-results-ready', function () {
    eventDispatched = true;
    if (window.citationUrlMap['1'] === 'https://example.com/1') {
      storedBeforeDispatch = true;
    }
  });

  window.handleWebSearch('test query');
  assertTrue(eventDispatched, 'ralph-web-search-results-ready event dispatched');
  assertTrue(storedBeforeDispatch, 'citation map stored before event dispatch');
}

// 6. scheduleCitationProcessing debounces for 300ms and then runs
{
  const { document } = createPage(`
    <html><body>
      <div id="reply"><p>[citation:1]</p></div>
    </body></html>
  `);
  global.window.storeCitationMap(mockResults);
  global.window.scheduleCitationProcessing();

  // Immediately after scheduling, no links should exist yet
  let links = document.querySelectorAll('a[data-citation-link]');
  assertEqual(links.length, 0, 'no links immediately after scheduling');

  // Wait for the debounce timer
  setTimeout(function () {
    links = document.querySelectorAll('a[data-citation-link]');
    assertEqual(links.length, 1, 'link rendered after debounce');

    console.log('\nUS-003 self-check: all cases passed.');
  }, 350);
}

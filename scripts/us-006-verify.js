/**
 * US-006 Self-Check: Old expert session smart-search button visibility and initial state.
 *
 * Run: node scripts/us-006-verify.js
 */
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const contentJsPath = path.join(__dirname, '..', 'workspace', 'deepseek-websearch-extension', 'content.js');
const searchFormatPath = path.join(__dirname, '..', 'workspace', 'deepseek-websearch-extension', 'utils', 'search-format.js');
const contentSrc = fs.readFileSync(contentJsPath, 'utf8');
const searchFormatSrc = fs.readFileSync(searchFormatPath, 'utf8');
const combinedSrc = searchFormatSrc + '\n' + contentSrc;

const results = [];
function assert(condition, message) {
  if (condition) {
    results.push('PASS: ' + message);
  } else {
    results.push('FAIL: ' + message);
  }
}

async function createPage(html, opts) {
  const { initialActive = false, lastKnownMode = null } = opts || {};
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://chat.deepseek.com/a/chat/s/123' });
  const window = dom.window;
  const document = window.document;

  // Mock chrome APIs used by content.js during init
  window.chrome = {
    storage: {
      sync: {
        get: function (keys, cb) { cb({ exaApiKey: 'fake-key' }); },
        set: function () {},
      },
      onChanged: { addListener: function () {} },
    },
    runtime: {
      sendMessage: function (message, cb) {
        if (message && message.action === 'SEARCH_REQUEST') {
          setTimeout(function () {
            cb({ results: [{ title: 'T', url: 'https://example.com', text: 'text' }] });
          }, 10);
        } else {
          cb();
        }
      },
      onMessage: { addListener: function () {} },
      lastError: null,
    },
  };

  const script = document.createElement('script');
  script.textContent = combinedSrc;
  document.body.appendChild(script);

  // Wait for content.js init() to complete. In JSDOM, init() is deferred to
  // DOMContentLoaded when document.readyState is 'loading', so yield briefly.
  await new Promise(function (resolve) { setTimeout(resolve, 100); });

  // Pre-set state after the script has loaded so it can be reset by isExpertMode().
  if (lastKnownMode !== null) {
    window.lastKnownMode = lastKnownMode;
  }
  if (initialActive) {
    window.isSmartSearchActive = true;
    document.body.dataset.ralphSmartSearch = 'active';
  }

  return { window, document };
}

function getButton(document) {
  return document.querySelector('[data-ralph-web-search]');
}

function simulateSendMessage(window) {
  // Mirrors the main-world interceptor's gating logic: only trigger when active.
  if (window.document.body.dataset.ralphSmartSearch === 'active') {
    window.document.dispatchEvent(new window.CustomEvent('ralph-web-search-trigger', {
      detail: { prompt: 'test query' },
    }));
  }
}

function waitForResultsReady(window) {
  return new Promise(function (resolve) {
    var handler = function (event) {
      window.document.removeEventListener('ralph-web-search-results-ready', handler);
      resolve(event && event.detail ? event.detail : null);
    };
    window.document.addEventListener('ralph-web-search-results-ready', handler);
    setTimeout(function () { resolve(null); }, 200);
  });
}

function assertButtonInactive(btn, label) {
  assert(btn !== null, label + ' button exists');
  if (btn) {
    assert(!btn.classList.contains('active'), label + ' button has no .active');
    assert(btn.getAttribute('aria-pressed') === 'false', label + ' aria-pressed is false');
  }
}

function assertButtonActive(btn, label) {
  assert(btn !== null, label + ' button exists');
  if (btn) {
    assert(btn.classList.contains('active'), label + ' button has .active');
    assert(btn.getAttribute('aria-pressed') === 'true', label + ' aria-pressed is true');
  }
}

function assertBodyInactive(document, label) {
  assert(document.body.dataset.ralphSmartSearch !== 'active', label + ' body dataset is not active');
}

function assertBodyActive(document, label) {
  assert(document.body.dataset.ralphSmartSearch === 'active', label + ' body dataset is active');
}

function assertStateReset(window, document, label) {
  assert(window.isSmartSearchActive === false, label + ' isSmartSearchActive is false');
  assertBodyInactive(document, label);
}

(async function main() {
  // 1. No-radio expert history with no toolbar toggles -> true, reset, button injected inactive.
  {
    const { window, document } = await createPage(`<!DOCTYPE html>
<html><body>
<div id="toolbar">
  <textarea placeholder="Ask DeepSeek anything..."></textarea>
</div>
</body></html>`, { lastKnownMode: 'expert' });

    const expert = window.isExpertMode();
    assert(expert === true, 'no-radio no-toggle expert history returns true');
    assertStateReset(window, document, 'no-radio no-toggle');
    const btn = getButton(document);
    assertButtonInactive(btn, 'no-radio no-toggle');
  }

  // 2. No-radio instant history with native '联网搜索' toggle -> false, no button.
  {
    const { window, document } = await createPage(`<!DOCTYPE html>
<html><body>
<div id="toolbar">
  <button class="ds-toggle-button">联网搜索</button>
  <textarea placeholder="Ask DeepSeek anything..."></textarea>
</div>
</body></html>`, { lastKnownMode: 'expert' });

    const expert = window.isExpertMode();
    assert(expert === false, 'no-radio with native 联网搜索 toggle returns false');
    const btn = getButton(document);
    assert(btn === null, 'no-radio with native 联网搜索 toggle does not inject button');
    assert(window.lastKnownMode === 'instant', 'no-radio native toggle sets lastKnownMode to instant');
  }

  // 3. Initial lastKnownMode null on old expert session -> true, button injected inactive.
  {
    const { window, document } = await createPage(`<!DOCTYPE html>
<html><body>
<div id="toolbar">
  <textarea placeholder="Ask DeepSeek anything..."></textarea>
</div>
</body></html>`);

    const expert = window.isExpertMode();
    assert(expert === true, 'initial lastKnownMode null on old expert session returns true');
    assert(window.lastKnownMode === 'expert', 'initial null lastKnownMode becomes expert');
    assertStateReset(window, document, 'initial null');
    const btn = getButton(document);
    assertButtonInactive(btn, 'initial null');
  }

  // 4. lastKnownMode='instant' on old expert session with no native toggle -> true, reset, button injected inactive.
  {
    const { window, document } = await createPage(`<!DOCTYPE html>
<html><body>
<div id="toolbar">
  <button class="ds-toggle-button">DeepThink</button>
  <textarea placeholder="Ask DeepSeek anything..."></textarea>
</div>
</body></html>`, { lastKnownMode: 'instant' });

    const expert = window.isExpertMode();
    assert(expert === true, 'lastKnownMode instant on old expert session with no native toggle returns true');
    assert(window.lastKnownMode === 'expert', 'lastKnownMode instant becomes expert after toolbar check');
    assertStateReset(window, document, 'lastKnownMode instant');
    const btn = getButton(document);
    assertButtonInactive(btn, 'lastKnownMode instant');
  }

  // 5. Radio-present pages keep existing aria-checked[1] detection unchanged.
  {
    const { window, document } = await createPage(`<!DOCTYPE html>
<html><body>
<div class="mode-row">
  <div role="radio" aria-checked="false"></div>
  <div role="radio" aria-checked="true"></div>
  <div role="radio" aria-checked="false"></div>
</div>
<textarea placeholder="Ask DeepSeek anything..."></textarea>
</body></html>`);

    assert(window.isExpertMode() === true, 'radio expert mode returns true');
    assert(window.lastKnownMode === 'expert', 'radio expert mode updates lastKnownMode to expert');
    assert(window.isSmartSearchActive === false, 'radio expert mode does not reset active state');
  }

  // 6. Radio-present instant mode -> false, lastKnownMode instant.
  {
    const { window } = await createPage(`<!DOCTYPE html>
<html><body>
<div class="mode-row">
  <div role="radio" aria-checked="true"></div>
  <div role="radio" aria-checked="false"></div>
  <div role="radio" aria-checked="false"></div>
</div>
<textarea placeholder="Ask DeepSeek anything..."></textarea>
</body></html>`);

    assert(window.isExpertMode() === false, 'radio instant mode returns false');
    assert(window.lastKnownMode === 'instant', 'radio instant mode updates lastKnownMode to instant');
  }

  // 7. Persisted active state reset on navigation to old expert session.
  {
    const { window, document } = await createPage(`<!DOCTYPE html>
<html><body>
<div id="toolbar">
  <textarea placeholder="Ask DeepSeek anything..."></textarea>
</div>
</body></html>`, { initialActive: true, lastKnownMode: 'instant' });

    assert(window.isSmartSearchActive === true, 'pre-check active state is true');
    assertBodyActive(document, 'pre-check active');

    const expert = window.isExpertMode();
    assert(expert === true, 'persisted active state old expert session returns true');
    assertStateReset(window, document, 'persisted active state');
    const btn = getButton(document);
    assertButtonInactive(btn, 'persisted active state');
  }

  // 8. Interceptor behavior: inactive -> message not triggered; active -> message triggers search results.
  {
    const { window, document } = await createPage(`<!DOCTYPE html>
<html><body>
<div id="toolbar">
  <textarea placeholder="Ask DeepSeek anything..."></textarea>
</div>
</body></html>`);

    const btn = getButton(document);
    assertButtonInactive(btn, 'interceptor baseline');
    assertBodyInactive(document, 'interceptor baseline');

    // Inactive: simulate main-world interceptor send. It should not dispatch the trigger event.
    simulateSendMessage(window);
    const inactiveResult = await waitForResultsReady(window);
    assert(inactiveResult === null, 'inactive state does not trigger search interceptor');

    // Activate the button.
    if (btn) {
      btn.click();
    }
    assertButtonActive(btn, 'after click');
    assertBodyActive(document, 'after click');

    // Active: simulate main-world interceptor send. It should trigger search results.
    simulateSendMessage(window);
    const activeResult = await waitForResultsReady(window);
    assert(activeResult !== null, 'active state triggers search interceptor');
    assert(typeof activeResult === 'string' && activeResult.indexOf('[SEARCH_RESULTS_BEGIN]') !== -1, 'search results are injected');
  }

  // 9. findToolbarContainer() fallback (textarea.parentElement) with no toggle -> expert mode.
  {
    const { window } = await createPage(`<!DOCTYPE html>
<html><body>
<textarea placeholder="Ask DeepSeek anything..."></textarea>
</body></html>`);

    assert(window.isExpertMode() === true, 'findToolbarContainer fallback with no toggle is expert');
  }

  console.log(results.join('\n'));

  const fails = results.filter(function (r) { return r.startsWith('FAIL'); });
  if (fails.length > 0) {
    console.error('\n' + fails.length + ' check(s) failed');
    process.exit(1);
  }
  console.log('\nAll US-006 checks passed');
  process.exit(0);
})();

/**
 * US-005 Verification Script: Smart-search button design spec consistency
 *
 * Loads workspace/deepseek-websearch-extension/content.js in the local mock page
 * and asserts every design-spec item required by the locked US-005 contract.
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const EXT_DIR = path.resolve(__dirname, '..');
const CONTENT_PATH = path.join(EXT_DIR, 'content.js');
const TEST_PAGE_URL = 'http://localhost:9001/test-page/index.html';

async function run() {
  const contentSource = fs.readFileSync(CONTENT_PATH, 'utf8');

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();

  try {
    await page.goto(TEST_PAGE_URL);

    // Inject mock chrome APIs before loading content script.
    await page.evaluate(() => {
      window.chrome = {
        storage: {
          sync: { get: (_keys, cb) => cb && cb({ exaApiKey: 'fake-key' }), onChanged: { addListener: () => {} } },
          onChanged: { addListener: () => {} },
        },
        runtime: {
          sendMessage: (_msg, cb) => cb && cb(),
          onMessage: { addListener: () => {} },
          lastError: null,
        },
      };
    });

    await page.addScriptTag({ content: contentSource });
    await page.waitForTimeout(1200);

    const failures = [];
    function record(desc, ok) {
      if (ok) console.log('PASS: ' + desc);
      else {
        console.error('FAIL: ' + desc);
        failures.push(desc);
      }
    }

    await page.evaluate(async () => {
      const btn = document.querySelector('[data-ralph-web-search]');
      if (!btn) throw new Error('button not found');

      // 1. Element exists
      window.__us005 = { exists: true };

      // 2. className
      window.__us005.className = btn.className;

      // 3. aria-label / title / span text
      window.__us005.ariaLabel = btn.getAttribute('aria-label');
      window.__us005.title = btn.getAttribute('title');
      const spans = btn.querySelectorAll('span');
      // The icon wrapper span has no text; the label span is the last one.
      window.__us005.spanText = spans.length > 0 ? spans[spans.length - 1].textContent : null;

      // 4. SVG icon
      const svg = btn.querySelector('svg');
      if (svg) {
        const circle = svg.querySelector('circle');
        const paths = svg.querySelectorAll('path');
        window.__us005.svg = {
          width: svg.getAttribute('width'),
          height: svg.getAttribute('height'),
          viewBox: svg.getAttribute('viewBox'),
          stroke: svg.getAttribute('stroke'),
          circleCount: svg.querySelectorAll('circle').length,
          pathCount: paths.length,
          circleStroke: circle ? circle.getAttribute('stroke') : null,
          pathStroke: paths.length > 0 ? paths[0].getAttribute('stroke') : null,
        };
      } else {
        window.__us005.svg = null;
      }

      // Type into the textarea so the tooltip updates to '智能搜索' per the design spec.
      const textarea = document.querySelector('textarea[placeholder*="DeepSeek"]');
      if (textarea) {
        textarea.value = 'hello';
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
      }
      // Give updateButtonState a chance to run (it is called on input events in init).
      // The textarea input event handler should update the tooltip synchronously.
      window.__us005.titleAfterInput = btn.getAttribute('title');
      // 5. Inactive computed styles
      const inactive = window.getComputedStyle(btn);
      window.__us005.inactive = {
        color: inactive.color,
        backgroundColor: inactive.backgroundColor,
        borderWidth: inactive.borderWidth,
        borderColor: inactive.borderColor,
        borderRadius: inactive.borderRadius,
      };

      // 6. Active computed styles
      // Force a style recalculation by re-inserting the element after adding .active.
      const parent = btn.parentElement;
      const nextSibling = btn.nextSibling;
      parent.removeChild(btn);
      btn.classList.add('active');
      parent.insertBefore(btn, nextSibling);
      const active = window.getComputedStyle(btn);
      window.__us005.active = {
        color: active.color,
        backgroundColor: active.backgroundColor,
        borderColor: active.borderColor,
      };

      // 7. Toggle behavior
      btn.click();
      window.__us005.toggleAfter = {
        active: btn.classList.contains('active'),
        pressed: btn.getAttribute('aria-pressed'),
        body: document.body.dataset.ralphSmartSearch,
      };
      btn.click();
      window.__us005.toggleBack = {
        active: btn.classList.contains('active'),
        pressed: btn.getAttribute('aria-pressed'),
        body: document.body.dataset.ralphSmartSearch,
      };

      // 8. aria-disabled
      window.__us005.ariaDisabledIdle = btn.getAttribute('aria-disabled');
      btn.classList.add('active');
      window.__us005.ariaDisabledActive = btn.getAttribute('aria-disabled');

      // 9. Style element
      window.__us005.styleElement = !!document.getElementById('web-search-styles');

      // 10. Loading state
      if (typeof window.setButtonLoading === 'function') {
        window.setButtonLoading();
        window.__us005.loading = {
          className: btn.className,
          innerHTML: btn.innerHTML,
          ariaDisabled: btn.getAttribute('aria-disabled'),
        };
        if (typeof window.setButtonIdle === 'function') window.setButtonIdle();
      }

      // 11. Error state and auto-revert after 3 seconds
      if (typeof window.setButtonError === 'function') {
        window.setButtonError();
        window.__us005.error = {
          className: btn.className,
          innerHTML: btn.innerHTML,
          ariaDisabled: btn.getAttribute('aria-disabled'),
        };
        // Wait for the 3-second auto-revert timer without blocking the event loop.
        await new Promise(function (resolve) { setTimeout(resolve, 3100); });
        window.__us005.errorReverted = {
          className: btn.className,
          innerHTML: btn.innerHTML,
          spanText: btn.querySelectorAll('span').length > 0 ? btn.querySelectorAll('span')[btn.querySelectorAll('span').length - 1].textContent : null,
          ariaDisabled: btn.getAttribute('aria-disabled'),
        };
      }
    });

    const data = await page.evaluate(() => window.__us005);

    record('data-ralph-web-search button exists', data.exists === true);
    record('button className is web-search-btn-smart-search', data.className === 'web-search-btn-smart-search');
    record('aria-label is 智能搜索', data.ariaLabel === '智能搜索');
    record('title is 智能搜索', data.titleAfterInput === '智能搜索');
    record('span text is 智能搜索', data.spanText === '智能搜索');
    record('SVG icon width=16', data.svg && data.svg.width === '16');
    record('SVG icon height=16', data.svg && data.svg.height === '16');
    record('SVG icon viewBox=0 0 16 16', data.svg && data.svg.viewBox === '0 0 16 16');
    record('SVG icon stroke=currentColor on root or path', !!(data.svg && (data.svg.stroke === 'currentColor' || data.svg.pathStroke === 'currentColor' || data.svg.circleStroke === 'currentColor')));
    record('SVG icon contains circle', data.svg && data.svg.circleCount >= 1);
    record('SVG icon contains path', data.svg && data.svg.pathCount >= 1);

    record('inactive color is rgb(31, 35, 41)', data.inactive.color === 'rgb(31, 35, 41)');
    record('inactive background-color is rgb(255, 255, 255)', data.inactive.backgroundColor === 'rgb(255, 255, 255)');
    record('inactive border-width is 1px', data.inactive.borderWidth === '1px');
    record('inactive border-radius is 999px', data.inactive.borderRadius === '999px');
    record('inactive border has a color', !!(data.inactive.borderColor && data.inactive.borderColor.indexOf('rgb') !== -1));

    record('active color is rgb(91, 108, 249)', data.active.color === 'rgb(91, 108, 249)');
    record('active background-color matches rgba(91,108,249,0.15)', data.active.backgroundColor === 'rgba(91, 108, 249, 0.15)');
    record('active border-color matches rgba(91,108,249,0.35)', data.active.borderColor === 'rgba(91, 108, 249, 0.35)');

    record('click toggles .active class', data.toggleAfter.active === true && data.toggleBack.active === false);
    record('click toggles aria-pressed', data.toggleAfter.pressed === 'true' && data.toggleBack.pressed === 'false');
    record('click toggles body dataset', data.toggleAfter.body === 'active' && data.toggleBack.body === '');
    record('aria-disabled is false in idle', data.ariaDisabledIdle === 'false');
    record('aria-disabled is false in active', data.ariaDisabledActive === 'false');
    record('style element #web-search-styles exists', data.styleElement === true);

    if (data.loading) {
      record('loading className contains web-search-btn-loading', data.loading.className.indexOf('web-search-btn-loading') !== -1);
      record('loading innerHTML contains web-search-spinner', data.loading.innerHTML.indexOf('web-search-spinner') !== -1);
      record('loading innerHTML contains 智能搜索中...', data.loading.innerHTML.indexOf('智能搜索中...') !== -1);
      record('loading aria-disabled is false', data.loading.ariaDisabled === 'false');
    } else {
      record('loading state was checked', false);
    }

    if (data.error) {
      record('error className contains web-search-btn-error', data.error.className.indexOf('web-search-btn-error') !== -1);
      record('error innerHTML contains 智能搜索失败', data.error.innerHTML.indexOf('智能搜索失败') !== -1);
      if (data.errorReverted) {
        record('error auto-reverts to idle after 3 seconds', data.errorReverted.className.indexOf('web-search-btn-error') === -1 && data.errorReverted.spanText === '智能搜索');
      } else {
        record('error auto-revert was checked', false);
      }
    } else {
      record('error state was checked', false);
    }

    if (failures.length > 0) {
      console.error('\n' + failures.length + ' check(s) failed');
      process.exit(1);
    }

    console.log('\nUS-005 verification: all checks passed');
  } finally {
    await browser.close();
  }
}

run().catch((error) => {
  console.error('FAIL: unexpected error', error);
  process.exit(1);
});

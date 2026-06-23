/**
 * DeepSeek Web Search Extension — Content Script
 *
 * Injects a "Web Search" button into DeepSeek's Expert mode textarea toolbar.
 * Uses div[role="radio"] for model detection and .ds-toggle-button for visual
 * consistency (selectors from OpenCLI clis/deepseek/utils.js).
 *
 * @file content.js
 */

// === DOM Selectors (matching OpenCLI clis/deepseek/utils.js) ===

/** DeepSeek composer textarea. */
var TEXTAREA_SELECTOR = 'textarea[placeholder*="DeepSeek"]';

// === Module-Level State ===

/** @type {HTMLButtonElement | null} */
var webSearchButton = null;

/** @type {MutationObserver | null} */
var observer = null;

/** @type {ReturnType<typeof setTimeout> | null} */
var reinsertTimer = null;

/** @type {boolean} Tracks whether an Exa API key is configured in chrome.storage.sync. */
var hasApiKey = false;

// === SVG Icon ===

/** Globe/search icon SVG string for the Web Search button. */
var WEB_SEARCH_ICON_SVG = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.5"/><path d="M2 8H14" stroke="currentColor" stroke-width="1.5"/><path d="M8 2C9.5 4 10 6 10 8C10 10 9.5 12 8 14C6.5 12 6 10 6 8C6 6 6.5 4 8 2Z" stroke="currentColor" stroke-width="1.5"/></svg>';

// === Mode Detection ===

/**
 * Check if the current model mode is Expert.
 * Based on OpenCLI selectModel(): radios index 0=Instant, 1=Expert, 2=Vision.
 *
 * @returns {boolean} true when the second div[role="radio"] has aria-checked="true"
 */
function isExpertMode() {
  var radios = document.querySelectorAll('div[role="radio"]');
  if (radios.length < 2) {
    return false;
  }
  return radios[1].getAttribute('aria-checked') === 'true';
}

// === DOM Helpers ===

/**
 * Find the DeepSeek composer textarea.
 * @returns {HTMLTextAreaElement | null}
 */
function findTextarea() {
  return document.querySelector(TEXTAREA_SELECTOR);
}

/**
 * Find the toolbar container that holds .ds-toggle-button elements near the textarea.
 * Walks up from the textarea until it finds a parent containing toggle buttons.
 *
 * @returns {HTMLElement | null}
 */
function findToolbarContainer() {
  var textarea = findTextarea();
  if (!textarea) {
    return null;
  }

  var container = textarea.parentElement;
  while (container && container !== document.body) {
    if (container.querySelector('.ds-toggle-button')) {
      return container;
    }
    container = container.parentElement;
  }
  return null;
}

// === Button Lifecycle ===

/**
 * Create the Web Search button element.
 * Reuses .ds-toggle-button class for visual consistency with native toggles.
 *
 * @returns {HTMLButtonElement}
 */
function createButton() {
  var btn = document.createElement('button');
  btn.className = 'ds-toggle-button';
  btn.setAttribute('aria-disabled', 'true');
  btn.setAttribute('aria-label', 'Web 搜索');
  btn.setAttribute('title', 'Web 搜索 — 通过 Exa API 搜索网络');
  btn.type = 'button';
  btn.innerHTML = WEB_SEARCH_ICON_SVG + '<span>Web搜索</span>';
  return btn;
}

/**
 * Inject the Web Search button into the textarea toolbar.
 * Inserts after the last existing .ds-toggle-button, or at container end if none found.
 * Does nothing if not in Expert mode or if button already exists in the DOM.
 */
function injectButton() {
  // Guard: only inject in Expert mode
  if (!isExpertMode()) {
    removeButton();
    return;
  }

  // Guard: don't duplicate
  if (webSearchButton && webSearchButton.isConnected) {
    return;
  }

  var container = findToolbarContainer();
  if (!container) {
    return;
  }

  var btn = createButton();
  var existingToggles = container.querySelectorAll('.ds-toggle-button');

  if (existingToggles.length > 0) {
    var lastToggle = existingToggles[existingToggles.length - 1];
    lastToggle.after(btn);
  } else {
    container.appendChild(btn);
  }

  webSearchButton = btn;

  // Apply initial disabled state
  updateButtonState();
}

/**
 * Remove the injected button from the DOM.
 * Safe to call when button is not injected (no-op).
 */
function removeButton() {
  if (webSearchButton) {
    webSearchButton.remove();
    webSearchButton = null;
  }
}

// === Button State ===

/**
 * Toggle the button's aria-disabled attribute based on:
 * 1. Whether an Exa API key is configured (checked via chrome.storage.sync)
 * 2. Whether the textarea has content
 *
 * The button is only enabled when BOTH conditions are met.
 * Uses event delegation so it works even after React re-renders replace DOM elements.
 */
function updateButtonState() {
  if (!webSearchButton || !webSearchButton.isConnected) {
    return;
  }

  var textarea = findTextarea();
  var hasContent = !!(textarea && textarea.value.trim().length > 0);
  var enabled = hasContent && hasApiKey;

  webSearchButton.setAttribute('aria-disabled', enabled ? 'false' : 'true');

  // Update tooltip based on the reason the button is disabled
  if (!hasApiKey) {
    webSearchButton.setAttribute('title', '请先在扩展弹出窗口中配置 Exa API Key');
  } else {
    webSearchButton.setAttribute('title', 'Web 搜索 — 通过 Exa API 搜索网络');
  }
}

// === API Key Status ===

/**
 * Check whether an Exa API key is configured in chrome.storage.sync.
 * Updates the hasApiKey flag and refreshes the button state.
 */
function checkApiKeyStatus() {
  chrome.storage.sync.get(
    /** @type {string[]} */ ['exaApiKey'],
    /**
     * @param {{ [key: string]: string | undefined }} items
     */
    function (items) {
      if (chrome.runtime.lastError) {
        // Read failed — keep current state (safe default: button stays disabled)
        return;
      }

      var key = items['exaApiKey'];
      var wasConfigured = hasApiKey;

      hasApiKey = !!(key && typeof key === 'string' && key.trim() !== '');

      // Only update the button if the state changed, to avoid unnecessary DOM writes
      if (hasApiKey !== wasConfigured) {
        updateButtonState();
      }
    }
  );
}

/**
 * Listen for API key changes from the extension popup.
 * When the user saves or clears the key in the popup, chrome.storage.sync
 * fires this event, allowing the content script to react immediately.
 */
chrome.storage.onChanged.addListener(
  /**
   * @param {Record<string, chrome.storage.StorageChange>} changes
   * @param {string} areaName
   */
  function (changes, areaName) {
    if (areaName !== 'sync') {
      return;
    }

    if (!changes['exaApiKey']) {
      return;
    }

    var change = changes['exaApiKey'];
    var newValue = change.newValue;

    hasApiKey = !!(newValue && typeof newValue === 'string' && newValue.trim() !== '');
    updateButtonState();
  }
);

// === SPA Navigation Handling ===

/**
 * Handle DOM mutations that may indicate SPA navigation or mode switching.
 * Debounced to batch multiple mutations from a single React re-render.
 */
function handleDomMutation() {
  if (reinsertTimer) {
    clearTimeout(reinsertTimer);
  }

  reinsertTimer = setTimeout(function () {
    if (isExpertMode()) {
      // Button may have been destroyed by React re-render — re-inject
      if (!webSearchButton || !webSearchButton.isConnected) {
        injectButton();
      }
    } else {
      // Not in Expert mode — clean up
      removeButton();
    }
  }, 300);
}

/**
 * Setup a MutationObserver to detect SPA route changes and mode switches.
 * Observes document.body with childList + subtree for maximum coverage,
 * since DeepSeek uses CSS modules with hashed class names.
 */
function setupObserver() {
  if (observer) {
    return;
  }

  observer = new MutationObserver(handleDomMutation);

  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });
}

// === Event Delegation ===

/**
 * Listen for textarea input events via event delegation on document.body.
 * This survives React re-renders because the listener is on a stable ancestor,
 * not on the textarea element itself (which may be replaced).
 *
 * @param {Event} event
 */
function onTextareaInput(event) {
  var target = /** @type {HTMLElement} */ (event.target);
  if (target.matches && target.matches(TEXTAREA_SELECTOR)) {
    updateButtonState();
  }
}

// === Initialization ===

/**
 * Initialize the content script.
 * Waits for DOM readiness, injects the button if in Expert mode,
 * and sets up the MutationObserver + input listener.
 */
function init() {
  injectButton();
  setupObserver();
  document.body.addEventListener('input', onTextareaInput);
  checkApiKeyStatus();
}

// === Bootstrap ===

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

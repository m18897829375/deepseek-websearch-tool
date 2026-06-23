/**
 * DeepSeek Web Search Extension — Background Service Worker
 *
 * Handles Exa API search requests from the content script via
 * chrome.runtime.onMessage. The content script sends SEARCH_REQUEST
 * messages; this worker validates the stored API key, calls the Exa
 * search endpoint, and returns structured results or specific error
 * messages.
 *
 * Chrome MV3: the listener MUST return true to keep the message
 * channel open for the async sendResponse callback.
 *
 * @file background/service-worker.js
 */

// === Constants ===

/** Exa search API endpoint. */
var EXA_API_URL = 'https://api.exa.ai/search';

/** Default number of search results. */
var DEFAULT_NUM_RESULTS = 5;

/** Request timeout in milliseconds. */
var REQUEST_TIMEOUT_MS = 15000;

// === Message Listener ===

/**
 * Handle incoming runtime messages from the content script.
 *
 * @param {*} message — the message payload sent by chrome.runtime.sendMessage
 * @param {chrome.runtime.MessageSender} _sender — sender info (unused)
 * @param {function} sendResponse — callback to reply (accepts one argument)
 * @returns {boolean} true when the response will be sent asynchronously
 */
chrome.runtime.onMessage.addListener(
  /** @type {(message: *, _sender: chrome.runtime.MessageSender, sendResponse: function) => boolean} */
  function (message, _sender, sendResponse) {
    // Only handle SEARCH_REQUEST; ignore all other messages
    if (!message || message.action !== 'SEARCH_REQUEST') {
      return false;
    }

    handleSearchRequest(message, sendResponse);

    // Return true to keep the message channel open for async sendResponse
    return true;
  }
);

// === Request Handler ===

/**
 * Validate API key and initiate Exa search.
 *
 * @param {{ action: string, query: string }} message
 * @param {function} sendResponse
 */
function handleSearchRequest(message, sendResponse) {
  chrome.storage.sync.get(
    /** @type {string[]} */ ['exaApiKey'],
    /**
     * @param {{ [key: string]: string | undefined }} items
     */
    function (items) {
      var apiKey = items['exaApiKey'];

      if (!apiKey || typeof apiKey !== 'string' || apiKey.trim() === '') {
        sendResponse({
          error: 'API key not configured. Please set your Exa API key in the extension popup.'
        });
        return;
      }

      performSearch(message.query, apiKey.trim(), sendResponse);
    }
  );
}

// === Exa API Call ===

/**
 * Call the Exa search API and return results.
 *
 * @param {string} query — user-entered search query
 * @param {string} apiKey — validated Exa API key
 * @param {function} sendResponse
 */
function performSearch(query, apiKey, sendResponse) {
  var controller = new AbortController();
  var timeoutId = setTimeout(function () {
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  fetch(EXA_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey
    },
    body: JSON.stringify({
      query: query,
      numResults: DEFAULT_NUM_RESULTS,
      type: 'auto'
    }),
    signal: controller.signal
  })
    .then(function (response) {
      clearTimeout(timeoutId);

      if (!response.ok) {
        sendResponse({
          error: 'Search API error (status ' + String(response.status) + '). Please check your API key or try again later.'
        });
        return;
      }

      return response.json().then(function (data) {
        /** @type {{ results?: Array<{ title: string, url: string, text: string }> }} */
        var parsed = data;

        if (!parsed.results || !Array.isArray(parsed.results)) {
          sendResponse({
            error: 'Unexpected API response format. Please try again later.'
          });
          return;
        }

        var results = parsed.results.map(function (item) {
          return {
            title: item.title || '',
            url: item.url || '',
            text: item.text || ''
          };
        });

        sendResponse({ results: results });
      });
    })
    .catch(function (error) {
      clearTimeout(timeoutId);

      if (error && error.name === 'AbortError') {
        sendResponse({
          error: 'Search request timed out. Please try again.'
        });
      } else {
        sendResponse({
          error: 'Network error. Please check your connection and try again.'
        });
      }
    });
}

/**
 * DeepSeek Web Search Extension — Search Format Utility
 *
 * Converts Exa API search results into DeepSeek native search format
 * for injection into the chat textarea. Handles both normal results
 * and the zero-results edge case.
 *
 * All functions are defined as global variables so they are accessible
 * from content.js without a module system (plain vanilla JS).
 *
 * @file utils/search-format.js
 */

/**
 * Format Exa search results into DeepSeek native search format.
 *
 * Produces output matching the DeepSeek quick-mode Web Search format:
 *   - Result count header line
 *   - Numbered per-result blocks, each with:
 *       title on first line
 *       URL on second line (indented)
 *       snippet text on subsequent lines (indented)
 *   - Blank line separator before the original user query
 *
 * Zero results produces: "No search results found for <query>"
 *
 * @param {Array<{ title: string, url: string, text: string }>} results
 *   Exa API search results (may be empty array for zero results)
 * @param {string} query — original user search query
 * @returns {string} formatted text for injection into the textarea
 */
function formatSearchResults(results, query) {
  // Guard: null/undefined results treated as zero results
  if (!results || results.length === 0) {
    return 'No search results found for ' + query;
  }

  /** @type {string[]} */
  var lines = [];

  // Header: result count statement
  var resultWord = results.length === 1 ? 'result' : 'results';
  lines.push(
    'Search results for "' + query + '" (' +
    String(results.length) + ' ' + resultWord + '):'
  );
  lines.push('');

  // Per-result blocks
  for (var i = 0; i < results.length; i++) {
    var result = results[i];
    var number = i + 1;

    // Title line (number + title)
    lines.push(String(number) + '. ' + (result.title || 'Untitled'));

    // URL line (indented)
    lines.push('   ' + (result.url || ''));

    // Snippet text (indented, may be multi-line)
    if (result.text) {
      var snippetLines = result.text.trim().split('\n');
      for (var j = 0; j < snippetLines.length; j++) {
        lines.push('   ' + snippetLines[j]);
      }
    }

    // Blank line separator between results (not after the last result)
    if (i < results.length - 1) {
      lines.push('');
    }
  }

  // Blank line separator before the original user question
  // The query is appended at the end so the user can review/edit it
  // before sending, just like DeepSeek's native quick-mode behavior.
  lines.push('');
  lines.push(query);

  return lines.join('\n');
}

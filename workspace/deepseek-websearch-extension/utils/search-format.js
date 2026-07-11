/**
 * DeepSeek Web Search Extension — Search Format Utility
 *
 * Converts Exa API search results into DeepSeek official web-search format
 * for injection into the chat textarea. Handles both normal results
 * and the zero-results edge case.
 *
 * All functions are defined as global variables so they are accessible
 * from content.js without a module system (plain vanilla JS).
 *
 * @file utils/search-format.js
 */

/**
 * Escape angle brackets and null bytes in untrusted search result text so that
 * Exa result content cannot inject HTML/JS into the DeepSeek chat prompt.
 * Preserves all plain text and whitespace; only strips tag-like sequences and
 * control characters that are unsafe to pass into the page.
 *
 * @param {string | null | undefined} value
 * @returns {string}
 */
function sanitizeSearchResultText(value) {
  if (value === null || value === undefined) {
    return '';
  }

  var str = String(value);
  // Remove null bytes and other C0 control chars except tab/newline/line feed.
  str = str.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
  // Escape HTML tag delimiters and ampersands so text renders as plain text.
  str = str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return str;
}

/**
 * Format Exa search results for DeepSeek chat injection.
 *
 * Produces output aligned with the DeepSeek-R1 official web-search template:
 *   - English system instruction explaining [citation:X] citation rules
 *   - Current date rendered as "Today's date is {current date}"
 *   - One [webpage X begin]...[webpage X end] block per result with:
 *       Title: <title>
 *       URL: <url>
 *       Content: <text>
 *   - Ends with the [SEARCH_RESULTS_END] marker.
 *   - The original user query is supplied separately by the caller/interceptor, so it is not appended here.
 *
 * Zero / null / undefined results produces:
 *   "未找到与 "<query>" 相关的搜索结果。"
 *
 * @param {Array<{ title: string, url: string, text: string }>} results
 *   Exa API search results (may be empty array for zero results)
 * @param {string} query — original user search query
 * @returns {string} formatted text for injection into the textarea
 */
function formatSearchResults(results, query) {
  // Guard: null/undefined/empty results treated as zero results — Chinese prompt
  if (!results || results.length === 0) {
    return '未找到与 "' + query + '" 相关的搜索结果。';
  }

  /** @type {string[]} */
  var lines = [];
  var currentDate = new Date().toDateString();

  // Marker used by the content script to strip search results from the rendered UI when reopening conversations.
  lines.push('[SEARCH_RESULTS_BEGIN]');
  lines.push('The following contents are the search results related to the user\'s message. Each result is formatted as [webpage X begin]...[webpage X end], where X represents the numerical index of each article. Please cite the context at the end of the relevant sentence when appropriate. Use the citation format [citation:X] in the corresponding part of your answer. If a sentence is derived from multiple contexts, list all relevant citation numbers, such as [citation:3][citation:5]. Be sure not to cluster all citations at the end; instead, include them in the corresponding parts of the answer.');
  lines.push('When responding, please keep the following points in mind:');
  lines.push('- Today\'s date is ' + currentDate + '.');
  lines.push('- Not all content in the search results is closely related to the user\'s question. You need to evaluate and filter the search results based on the question.');
  lines.push('- For listing-type questions (e.g., listing all flight information), try to limit the answer to 10 key points and inform the user that they can refer to the search sources for complete information. Prioritize providing the most complete and relevant items in the list. Avoid mentioning content not provided in the search results unless necessary.');
  lines.push('- For creative tasks (e.g., writing an essay), ensure that references are cited within the body of the text, such as [citation:3][citation:5], rather than only at the end of the text. You need to interpret and summarize the user\'s requirements, choose an appropriate format, fully utilize the search results, extract key information, and generate an answer that is insightful, creative, and professional. Extend the length of your response as much as possible, addressing each point in detail and from multiple perspectives, ensuring the content is rich and thorough.');
  lines.push('- If the response is lengthy, structure it well and summarize it in paragraphs. If a point-by-point format is needed, try to limit it to 5 points and merge related content.');
  lines.push('- For objective Q&A, if the answer is very brief, you may add one or two related sentences to enrich the content.');
  lines.push('- Choose an appropriate and visually appealing format for your response based on your user\'s requirements and the content of the answer, ensuring strong readability.');
  lines.push('- Your answer should synthesize information from multiple relevant webpages and avoid repeatedly citing the same webpage.');
  lines.push('- Unless the user requests otherwise, your response should be in the same language as the user\'s question.');
  lines.push('');

  // Per-result blocks: [webpage X begin] ... Title / URL / Content ... [webpage X end]
  for (var i = 0; i < results.length; i++) {
    var result = results[i];
    var number = i + 1;

    lines.push('[webpage ' + String(number) + ' begin]');
    lines.push('Title: ' + sanitizeSearchResultText(result.title || 'Untitled'));
    lines.push('URL: ' + sanitizeSearchResultText(result.url || 'No URL'));
    lines.push('Content: ' + sanitizeSearchResultText(result.text ? result.text.trim() : 'No content'));
    lines.push('[webpage ' + String(number) + ' end]');

    // Blank line separator between blocks (not after the last block)
    if (i < results.length - 1) {
      lines.push('');
    }
  }

  // --- separator before the user's original question
  lines.push('');
  lines.push('[SEARCH_RESULTS_END]');

  return lines.join('\n');
}

// Expose the function on globalThis so standalone Node verification can call it
// without breaking the content-script global-function contract.
globalThis.formatSearchResults = formatSearchResults;

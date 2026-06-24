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
 * Format Exa search results for DeepSeek chat injection.
 *
 * Produces output aligned with DeepSeek quick-mode Web Search format:
 *   - Chinese system instruction prefix guiding DeepSeek to cite sources
 *   - Numbered per-result blocks, each with:
 *       [N] Title (Chinese fallback for missing fields)
 *       URL: <url>
 *       内容: <summary>
 *   - --- separator before the original user query
 *
 * Zero results produces: "未找到与 "<query>" 相关的搜索结果。"
 *
 * @param {Array<{ title: string, url: string, text: string }>} results
 *   Exa API search results (may be empty array for zero results)
 * @param {string} query — original user search query
 * @returns {string} formatted text for injection into the textarea
 */
function formatSearchResults(results, query) {
  // Guard: null/undefined results treated as zero results — Chinese prompt
  if (!results || results.length === 0) {
    return '未找到与 "' + query + '" 相关的搜索结果。';
  }

  /** @type {string[]} */
  var lines = [];

  // Chinese system instruction prefix — tells DeepSeek these are web search
  // results and instructs it to list citation sources at the end of its reply
  lines.push('请根据以下网页搜索结果回复用户问题。在回复末尾以 [数字] 格式列出引用的来源链接。');
  lines.push('');

  // Per-result blocks: [N] Title / URL: <url> / 内容: <summary>
  // Missing fields use Chinese fallback text per evaluator feedback
  for (var i = 0; i < results.length; i++) {
    var result = results[i];
    var number = i + 1;

    // [N] Title (Chinese fallback when title is missing)
    lines.push('[' + String(number) + '] ' + (result.title || '无标题'));

    // URL line (Chinese fallback when URL is missing)
    lines.push('URL: ' + (result.url || '无URL'));

    // Content line — trimmed single-line; Chinese fallback when text is missing
    lines.push('内容: ' + (result.text ? result.text.trim() : '无内容'));

    // Blank line separator between results (not after the last result)
    if (i < results.length - 1) {
      lines.push('');
    }
  }

  // --- separator before the user's original question
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push(query);

  return lines.join('\n');
}

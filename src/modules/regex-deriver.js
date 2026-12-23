// ============================================================
// 反向推导正则
// ============================================================
/** 根据一组 URL 的共同特征推导匹配正则。 */
export class RegexDeriver {
  /** 转义字符串中的正则元字符。
   * @param {string} str 待转义文本。
   * @returns {string} 可按字面值匹配的正则片段。
   */
  #escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, (ch) => {
      if (ch === '|') return '\\x7c';
      return '\\' + ch;
    });
  }

  /** 识别 URL 路径片段中的常见日期格式。
   * @param {string[]} middles 待比较的片段中间部分。
   * @returns {string|null} 日期正则片段；无法识别时返回 null。
   */
  #detectDatePattern(middles) {
    const nonEmpty = middles.filter((m) => m !== '');
    if (!nonEmpty.length) return null;

    const patterns = [
      {re: /^\d{4}-\d{2}-\d{2}$/, out: '\\d{4}-\\d{2}-\\d{2}'},
      {re: /^\d{4}_\d{2}_\d{2}$/, out: '\\d{4}_\\d{2}_\\d{2}'},
      {re: /^\d{4}\.\d{2}\.\d{2}$/, out: '\\d{4}\\.\\d{2}\\.\\d{2}'}
    ];

    for (let i = 0; i < patterns.length; i++) {
      if (nonEmpty.every((m) => patterns[i].re.test(m))) {
        return patterns[i].out;
      }
    }

    // 宽松日期：4 位年 + 可选分隔 + 2 位月 + 可选分隔 + 2 位日
    if (nonEmpty.every((m) => /^\d{4}[-_]?\d{2}[-_]?\d{2}$/.test(m))) {
      return '\\d{4}[-_]?\\d{2}[-_]?\\d{2}';
    }

    return null;
  }

  /** 为一组不同路径片段推导安全的正则表达式。
   * @param {string[]} vals 同一 URL 路径位置上的片段值。
   * @returns {string} 对这些片段进行匹配的正则部分。
   */
  #deriveSegmentPattern(vals) {
    // 避免任何情况下生成 "|"
    if (vals.some((v) => v.indexOf('|') !== -1)) {
      return '[^/]+';
    }

    const minLen = Math.min.apply(null, vals.map((v) => v.length));

    let prefixLen = 0;
    while (
      prefixLen < minLen &&
      vals.every((v) => v[prefixLen] === vals[0][prefixLen])
      ) {
      prefixLen++;
    }

    let suffixLen = 0;
    while (
      suffixLen < minLen - prefixLen &&
      vals.every((v) => v[v.length - 1 - suffixLen] === vals[0][vals[0].length - 1 - suffixLen])
      ) {
      suffixLen++;
    }

    const prefix = vals[0].slice(0, prefixLen);
    const suffix = suffixLen > 0 ? vals[0].slice(vals[0].length - suffixLen) : '';
    const middles = vals.map((v) => v.slice(prefixLen, v.length - suffixLen));

    let midPattern = '';
    const allEmpty = middles.every((m) => m === '');

    if (!allEmpty) {
      const hasEmpty = middles.some((m) => m === '');
      const allDigits = middles.every((m) => m === '' || /^\d+$/.test(m));

      if (allDigits) {
        // 数字部分优先使用 \d+
        midPattern = hasEmpty ? '\\d*' : '\\d+';
      } else {
        const datePattern = this.#detectDatePattern(middles);
        if (datePattern) {
          midPattern = datePattern;
        } else {
          // 段内通配，避免跨 "/"
          midPattern = hasEmpty ? '[^/]*' : '[^/]+';
        }
      }
    }

    let result = this.#escapeRegExp(prefix) + midPattern + this.#escapeRegExp(suffix);

    // 最终保底，确保不包含 "|"
    if (result.indexOf('|') !== -1) result = '[^/]+';
    return result;
  }

  /** 根据一组 URL 推导可匹配它们的正则表达式。
   * @param {string[]} urls 已选资源的规范化 URL。
   * @returns {string} 推导出的正则表达式文本。
   */
  derive(urls) {
    const arrays = urls.map((u) => u.split('/'));
    const minLen = Math.min.apply(null, arrays.map((a) => a.length));

    // 1. 找所有 URL 相同的公共前缀段
    let prefixLen = 0;
    while (prefixLen < minLen) {
      const seg = arrays[0][prefixLen];
      if (arrays.every((a) => a[prefixLen] === seg)) {
        prefixLen++;
      } else {
        break;
      }
    }

    const allSameLength = arrays.every((a) => a.length === arrays[0].length);

    // 只有一张图片，或所有 URL 完全一致：精确匹配
    if (prefixLen === arrays[0].length && allSameLength) {
      return this.#escapeRegExp(urls[0]);
    }

    const out = [];
    for (let i = 0; i < prefixLen; i++) {
      out.push(this.#escapeRegExp(arrays[0][i]));
    }

    const maxLen = Math.max.apply(null, arrays.map((a) => a.length));
    let endedByMissing = false;

    for (let i = prefixLen; i < maxLen; i++) {
      const vals = arrays.map((a) => i < a.length ? a[i] : null);

      // URL 段数不同：剩余部分用可选通配容错
      if (vals.some((v) => v === null)) {
        endedByMissing = true;
        break;
      }

      const allSame = vals.every((v) => v === vals[0]);
      if (allSame) {
        out.push(this.#escapeRegExp(vals[0]));
      } else {
        out.push(this.#deriveSegmentPattern(vals));
      }
    }

    let result = out.join('/');
    if (endedByMissing) {
      if (!result) result = '.*';
      else result += '(?:/.*)?';
    }

    // 严格禁止结果包含 "|"
    if (result.indexOf('|') !== -1) {
      result = result.replace(/\|/g, '\\x7c');
    }
    return result;
  }
}

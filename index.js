// ==UserScript==
// @name         漫画图片批量提取打包
// @namespace    https://example.local/manga-zip-helper
// @version      2.3.1
// @description  手动采集当前页面已加载图片，正则筛选，批量下载并打包为包含 error_log.txt 的 ZIP（ZIP32/Store/CRC32 手写实现）
// @author       -
// @match        *://*/*
// @grant        none
// @run-at       document-idle
// @noframes
// @license      MIT
// ==/UserScript==

(() => {
  'use strict';

  // ============================================================
  // 常量
  // ============================================================
  const SCRIPT_ID = 'manga-zip-helper';
  const REGEX_KEY_PREFIX = 'manga_zip_regex_';
  const BALL_POS_KEY = 'manga_zip_ball_pos';
  const SUPPORTED_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp', 'ico']);
  const IMAGE_SOURCE_TYPES = new Set([
    'img', 'css-inline', 'css', 'srcset', 'lazy-srcset', 'lazy-img', 'lazy'
  ]);
  const FETCH_TIMEOUT = 30000;
  const MAX_RETRIES = 2;
  const MAX_DIAGNOSTICS = 300;
  const BALL_SIZE = 52;

  // ============================================================
  // 基础工具
  // ============================================================
  function yieldToUI() {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  function getOrigin() {
    try {
      if (location.origin && location.origin !== 'null') return location.origin;
      return location.protocol + '//' + location.host;
    } catch (e) {
      return 'unknown';
    }
  }

  function lsGet(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v == null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }

  function lsSet(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (e) {
      return false;
    }
  }

  function randomString(len) {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let out = '';
    try {
      const arr = new Uint32Array(len);
      crypto.getRandomValues(arr);
      for (let i = 0; i < len; i++) out += chars[arr[i] % chars.length];
    } catch (e) {
      for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  // ============================================================
  // 全局状态
  // ============================================================
  const state = {
    diagnostics: [],
    lastZipUrl: null
  };

  // ============================================================
  // 诊断错误记录（写入 ZIP 内 error_log.txt）
  // ============================================================
  function addDiagnostic(stage, type, extra) {
    extra = extra || {};
    if (state.diagnostics.length >= MAX_DIAGNOSTICS) {
      state.diagnostics.shift();
    }
    state.diagnostics.push({
      time: new Date().toISOString(),
      stage: stage,
      url: extra.url || '',
      type: type,
      httpStatus: extra.httpStatus != null ? extra.httpStatus : null,
      retryCount: extra.retryCount != null ? extra.retryCount : null,
      result: extra.result || '失败'
    });
  }

  class ResourceItem {
    #index;
    #originalUrl;
    #normalizedUrl;
    #pathname;
    #ext;
    #sourceType;
    #width;
    #height;
    #thumbnailFailed;
    #selected;
    #downloadStatus;
    #id;
    #element = null;

    constructor(rawUrl, sourceType, index) {
      this.#index = index;
      this.#sourceType = sourceType || 'unknown';
      this.#id = randomString(12);
      this.#width = null;
      this.#height = null;
      this.#thumbnailFailed = false;
      this.#selected = false;
      this.#downloadStatus = null;

      const trimmed = String(rawUrl || '').trim();
      if (!trimmed || /^(data:|blob:|javascript:|about:)/i.test(trimmed)) return;

      let parsed;
      try {
        parsed = new URL(trimmed, document.baseURI);
      } catch (e) {
        // 隐私要求：不记录原始 URL
        addDiagnostic('资源采集', 'URL 解析异常', { result: '跳过' });
        return;
      }

      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;

      const extMatch = parsed.pathname.match(/\.([a-zA-Z0-9]+)$/);
      const detectedExt = extMatch ? extMatch[1].toLowerCase() : '';
      const imageSource = IMAGE_SOURCE_TYPES.has(this.#sourceType);
      if (detectedExt && !SUPPORTED_EXTS.has(detectedExt) &&
          (!imageSource || detectedExt === 'svg')) return;

      this.#originalUrl = parsed.href;
      this.#normalizedUrl = parsed.origin + parsed.pathname;
      this.#pathname = parsed.pathname;
      this.#ext = SUPPORTED_EXTS.has(detectedExt) ? detectedExt : '';
    }

    get originalUrl() {
      return this.#originalUrl;
    }

    get normalizedUrl() {
      return this.#normalizedUrl;
    }

    get extension() {
      return this.#ext;
    }

    get selected() {
      return this.#selected;
    }

    get downloadStatus() {
      return this.#downloadStatus;
    }

    get id() {
      return this.#id;
    }

    setDetectedExtension(extension) {
      if (SUPPORTED_EXTS.has(extension)) this.#ext = extension;
    }

    #setDimensions(width, height) {
      this.#width = width;
      this.#height = height;
      this.#updateDimensionsView();
    }

    #setThumbnailFailed(failed) {
      this.#thumbnailFailed = Boolean(failed);
      if (this.#element) {
        const thumbnail = this.#element.querySelector('.thumbnail');
        if (thumbnail) thumbnail.hidden = this.#thumbnailFailed;
      }
      this.#updateDimensionsView();
    }

    setSelected(selected) {
      this.#selected = Boolean(selected);
      this.#updateSelectionView();
      this.#renderDOMHighlight();
    }

    toggleSelected() {
      this.setSelected(!this.#selected);
    }

    setDownloadStatus(status) {
      this.#downloadStatus = status;
      this.#updateDownloadStatus();
    }

    createElement() {
      const container = document.createElement('div');
      container.innerHTML = `
        <div class="item${this.#selected ? ' selected' : ''}" data-id="${this.#index}">
          <span class="check">${this.#selected ? '✓' : ''}</span>
          <span class="idx">${String(this.#index + 1).padStart(3, '0')}</span>
          <img class="thumbnail" alt="" loading="lazy" decoding="async" aria-hidden="true"${this.#thumbnailFailed ? ' hidden' : ''}>
          <div class="item-details">
            <span class="url" title="${this.#escapeHtml(this.#normalizedUrl)}">${this.#escapeHtml(this.#pathname || this.#normalizedUrl)}</span>
            <span class="dimensions">${this.#escapeHtml(this.#getDimensionsText())}</span>
          </div>
          <span class="tag">${this.#escapeHtml(this.#sourceType)}</span>
          <span class="state"></span>
        </div>
      `.trim();
      const item = container.firstElementChild;
      const thumbnail = item.querySelector('.thumbnail');

      this.#element = item;
      this.#updateSelectionView();
      this.#updateDownloadStatus();
      this.#renderDOMHighlight();

      if (!this.#thumbnailFailed) {
        thumbnail.addEventListener('load', () => {
          if (!thumbnail.naturalWidth || !thumbnail.naturalHeight) return;
          this.#setDimensions(thumbnail.naturalWidth, thumbnail.naturalHeight);
        });
        thumbnail.addEventListener('error', () => this.#setThumbnailFailed(true));
        thumbnail.src = this.#originalUrl;
      }

      return item;
    }

    #updateDownloadStatus() {
      if (!this.#element) return;

      const stateEl = this.#element.querySelector('.state');
      this.#renderDownloadStatus(stateEl);

      let retry = this.#element.querySelector('.retry-btn');
      if (this.#downloadStatus === 'failed') {
        if (!retry) {
          const container = document.createElement('div');
          container.innerHTML = `<button class="retry-btn" type="button" data-retry-index="${this.#index}">重试</button>`;
          this.#element.appendChild(container.firstElementChild);
        }
      } else if (retry) {
        retry.remove();
      }
    }

    #escapeHtml(value) {
      return String(value).replace(/[&<>"']/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      })[character]);
    }

    #getDimensionsText() {
      return this.#width && this.#height
          ? this.#width + ' × ' + this.#height + ' px'
          : (this.#thumbnailFailed ? '预览不可用' : '正在读取尺寸…');
    }

    #updateDimensionsView() {
      if (!this.#element) return;
      const dimensions = this.#element.querySelector('.dimensions');
      if (dimensions) dimensions.textContent = this.#getDimensionsText();
    }

    #updateSelectionView() {
      if (!this.#element) return;
      this.#element.classList.toggle('selected', this.#selected);
      const check = this.#element.querySelector('.check');
      if (check) check.textContent = this.#selected ? '✓' : '';
    }

    #renderDownloadStatus(stateEl) {
      stateEl.className = 'state';
      stateEl.textContent = '';

      if (this.#downloadStatus === 'success') {
        stateEl.textContent = '成功';
        stateEl.classList.add('ok');
      } else if (this.#downloadStatus === 'failed') {
        stateEl.textContent = '失败';
        stateEl.classList.add('fail');
      } else if (this.#downloadStatus === 'pending') {
        stateEl.textContent = '等待';
      }
    }

    #renderDOMHighlight() {
      if (!this.#id) return;
      const element = document.querySelector('[data-xh-id="' + this.#id + '"]');
      if (!element) return;
      const isSelected = this.#selected;
      if (isSelected && element.getAttribute('data-xh-highlighted') !== 'true') {
        this.#setStyle(element, { border: '1px solid red', padding: '5px' });
        element.setAttribute('data-xh-highlighted', 'true');
      } else if (!isSelected && element.getAttribute('data-xh-highlighted') === 'true') {
        this.#restoreStyle(element, ['border', 'padding']);
        element.removeAttribute('data-xh-highlighted');
      }
    }

    #setStyle(element, styles) {
      if (!element || !styles) return;

      const backup = {};
      for (const [key, value] of Object.entries(styles)) {
        if (element.style[key]) backup[key] = element.style[key];
        element.style[key] = value;
      }
      element.setAttribute('data-xh-backup', JSON.stringify(backup));
    }

    #restoreStyle(element, keys) {
      if (!element || !keys || !Array.isArray(keys)) return;

      keys.forEach((key) => element.style.removeProperty(key));
      const backup = JSON.parse(element.getAttribute('data-xh-backup') || '{}');
      for (const [key, value] of Object.entries(backup)) {
        element.style[key] = value;
      }
      element.removeAttribute('data-xh-backup');
    }
  }

  class ResourceCollection {
    #items = [];

    replaceAll(items) {
      this.#items = Array.isArray(items) ? items : [];
    }

    clearSelection() {
      this.#items.forEach((resource) => resource.setSelected(false));
    }

    getAll() {
      return this.#items.slice();
    }

    getAt(index) {
      return this.#items[index] || null;
    }

    get count() {
      return this.#items.length;
    }

    getSelected() {
      return this.#items.filter((resource) => resource.selected);
    }

    getFailed() {
      return this.#items.filter((resource) => resource.downloadStatus === 'failed');
    }

    selectMatching(regex) {
      let matched = 0;
      this.#items.forEach((resource) => {
        regex.lastIndex = 0;
        resource.setSelected(regex.test(resource.normalizedUrl));
        if (resource.selected) matched++;
      });
      return matched;
    }

    toggleSelectionAt(index) {
      const resource = this.getAt(index);
      if (!resource) return false;
      resource.toggleSelected();
      return true;
    }
  }

  // ============================================================
  // 页面资源扫描
  // ============================================================
  class PageResourceScanner {
    #lazyAttributes = [
      'data-src',
      'data-original',
      'data-lazy-src',
      'data-original-src',
      'data-url',
      'data-echo',
      'data-lazy',
      'data-img',
      'data-image',
      'data-original-image',
      'data-srcset',
      'data-lazy-srcset'
    ];
    #extractCssUrls(cssText) {
      const out = [];
      if (!cssText) return out;
      const re = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;
      let match;
      while ((match = re.exec(cssText))) {
        const url = match[2];
        if (url) out.push(url);
      }
      return out;
    }

    #parseSrcset(srcset) {
      const out = [];
      if (!srcset) return out;
      const parts = String(srcset).split(',');
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i].trim();
        if (!part) continue;
        const url = part.split(/\s+/)[0];
        if (url) out.push(url);
      }
      return out;
    }

    #addCandidate(rawUrl, sourceType, resources, map, element) {
      const resource = new ResourceItem(rawUrl, sourceType, resources.length);
      const normalizedUrl = resource.normalizedUrl;
      if (!normalizedUrl || map.has(normalizedUrl)) return;

      if (element) element.setAttribute('data-xh-id', resource.id);
      map.set(normalizedUrl, resource);
      resources.push(resource);
    }

    async scan() {
      const map = new Map();
      const resources = [];

      // document.images 提供页面中的 <img> 集合；全 DOM 遍历仍用于背景图和懒加载属性。
      const imageElements = new Set(Array.prototype.slice.call(document.images));
      const elements = document.querySelectorAll('*');
      const ignoreTags = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'HEAD', 'TITLE', 'NOSCRIPT', 'TEMPLATE']);

      for (let idx = 0; idx < elements.length; idx++) {
        const element = elements[idx];
        const tag = element.tagName;
        if (ignoreTags.has(tag)) continue;

        try {
          if (tag === 'IMG' && imageElements.has(element)) {
            const main = element.currentSrc || element.src || element.getAttribute('src') || '';
            if (main) this.#addCandidate(main, 'img', resources, map, element);
          }

          let inlineBg = '';
          try {
            inlineBg = element.style && element.style.backgroundImage ? element.style.backgroundImage : '';
          } catch (e) {}
          if (inlineBg && inlineBg !== 'none' && inlineBg.toLowerCase().indexOf('url(') !== -1) {
            const urls = this.#extractCssUrls(inlineBg);
            for (let i = 0; i < urls.length; i++) {
              this.#addCandidate(urls[i], 'css-inline', resources, map, element);
            }
          }

          let computedBg = '';
          try {
            computedBg = getComputedStyle(element).backgroundImage;
          } catch (e) {}
          if (computedBg && computedBg !== 'none' && computedBg.toLowerCase().indexOf('url(') !== -1) {
            const urls = this.#extractCssUrls(computedBg);
            for (let i = 0; i < urls.length; i++) {
              this.#addCandidate(urls[i], 'css', resources, map, element);
            }
          }

          for (let i = 0; i < this.#lazyAttributes.length; i++) {
            const attr = this.#lazyAttributes[i];
            if (element.hasAttribute && element.hasAttribute(attr)) {
              const value = element.getAttribute(attr);
              if (value) {
                if (attr.indexOf('srcset') !== -1) {
                  const urls = this.#parseSrcset(value);
                  for (let j = 0; j < urls.length; j++) {
                    this.#addCandidate(urls[j], 'lazy-srcset', resources, map, element);
                  }
                } else {
                  this.#addCandidate(value, tag === 'IMG' ? 'lazy-img' : 'lazy', resources, map, element);
                }
              }
            }
          }

          if (tag === 'IMG') {
            const main = element.currentSrc || element.src || element.getAttribute('src') || '';
            const mainUsable = main && !/^(data:|blob:)/i.test(main.trim());
            if (!mainUsable && element.getAttribute('srcset')) {
              const urls = this.#parseSrcset(element.getAttribute('srcset'));
              for (let i = 0; i < urls.length; i++) {
                this.#addCandidate(urls[i], 'srcset', resources, map, element);
              }
            }
          } else if (tag === 'SOURCE') {
            const srcset = element.getAttribute('srcset');
            if (srcset) {
              const urls = this.#parseSrcset(srcset);
              for (let i = 0; i < urls.length; i++) {
                this.#addCandidate(urls[i], 'srcset', resources, map, element);
              }
            }
          }
        } catch (e) {
          addDiagnostic('资源采集', 'DOM 资源提取异常', { result: '跳过' });
        }

        if (idx > 0 && idx % 200 === 0) await yieldToUI();
      }

      return resources;
    }
  }

  // ============================================================
  // 反向推导正则
  // ============================================================
  class RegexDeriver {
    #escapeRegExp(str) {
      return String(str).replace(/[.*+?^${}()|[\]\\]/g, (ch) => {
        if (ch === '|') return '\\x7c';
        return '\\' + ch;
      });
    }

    #detectDatePattern(middles) {
      const nonEmpty = middles.filter((m) => m !== '');
      if (!nonEmpty.length) return null;

      const patterns = [
        { re: /^\d{4}-\d{2}-\d{2}$/, out: '\\d{4}-\\d{2}-\\d{2}' },
        { re: /^\d{4}_\d{2}_\d{2}$/, out: '\\d{4}_\\d{2}_\\d{2}' },
        { re: /^\d{4}\.\d{2}\.\d{2}$/, out: '\\d{4}\\.\\d{2}\\.\\d{2}' }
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


  // ============================================================
  // CRC32 / DOS 时间 / ZIP32
  // ============================================================
  class ZipCompressor {
    #zip32Max = 0xFFFFFFFF;
    #maxEntries = 65535;
    #crcTable = (() => {
      const table = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
          // noinspection JSBitwiseOperatorUsage
          c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        }
        table[n] = c >>> 0;
      }
      return table;
    })();

    #createError(name, message) {
      const error = new Error(message);
      error.name = name;
      return error;
    }

    #crc32(data) {
      let crc = 0xFFFFFFFF;
      for (let i = 0; i < data.length; i++) {
        crc = this.#crcTable[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8);
      }
      return (crc ^ 0xFFFFFFFF) >>> 0;
    }

    #getDosDateTime(date) {
      const year = Math.max(1980, Math.min(2107, date.getFullYear()));
      const month = date.getMonth() + 1;
      const day = date.getDate();
      const hours = date.getHours();
      const minutes = date.getMinutes();
      const seconds = Math.floor(date.getSeconds() / 2);

      const time = (hours << 11) | (minutes << 5) | seconds;
      const dateVal = ((year - 1980) << 9) | (month << 5) | day;
      return { time: time, date: dateVal };
    }

    #createLocalFile(entry, offset, dos, encoder) {
      const nameBytes = encoder.encode(entry.name);
      if (nameBytes.length > 0xFFFF) {
        throw this.#createError('ZipLimitError', 'ZIP 内文件名过长');
      }

      const data = entry.data instanceof Uint8Array
          ? entry.data
          : new Uint8Array(entry.data);
      if (data.length >= this.#zip32Max) {
        throw this.#createError('ZipLimitError', '单个文件超过 ZIP32 大小限制');
      }

      let crc;
      try {
        crc = this.#crc32(data);
      } catch (e) {
        throw this.#createError('ZipError', 'CRC32 计算异常');
      }

      const headerSize = 30 + nameBytes.length;
      if (offset + headerSize + data.length >= this.#zip32Max) {
        throw this.#createError('ZipLimitError', 'ZIP 总大小超过 ZIP32 限制');
      }

      const header = new Uint8Array(headerSize);
      const dv = new DataView(header.buffer);
      dv.setUint32(0, 0x04034b50, true); // Local File Header 签名
      dv.setUint16(4, 20, true);         // version needed
      dv.setUint16(6, 0x0800, true);     // UTF-8 文件名
      dv.setUint16(8, 0, true);          // Store
      dv.setUint16(10, dos.time, true);
      dv.setUint16(12, dos.date, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true);
      dv.setUint32(22, data.length, true);
      dv.setUint16(26, nameBytes.length, true);
      dv.setUint16(28, 0, true);         // extra length
      header.set(nameBytes, 30);

      return {
        header: header,
        data: data,
        nextOffset: offset + headerSize + data.length,
        centralEntry: {
          nameBytes: nameBytes,
          crc: crc,
          size: data.length,
          offset: offset,
          time: dos.time,
          date: dos.date
        }
      };
    }

    async #buildLocalFiles(entries, encoder, dos, onProgress) {
      const chunks = [];
      const central = [];
      let offset = 0;

      for (let i = 0; i < entries.length; i++) {
        const file = this.#createLocalFile(entries[i], offset, dos, encoder);
        chunks.push(file.header, file.data);
        central.push(file.centralEntry);
        offset = file.nextOffset;

        if (onProgress) {
          onProgress(Math.floor(((i + 1) / entries.length) * 100));
        }
        if (i % 5 === 0) {
          await yieldToUI();
        }
      }

      return { chunks: chunks, central: central, offset: offset };
    }

    #createCentralDirectoryHeader(entry) {
      const header = new Uint8Array(46 + entry.nameBytes.length);
      const dv = new DataView(header.buffer);
      dv.setUint32(0, 0x02014b50, true); // Central Directory 签名
      dv.setUint16(4, 20, true);         // version made by
      dv.setUint16(6, 20, true);         // version needed
      dv.setUint16(8, 0x0800, true);     // UTF-8
      dv.setUint16(10, 0, true);         // Store
      dv.setUint16(12, entry.time, true);
      dv.setUint16(14, entry.date, true);
      dv.setUint32(16, entry.crc, true);
      dv.setUint32(20, entry.size, true);
      dv.setUint32(24, entry.size, true);
      dv.setUint16(28, entry.nameBytes.length, true);
      dv.setUint16(30, 0, true);         // extra
      dv.setUint16(32, 0, true);         // comment
      dv.setUint16(34, 0, true);         // disk number start
      dv.setUint16(36, 0, true);         // internal attrs
      dv.setUint32(38, 0, true);         // external attrs
      dv.setUint32(42, entry.offset, true); // local header offset
      header.set(entry.nameBytes, 46);
      return header;
    }

    #buildCentralDirectory(central, chunks, offset) {
      const cdStart = offset;
      for (let i = 0; i < central.length; i++) {
        const entry = central[i];
        const headerSize = 46 + entry.nameBytes.length;
        if (offset + headerSize >= this.#zip32Max) {
          throw this.#createError('ZipLimitError', 'ZIP Central Directory 超过 ZIP32 限制');
        }
        chunks.push(this.#createCentralDirectoryHeader(entry));
        offset += headerSize;
      }

      const cdSize = offset - cdStart;
      if (central.length > this.#maxEntries) {
        throw this.#createError('ZipLimitError', 'ZIP 条目数量超过 ZIP32 限制');
      }
      if (cdStart >= this.#zip32Max || cdSize >= this.#zip32Max) {
        throw this.#createError('ZipLimitError', 'ZIP Central Directory 超过 ZIP32 限制');
      }

      return { cdStart: cdStart, cdSize: cdSize, offset: offset };
    }

    #createEndOfCentralDirectory(entryCount, offset, cdStart, cdSize) {
      const eocdSize = 22;
      if (offset + eocdSize >= this.#zip32Max) {
        throw this.#createError('ZipLimitError', 'ZIP 总大小超过 ZIP32 限制');
      }

      const eocd = new Uint8Array(eocdSize);
      const dv = new DataView(eocd.buffer);
      dv.setUint32(0, 0x06054b50, true);       // EOCD 签名
      dv.setUint16(4, 0, true);                // disk number
      dv.setUint16(6, 0, true);                // CD disk
      dv.setUint16(8, entryCount, true);       // entries on disk
      dv.setUint16(10, entryCount, true);      // total entries
      dv.setUint32(12, cdSize, true);
      dv.setUint32(16, cdStart, true);
      dv.setUint16(20, 0, true);               // comment length
      return eocd;
    }

    /**
     * 生成 ZIP32（Store，不压缩）。
     * entries: [{ name: string, data: Uint8Array }]
     * 返回 Blob。
     */
    async build(entries, onProgress) {
      const encoder = new TextEncoder();
      const dos = this.#getDosDateTime(new Date());
      if (entries.length > this.#maxEntries) {
        throw this.#createError('ZipLimitError', 'ZIP 条目数量超过 ZIP32 限制（65535）');
      }

      const localFiles = await this.#buildLocalFiles(entries, encoder, dos, onProgress);
      const directory = this.#buildCentralDirectory(localFiles.central, localFiles.chunks, localFiles.offset);
      localFiles.chunks.push(this.#createEndOfCentralDirectory(
          localFiles.central.length,
          directory.offset,
          directory.cdStart,
          directory.cdSize
      ));

      if (onProgress) onProgress(100);

      return new Blob(localFiles.chunks, { type: 'application/zip' });
    }
  }

  // ============================================================
  // 下载
  // ============================================================
  class ImageDownloader {
    #sleep(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms));
    }

    #getExtensionFromContentType(contentType) {
      const type = String(contentType || '').split(';')[0].trim().toLowerCase();
      const extensions = {
        'image/jpeg': 'jpg',
        'image/jpg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'image/gif': 'gif',
        'image/avif': 'avif',
        'image/bmp': 'bmp',
        'image/x-icon': 'ico',
        'image/vnd.microsoft.icon': 'ico'
      };
      return extensions[type] || '';
    }

    #getExtensionFromImageData(bytes) {
      if (bytes.length >= 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) return 'jpg';
      if (
          bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 &&
          bytes[2] === 0x4E && bytes[3] === 0x47 && bytes[4] === 0x0D &&
          bytes[5] === 0x0A && bytes[6] === 0x1A && bytes[7] === 0x0A
      ) return 'png';
      if (bytes.length >= 6) {
        const signature = String.fromCharCode.apply(null, bytes.subarray(0, 6));
        if (signature === 'GIF87a' || signature === 'GIF89a') return 'gif';
      }
      if (bytes.length >= 12) {
        const riff = String.fromCharCode.apply(null, bytes.subarray(0, 4));
        const webp = String.fromCharCode.apply(null, bytes.subarray(8, 12));
        if (riff === 'RIFF' && webp === 'WEBP') return 'webp';
        const boxType = String.fromCharCode.apply(null, bytes.subarray(4, 8));
        const brand = String.fromCharCode.apply(null, bytes.subarray(8, 12));
        if (boxType === 'ftyp' && (brand === 'avif' || brand === 'avis')) return 'avif';
      }
      if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4D) return 'bmp';
      if (bytes.length >= 4 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return 'ico';
      return '';
    }

    async #downloadWithRetry(resource, taskErrors) {
      const maxAttempts = MAX_RETRIES + 1;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const controller = new AbortController();
        let timedOut = false;
        let failure = null;
        let buffer = null;
        const timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, FETCH_TIMEOUT);

        try {
          const response = await fetch(resource.originalUrl, {
            method: 'GET',
            signal: controller.signal,
            credentials: 'same-origin',
            cache: 'default'
          });

          if (!response.ok) {
            failure = { httpStatus: response.status };
          } else {
            buffer = await response.arrayBuffer();
            if (!resource.extension) {
              const bytes = new Uint8Array(buffer);
              const ext = this.#getExtensionFromContentType(response.headers.get('Content-Type')) ||
                  this.#getExtensionFromImageData(bytes);
              resource.setDetectedExtension(ext);
              if (!ext) failure = { name: 'UnsupportedImageTypeError' };
            }
          }
        } catch (err) {
          failure = err;
        } finally {
          clearTimeout(timer);
        }

        if (!failure) return { ok: true, buffer: buffer };

        let errorType;
        let httpStatus = null;
        if (timedOut || (failure && failure.name === 'AbortError')) {
          errorType = '下载超时';
        } else if (failure && failure.httpStatus) {
          errorType = 'HTTP 请求失败';
          httpStatus = failure.httpStatus;
        } else if (failure && failure.name === 'UnsupportedImageTypeError') {
          errorType = '不支持或无法识别的图片格式';
        } else if (failure && failure.name === 'TypeError') {
          // 浏览器无法准确区分 CORS 与其他网络错误，不伪造具体原因
          errorType = '网络访问异常';
        } else {
          errorType = '图片数据读取异常';
        }

        const isLast = attempt === maxAttempts - 1;
        taskErrors.push({
          time: new Date().toISOString(),
          stage: '下载',
          url: resource.normalizedUrl,
          type: errorType,
          httpStatus: httpStatus,
          retryCount: attempt,
          result: isLast ? '失败' : '将重试'
        });

        if (isLast) {
          return {
            ok: false,
            errorType: errorType,
            httpStatus: httpStatus,
            attempts: attempt + 1
          };
        }

        await this.#sleep(500 * (attempt + 1));
      }

      return { ok: false, errorType: '未知错误', attempts: maxAttempts };
    }

    async #runPool(items, limit, worker) {
      let next = 0;
      const count = Math.min(Math.max(1, limit), items.length);
      const workers = [];

      for (let w = 0; w < count; w++) {
        workers.push((async () => {
          while (true) {
            const i = next++;
            if (i >= items.length) break;
            await worker(items[i], i);
          }
        })());
      }

      await Promise.all(workers);
    }

    async download(resources, concurrency, onProgress) {
      const taskErrors = state.diagnostics.slice();
      const results = new Array(resources.length);
      let successCount = 0;
      let failCount = 0;
      let done = 0;

      await this.#runPool(resources, concurrency, async (resource, index) => {
        const result = await this.#downloadWithRetry(resource, taskErrors);
        results[index] = result;
        if (result.ok) successCount++;
        else failCount++;

        done++;
        if (onProgress) {
          onProgress({
            resource: resource,
            result: result,
            done: done,
            total: resources.length,
            successCount: successCount,
            failCount: failCount
          });
        }
      });

      return {
        results: results,
        errors: taskErrors,
        successCount: successCount,
        failCount: failCount
      };
    }
  }

  // ============================================================
  // 悬浮球拖拽与位置记忆
  // ============================================================
  class FloatingBall {
    #element;
    #dragState = null;
    #listeners = new Map();

    #createElement() {
      const element = document.createElement('div');
      element.className = 'ball';
      element.id = 'mz-ball';
      element.title = '漫画图片打包';
      element.textContent = '图';
      return element;
    }

    constructor() {
      this.#element = this.#createElement();

      this.#element.addEventListener('pointerdown', this.#onPointerDown.bind(this));
      window.addEventListener('pointermove', this.#onPointerMove.bind(this));
      window.addEventListener('pointerup', this.#onPointerUp.bind(this));
      window.addEventListener('pointercancel', this.#onPointerCancel.bind(this));
      window.addEventListener('resize', this.#onResize.bind(this));
      this.#loadPosition();
    }

    get element() {
      return this.#element;
    }

    on(eventName, listener) {
      if (typeof listener !== 'function') {
        throw new TypeError('事件监听器必须是函数');
      }
      if (!this.#listeners.has(eventName)) this.#listeners.set(eventName, new Set());
      this.#listeners.get(eventName).add(listener);
      return this;
    }

    #clamp(value, min, max) {
      if (max < min) max = min;
      return Math.min(max, Math.max(min, value));
    }

    #emit(eventName, detail) {
      const listeners = this.#listeners.get(eventName);
      if (!listeners) return;
      const event = { type: eventName, target: this, detail: detail };
      Array.from(listeners).forEach((listener) => listener(event));
    }

    #setPosition(left, top) {
      this.#element.style.left = left + 'px';
      this.#element.style.top = top + 'px';
    }

    #loadPosition() {
      const raw = lsGet(BALL_POS_KEY, null);
      let left = null;
      let top = null;

      if (raw) {
        try {
          const pos = JSON.parse(raw);
          if (typeof pos.left === 'number' && typeof pos.top === 'number') {
            left = pos.left;
            top = pos.top;
          }
        } catch (e) {}
      }

      if (left == null || top == null) {
        left = Math.max(0, window.innerWidth - BALL_SIZE - 12);
        top = Math.max(0, Math.min(160, window.innerHeight - BALL_SIZE - 12));
      }

      left = this.#clamp(left, 0, Math.max(0, window.innerWidth - BALL_SIZE));
      top = this.#clamp(top, 0, Math.max(0, window.innerHeight - BALL_SIZE));
      this.#setPosition(left, top);
    }

    #savePosition() {
      const rect = this.#element.getBoundingClientRect();
      const left = this.#clamp(rect.left, 0, Math.max(0, window.innerWidth - BALL_SIZE));
      const top = this.#clamp(rect.top, 0, Math.max(0, window.innerHeight - BALL_SIZE));
      lsSet(BALL_POS_KEY, JSON.stringify({ left: left, top: top }));
    }

    #snapToEdge() {
      const rect = this.#element.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let left = rect.left;
      let top = rect.top;
      const snap = 24;

      if (left < snap) left = 0;
      else if (left + BALL_SIZE > vw - snap) left = vw - BALL_SIZE;

      if (top < snap) top = 0;
      else if (top + BALL_SIZE > vh - snap) top = vh - BALL_SIZE;

      left = this.#clamp(left, 0, Math.max(0, vw - BALL_SIZE));
      top = this.#clamp(top, 0, Math.max(0, vh - BALL_SIZE));
      this.#setPosition(left, top);
    }

    #onPointerDown(e) {
      if (e.button != null && e.button !== 0) return;
      const rect = this.#element.getBoundingClientRect();
      this.#dragState = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        left: rect.left,
        top: rect.top,
        moved: false
      };
      try {
        this.#element.setPointerCapture(e.pointerId);
      } catch (err) {}
      e.preventDefault();
    }

    #onPointerMove(e) {
      const dragState = this.#dragState;
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      const dx = e.clientX - dragState.startX;
      const dy = e.clientY - dragState.startY;

      if (!dragState.moved && (Math.abs(dx) > 5 || Math.abs(dy) > 5)) {
        dragState.moved = true;
      }
      if (!dragState.moved) return;

      const left = this.#clamp(
          dragState.left + dx,
          0,
          Math.max(0, window.innerWidth - BALL_SIZE)
      );
      const top = this.#clamp(
          dragState.top + dy,
          0,
          Math.max(0, window.innerHeight - BALL_SIZE)
      );
      this.#setPosition(left, top);
    }

    #onPointerUp(e) {
      const dragState = this.#dragState;
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      try {
        this.#element.releasePointerCapture(e.pointerId);
      } catch (err) {}
      this.#dragState = null;

      if (dragState.moved) {
        this.#snapToEdge();
        this.#savePosition();
        const rect = this.#element.getBoundingClientRect();
        this.#emit('dragend', { left: rect.left, top: rect.top });
      } else {
        this.#emit('click');
      }
    }

    #onPointerCancel(e) {
      if (!this.#dragState || e.pointerId !== this.#dragState.pointerId) return;
      try {
        this.#element.releasePointerCapture(e.pointerId);
      } catch (err) {}
      this.#dragState = null;
    }

    #onResize() {
      const rect = this.#element.getBoundingClientRect();
      const left = this.#clamp(rect.left, 0, Math.max(0, window.innerWidth - BALL_SIZE));
      const top = this.#clamp(rect.top, 0, Math.max(0, window.innerHeight - BALL_SIZE));
      this.#setPosition(left, top);
    }
  }

  // ============================================================
  // 界面模板与样式
  // ============================================================
  class MainPanelStatus {
    #element;
    #refs;

    constructor() {
      this.#element = this.#createElement();
      this.#refs = {
        total: this.#element.querySelector('#mz-total'),
        selected: this.#element.querySelector('#mz-selected'),
        progress: this.#element.querySelector('#mz-progress'),
        failures: this.#element.querySelector('#mz-fail'),
        pack: this.#element.querySelector('#mz-pack'),
        message: this.#element.querySelector('#mz-status')
      };
    }

    get element() {
      return this.#element;
    }

    setStatus(text, isError) {
      this.#refs.message.textContent = text;
      this.#refs.message.classList.toggle('error', !!isError);
    }

    setResourceStats(total, selected, failures) {
      this.#refs.total.textContent = '总数：' + total;
      this.#refs.selected.textContent = '已选：' + selected;
      this.#refs.failures.textContent = '失败：' + failures;
    }

    setDownloadProgress(done, total) {
      this.#refs.progress.textContent = '下载进度：已下载 ' + done + '/' + total;
    }

    setPackProgress(status, percent) {
      let text = '打包进度：等待';
      if (status === 'packing') {
        text = '打包进度：打包中 ' + percent + '%';
      } else if (status === 'complete') {
        text = '打包进度：100%';
      } else if (status === 'failed') {
        text = '打包进度：失败';
      }
      this.#refs.pack.textContent = text;
    }

    #createElement() {
      const container = document.createElement('div');
      container.className = 'panel-status';
      container.innerHTML = `
        <div class="stats">
          <span id="mz-total">总数：0</span>
          <span id="mz-selected">已选：0</span>
          <span id="mz-progress">下载进度：等待</span>
          <span id="mz-fail">失败：0</span>
          <span id="mz-pack">打包进度：等待</span>
        </div>
        <div id="mz-status" class="status">尚未加载资源，请点击重新加载。</div>
      `.trim();
      return container;
    }
  }

  class MainPanelFooter {
    #element;
    #refs;
    #listeners = new Map();

    constructor(statusElement) {
      this.#element = this.#createElement();
      this.#refs = {
        concurrencySelect: this.#element.querySelector('#mz-concurrency'),
        reloadButton: this.#element.querySelector('#mz-reload'),
        downloadButton: this.#element.querySelector('#mz-download'),
        retryFailedButton: this.#element.querySelector('#mz-retry-failed'),
        downloadArea: this.#element.querySelector('#mz-download-area')
      };
      this.#refs.downloadArea.before(statusElement);
      this.#element.addEventListener('click', this.#onClick.bind(this));
    }

    get element() {
      return this.#element;
    }

    getConcurrency() {
      let concurrency = parseInt(this.#refs.concurrencySelect.value, 10);
      if (isNaN(concurrency)) concurrency = 3;
      return Math.min(5, Math.max(1, concurrency));
    }

    setDownloading(downloading) {
      this.#refs.downloadButton.disabled = downloading;
      this.setReloadDisabled(downloading);
    }

    setReloadDisabled(disabled) {
      this.#refs.reloadButton.disabled = disabled;
    }

    setFailedCount(count, downloading) {
      this.#refs.retryFailedButton.disabled = downloading || count === 0;
      this.#refs.retryFailedButton.textContent = count > 0
          ? '重试失败(' + count + ')'
          : '重试失败';
    }

    renderDownloadLink(url, name) {
      this.#refs.downloadArea.innerHTML = '';

      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.textContent = '下载 ZIP：' + name;
      link.className = 'download-link';
      this.#refs.downloadArea.appendChild(link);

      try {
        link.click();
      } catch (e) {}
    }

    on(eventName, listener) {
      if (typeof listener !== 'function') {
        throw new TypeError('事件监听器必须是函数');
      }
      if (!this.#listeners.has(eventName)) this.#listeners.set(eventName, new Set());
      this.#listeners.get(eventName).add(listener);
      return this;
    }

    #createElement() {
      const container = document.createElement('div');
      container.innerHTML = `
        <div class="bottom">
          <div class="btn-grid">
            <button id="mz-reload" class="btn" type="button">重新加载</button>
            <button id="mz-download" class="btn" type="button">下载图片</button>
            <label class="concurrency-label">并发
              <select id="mz-concurrency" style="padding: 6px">
                <option value="1">1</option>
                <option value="3" selected>3</option>
                <option value="5">5</option>
              </select>
            </label>
            <button id="mz-retry-failed" class="btn" type="button" disabled>重试失败</button>
          </div>
          <div id="mz-download-area" class="download-area"></div>
        </div>
      `.trim();
      return container.firstElementChild;
    }

    #emit(eventName) {
      const listeners = this.#listeners.get(eventName);
      if (!listeners) return;
      const event = { type: eventName, target: this, detail: undefined };
      Array.from(listeners).forEach((listener) => listener(event));
    }

    #onClick(event) {
      const button = event.target.closest && event.target.closest('button');
      if (!button || !this.#element.contains(button)) return;

      if (button.id === 'mz-reload') this.#emit('reload');
      else if (button.id === 'mz-download') this.#emit('download');
      else if (button.id === 'mz-retry-failed') this.#emit('retryFailed');
    }
  }

  class MainPanelHeader {
    #element;
    #regexInput;
    #listeners = new Map();

    constructor() {
      this.#element = this.#createElement();
      this.#regexInput = this.#element.querySelector('#mz-regex');
      this.#element.addEventListener('click', this.#onClick.bind(this));

      const savedRegex = lsGet(REGEX_KEY_PREFIX + getOrigin(), null);
      this.setRegex(savedRegex != null ? savedRegex : '.*');
    }

    get element() {
      return this.#element;
    }

    getRegex() {
      return this.#regexInput.value;
    }

    setRegex(value) {
      this.#regexInput.value = String(value == null ? '' : value);
    }

    on(eventName, listener) {
      if (typeof listener !== 'function') {
        throw new TypeError('事件监听器必须是函数');
      }
      if (!this.#listeners.has(eventName)) this.#listeners.set(eventName, new Set());
      this.#listeners.get(eventName).add(listener);
      return this;
    }

    #createElement() {
      const container = document.createElement('div');
      container.innerHTML = `
        <div class="top">
          <input id="mz-regex" class="regex-input" type="text" spellcheck="false" placeholder="正则表达式，默认 .*" />
          <div class="btn-row">
            <button id="mz-match" class="btn" type="button">正向匹配</button>
            <button id="mz-reverse" class="btn" type="button">反向推导</button>
            <button id="mz-save" class="btn" type="button">保存配置</button>
            <button id="mz-close" class="btn" type="button">关闭窗口</button>
          </div>
        </div>
      `.trim();
      return container.firstElementChild;
    }

    #emit(eventName, detail) {
      const listeners = this.#listeners.get(eventName);
      if (!listeners) return;
      const event = { type: eventName, target: this, detail: detail };
      Array.from(listeners).forEach((listener) => listener(event));
    }

    #onClick(event) {
      const button = event.target.closest && event.target.closest('button');
      if (!button || !this.#element.contains(button)) return;

      const detail = { regex: this.getRegex() };
      if (button.id === 'mz-match') this.#emit('positiveMatch', detail);
      else if (button.id === 'mz-reverse') this.#emit('reverseDerive', detail);
      else if (button.id === 'mz-close') this.#emit('close');
      else if (button.id === 'mz-save') this.#emit('saveRegex', detail);
    }
  }

  class ResourceList {
    #element;
    #list;
    #listeners = new Map();

    constructor() {
      this.#element = this.#createElement();
      this.#list = this.#element.querySelector('.list');
      this.#element.addEventListener('click', this.#onClick.bind(this));
    }

    get element() {
      return this.#element;
    }

    render(resources) {
      resources = Array.isArray(resources) ? resources : [];
      this.#list.innerHTML = '';

      if (resources.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty';
        empty.textContent = '尚未加载资源，请点击重新加载。';
        this.#list.appendChild(empty);
      } else {
        const fragment = document.createDocumentFragment();
        for (let i = 0; i < resources.length; i++) {
          fragment.appendChild(resources[i].createElement());
        }
        this.#list.appendChild(fragment);
      }
    }

    on(eventName, listener) {
      if (typeof listener !== 'function') {
        throw new TypeError('事件监听器必须是函数');
      }
      if (!this.#listeners.has(eventName)) this.#listeners.set(eventName, new Set());
      this.#listeners.get(eventName).add(listener);
      return this;
    }

    #createElement() {
      const container = document.createElement('div');
      container.innerHTML = `
        <div class="list-wrap">
          <div class="list"></div>
        </div>
      `.trim();
      return container.firstElementChild;
    }

    #emit(eventName, detail) {
      const listeners = this.#listeners.get(eventName);
      if (!listeners) return;
      const event = { type: eventName, target: this, detail: detail };
      Array.from(listeners).forEach((listener) => listener(event));
    }

    #onClick(event) {
      const target = event.target;
      if (!target || !target.closest) return;

      if (target.closest('button')) return;

      const item = target.closest('.item');
      if (!item || !this.#element.contains(item)) return;
      const index = Number(item.dataset.id);
      if (!Number.isInteger(index) || index < 0) return;
      this.#emit('resourceToggle', { index: index });
    }
  }

  class MainPanel {
    #element;
    #header;
    #footer;
    #statusBar;
    #resourceList;
    #downloader;
    #resources = new ResourceCollection();
    #resourceScanner = new PageResourceScanner();
    #regexDeriver = new RegexDeriver();
    #zipCompressor = new ZipCompressor();
    #downloading = false;

    constructor(downloader) {
      this.#downloader = downloader;
      this.#element = this.#createContainer();
      this.#createComponents();
      this.#bindEvents();
      this.#resourceList.render(this.#resources.getAll());
      this.#updateStats();
    }

    #createContainer() {
      const container = document.createElement('div');
      container.innerHTML = `
        <div class="panel hidden" id="mz-panel">
          <div class="middle">
          </div>
        </div>
      `.trim();
      return container.firstElementChild;
    }

    #createComponents() {
      this.#header = new MainPanelHeader();
      this.#statusBar = new MainPanelStatus();
      this.#footer = new MainPanelFooter(this.#statusBar.element);
      this.#resourceList = new ResourceList();

      this.#element.prepend(this.#header.element);
      this.#element.querySelector('.middle').appendChild(this.#resourceList.element);
      this.#element.appendChild(this.#footer.element);
    }

    #bindEvents() {
      this.#resourceList.on('resourceToggle', (event) => {
        if (this.#resources.toggleSelectionAt(event.detail.index)) this.#updateStats();
      });
      this.#element.addEventListener('click', this.#onClick.bind(this));

      this.#header.on('positiveMatch', (event) => this.#match(event.detail.regex));
      this.#header.on('reverseDerive', () => this.#reverseDerive());
      this.#header.on('saveRegex', (event) => this.#saveRegex(event.detail.regex));
      this.#header.on('close', () => this.toggle());

      this.#footer.on('reload', () => this.#reloadResources());
      this.#footer.on('download', () => this.#downloadSelected());
      this.#footer.on('retryFailed', () => this.#retryFailed());
    }

    get element() {
      return this.#element;
    }

    #setStatus(text, isError) {
      this.#statusBar.setStatus(text, isError);
    }

    #saveRegex(regex) {
      const key = REGEX_KEY_PREFIX + getOrigin();
      if (lsSet(key, regex)) {
        this.#setStatus('正则表达式已保存');
      } else {
        addDiagnostic('配置', 'localStorage 写入异常', { result: '失败' });
        this.#setStatus('保存失败：localStorage 不可用', true);
      }
    }

    #setDownloading(downloading) {
      this.#downloading = downloading;
      this.#footer.setDownloading(downloading);
      this.#updateStats();
    }

    #updateStats() {
      const failed = this.#resources.getFailed().length;
      this.#statusBar.setResourceStats(
          this.#resources.count,
          this.#resources.getSelected().length,
          failed
      );
      this.#footer.setFailedCount(failed, this.#downloading);
    }

    toggle() {
      this.#element.classList.toggle('hidden');
    }

    cleanup() {
      if (state.lastZipUrl) {
        try {
          URL.revokeObjectURL(state.lastZipUrl);
        } catch (e) {}
        state.lastZipUrl = null;
      }
    }

    #onClick(event) {
      const target = event.target;
      if (!target || !target.closest) return;

      const retryButton = target.closest('.retry-btn');
      if (retryButton && this.#element.contains(retryButton)) {
        const index = Number(retryButton.dataset.retryIndex);
        if (!isNaN(index)) this.#retrySingle(index);
      }
    }

    #match(regex) {
      if (this.#downloading) {
        this.#setStatus('下载任务进行中，请稍候', true);
        return;
      }

      let re;
      try {
        re = new RegExp('^(?:' + regex + ')$');
      } catch (err) {
        addDiagnostic('正则筛选', '正则表达式异常', { result: '失败' });
        this.#setStatus(
            '正则表达式无效：' + (err && err.message ? err.message : '语法错误'),
            true
        );
        return;
      }

      const matched = this.#resources.selectMatching(re);
      this.#updateStats();
      this.#setStatus('正向匹配完成，选中 ' + matched + ' 张图片');
    }

    #reverseDerive() {
      const selected = this.#resources.getSelected();
      if (!selected.length) {
        this.#setStatus('请先选择图片，再进行反向推导', true);
        return;
      }

      try {
        this.#header.setRegex(this.#regexDeriver.derive(selected.map((resource) => resource.normalizedUrl)));
        this.#setStatus('已生成正则并回填输入框，请点击正向匹配');
      } catch (err) {
        addDiagnostic('正则筛选', '反向推导异常', { result: '失败' });
        this.#setStatus(
            '反向推导失败：' + (err && err.message ? err.message : '未知错误'),
            true
        );
      }
    }

    async #reloadResources() {
      if (this.#downloading) {
        this.#setStatus('下载任务进行中，请稍候', true);
        return;
      }

      this.#setStatus('正在扫描当前页面已存在的图片资源...');
      this.#footer.setReloadDisabled(true);
      try {
        await yieldToUI();
        this.#resources.clearSelection();
        this.#updateStats();
        this.#resources.replaceAll(await this.#resourceScanner.scan());
        this.#resourceList.render(this.#resources.getAll());
        this.#updateStats();
        this.#setStatus(
            '已重新加载，资源池共 ' + this.#resources.count +
            ' 张图片。请点击正向匹配进行筛选。'
        );
      } catch (err) {
        addDiagnostic('资源采集', '页面扫描异常', { result: '失败' });
        this.#setStatus(
            '采集失败：' + (err && err.message ? err.message : '未知错误'),
            true
        );
      } finally {
        this.#footer.setReloadDisabled(this.#downloading);
      }
    }

    #buildErrorLog(info) {
      const lines = [];
      lines.push('漫画图片批量下载错误日志');
      lines.push('========================');
      lines.push('任务开始时间: ' + info.startTime.toISOString());
      lines.push('任务结束时间: ' + info.endTime.toISOString());
      lines.push('网站 origin: ' + info.origin);
      lines.push('资源池总数: ' + info.poolTotal);
      lines.push('用户选中数量: ' + info.selectedCount);
      lines.push('下载成功数量: ' + info.successCount);
      lines.push('下载失败数量: ' + info.failCount);
      lines.push('ZIP 内图片数量: ' + info.zipImageCount);
      lines.push('');
      lines.push('错误记录:');

      if (!info.errors || info.errors.length === 0) {
        lines.push('无错误记录');
      } else {
        for (let i = 0; i < info.errors.length; i++) {
          const error = info.errors[i];
          let line = '[' + (error.time || '') + '] 阶段=' + (error.stage || '') +
              ' | URL=' + (error.url || '(无)') +
              ' | 类型=' + (error.type || '');

          if (error.httpStatus != null) line += ' | HTTP状态=' + error.httpStatus;
          if (error.retryCount != null) line += ' | 重试次数=' + error.retryCount;
          line += ' | 结果=' + (error.result || '');
          lines.push(line);
        }
      }

      lines.push('');
      lines.push('说明: 日志仅使用标准化 URL（已去除 query 和 hash），不记录 Cookie、Token 等敏感信息。');
      return lines.join('\n');
    }

    async #downloadSelected() {
      if (this.#downloading) return;
      const selected = this.#resources.getSelected();
      if (!selected.length) {
        this.#setStatus('请先选择要下载的图片', true);
        return;
      }
      await this.#runDownloadTask(selected);
    }

    async #retryFailed() {
      if (this.#downloading) return;
      const failed = this.#resources.getFailed();
      if (!failed.length) {
        this.#setStatus('没有失败项目', true);
        return;
      }
      await this.#runDownloadTask(failed);
    }

    async #retrySingle(index) {
      if (this.#downloading) return;
      const resource = this.#resources.getAt(index);
      if (!resource) return;
      if (resource.downloadStatus !== 'failed') {
        this.#setStatus('该图片当前不是失败状态', true);
        return;
      }
      await this.#runDownloadTask([resource]);
    }

    async #runDownloadTask(resources) {
      if (this.#downloading) return;
      if (!resources.length) {
        this.#setStatus('没有可下载的图片', true);
        return;
      }

      this.#setDownloading(true);
      const startTime = new Date();
      const total = resources.length;
      for (let i = 0; i < total; i++) {
        resources[i].setDownloadStatus('pending');
      }

      this.#setStatus('开始下载 ' + total + ' 张图片...');
      this.#statusBar.setDownloadProgress(0, total);
      this.#statusBar.setPackProgress('waiting');
      this.#resourceList.render(this.#resources.getAll());
      this.#updateStats();

      try {
        const downloadResult = await this.#downloader.download(
            resources,
            this.#footer.getConcurrency(),
            (progress) => {
              const resource = progress.resource;
              if (progress.result.ok) {
                resource.setDownloadStatus('success');
              } else {
                resource.setDownloadStatus('failed');
              }
              this.#statusBar.setDownloadProgress(progress.done, progress.total);
              this.#updateStats();
            }
        );

        const successItems = [];
        for (let i = 0; i < resources.length; i++) {
          if (resources[i].downloadStatus === 'success' && downloadResult.results[i].buffer) {
            successItems.push({
              resource: resources[i],
              data: new Uint8Array(downloadResult.results[i].buffer)
            });
          }
        }

        const logText = this.#buildErrorLog({
          startTime: startTime,
          endTime: new Date(),
          origin: getOrigin(),
          poolTotal: this.#resources.count,
          selectedCount: total,
          successCount: downloadResult.successCount,
          failCount: downloadResult.failCount,
          zipImageCount: successItems.length,
          errors: downloadResult.errors
        });

        this.#setStatus('正在生成 ZIP...');
        const entries = successItems.map((item, index) => ({
          name: String(index + 1).padStart(3, '0') + '.' + item.resource.extension,
          data: item.data
        }));
        entries.push({
          name: 'error_log.txt',
          data: new TextEncoder().encode(logText)
        });

        const zipBlob = await this.#zipCompressor.build(
            entries,
            (percent) => this.#statusBar.setPackProgress('packing', percent)
        );
        this.#statusBar.setPackProgress('complete');

        const zipName = 'manga_' + randomString(8) + '.zip';
        this.#setDownloadLink(URL.createObjectURL(zipBlob), zipName);
        this.#setStatus(
            '完成：成功 ' + downloadResult.successCount + ' 张，失败 ' +
            downloadResult.failCount + ' 张。ZIP 已生成。'
        );
      } catch (err) {
        if (err && err.name === 'ZipLimitError') {
          addDiagnostic('ZIP 打包', 'ZIP32 容量限制异常', { result: '失败' });
          this.#setStatus(
              'ZIP32 容量超限：' + (err.message || '') +
              '。请减少图片数量后分批下载。',
              true
          );
        } else {
          addDiagnostic('ZIP 打包', 'ZIP 生成异常', { result: '失败' });
          this.#setStatus('打包失败：' + (err && err.message ? err.message : '未知错误'), true);
        }
        this.#statusBar.setPackProgress('failed');
      } finally {
        this.#setDownloading(false);
        this.#resourceList.render(this.#resources.getAll());
        this.#updateStats();
      }
    }

    #setDownloadLink(url, name) {
      if (state.lastZipUrl) {
        try {
          URL.revokeObjectURL(state.lastZipUrl);
        } catch (e) {}
      }
      state.lastZipUrl = url;
      this.#footer.renderDownloadLink(url, name);
    }
  }

  const CSS_TEXT = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .wrap {
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      color: #222;
      font: 13px Arial, sans-serif;
      pointer-events: none;
    }
    .ball {
      position: fixed;
      z-index: 2;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 52px;
      height: 52px;
      border: 1px solid #e2e8f0;
      border-radius: 50%;
      box-shadow: 0 12px 40px rgba(0, 0, 0, 0.18), 0 4px 12px rgba(0, 0, 0, 0.08);
      background: #fff;
      color: #222;
      cursor: pointer;
      pointer-events: auto;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }
    .panel {
      position: fixed;
      z-index: 3;
      top: 50%;
      left: 50%;
      display: flex;
      flex-direction: column;
      width: min(460px, calc(100vw - 16px));
      height: min(600px, calc(100vh - 24px));
      max-height: calc(100vh - 24px);
      transform: translate(-50%, -50%);
      overflow: hidden;     
      border: 1px solid #e2e8f0;
      box-shadow: 0 12px 40px rgba(0, 0, 0, 0.18), 0 4px 12px rgba(0, 0, 0, 0.08);     
      background: #fff;
      pointer-events: auto;
    }
    .panel.hidden { display: none !important; }
    .top, .bottom { flex: 0 0 auto; padding: 8px; }
    .top { border-bottom: 1px solid #ddd; }
    .regex-input {
      width: 100%;
      min-width: 0;
      padding: 7px;
      border: 1px solid #aaa;
      font: inherit;
    }
    .btn-row, .btn-grid { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .btn-row { margin-top: 6px; }
    .btn-grid { margin-bottom: 6px; }
    .btn {
      padding: 6px 9px;
      border: 1px solid #999;
      background: #fff;
      color: #222;
      font: inherit;
      cursor: pointer;
      white-space: nowrap;
    }
    .btn:disabled { opacity: .55; cursor: not-allowed; }
    .middle { display: flex; flex: 1; min-height: 0; flex-direction: column; }
    .list-wrap {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch;
    }
    .list { min-height: 100%; }
    .empty { padding: 24px 12px; color: #777; text-align: center; }
    .item {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 5px 8px;
      border-bottom: 1px solid #eee;
      font-size: 12px;
      cursor: pointer;
      user-select: none;
      -webkit-user-select: none;
    }
    .item.selected { background: #eee; }
    .item .check {
      display: flex;
      flex: 0 0 16px;
      align-items: center;
      justify-content: center;
      width: 16px;
      height: 16px;
      border: 1px solid #888;
    }
    .item.selected .check { background: #ddd; }
    .item .idx { flex: 0 0 36px; color: #777; text-align: right; }
    .item .thumbnail {
      flex: 0 0 44px;
      width: 44px;
      height: 56px;
      object-fit: contain;
      background: #f5f5f5;
    }
    .item .item-details { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 3px; }
    .item .url { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .item .dimensions { color: #777; font-size: 10px; white-space: nowrap; }
    .item .tag, .item .state { flex: 0 0 auto; font-size: 10px; }
    .item .tag { max-width: 70px; overflow: hidden; padding: 1px 4px; background: #eee; text-overflow: ellipsis; white-space: nowrap; }
    .item .state { color: #777; }
    .item .state.ok { color: #28702b; }
    .item .state.fail, .status.error { color: #b22; }
    .item .retry-btn {
      flex: 0 0 auto;
      padding: 2px 6px;
      border: 1px solid #999;
      background: #fff;
      cursor: pointer;
    }
    .bottom { border-top: 1px solid #ddd; }
    .concurrency-label { display: inline-flex; align-items: center; gap: 4px; color: #555; font-size: 12px; }
    .concurrency-label select { padding: 3px 4px; border: 1px solid #aaa; background: #fff; }
    .stats { display: flex; flex-wrap: wrap; gap: 4px 10px; margin-top: 2px; color: #444; font-size: 12px; }
    .status { min-height: 18px; margin-top: 6px; color: #333; font-size: 12px; line-height: 1.4; word-break: break-word; }
    .download-area { min-height: 0; margin-top: 6px; font-size: 12px; }
    .download-link { display: inline-block; padding: 2px 0; color: #333; text-decoration: underline; word-break: break-all; }
    @media (max-width: 640px) {
      .panel {
        width: calc(100vw - 12px);
        height: min(72vh, 600px);
        max-height: calc(100vh - 12px);
      }
      .regex-input { font-size: 16px; }
      .btn { padding: 8px; }
    }
  `;

  // ============================================================
  // 初始化
  // ============================================================
  function init() {
    const floatingBall = new FloatingBall();
    const mainPanel = new MainPanel(new ImageDownloader());

    const host = document.createElement('div');
    host.id = SCRIPT_ID + '-host';
    host.style.cssText =
        'all: initial; position: fixed; left: 0; top: 0; width: 0; height: 0;' +
        ' z-index: 2147483647; pointer-events: none;';
    (document.body || document.documentElement).appendChild(host);

    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS_TEXT;
    shadow.appendChild(style);

    const wrap = document.createElement('div');
    wrap.className = 'wrap';
    wrap.prepend(floatingBall.element);
    wrap.appendChild(mainPanel.element);
    shadow.appendChild(wrap);

    floatingBall.on('click', () => mainPanel.toggle());
    window.addEventListener('pagehide', () => mainPanel.cleanup());

    // 重要：初始化阶段不扫描 DOM，不建立资源池
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
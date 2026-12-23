// ==UserScript==
// @name         漫画图片批量提取打包
// @namespace    https://example.local/manga-zip-helper
// @version      2.4.0
// @description  手动采集当前页面已加载图片，正则筛选，批量下载并打包为包含 error_log.txt 的 ZIP（ZIP32/Store/CRC32 手写实现）
// @author       -
// @match        *://*/*
// @grant        none
// @run-at       document-idle
// @noframes
// @license      MIT
// @downloadURL https://update.greasyfork.org/scripts/611632/%E6%BC%AB%E7%94%BB%E5%9B%BE%E7%89%87%E6%89%B9%E9%87%8F%E6%8F%90%E5%8F%96%E6%89%93%E5%8C%85.user.js
// @updateURL https://update.greasyfork.org/scripts/611632/%E6%BC%AB%E7%94%BB%E5%9B%BE%E7%89%87%E6%89%B9%E9%87%8F%E6%8F%90%E5%8F%96%E6%89%93%E5%8C%85.meta.js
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

  class TokenType {
  }

  const TokenTypes = Object.freeze({
    FUN: new TokenType(),
    STR: new TokenType(),
    VAR: new TokenType(),
    LPAREN: new TokenType(),
    RPAREN: new TokenType()
  });

  class Token {
    /**
     * @param {TokenType} type 词法单元类型。
     * @param {string|null} value 词法单元值。
     * @param {number} position 词法单元在源表达式中的起始位置。
     */
    constructor(type, value, position) {
      this.type = type;
      this.value = value;
      this.position = position;
    }
  }

  class FunctionDef {
    /**
     * @param {string} name 函数名。
     * @param {Function} body 按参数顺序执行的函数回调。
     * @param {number} arity 函数需要的参数数量；默认取回调的参数数量。
     */
    constructor(name, body, arity = body.length) {
      this.name = name;
      this.arity = arity;
      this.body = body;
    }
  }

  class FunctionObj {
    /**
     * @param {FunctionDef} fn 函数定义。
     * @param {Function[]} args 函数绑定的参数。
     * @param {boolean} isVar 是否是变量。
     */
    constructor(fn, args = [], isVar = false) {
      this.fn = fn;
      this.args = args;
      this.isVar = isVar;
    }
  }

  class Tokenizer {
    /**
     * @param {string} source 待读取的表达式。
     * @param {Record<string, FunctionDef>} functions 函数注册表。
     */
    constructor(source, functions) {
      this.#source = source;
      this.#functions = functions;
      this.#position = 0;
    }

    /** @type {string} */
    #source;
    /** @type {Record<string, FunctionDef>} */
    #functions;
    /** @type {number} */
    #position;
    /** @type {Token|null|undefined} */
    #peekedToken;

    /** @returns {Token|null} 下一个词法单元；若已到末尾则返回 null。 */
    peek() {
      if (this.#peekedToken === undefined) this.#peekedToken = this.#readToken();
      return this.#peekedToken;
    }

    /** @returns {boolean} 是否仍有未读取的词法单元。 */
    hasNext() {
      return this.peek() !== null;
    }

    /** @returns {Token|null} 读取并返回下一个词法单元。 */
    next() {
      const token = this.peek();
      this.#peekedToken = undefined;
      return token;
    }

    /** 从表达式读取下一个词法单元。 */
    #readToken() {
      while (this.#position < this.#source.length && /\s/.test(this.#source[this.#position])) {
        this.#position++;
      }
      if (this.#position >= this.#source.length) return null;

      const position = this.#position;
      const character = this.#source[this.#position++];
      if (character === '(') return new Token(TokenTypes.LPAREN, null, position);
      if (character === ')') return new Token(TokenTypes.RPAREN, null, position);

      if (character === '@') {
        const delimiter = this.#source[this.#position++];
        if (delimiter === undefined) throw new SyntaxError(`位置 ${position} 的原始字符串缺少分隔符`);
        const start = this.#position;
        while (this.#position < this.#source.length && this.#source[this.#position] !== delimiter) {
          this.#position++;
        }
        if (this.#position >= this.#source.length) {
          throw new SyntaxError(`位置 ${position} 的原始字符串未闭合，结束分隔符为 ${delimiter}`);
        }
        const value = this.#source.slice(start, this.#position);
        this.#position++;
        return new Token(TokenTypes.STR, value, position);
      }

      while (this.#position < this.#source.length && !/[\s()]/.test(this.#source[this.#position])) {
        this.#position++;
      }
      const value = this.#source.slice(position, this.#position);
      if (value.startsWith('$')) return new Token(TokenTypes.VAR, value.slice(1), position);
      if (Object.hasOwn(this.#functions, value)) return new Token(TokenTypes.FUN, value, position);
      return new Token(TokenTypes.STR, value, position);
    }
  }

  class Parser {
    /** @param {Record<string, Function>} functions 函数注册表。 */
    constructor(functions) {
      this.#functions = this.#createFunctionRegistry(functions);
    }

    /** @param {Record<string, Function>} functions */
    #createFunctionRegistry(functions) {
      /** @type {Record<string, FunctionDef>} */
      const registry = {};
      Object.entries(functions).forEach(([name, fn]) => {
        registry[name] = new FunctionDef(name, fn);
      });
      return registry;
    }

    /** @type {Record<string, FunctionDef>} */
    #functions;

    /**
     * 解析当前表达式或括号分组。
     * @param {Tokenizer} tokenizer 词法分析器。
     * @param {number|null} openingPosition 所属左括号的位置；顶层解析时为 null。
     * @returns {function} 表达式计算结果。
     */
    #expr(tokenizer, openingPosition = null) {
      /** @type {FunctionObj[]} */
      const funBuf = [];
      /** @type {function[]} */
      const argBuf = [];
      let isClosed = false;
      while (tokenizer.hasNext()) {
        const token = tokenizer.next();
        if (token.type === TokenTypes.STR) {
          const value = token.value;
          argBuf.push(() => value);
        } else if (token.type === TokenTypes.FUN) {
          funBuf.push(new FunctionObj(this.#functions[token.value]));
        } else if (token.type === TokenTypes.VAR) {
          const name = token.value;
          funBuf.push(new FunctionObj(new FunctionDef(name, (ctx) => ctx[name], 0), [], true));
        } else if (token.type === TokenTypes.LPAREN) {
          const value = this.#expr(tokenizer, token.position);
          argBuf.push(value);
        } else if (token.type === TokenTypes.RPAREN) {
          if (openingPosition === null) {
            throw new SyntaxError(`位置 ${token.position} 出现了没有匹配左括号的右括号`);
          }
          isClosed = true;
          break;
        }

        while (funBuf.length > 0) {
          const {fn, args, isVar} = funBuf[funBuf.length - 1];
          if (argBuf.length > 0) {
            const temp = [];
            while (argBuf.length > 0 && (args.length + temp.length) < fn.arity) {
              temp.push(argBuf.pop());
            }
            temp.reverse().forEach(value => args.push(value));
          }

          if (args.length !== fn.arity) break;

          funBuf.pop();
          const value = function () {
            if (isVar) return fn.body(this);
            if (args.length === 0) return fn.body();
            const argv = args.map(arg => arg.bind(this));
            return fn.body(...argv);
          };
          argBuf.push(value);
        }
      }
      if (openingPosition !== null && !isClosed) {
        throw new SyntaxError(`位置 ${openingPosition} 的左括号没有闭合`);
      }
      if (funBuf.length > 0) {
        const {fn, args} = funBuf[funBuf.length - 1];
        throw new SyntaxError(`函数'${fn.name}'参数不足：需要 ${fn.arity} 个参数，当前只有 ${args.length} 个`);
      }
      if (argBuf.length !== 1) {
        throw new SyntaxError(`表达式结果数量错误：预期 1 个值，实际得到 ${argBuf.length} 个`);
      }
      return argBuf[0];
    }

    /**
     * 编译表达式。
     * @param {string} source 待解析的表达式。
     * @returns {Function} 表达式的计算结果。
     */
    compile(source) {
      const tokenizer = new Tokenizer(source, this.#functions);
      if (!tokenizer.hasNext()) throw new SyntaxError('表达式不能为空');
      const fn = this.#expr(tokenizer);
      return ctx => fn.call(ctx);
    }
  }

  /** @typedef {'pending'|'success'|'failed'|null} DownloadStatus 资源的下载状态。 */
  /** @typedef {{type: string, target: Object, detail: *}} ComponentEvent 组件之间传递的事件对象。 */
  /** @typedef {{name: string, data: Uint8Array|ArrayBuffer}} ZipEntry 待写入 ZIP 的文件条目。 */
  /** @typedef {{time: string, stage: string, url: string, type: string, httpStatus: number|null, retryCount: number|null, result: string}} DiagnosticEntry 诊断日志条目。 */

  /** @typedef {{startTime: Date, endTime: Date, origin: string, poolTotal: number, selectedCount: number, successCount: number, failCount: number, zipImageCount: number, errors: DiagnosticEntry[]}} DownloadLogInfo 下载任务的错误日志统计数据。 */

  /** 单个页面资源的状态模型，负责自身列表视图及来源节点高亮。 */
  class ResourceItem {
    /** @type {number} 资源在列表中的零基索引。 */
    #index;
    /** @type {string|undefined} 用于预览和下载的完整 URL。 */
    #originalUrl;
    /** @type {string|undefined} 用于匹配与去重的规范化 URL。 */
    #normalizedUrl;
    /** @type {string|undefined} URL 的路径部分。 */
    #pathname;
    /** @type {string|undefined} 图片文件扩展名，不含点；URL 无效时未定义。 */
    #ext;
    /** @type {string} 资源的采集来源类型。 */
    #sourceType;
    /** @type {number|null} 预览图的自然宽度。 */
    #width;
    /** @type {number|null} 预览图的自然高度。 */
    #height;
    /** @type {boolean} 预览图是否加载失败。 */
    #thumbnailFailed;
    /** @type {boolean} 资源是否已选中。 */
    #selected;
    /** @type {DownloadStatus} 当前下载状态。 */
    #downloadStatus;
    /** @type {string} 映射来源 DOM 节点的唯一标识。 */
    #id;
    /** @type {HTMLElement|null} 当前资源项对应的列表 DOM 节点。 */
    #element = null;

    /**
     * 创建资源模型并解析候选 URL。
     * @param {string} rawUrl 页面中发现的候选地址。
     * @param {string} sourceType 资源的采集来源类型。
     * @param {number} index 资源在列表中的零基索引。
     */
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
        addDiagnostic('资源采集', 'URL 解析异常', {result: '跳过'});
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

    /** @returns {string|undefined} 完整资源 URL。 */
    get originalUrl() {
      return this.#originalUrl;
    }

    /** @returns {string|undefined} 去除 query/hash 后的规范化 URL。 */
    get normalizedUrl() {
      return this.#normalizedUrl;
    }

    /** @returns {string|undefined} 当前识别到的文件扩展名。 */
    get extension() {
      return this.#ext;
    }

    /** @returns {boolean} 资源当前是否选中。 */
    get selected() {
      return this.#selected;
    }

    /** @returns {DownloadStatus} 当前下载状态。 */
    get downloadStatus() {
      return this.#downloadStatus;
    }

    /** @returns {string} 用于定位来源 DOM 节点的唯一 ID。 */
    get id() {
      return this.#id;
    }

    /**
     * 设置已从响应头或图片数据中识别出的扩展名。
     * @param {string} extension 不含点的扩展名。
     * @returns {void}
     */
    setDetectedExtension(extension) {
      if (SUPPORTED_EXTS.has(extension)) this.#ext = extension;
    }

    /** 更新预览尺寸并同步列表视图。
     * @param {number} width 图片宽度。
     * @param {number} height 图片高度。
     * @returns {void}
     */
    #setDimensions(width, height) {
      this.#width = width;
      this.#height = height;
      this.#updateDimensionsView();
    }

    /** 更新预览失败状态并刷新尺寸提示。
     * @param {boolean} failed 预览是否失败。
     * @returns {void}
     */
    #setThumbnailFailed(failed) {
      this.#thumbnailFailed = Boolean(failed);
      if (this.#element) {
        const thumbnail = this.#element.querySelector('.thumbnail');
        if (thumbnail) thumbnail.hidden = this.#thumbnailFailed;
      }
      this.#updateDimensionsView();
    }

    /** 设置选中状态并同步列表及来源 DOM 高亮。
     * @param {boolean} selected 是否选中。
     * @returns {void}
     */
    setSelected(selected) {
      this.#selected = Boolean(selected);
      this.#updateSelectionView();
      this.#renderDOMHighlight();
    }

    /** 切换选中状态。
     * @returns {void}
     */
    toggleSelected() {
      this.setSelected(!this.#selected);
    }

    /** 更新下载状态并刷新列表视图。
     * @param {DownloadStatus} status 新的下载状态。
     * @returns {void}
     */
    setDownloadStatus(status) {
      this.#downloadStatus = status;
      this.#updateDownloadStatus();
    }

    /** 创建资源项 DOM，并绑定预览图事件。
     * @param {((context: {width: number, height: number}) => boolean)|null} [validate] 资源尺寸校验函数。
     * @returns {HTMLElement} 资源项根节点。
     */
    createElement(validate) {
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
        item.hidden = true;
        thumbnail.addEventListener('load', () => {
          if (!thumbnail.naturalWidth || !thumbnail.naturalHeight) return;
          this.#setDimensions(thumbnail.naturalWidth, thumbnail.naturalHeight);
          if (typeof validate === 'function') {
            try {
              item.hidden = !validate({width: thumbnail.naturalWidth, height: thumbnail.naturalHeight});
            } catch (error) {
              // 忽略资源尺寸校验异常，避免中断列表渲染。
            }
          }
        });
        thumbnail.addEventListener('error', () => this.#setThumbnailFailed(true));
        thumbnail.src = this.#originalUrl;
      }

      return item;
    }

    /** 同步下载状态文本及失败重试按钮。
     * @returns {void}
     */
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

    /** 转义插入 HTML 模板的动态文本。
     * @param {*} value 待转义内容。
     * @returns {string} HTML 安全文本。
     */
    #escapeHtml(value) {
      return String(value).replace(/[&<>"']/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      })[character]);
    }

    /** 获取列表中显示的尺寸或预览状态文本。
     * @returns {string} 尺寸描述。
     */
    #getDimensionsText() {
      return this.#width && this.#height
        ? this.#width + ' × ' + this.#height + ' px'
        : (this.#thumbnailFailed ? '预览不可用' : '正在读取尺寸…');
    }

    /** 将当前尺寸状态同步到资源项 DOM。
     * @returns {void}
     */
    #updateDimensionsView() {
      if (!this.#element) return;
      const dimensions = this.#element.querySelector('.dimensions');
      if (dimensions) dimensions.textContent = this.#getDimensionsText();
    }

    /** 将当前选中状态同步到资源项 DOM。
     * @returns {void}
     */
    #updateSelectionView() {
      if (!this.#element) return;
      this.#element.classList.toggle('selected', this.#selected);
      const check = this.#element.querySelector('.check');
      if (check) check.textContent = this.#selected ? '✓' : '';
    }

    /** 渲染下载状态标签。
     * @param {HTMLElement} stateEl 状态标签节点。
     * @returns {void}
     */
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

    /** 根据选择状态高亮或还原来源 DOM 节点。
     * @returns {void}
     */
    #renderDOMHighlight() {
      if (!this.#id) return;
      /** @type {HTMLElement|SVGElement|null} */
      const element = document.querySelector('[data-xh-id="' + this.#id + '"]');
      if (!element) return;
      const isSelected = this.#selected;
      if (isSelected && element.getAttribute('data-xh-highlighted') !== 'true') {
        this.#setStyle(element, {border: '1px solid red', padding: '5px'});
        element.setAttribute('data-xh-highlighted', 'true');
      } else if (!isSelected && element.getAttribute('data-xh-highlighted') === 'true') {
        this.#restoreStyle(element, ['border', 'padding']);
        element.removeAttribute('data-xh-highlighted');
      }
    }

    /** 设置来源元素样式并保存其原始值。
     * @param {HTMLElement|SVGElement} element 来源 DOM 节点。
     * @param {Record<string, string>} styles 要应用的行内样式。
     * @returns {void}
     */
    #setStyle(element, styles) {
      if (!element || !styles) return;

      const backup = {};
      for (const [key, value] of Object.entries(styles)) {
        if (element.style[key]) backup[key] = element.style[key];
        element.style[key] = value;
      }
      element.setAttribute('data-xh-backup', JSON.stringify(backup));
    }

    /** 还原来源元素的样式并清除临时备份。
     * @param {HTMLElement|SVGElement} element 来源 DOM 节点。
     * @param {string[]} keys 要还原的样式属性名。
     * @returns {void}
     */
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

  /** 管理当前页面的资源集合，并提供批量选择和状态查询。 */
  class ResourceCollection {
    /** @type {ResourceItem[]} 当前管理的资源模型列表。 */
    #items = [];

    /** 替换集合中的全部资源。
     * @param {ResourceItem[]} items 新资源列表。
     * @returns {void}
     */
    replaceAll(items) {
      this.#items = Array.isArray(items) ? items : [];
    }

    /** 清除所有资源的选择状态。
     * @returns {void}
     */
    clearSelection() {
      this.#items.forEach((resource) => resource.setSelected(false));
    }

    /** 获取资源列表的浅拷贝，避免外部直接改动集合。
     * @returns {ResourceItem[]} 资源列表副本。
     */
    getAll() {
      return this.#items.slice();
    }

    /** 按零基索引读取资源。
     * @param {number} index 资源索引。
     * @returns {ResourceItem|null} 对应资源；索引无效时返回 null。
     */
    getAt(index) {
      return this.#items[index] || null;
    }

    /** @returns {number} 集合中的资源数量。 */
    get count() {
      return this.#items.length;
    }

    /** 获取所有已选资源。
     * @returns {ResourceItem[]} 已选资源列表。
     */
    getSelected() {
      return this.#items.filter((resource) => resource.selected);
    }

    /** 获取所有下载失败的资源。
     * @returns {ResourceItem[]} 失败资源列表。
     */
    getFailed() {
      return this.#items.filter((resource) => resource.downloadStatus === 'failed');
    }

    /** 根据正则匹配规范化 URL 并更新每项选择状态。
     * @param {RegExp} regex 用于完整匹配 URL 的正则表达式。
     * @returns {number} 匹配并选中的资源数量。
     */
    selectMatching(regex) {
      let matched = 0;
      this.#items.forEach((resource) => {
        regex.lastIndex = 0;
        resource.setSelected(regex.test(resource.normalizedUrl));
        if (resource.selected) matched++;
      });
      return matched;
    }

    /** 切换指定索引资源的选中状态。
     * @param {number} index 资源索引。
     * @returns {boolean} 找到资源并完成切换时为 true。
     */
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
  /** 扫描当前文档并将有效、去重后的候选地址转换为资源模型。 */
  class PageResourceScanner {
    /** @type {string[]} 可能存储懒加载图片地址的属性名。 */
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

    /** 从 CSS 文本中提取 url(...) 地址。
     * @param {string} cssText CSS 声明文本。
     * @returns {string[]} 提取出的 URL 列表。
     */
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

    /** 解析 srcset 文本并返回其中的 URL。
     * @param {string} srcset srcset 属性值。
     * @returns {string[]} 提取出的候选 URL。
     */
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

    /** 验证候选地址、去重并将资源及来源 DOM 映射加入扫描结果。
     * @param {string} rawUrl 原始候选地址。
     * @param {string} sourceType 资源的采集来源类型。
     * @param {ResourceItem[]} resources 当前扫描结果列表。
     * @param {Map<string, ResourceItem>} map 按规范化 URL 去重的索引。
     * @param {Element|null} element 发现该地址的 DOM 元素。
     * @returns {void}
     */
    #addCandidate(rawUrl, sourceType, resources, map, element) {
      const resource = new ResourceItem(rawUrl, sourceType, resources.length);
      const normalizedUrl = resource.normalizedUrl;
      if (!normalizedUrl || map.has(normalizedUrl)) return;

      if (element) element.setAttribute('data-xh-id', resource.id);
      map.set(normalizedUrl, resource);
      resources.push(resource);
    }

    /** 扫描当前文档中的图片、背景图及常见懒加载属性。
     * @returns {Promise<ResourceItem[]>} 去重后的资源列表。
     */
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
          } catch (e) {
          }
          if (inlineBg && inlineBg !== 'none' && inlineBg.toLowerCase().indexOf('url(') !== -1) {
            const urls = this.#extractCssUrls(inlineBg);
            for (let i = 0; i < urls.length; i++) {
              this.#addCandidate(urls[i], 'css-inline', resources, map, element);
            }
          }

          let computedBg = '';
          try {
            computedBg = getComputedStyle(element).backgroundImage;
          } catch (e) {
          }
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
          addDiagnostic('资源采集', 'DOM 资源提取异常', {result: '跳过'});
        }

        if (idx > 0 && idx % 200 === 0) await yieldToUI();
      }

      return resources;
    }
  }

  // ============================================================
  // 反向推导正则
  // ============================================================
  /** 根据一组 URL 的共同特征推导匹配正则。 */
  class RegexDeriver {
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


  // ============================================================
  // CRC32 / DOS 时间 / ZIP32
  // ============================================================
  /** 使用 ZIP32 Store 格式和 CRC32 将文件条目组装为 Blob。 */
  class ZipCompressor {
    /** @type {number} ZIP32 可表示的最大无符号值。 */
    #zip32Max = 0xFFFFFFFF;
    /** @type {number} ZIP32 支持的最大文件条目数。 */
    #maxEntries = 65535;
    /** @type {Uint32Array} 用于 CRC32 计算的查找表。 */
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

    /** 创建带有指定名称的 ZIP 错误。
     * @param {string} name 错误名称。
     * @param {string} message 错误说明。
     * @returns {Error} 配置好的错误对象。
     */
    #createError(name, message) {
      const error = new Error(message);
      error.name = name;
      return error;
    }

    /** 计算文件数据的 CRC32 校验值。
     * @param {Uint8Array} data 文件字节数据。
     * @returns {number} 无符号 CRC32 值。
     */
    #crc32(data) {
      let crc = 0xFFFFFFFF;
      for (let i = 0; i < data.length; i++) {
        crc = this.#crcTable[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8);
      }
      return (crc ^ 0xFFFFFFFF) >>> 0;
    }

    /** 将日期转换为 ZIP 使用的 DOS 日期和时间字段。
     * @param {Date} date 待编码日期。
     * @returns {{time: number, date: number}} ZIP DOS 时间与日期值。
     */
    #getDosDateTime(date) {
      const year = Math.max(1980, Math.min(2107, date.getFullYear()));
      const month = date.getMonth() + 1;
      const day = date.getDate();
      const hours = date.getHours();
      const minutes = date.getMinutes();
      const seconds = Math.floor(date.getSeconds() / 2);

      const time = (hours << 11) | (minutes << 5) | seconds;
      const dateVal = ((year - 1980) << 9) | (month << 5) | day;
      return {time: time, date: dateVal};
    }

    /** 创建单个文件的 ZIP 本地文件头及中央目录元数据。
     * @param {ZipEntry} entry 文件名与文件数据。
     * @param {number} offset 本地文件头在 ZIP 中的偏移量。
     * @param {{time: number, date: number}} dos DOS 时间与日期字段。
     * @param {TextEncoder} encoder UTF-8 文件名编码器。
     * @returns {{header: Uint8Array, data: Uint8Array, nextOffset: number, centralEntry: {nameBytes: Uint8Array, crc: number, size: number, offset: number, time: number, date: number}}} 本地文件内容及后续索引信息。
     */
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

    /** 顺序构建 ZIP 本地文件区，并逐项报告进度。
     * @param {ZipEntry[]} entries ZIP 文件条目。
     * @param {TextEncoder} encoder UTF-8 文件名编码器。
     * @param {{time: number, date: number}} dos DOS 时间与日期字段。
     * @param {(percent: number) => void} [onProgress] 可选的进度回调。
     * @returns {Promise<{chunks: Uint8Array[], central: Array<{nameBytes: Uint8Array, crc: number, size: number, offset: number, time: number, date: number}>, offset: number}>} 本地文件区数据与目录元信息。
     */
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

      return {chunks: chunks, central: central, offset: offset};
    }

    /** 为一个文件条目生成 ZIP 中央目录头。
     * @param {{nameBytes: Uint8Array, crc: number, size: number, offset: number, time: number, date: number}} entry 中央目录条目。
     * @returns {Uint8Array} 中央目录头字节数据。
     */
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

    /** 生成中央目录并追加到 ZIP 数据块。
     * @param {Array<{nameBytes: Uint8Array, crc: number, size: number, offset: number, time: number, date: number}>} central 中央目录条目列表。
     * @param {Uint8Array[]} chunks ZIP 输出数据块。
     * @param {number} offset 中央目录起始偏移量。
     * @returns {{cdStart: number, cdSize: number, offset: number}} 中央目录边界及 ZIP 新偏移量。
     */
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

      return {cdStart: cdStart, cdSize: cdSize, offset: offset};
    }

    /** 生成 ZIP 文件末尾的中央目录结束记录。
     * @param {number} entryCount 文件条目数量。
     * @param {number} offset 结束记录在 ZIP 中的偏移量。
     * @param {number} cdStart 中央目录起始偏移量。
     * @param {number} cdSize 中央目录字节数。
     * @returns {Uint8Array} 结束记录字节数据。
     */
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

    /** 生成 ZIP32（Store，不压缩）格式的文件 Blob。
     * @param {ZipEntry[]} entries 要打包的文件条目。
     * @param {(percent: number) => void} [onProgress] 可选的打包进度回调。
     * @returns {Promise<Blob>} 完整 ZIP 文件。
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

      return new Blob(localFiles.chunks, {type: 'application/zip'});
    }
  }

  // ============================================================
  // 下载
  // ============================================================
  /** 并发下载资源、识别图片格式并汇总任务结果。 */
  class ImageDownloader {
    /** 等待指定时长后继续异步任务。
     * @param {number} ms 等待毫秒数。
     * @returns {Promise<void>} 等待完成的 Promise。
     */
    #sleep(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms));
    }

    /** 根据 HTTP Content-Type 获取已支持的图片扩展名。
     * @param {string|null} contentType 响应 Content-Type。
     * @returns {string} 识别到的扩展名；不支持时为空字符串。
     */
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

    /** 根据图片文件头签名识别格式。
     * @param {Uint8Array} bytes 图片响应数据。
     * @returns {string} 识别到的扩展名；无法识别时为空字符串。
     */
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

    /** 下载单个资源，按配置重试并记录失败原因。
     * @param {ResourceItem} resource 待下载资源。
     * @param {DiagnosticEntry[]} taskErrors 本次任务共享的错误记录。
     * @returns {Promise<{ok: boolean, buffer?: ArrayBuffer, errorType?: string, httpStatus?: number|null, attempts?: number}>} 下载结果。
     */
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
            failure = {httpStatus: response.status};
          } else {
            buffer = await response.arrayBuffer();
            if (!resource.extension) {
              const bytes = new Uint8Array(buffer);
              const ext = this.#getExtensionFromContentType(response.headers.get('Content-Type')) ||
                this.#getExtensionFromImageData(bytes);
              resource.setDetectedExtension(ext);
              if (!ext) failure = {name: 'UnsupportedImageTypeError'};
            }
          }
        } catch (err) {
          failure = err;
        } finally {
          clearTimeout(timer);
        }

        if (!failure) return {ok: true, buffer: buffer};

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

      return {ok: false, errorType: '未知错误', attempts: maxAttempts};
    }

    /** 以指定并发数执行异步工作函数。
     * @param {ResourceItem[]} items 待处理资源。
     * @param {number} limit 最大并发数。
     * @param {(resource: ResourceItem, index: number) => Promise<void>|void} worker 单项处理函数。
     * @returns {Promise<void>} 所有工作项完成后的 Promise。
     */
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

    /** 并发下载资源并汇总结果和错误。
     * @param {ResourceItem[]} resources 待下载资源列表。
     * @param {number} concurrency 最大并发数。
     * @param {(progress: {resource: ResourceItem, result: {ok: boolean, buffer?: ArrayBuffer, errorType?: string, httpStatus?: number|null, attempts?: number}, done: number, total: number, successCount: number, failCount: number}) => void} [onProgress] 每项完成时的进度回调。
     * @returns {Promise<{results: Array<{ok: boolean, buffer?: ArrayBuffer, errorType?: string, httpStatus?: number|null, attempts?: number}>, errors: DiagnosticEntry[], successCount: number, failCount: number}>} 下载结果及统计信息。
     */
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
  /** 管理可拖动悬浮球的位置、持久化及交互事件。 */
  class FloatingBall {
    /** @type {HTMLElement} 悬浮球根节点。 */
    #element;
    /** @type {{pointerId: number, startX: number, startY: number, left: number, top: number, moved: boolean}|null} 当前指针拖拽状态。 */
    #dragState = null;
    /** @type {Map<string, Set<function(ComponentEvent): void>>} 按事件名保存的监听器集合。 */
    #listeners = new Map();

    /** 创建悬浮球 DOM 节点。
     * @returns {HTMLElement} 悬浮球根节点。
     */
    #createElement() {
      const element = document.createElement('div');
      element.className = 'ball';
      element.id = 'mz-ball';
      element.title = '漫画图片打包';
      element.textContent = '图';
      return element;
    }

    /** 创建悬浮球并注册拖动、窗口事件。 */
    constructor() {
      this.#element = this.#createElement();

      this.#element.addEventListener('pointerdown', this.#onPointerDown.bind(this));
      window.addEventListener('pointermove', this.#onPointerMove.bind(this));
      window.addEventListener('pointerup', this.#onPointerUp.bind(this));
      window.addEventListener('pointercancel', this.#onPointerCancel.bind(this));
      window.addEventListener('resize', this.#onResize.bind(this));
      this.#loadPosition();
    }

    /** @returns {HTMLElement} 悬浮球根节点。 */
    get element() {
      return this.#element;
    }

    /** 订阅悬浮球事件。
     * @param {string} eventName 事件名称。
     * @param {function(ComponentEvent): void} listener 事件监听函数。
     * @returns {this} 当前实例，支持链式调用。
     */
    on(eventName, listener) {
      if (typeof listener !== 'function') {
        throw new TypeError('事件监听器必须是函数');
      }
      if (!this.#listeners.has(eventName)) this.#listeners.set(eventName, new Set());
      this.#listeners.get(eventName).add(listener);
      return this;
    }

    /** 将数值限制在给定边界内。
     * @param {number} value 待限制数值。
     * @param {number} min 下界。
     * @param {number} max 上界。
     * @returns {number} 限制后的数值。
     */
    #clamp(value, min, max) {
      if (max < min) max = min;
      return Math.min(max, Math.max(min, value));
    }

    /** 向已订阅的监听器分发事件。
     * @param {string} eventName 事件名称。
     * @param {*} detail 事件携带的数据。
     * @returns {void}
     */
    #emit(eventName, detail) {
      const listeners = this.#listeners.get(eventName);
      if (!listeners) return;
      const event = {type: eventName, target: this, detail: detail};
      Array.from(listeners).forEach((listener) => listener(event));
    }

    /** 更新悬浮球的视口位置。
     * @param {number} left 距视口左侧的像素值。
     * @param {number} top 距视口顶部的像素值。
     * @returns {void}
     */
    #setPosition(left, top) {
      this.#element.style.left = left + 'px';
      this.#element.style.top = top + 'px';
    }

    /** 从本地存储读取并修正悬浮球位置。
     * @returns {void}
     */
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
        } catch (e) {
        }
      }

      if (left == null || top == null) {
        left = Math.max(0, window.innerWidth - BALL_SIZE - 12);
        top = Math.max(0, Math.min(160, window.innerHeight - BALL_SIZE - 12));
      }

      left = this.#clamp(left, 0, Math.max(0, window.innerWidth - BALL_SIZE));
      top = this.#clamp(top, 0, Math.max(0, window.innerHeight - BALL_SIZE));
      this.#setPosition(left, top);
    }

    /** 将当前悬浮球位置保存到本地存储。
     * @returns {void}
     */
    #savePosition() {
      const rect = this.#element.getBoundingClientRect();
      const left = this.#clamp(rect.left, 0, Math.max(0, window.innerWidth - BALL_SIZE));
      const top = this.#clamp(rect.top, 0, Math.max(0, window.innerHeight - BALL_SIZE));
      lsSet(BALL_POS_KEY, JSON.stringify({left: left, top: top}));
    }

    /** 将悬浮球吸附到视口边缘并限制在可视区域内。
     * @returns {void}
     */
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

    /** 记录拖拽起点并捕获活动指针。
     * @param {PointerEvent} e 指针按下事件。
     * @returns {void}
     */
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
      } catch (err) {
      }
      e.preventDefault();
    }

    /** 根据指针移动更新悬浮球位置。
     * @param {PointerEvent} e 指针移动事件。
     * @returns {void}
     */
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

    /** 结束拖拽，保存位置或触发点击事件。
     * @param {PointerEvent} e 指针抬起事件。
     * @returns {void}
     */
    #onPointerUp(e) {
      const dragState = this.#dragState;
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      try {
        this.#element.releasePointerCapture(e.pointerId);
      } catch (err) {
      }
      this.#dragState = null;

      if (dragState.moved) {
        this.#snapToEdge();
        this.#savePosition();
        const rect = this.#element.getBoundingClientRect();
        this.#emit('dragend', {left: rect.left, top: rect.top});
      } else {
        this.#emit('click');
      }
    }

    /** 处理被取消的指针操作并清除拖拽状态。
     * @param {PointerEvent} e 指针取消事件。
     * @returns {void}
     */
    #onPointerCancel(e) {
      if (!this.#dragState || e.pointerId !== this.#dragState.pointerId) return;
      try {
        this.#element.releasePointerCapture(e.pointerId);
      } catch (err) {
      }
      this.#dragState = null;
    }

    /** 视口尺寸变化时将悬浮球限制在可见范围。
     * @returns {void}
     */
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
  /** 展示资源统计、下载进度、打包进度和状态消息。 */
  class MainPanelStatus {
    /** @type {HTMLElement} 状态栏根节点。 */
    #element;
    /** @type {{total: HTMLElement, selected: HTMLElement, progress: HTMLElement, failures: HTMLElement, pack: HTMLElement, message: HTMLElement}} 状态栏各数据项的 DOM 引用。 */
    #refs;

    /** 创建状态栏并缓存其展示节点。 */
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

    /** @returns {HTMLElement} 状态栏根节点。 */
    get element() {
      return this.#element;
    }

    /** 更新状态提示文字和错误样式。
     * @param {string} text 要展示的状态文字。
     * @param {boolean} [isError=false] 是否显示为错误。
     * @returns {void}
     */
    setStatus(text, isError) {
      this.#refs.message.textContent = text;
      this.#refs.message.classList.toggle('error', !!isError);
    }

    /** 更新资源总数、选中数和失败数。
     * @param {number} total 资源总数。
     * @param {number} selected 已选资源数。
     * @param {number} failures 下载失败数。
     * @returns {void}
     */
    setResourceStats(total, selected, failures) {
      this.#refs.total.textContent = '总数：' + total;
      this.#refs.selected.textContent = '已选：' + selected;
      this.#refs.failures.textContent = '失败：' + failures;
    }

    /** 更新下载进度文字。
     * @param {number} done 已完成数量。
     * @param {number} total 本次任务总数。
     * @returns {void}
     */
    setDownloadProgress(done, total) {
      this.#refs.progress.textContent = '下载进度：已下载 ' + done + '/' + total;
    }

    /** 更新 ZIP 打包进度状态。
     * @param {'waiting'|'packing'|'complete'|'failed'} status 打包阶段。
     * @param {number} [percent] 打包百分比，仅打包中使用。
     * @returns {void}
     */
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

    /** 创建状态栏 DOM 结构。
     * @returns {HTMLElement} 状态栏根节点。
     */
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

  /** 管理面板底部下载操作、并发设置和 ZIP 下载链接。 */
  class MainPanelFooter {
    /** @type {HTMLElement} 页脚根节点。 */
    #element;
    /** @type {{concurrencySelect: HTMLSelectElement, reloadButton: HTMLButtonElement, downloadButton: HTMLButtonElement, retryFailedButton: HTMLButtonElement, downloadArea: HTMLElement}} 页脚控件的 DOM 引用。 */
    #refs;
    /** @type {Map<string, Set<function(ComponentEvent): void>>} 按事件名保存的监听器集合。 */
    #listeners = new Map();

    /** 创建页脚控件并把状态栏放入页脚布局。
     * @param {HTMLElement} statusElement 状态栏根节点。
     */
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

    /** @returns {HTMLElement} 页脚根节点。 */
    get element() {
      return this.#element;
    }

    /** 读取并限制下载并发数。
     * @returns {number} 1 到 5 之间的并发数。
     */
    getConcurrency() {
      let concurrency = parseInt(this.#refs.concurrencySelect.value, 10);
      if (isNaN(concurrency)) concurrency = 3;
      return Math.min(5, Math.max(1, concurrency));
    }

    /** 更新下载中相关按钮的可用状态。
     * @param {boolean} downloading 是否正在下载。
     * @returns {void}
     */
    setDownloading(downloading) {
      this.#refs.downloadButton.disabled = downloading;
      this.setReloadDisabled(downloading);
    }

    /** 设置重新加载按钮的禁用状态。
     * @param {boolean} disabled 是否禁用。
     * @returns {void}
     */
    setReloadDisabled(disabled) {
      this.#refs.reloadButton.disabled = disabled;
    }

    /** 更新失败重试按钮的文字和可用状态。
     * @param {number} count 失败资源数量。
     * @param {boolean} downloading 是否正在下载。
     * @returns {void}
     */
    setFailedCount(count, downloading) {
      this.#refs.retryFailedButton.disabled = downloading || count === 0;
      this.#refs.retryFailedButton.textContent = count > 0
        ? '重试失败(' + count + ')'
        : '重试失败';
    }

    /** 展示 ZIP 下载链接并尝试自动触发下载。
     * @param {string} url ZIP Blob 对象 URL。
     * @param {string} name 下载文件名。
     * @returns {void}
     */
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
      } catch (e) {
      }
    }

    /** 订阅页脚按钮事件。
     * @param {string} eventName 事件名称。
     * @param {function(ComponentEvent): void} listener 事件监听函数。
     * @returns {this} 当前实例，支持链式调用。
     */
    on(eventName, listener) {
      if (typeof listener !== 'function') {
        throw new TypeError('事件监听器必须是函数');
      }
      if (!this.#listeners.has(eventName)) this.#listeners.set(eventName, new Set());
      this.#listeners.get(eventName).add(listener);
      return this;
    }

    /** 创建页脚按钮与下载链接区域。
     * @returns {HTMLElement} 页脚根节点。
     */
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

    /** 向对应监听器分发不带载荷的页脚事件。
     * @param {string} eventName 事件名称。
     * @returns {void}
     */
    #emit(eventName) {
      const listeners = this.#listeners.get(eventName);
      if (!listeners) return;
      const event = {type: eventName, target: this, detail: undefined};
      Array.from(listeners).forEach((listener) => listener(event));
    }

    /** 将页脚按钮点击转换为语义化事件。
     * @param {MouseEvent} event DOM 点击事件。
     * @returns {void}
     */
    #onClick(event) {
      const button = event.target.closest && event.target.closest('button');
      if (!button || !this.#element.contains(button)) return;

      if (button.id === 'mz-reload') this.#emit('reload');
      else if (button.id === 'mz-download') this.#emit('download');
      else if (button.id === 'mz-retry-failed') this.#emit('retryFailed');
    }
  }

  /** 管理正则输入和面板顶部操作，并向外分发用户意图。 */
  class MainPanelHeader {
    /** @type {HTMLElement} 页头根节点。 */
    #element;
    /** @type {HTMLInputElement} 正则输入框。 */
    #regexInput;
    /** @type {Map<string, Set<function(ComponentEvent): void>>} 按事件名保存的监听器集合。 */
    #listeners = new Map();

    /** 创建页头控件并加载当前站点保存的正则配置。 */
    constructor() {
      this.#element = this.#createElement();
      this.#regexInput = this.#element.querySelector('#mz-regex');
      this.#element.addEventListener('click', this.#onClick.bind(this));

      const savedRegex = lsGet(REGEX_KEY_PREFIX + getOrigin(), null);
      this.setRegex(savedRegex != null ? savedRegex : '.*');
    }

    /** @returns {HTMLElement} 页头根节点。 */
    get element() {
      return this.#element;
    }

    /** 读取正则输入框内容。
     * @returns {string} 当前输入的正则表达式。
     */
    getRegex() {
      return this.#regexInput.value;
    }

    /** 设置正则输入框内容。
     * @param {string} value 要设置的正则表达式文本。
     * @returns {void}
     */
    setRegex(value) {
      this.#regexInput.value = String(value == null ? '' : value);
    }

    /** 订阅页头操作事件。
     * @param {string} eventName 事件名称。
     * @param {function(ComponentEvent): void} listener 事件监听函数。
     * @returns {this} 当前实例，支持链式调用。
     */
    on(eventName, listener) {
      if (typeof listener !== 'function') {
        throw new TypeError('事件监听器必须是函数');
      }
      if (!this.#listeners.has(eventName)) this.#listeners.set(eventName, new Set());
      this.#listeners.get(eventName).add(listener);
      return this;
    }

    /** 创建正则输入框和操作按钮。
     * @returns {HTMLElement} 页头根节点。
     */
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

    /** 向对应监听器分发页头事件。
     * @param {string} eventName 事件名称。
     * @param {*} detail 事件携带的数据。
     * @returns {void}
     */
    #emit(eventName, detail) {
      const listeners = this.#listeners.get(eventName);
      if (!listeners) return;
      const event = {type: eventName, target: this, detail: detail};
      Array.from(listeners).forEach((listener) => listener(event));
    }

    /** 将页头按钮点击转换为语义化事件。
     * @param {MouseEvent} event DOM 点击事件。
     * @returns {void}
     */
    #onClick(event) {
      const button = event.target.closest && event.target.closest('button');
      if (!button || !this.#element.contains(button)) return;

      const detail = {regex: this.getRegex()};
      if (button.id === 'mz-match') this.#emit('positiveMatch', detail);
      else if (button.id === 'mz-reverse') this.#emit('reverseDerive', detail);
      else if (button.id === 'mz-close') this.#emit('close');
      else if (button.id === 'mz-save') this.#emit('saveRegex', detail);
    }
  }

  /** 根据资源模型渲染列表，并将资源点击转换为选择事件。 */
  class ResourceList {
    /** @type {HTMLElement} 资源列表组件根节点。 */
    #element;
    /** @type {HTMLInputElement} 资源尺寸过滤表达式输入框。 */
    #filterInput;
    /** @type {Parser} 资源尺寸过滤表达式解析器。 */
    #parser;
    /** @type {HTMLElement} 实际承载资源项的列表节点。 */
    #list;
    /** @type {Map<string, Set<function(ComponentEvent): void>>} 按事件名保存的监听器集合。 */
    #listeners = new Map();

    /** 创建列表视图并绑定资源项点击事件。 */
    constructor() {
      this.#element = this.#createElement();
      this.#filterInput = this.#element.querySelector('.filter-input');
      this.#parser = new Parser({
        '>': (a, b) => Number(a()) > Number(b()),
        '<': (a, b) => Number(a()) < Number(b()),
        '==': (a, b) => Number(a()) === Number(b()),
        '!=': (a, b) => Number(a()) !== Number(b()),
        and: (a, b) => Boolean(a()) && Boolean(b()),
        or: (a, b) => Boolean(a()) || Boolean(b())
      });
      this.#list = this.#element.querySelector('.list');
      this.#element.addEventListener('click', this.#onClick.bind(this));
    }

    /** @returns {HTMLElement} 资源列表组件根节点。 */
    get element() {
      return this.#element;
    }

    /** 重建列表视图；集合和资源状态由调用方管理。
     * @param {ResourceItem[]} resources 要展示的资源。
     * @returns {void}
     */
    render(resources) {
      resources = Array.isArray(resources) ? resources : [];
      this.#list.innerHTML = '';

      let validate = null;
      const expression = this.#filterInput.value;
      this.#filterInput.removeAttribute('aria-invalid');
      this.#filterInput.title = '';
      if (expression.trim()) {
        try {
          validate = this.#parser.compile(expression);
        } catch (error) {
          this.#filterInput.setAttribute('aria-invalid', 'true');
          this.#filterInput.title = error && error.message ? error.message : '过滤表达式无效';
        }
      }

      if (resources.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty';
        empty.textContent = '尚未加载资源，请点击重新加载。';
        this.#list.appendChild(empty);
      } else {
        const fragment = document.createDocumentFragment();
        for (let i = 0; i < resources.length; i++) {
          const item = resources[i].createElement(validate);
          if (item) fragment.appendChild(item);
        }
        if (fragment.childElementCount === 0) {
          const empty = document.createElement('div');
          empty.className = 'empty';
          empty.textContent = '没有符合过滤条件的资源。';
          fragment.appendChild(empty);
        }
        this.#list.appendChild(fragment);
      }
    }

    /** 订阅列表交互事件。
     * @param {string} eventName 事件名称。
     * @param {function(ComponentEvent): void} listener 事件监听函数。
     * @returns {this} 当前实例，支持链式调用。
     */
    on(eventName, listener) {
      if (typeof listener !== 'function') {
        throw new TypeError('事件监听器必须是函数');
      }
      if (!this.#listeners.has(eventName)) this.#listeners.set(eventName, new Set());
      this.#listeners.get(eventName).add(listener);
      return this;
    }

    /** 创建资源列表容器 DOM。
     * @returns {HTMLElement} 列表组件根节点。
     */
    #createElement() {
      const container = document.createElement('div');
      container.innerHTML = `
        <div class="resource-list">
          <input class="filter-input" type="text" spellcheck="false" placeholder="尺寸过滤，例如 ($width > 1000) and ($height > 500)" aria-label="资源尺寸过滤表达式" />
          <div class="list-wrap">
            <div class="list"></div>
          </div>
        </div>
      `.trim();
      return container.firstElementChild;
    }

    /** 向对应监听器分发列表事件。
     * @param {string} eventName 事件名称。
     * @param {*} detail 事件携带的数据。
     * @returns {void}
     */
    #emit(eventName, detail) {
      const listeners = this.#listeners.get(eventName);
      if (!listeners) return;
      const event = {type: eventName, target: this, detail: detail};
      Array.from(listeners).forEach((listener) => listener(event));
    }

    /** 将资源项点击转换为资源选择切换事件。
     * @param {MouseEvent} event DOM 点击事件。
     * @returns {void}
     */
    #onClick(event) {
      const target = event.target;
      if (!target || !target.closest) return;

      if (target.closest('button')) return;

      const item = target.closest('.item');
      if (!item || !this.#element.contains(item)) return;
      const index = Number(item.dataset.id);
      if (!Number.isInteger(index) || index < 0) return;
      this.#emit('resourceToggle', {index: index});
    }
  }

  /** 协调资源扫描、选择、下载、打包及各面板子组件。 */
  class MainPanel {
    /** @type {HTMLElement} 面板根节点。 */
    #element;
    /** @type {MainPanelHeader} 正则与操作页头组件。 */
    #header;
    /** @type {MainPanelFooter} 下载操作页脚组件。 */
    #footer;
    /** @type {MainPanelStatus} 状态与进度组件。 */
    #statusBar;
    /** @type {ResourceList} 资源列表视图组件。 */
    #resourceList;
    /** @type {ImageDownloader} 图片下载服务。 */
    #downloader;
    /** @type {ResourceCollection} 当前页面资源集合。 */
    #resources = new ResourceCollection();
    /** @type {PageResourceScanner} 页面资源扫描服务。 */
    #resourceScanner = new PageResourceScanner();
    /** @type {RegexDeriver} 由选中 URL 推导正则的服务。 */
    #regexDeriver = new RegexDeriver();
    /** @type {ZipCompressor} ZIP32 生成服务。 */
    #zipCompressor = new ZipCompressor();
    /** @type {boolean} 当前是否存在下载或打包任务。 */
    #downloading = false;

    /** 初始化面板组件并连接组件事件。
     * @param {ImageDownloader} downloader 图片下载服务。
     */
    constructor(downloader) {
      this.#downloader = downloader;
      this.#element = this.#createContainer();
      this.#createComponents();
      this.#bindEvents();
      this.#resourceList.render(this.#resources.getAll());
      this.#updateStats();
    }

    /** 创建主面板的外层 DOM 容器。
     * @returns {HTMLElement} 面板根节点。
     */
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

    /** 创建并挂载页头、状态栏、列表和页脚子组件。
     * @returns {void}
     */
    #createComponents() {
      this.#header = new MainPanelHeader();
      this.#statusBar = new MainPanelStatus();
      this.#footer = new MainPanelFooter(this.#statusBar.element);
      this.#resourceList = new ResourceList();

      this.#element.prepend(this.#header.element);
      this.#element.querySelector('.middle').appendChild(this.#resourceList.element);
      this.#element.appendChild(this.#footer.element);
    }

    /** 连接子组件事件与面板业务处理方法。
     * @returns {void}
     */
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

    /** @returns {HTMLElement} 主面板根节点。 */
    get element() {
      return this.#element;
    }

    /** 更新面板状态提示。
     * @param {string} text 状态文字。
     * @param {boolean} [isError=false] 是否显示为错误。
     * @returns {void}
     */
    #setStatus(text, isError) {
      this.#statusBar.setStatus(text, isError);
    }

    /** 保存当前站点的正则表达式配置。
     * @param {string} regex 正则表达式文本。
     * @returns {void}
     */
    #saveRegex(regex) {
      const key = REGEX_KEY_PREFIX + getOrigin();
      if (lsSet(key, regex)) {
        this.#setStatus('正则表达式已保存');
      } else {
        addDiagnostic('配置', 'localStorage 写入异常', {result: '失败'});
        this.#setStatus('保存失败：localStorage 不可用', true);
      }
    }

    /** 更新任务状态，并同步按钮和统计信息。
     * @param {boolean} downloading 是否正在下载或打包。
     * @returns {void}
     */
    #setDownloading(downloading) {
      this.#downloading = downloading;
      this.#footer.setDownloading(downloading);
      this.#updateStats();
    }

    /** 根据资源集合刷新数量统计及失败重试按钮。
     * @returns {void}
     */
    #updateStats() {
      const failed = this.#resources.getFailed().length;
      this.#statusBar.setResourceStats(
        this.#resources.count,
        this.#resources.getSelected().length,
        failed
      );
      this.#footer.setFailedCount(failed, this.#downloading);
    }

    /** 切换主面板的显示状态。
     * @returns {void}
     */
    toggle() {
      this.#element.classList.toggle('hidden');
    }

    /** 释放上一次生成的 ZIP 对象 URL。
     * @returns {void}
     */
    cleanup() {
      if (state.lastZipUrl) {
        try {
          URL.revokeObjectURL(state.lastZipUrl);
        } catch (e) {
        }
        state.lastZipUrl = null;
      }
    }

    /** 处理资源项内的单项重试按钮点击。
     * @param {MouseEvent} event DOM 点击事件。
     * @returns {void}
     */
    #onClick(event) {
      const target = event.target;
      if (!target || !target.closest) return;

      const retryButton = target.closest('.retry-btn');
      if (retryButton && this.#element.contains(retryButton)) {
        const index = Number(retryButton.dataset.retryIndex);
        if (!isNaN(index)) this.#retrySingle(index);
      }
    }

    /** 编译输入正则并更新资源选择状态。
     * @param {string} regex 正则表达式文本。
     * @returns {void}
     */
    #match(regex) {
      if (this.#downloading) {
        this.#setStatus('下载任务进行中，请稍候', true);
        return;
      }

      let re;
      try {
        re = new RegExp('^(?:' + regex + ')$');
      } catch (err) {
        addDiagnostic('正则筛选', '正则表达式异常', {result: '失败'});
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

    /** 根据已选资源推导正则并回填页头输入框。
     * @returns {void}
     */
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
        addDiagnostic('正则筛选', '反向推导异常', {result: '失败'});
        this.#setStatus(
          '反向推导失败：' + (err && err.message ? err.message : '未知错误'),
          true
        );
      }
    }

    /** 扫描当前页面并替换资源集合及列表视图。
     * @returns {Promise<void>} 扫描流程完成后的 Promise。
     */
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
        addDiagnostic('资源采集', '页面扫描异常', {result: '失败'});
        this.#setStatus(
          '采集失败：' + (err && err.message ? err.message : '未知错误'),
          true
        );
      } finally {
        this.#footer.setReloadDisabled(this.#downloading);
      }
    }

    /** 将任务统计和错误条目格式化为 ZIP 内的文本日志。
     * @param {DownloadLogInfo} info 下载任务统计及诊断记录。
     * @returns {string} 错误日志文本。
     */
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

    /** 启动对所有已选资源的下载任务。
     * @returns {Promise<void>}
     */
    async #downloadSelected() {
      if (this.#downloading) return;
      const selected = this.#resources.getSelected();
      if (!selected.length) {
        this.#setStatus('请先选择要下载的图片', true);
        return;
      }
      await this.#runDownloadTask(selected);
    }

    /** 启动对所有失败资源的重试任务。
     * @returns {Promise<void>}
     */
    async #retryFailed() {
      if (this.#downloading) return;
      const failed = this.#resources.getFailed();
      if (!failed.length) {
        this.#setStatus('没有失败项目', true);
        return;
      }
      await this.#runDownloadTask(failed);
    }

    /** 重试指定索引且当前失败的资源。
     * @param {number} index 资源列表中的零基索引。
     * @returns {Promise<void>}
     */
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

    /** 执行下载、生成日志与 ZIP，并更新面板进度。
     * @param {ResourceItem[]} resources 本次任务要下载的资源。
     * @returns {Promise<void>}
     */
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
          addDiagnostic('ZIP 打包', 'ZIP32 容量限制异常', {result: '失败'});
          this.#setStatus(
            'ZIP32 容量超限：' + (err.message || '') +
            '。请减少图片数量后分批下载。',
            true
          );
        } else {
          addDiagnostic('ZIP 打包', 'ZIP 生成异常', {result: '失败'});
          this.#setStatus('打包失败：' + (err && err.message ? err.message : '未知错误'), true);
        }
        this.#statusBar.setPackProgress('failed');
      } finally {
        this.#setDownloading(false);
        this.#resourceList.render(this.#resources.getAll());
        this.#updateStats();
      }
    }

    /** 替换旧 ZIP 对象 URL 并在页脚显示新的下载链接。
     * @param {string} url 新 ZIP 文件的对象 URL。
     * @param {string} name 下载文件名。
     * @returns {void}
     */
    #setDownloadLink(url, name) {
      if (state.lastZipUrl) {
        try {
          URL.revokeObjectURL(state.lastZipUrl);
        } catch (e) {
        }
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
    .filter-input {
      width: calc(100% - 16px);
      margin: 8px;
      padding: 7px;
      border: 1px solid #aaa;
      font: inherit;
    }
    .filter-input[aria-invalid="true"] { border-color: #b22; }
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
    .resource-list { display: flex; flex: 1; min-height: 0; flex-direction: column; }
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
    .item[hidden] { display: none; }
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
      .regex-input, .filter-input { font-size: 16px; }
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

    const shadow = host.attachShadow({mode: 'open'});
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
    document.addEventListener('DOMContentLoaded', init, {once: true});
  } else {
    init();
  }
})();
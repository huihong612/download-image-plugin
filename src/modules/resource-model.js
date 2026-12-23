import {IMAGE_SOURCE_TYPES, SUPPORTED_EXTS} from '../config/constants.js';
import {randomString} from '../utils/common.js';
import {addDiagnostic} from './state.js';

/** @typedef {'pending'|'success'|'failed'|null} DownloadStatus 资源的下载状态。 */
/** @typedef {{type: string, target: Object, detail: *}} ComponentEvent 组件之间传递的事件对象。 */
/** @typedef {{name: string, data: Uint8Array|ArrayBuffer}} ZipEntry 待写入 ZIP 的文件条目。 */
/** @typedef {{time: string, stage: string, url: string, type: string, httpStatus: number|null, retryCount: number|null, result: string}} DiagnosticEntry 诊断日志条目。 */

/** @typedef {{startTime: Date, endTime: Date, origin: string, poolTotal: number, selectedCount: number, successCount: number, failCount: number, zipImageCount: number, errors: DiagnosticEntry[]}} DownloadLogInfo 下载任务的错误日志统计数据。 */

/** 单个页面资源的状态模型，负责自身列表视图及来源节点高亮。 */
export class ResourceItem {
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
export class ResourceCollection {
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

import {REGEX_KEY_PREFIX} from '../config/constants.js';
import {getOrigin, lsGet} from '../utils/common.js';
import {Parser} from '../utils/expression-parser.js';

// ============================================================
// 界面模板与样式
// ============================================================
/** 展示资源统计、下载进度、打包进度和状态消息。 */
export class MainPanelStatus {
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
export class MainPanelFooter {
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
export class MainPanelHeader {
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
export class ResourceList {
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

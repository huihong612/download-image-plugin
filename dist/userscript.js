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
/******/ (() => { // webpackBootstrap
/******/ 	"use strict";
/******/ 	var __webpack_modules__ = ({

/***/ "./src/config/constants.js"
/*!*********************************!*\
  !*** ./src/config/constants.js ***!
  \*********************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   BALL_POS_KEY: () => (/* binding */ BALL_POS_KEY),
/* harmony export */   BALL_SIZE: () => (/* binding */ BALL_SIZE),
/* harmony export */   FETCH_TIMEOUT: () => (/* binding */ FETCH_TIMEOUT),
/* harmony export */   IMAGE_SOURCE_TYPES: () => (/* binding */ IMAGE_SOURCE_TYPES),
/* harmony export */   MAX_DIAGNOSTICS: () => (/* binding */ MAX_DIAGNOSTICS),
/* harmony export */   MAX_RETRIES: () => (/* binding */ MAX_RETRIES),
/* harmony export */   REGEX_KEY_PREFIX: () => (/* binding */ REGEX_KEY_PREFIX),
/* harmony export */   SCRIPT_ID: () => (/* binding */ SCRIPT_ID),
/* harmony export */   SUPPORTED_EXTS: () => (/* binding */ SUPPORTED_EXTS)
/* harmony export */ });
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


/***/ },

/***/ "./src/modules/floating-ball.js"
/*!**************************************!*\
  !*** ./src/modules/floating-ball.js ***!
  \**************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   FloatingBall: () => (/* binding */ FloatingBall)
/* harmony export */ });
/* harmony import */ var _config_constants_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../config/constants.js */ "./src/config/constants.js");
/* harmony import */ var _utils_common_js__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../utils/common.js */ "./src/utils/common.js");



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
    const raw = (0,_utils_common_js__WEBPACK_IMPORTED_MODULE_1__.lsGet)(_config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_POS_KEY, null);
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
      left = Math.max(0, window.innerWidth - _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_SIZE - 12);
      top = Math.max(0, Math.min(160, window.innerHeight - _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_SIZE - 12));
    }

    left = this.#clamp(left, 0, Math.max(0, window.innerWidth - _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_SIZE));
    top = this.#clamp(top, 0, Math.max(0, window.innerHeight - _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_SIZE));
    this.#setPosition(left, top);
  }

  /** 将当前悬浮球位置保存到本地存储。
   * @returns {void}
   */
  #savePosition() {
    const rect = this.#element.getBoundingClientRect();
    const left = this.#clamp(rect.left, 0, Math.max(0, window.innerWidth - _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_SIZE));
    const top = this.#clamp(rect.top, 0, Math.max(0, window.innerHeight - _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_SIZE));
    (0,_utils_common_js__WEBPACK_IMPORTED_MODULE_1__.lsSet)(_config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_POS_KEY, JSON.stringify({left: left, top: top}));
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
    else if (left + _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_SIZE > vw - snap) left = vw - _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_SIZE;

    if (top < snap) top = 0;
    else if (top + _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_SIZE > vh - snap) top = vh - _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_SIZE;

    left = this.#clamp(left, 0, Math.max(0, vw - _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_SIZE));
    top = this.#clamp(top, 0, Math.max(0, vh - _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_SIZE));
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
      Math.max(0, window.innerWidth - _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_SIZE)
    );
    const top = this.#clamp(
      dragState.top + dy,
      0,
      Math.max(0, window.innerHeight - _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_SIZE)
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
    const left = this.#clamp(rect.left, 0, Math.max(0, window.innerWidth - _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_SIZE));
    const top = this.#clamp(rect.top, 0, Math.max(0, window.innerHeight - _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.BALL_SIZE));
    this.#setPosition(left, top);
  }
}


/***/ },

/***/ "./src/modules/image-downloader.js"
/*!*****************************************!*\
  !*** ./src/modules/image-downloader.js ***!
  \*****************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   ImageDownloader: () => (/* binding */ ImageDownloader)
/* harmony export */ });
/* harmony import */ var _config_constants_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../config/constants.js */ "./src/config/constants.js");
/* harmony import */ var _state_js__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./state.js */ "./src/modules/state.js");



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
    const maxAttempts = _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.MAX_RETRIES + 1;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const controller = new AbortController();
      let timedOut = false;
      let failure = null;
      let buffer = null;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.FETCH_TIMEOUT);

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
    const taskErrors = _state_js__WEBPACK_IMPORTED_MODULE_1__.state.diagnostics.slice();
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


/***/ },

/***/ "./src/modules/initialize.js"
/*!***********************************!*\
  !*** ./src/modules/initialize.js ***!
  \***********************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   init: () => (/* binding */ init)
/* harmony export */ });
/* harmony import */ var _config_constants_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../config/constants.js */ "./src/config/constants.js");
/* harmony import */ var _ui_styles_js__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../ui/styles.js */ "./src/ui/styles.js");
/* harmony import */ var _floating_ball_js__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./floating-ball.js */ "./src/modules/floating-ball.js");
/* harmony import */ var _main_panel_js__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ./main-panel.js */ "./src/modules/main-panel.js");
/* harmony import */ var _image_downloader_js__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ./image-downloader.js */ "./src/modules/image-downloader.js");






// ============================================================
// 初始化
// ============================================================
function init() {
  const floatingBall = new _floating_ball_js__WEBPACK_IMPORTED_MODULE_2__.FloatingBall();
  const mainPanel = new _main_panel_js__WEBPACK_IMPORTED_MODULE_3__.MainPanel(new _image_downloader_js__WEBPACK_IMPORTED_MODULE_4__.ImageDownloader());

  const host = document.createElement('div');
  host.id = _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.SCRIPT_ID + '-host';
  host.style.cssText =
    'all: initial; position: fixed; left: 0; top: 0; width: 0; height: 0;' +
    ' z-index: 2147483647; pointer-events: none;';
  (document.body || document.documentElement).appendChild(host);

  const shadow = host.attachShadow({mode: 'open'});
  const style = document.createElement('style');
  style.textContent = _ui_styles_js__WEBPACK_IMPORTED_MODULE_1__.CSS_TEXT;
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


/***/ },

/***/ "./src/modules/main-panel.js"
/*!***********************************!*\
  !*** ./src/modules/main-panel.js ***!
  \***********************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   MainPanel: () => (/* binding */ MainPanel)
/* harmony export */ });
/* harmony import */ var _utils_common_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../utils/common.js */ "./src/utils/common.js");
/* harmony import */ var _state_js__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./state.js */ "./src/modules/state.js");
/* harmony import */ var _image_downloader_js__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./image-downloader.js */ "./src/modules/image-downloader.js");
/* harmony import */ var _page_resource_scanner_js__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ./page-resource-scanner.js */ "./src/modules/page-resource-scanner.js");
/* harmony import */ var _regex_deriver_js__WEBPACK_IMPORTED_MODULE_4__ = __webpack_require__(/*! ./regex-deriver.js */ "./src/modules/regex-deriver.js");
/* harmony import */ var _resource_model_js__WEBPACK_IMPORTED_MODULE_5__ = __webpack_require__(/*! ./resource-model.js */ "./src/modules/resource-model.js");
/* harmony import */ var _utils_zip_compressor_js__WEBPACK_IMPORTED_MODULE_6__ = __webpack_require__(/*! ../utils/zip-compressor.js */ "./src/utils/zip-compressor.js");
/* harmony import */ var _panel_components_js__WEBPACK_IMPORTED_MODULE_7__ = __webpack_require__(/*! ./panel-components.js */ "./src/modules/panel-components.js");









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
  #resources = new _resource_model_js__WEBPACK_IMPORTED_MODULE_5__.ResourceCollection();
  /** @type {PageResourceScanner} 页面资源扫描服务。 */
  #resourceScanner = new _page_resource_scanner_js__WEBPACK_IMPORTED_MODULE_3__.PageResourceScanner();
  /** @type {RegexDeriver} 由选中 URL 推导正则的服务。 */
  #regexDeriver = new _regex_deriver_js__WEBPACK_IMPORTED_MODULE_4__.RegexDeriver();
  /** @type {ZipCompressor} ZIP32 生成服务。 */
  #zipCompressor = new _utils_zip_compressor_js__WEBPACK_IMPORTED_MODULE_6__.ZipCompressor();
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
    this.#header = new _panel_components_js__WEBPACK_IMPORTED_MODULE_7__.MainPanelHeader();
    this.#statusBar = new _panel_components_js__WEBPACK_IMPORTED_MODULE_7__.MainPanelStatus();
    this.#footer = new _panel_components_js__WEBPACK_IMPORTED_MODULE_7__.MainPanelFooter(this.#statusBar.element);
    this.#resourceList = new _panel_components_js__WEBPACK_IMPORTED_MODULE_7__.ResourceList();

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
    const key = REGEX_KEY_PREFIX + (0,_utils_common_js__WEBPACK_IMPORTED_MODULE_0__.getOrigin)();
    if (lsSet(key, regex)) {
      this.#setStatus('正则表达式已保存');
    } else {
      (0,_state_js__WEBPACK_IMPORTED_MODULE_1__.addDiagnostic)('配置', 'localStorage 写入异常', {result: '失败'});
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
    if (_state_js__WEBPACK_IMPORTED_MODULE_1__.state.lastZipUrl) {
      try {
        URL.revokeObjectURL(_state_js__WEBPACK_IMPORTED_MODULE_1__.state.lastZipUrl);
      } catch (e) {
      }
      _state_js__WEBPACK_IMPORTED_MODULE_1__.state.lastZipUrl = null;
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
      ;(0,_state_js__WEBPACK_IMPORTED_MODULE_1__.addDiagnostic)('正则筛选', '正则表达式异常', {result: '失败'});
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
      ;(0,_state_js__WEBPACK_IMPORTED_MODULE_1__.addDiagnostic)('正则筛选', '反向推导异常', {result: '失败'});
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
      await (0,_utils_common_js__WEBPACK_IMPORTED_MODULE_0__.yieldToUI)();
      this.#resources.clearSelection();
      this.#updateStats();
      this.#resources.replaceAll(await this.#resourceScanner.scan());
      this.#resourceList.render(this.#resources.getAll());
      this.#updateStats();
      this.#setStatus(
        '已重新加载，资源池共 ' + this.#resources.count + ' 张图片。请点击正向匹配进行筛选。'
      );
    } catch (err) {
      ;(0,_state_js__WEBPACK_IMPORTED_MODULE_1__.addDiagnostic)('资源采集', '页面扫描异常', {result: '失败'});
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
        origin: (0,_utils_common_js__WEBPACK_IMPORTED_MODULE_0__.getOrigin)(),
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

      const zipName = 'manga_' + (0,_utils_common_js__WEBPACK_IMPORTED_MODULE_0__.randomString)(8) + '.zip';
      this.#setDownloadLink(URL.createObjectURL(zipBlob), zipName);
      this.#setStatus(
        '完成：成功 ' + downloadResult.successCount + ' 张，失败 ' +
        downloadResult.failCount + ' 张。ZIP 已生成。'
      );
    } catch (err) {
      if (err && err.name === 'ZipLimitError') {
        (0,_state_js__WEBPACK_IMPORTED_MODULE_1__.addDiagnostic)('ZIP 打包', 'ZIP32 容量限制异常', {result: '失败'});
        this.#setStatus(
          'ZIP32 容量超限：' + (err.message || '') +
          '。请减少图片数量后分批下载。',
          true
        );
      } else {
        (0,_state_js__WEBPACK_IMPORTED_MODULE_1__.addDiagnostic)('ZIP 打包', 'ZIP 生成异常', {result: '失败'});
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
    if (_state_js__WEBPACK_IMPORTED_MODULE_1__.state.lastZipUrl) {
      try {
        URL.revokeObjectURL(_state_js__WEBPACK_IMPORTED_MODULE_1__.state.lastZipUrl);
      } catch (e) {
      }
    }
    _state_js__WEBPACK_IMPORTED_MODULE_1__.state.lastZipUrl = url;
    this.#footer.renderDownloadLink(url, name);
  }
}


/***/ },

/***/ "./src/modules/page-resource-scanner.js"
/*!**********************************************!*\
  !*** ./src/modules/page-resource-scanner.js ***!
  \**********************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   PageResourceScanner: () => (/* binding */ PageResourceScanner)
/* harmony export */ });
/* harmony import */ var _utils_common_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../utils/common.js */ "./src/utils/common.js");
/* harmony import */ var _state_js__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./state.js */ "./src/modules/state.js");
/* harmony import */ var _resource_model_js__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./resource-model.js */ "./src/modules/resource-model.js");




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
    const resource = new _resource_model_js__WEBPACK_IMPORTED_MODULE_2__.ResourceItem(rawUrl, sourceType, resources.length);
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
        ;(0,_state_js__WEBPACK_IMPORTED_MODULE_1__.addDiagnostic)('资源采集', 'DOM 资源提取异常', {result: '跳过'});
      }

      if (idx > 0 && idx % 200 === 0) await (0,_utils_common_js__WEBPACK_IMPORTED_MODULE_0__.yieldToUI)();
    }

    return resources;
  }
}


/***/ },

/***/ "./src/modules/panel-components.js"
/*!*****************************************!*\
  !*** ./src/modules/panel-components.js ***!
  \*****************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   MainPanelFooter: () => (/* binding */ MainPanelFooter),
/* harmony export */   MainPanelHeader: () => (/* binding */ MainPanelHeader),
/* harmony export */   MainPanelStatus: () => (/* binding */ MainPanelStatus),
/* harmony export */   ResourceList: () => (/* binding */ ResourceList)
/* harmony export */ });
/* harmony import */ var _config_constants_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../config/constants.js */ "./src/config/constants.js");
/* harmony import */ var _utils_common_js__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../utils/common.js */ "./src/utils/common.js");
/* harmony import */ var _utils_expression_parser_js__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ../utils/expression-parser.js */ "./src/utils/expression-parser.js");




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

    const savedRegex = (0,_utils_common_js__WEBPACK_IMPORTED_MODULE_1__.lsGet)(_config_constants_js__WEBPACK_IMPORTED_MODULE_0__.REGEX_KEY_PREFIX + (0,_utils_common_js__WEBPACK_IMPORTED_MODULE_1__.getOrigin)(), null);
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
    this.#parser = new _utils_expression_parser_js__WEBPACK_IMPORTED_MODULE_2__.Parser({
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


/***/ },

/***/ "./src/modules/regex-deriver.js"
/*!**************************************!*\
  !*** ./src/modules/regex-deriver.js ***!
  \**************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   RegexDeriver: () => (/* binding */ RegexDeriver)
/* harmony export */ });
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


/***/ },

/***/ "./src/modules/resource-model.js"
/*!***************************************!*\
  !*** ./src/modules/resource-model.js ***!
  \***************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   ResourceCollection: () => (/* binding */ ResourceCollection),
/* harmony export */   ResourceItem: () => (/* binding */ ResourceItem)
/* harmony export */ });
/* harmony import */ var _config_constants_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../config/constants.js */ "./src/config/constants.js");
/* harmony import */ var _utils_common_js__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../utils/common.js */ "./src/utils/common.js");
/* harmony import */ var _state_js__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./state.js */ "./src/modules/state.js");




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
    this.#id = (0,_utils_common_js__WEBPACK_IMPORTED_MODULE_1__.randomString)(12);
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
      ;(0,_state_js__WEBPACK_IMPORTED_MODULE_2__.addDiagnostic)('资源采集', 'URL 解析异常', {result: '跳过'});
      return;
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;

    const extMatch = parsed.pathname.match(/\.([a-zA-Z0-9]+)$/);
    const detectedExt = extMatch ? extMatch[1].toLowerCase() : '';
    const imageSource = _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.IMAGE_SOURCE_TYPES.has(this.#sourceType);
    if (detectedExt && !_config_constants_js__WEBPACK_IMPORTED_MODULE_0__.SUPPORTED_EXTS.has(detectedExt) &&
      (!imageSource || detectedExt === 'svg')) return;

    this.#originalUrl = parsed.href;
    this.#normalizedUrl = parsed.origin + parsed.pathname;
    this.#pathname = parsed.pathname;
    this.#ext = _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.SUPPORTED_EXTS.has(detectedExt) ? detectedExt : '';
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
    if (_config_constants_js__WEBPACK_IMPORTED_MODULE_0__.SUPPORTED_EXTS.has(extension)) this.#ext = extension;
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
        if (validate && typeof validate === 'function') {
          try {
            item.hidden = !validate({width: thumbnail.naturalWidth, height: thumbnail.naturalHeight});
          } catch (error) {
            // 忽略资源尺寸校验异常，避免中断列表渲染。
          }
        } else {
          item.hidden = false;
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


/***/ },

/***/ "./src/modules/state.js"
/*!******************************!*\
  !*** ./src/modules/state.js ***!
  \******************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   addDiagnostic: () => (/* binding */ addDiagnostic),
/* harmony export */   state: () => (/* binding */ state)
/* harmony export */ });
/* harmony import */ var _config_constants_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../config/constants.js */ "./src/config/constants.js");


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
  if (state.diagnostics.length >= _config_constants_js__WEBPACK_IMPORTED_MODULE_0__.MAX_DIAGNOSTICS) {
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


/***/ },

/***/ "./src/ui/styles.js"
/*!**************************!*\
  !*** ./src/ui/styles.js ***!
  \**************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   CSS_TEXT: () => (/* binding */ CSS_TEXT)
/* harmony export */ });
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


/***/ },

/***/ "./src/utils/common.js"
/*!*****************************!*\
  !*** ./src/utils/common.js ***!
  \*****************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   getOrigin: () => (/* binding */ getOrigin),
/* harmony export */   lsGet: () => (/* binding */ lsGet),
/* harmony export */   lsSet: () => (/* binding */ lsSet),
/* harmony export */   randomString: () => (/* binding */ randomString),
/* harmony export */   yieldToUI: () => (/* binding */ yieldToUI)
/* harmony export */ });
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


/***/ },

/***/ "./src/utils/expression-parser.js"
/*!****************************************!*\
  !*** ./src/utils/expression-parser.js ***!
  \****************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   Parser: () => (/* binding */ Parser)
/* harmony export */ });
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


/***/ },

/***/ "./src/utils/zip-compressor.js"
/*!*************************************!*\
  !*** ./src/utils/zip-compressor.js ***!
  \*************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   ZipCompressor: () => (/* binding */ ZipCompressor)
/* harmony export */ });
/* harmony import */ var _common_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./common.js */ "./src/utils/common.js");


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
        await (0,_common_js__WEBPACK_IMPORTED_MODULE_0__.yieldToUI)();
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


/***/ }

/******/ 	});
/************************************************************************/
/******/ 	// The module cache
/******/ 	var __webpack_module_cache__ = {};
/******/ 	
/******/ 	// The require function
/******/ 	function __webpack_require__(moduleId) {
/******/ 		// Check if module is in cache
/******/ 		var cachedModule = __webpack_module_cache__[moduleId];
/******/ 		if (cachedModule !== undefined) {
/******/ 			return cachedModule.exports;
/******/ 		}
/******/ 		// Create a new module (and put it into the cache)
/******/ 		var module = __webpack_module_cache__[moduleId] = {
/******/ 			// no module.id needed
/******/ 			// no module.loaded needed
/******/ 			exports: {}
/******/ 		};
/******/ 	
/******/ 		// Execute the module function
/******/ 		if (!(moduleId in __webpack_modules__)) {
/******/ 			delete __webpack_module_cache__[moduleId];
/******/ 			var e = new Error("Cannot find module '" + moduleId + "'");
/******/ 			e.code = 'MODULE_NOT_FOUND';
/******/ 			throw e;
/******/ 		}
/******/ 		__webpack_modules__[moduleId](module, module.exports, __webpack_require__);
/******/ 	
/******/ 		// Return the exports of the module
/******/ 		return module.exports;
/******/ 	}
/******/ 	
/************************************************************************/
/******/ 	/* webpack/runtime/define property getters */
/******/ 	// define getter/value functions for harmony exports
/******/ 	__webpack_require__.d = (exports, definition) => {
/******/ 		for(var key in definition) {
/******/ 			if(__webpack_require__.o(definition, key) && !__webpack_require__.o(exports, key)) {
/******/ 				Object.defineProperty(exports, key, { enumerable: true, get: definition[key] });
/******/ 			}
/******/ 		}
/******/ 	};
/******/ 	
/******/ 	/* webpack/runtime/hasOwnProperty shorthand */
/******/ 	__webpack_require__.o = (obj, prop) => (Object.prototype.hasOwnProperty.call(obj, prop));
/******/ 	
/******/ 	/* webpack/runtime/make namespace object */
/******/ 	// define __esModule on exports
/******/ 	__webpack_require__.r = (exports) => (Object.defineProperties(exports, { [Symbol.toStringTag]: { value: 'Module' }, __esModule: { value: true } }));
/******/ 	
/************************************************************************/
let __webpack_exports__ = {};
// This entry needs to be wrapped in an IIFE because it needs to be isolated against other modules in the chunk.
(() => {
/*!**********************!*\
  !*** ./src/index.js ***!
  \**********************/
__webpack_require__.r(__webpack_exports__);
/* harmony import */ var _modules_initialize_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./modules/initialize.js */ "./src/modules/initialize.js");


if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', _modules_initialize_js__WEBPACK_IMPORTED_MODULE_0__.init, {once: true});
} else {
  (0,_modules_initialize_js__WEBPACK_IMPORTED_MODULE_0__.init)();
}

})();

/******/ })()
;
//# sourceMappingURL=data:application/json;charset=utf-8;base64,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VUFDQTs7VUFFQTtVQUNBO1VBQ0E7VUFDQTtVQUNBO1VBQ0E7VUFDQTtVQUNBO1VBQ0E7VUFDQTtVQUNBO1VBQ0E7VUFDQTs7VUFFQTtVQUNBO1VBQ0E7VUFDQTtVQUNBO1VBQ0E7VUFDQTtVQUNBOztVQUVBO1VBQ0E7VUFDQTs7OztVQzVCQTtVQUNBO1VBQ0E7VUFDQTtVQUNBLHlDQUF5Qyx3Q0FBd0M7VUFDakY7VUFDQTtVQUNBLEU7OztVQ1BBLHlGOzs7VUNBQTtVQUNBLHlFQUF5RSx3QkFBd0IsaUJBQWlCLGdCQUFnQixlQUFlLEc7Ozs7Ozs7Ozs7O0FDRHBHOztBQUU3QztBQUNBLGdEQUFnRCx3REFBSSxHQUFHLFdBQVc7QUFDbEUsRUFBRTtBQUNGLEVBQUUsNERBQUk7QUFDTiIsInNvdXJjZXMiOlsid2VicGFjazovL21hbmdhLWltYWdlLWJhdGNoLXVzZXJzY3JpcHQvLi9zcmMvY29uZmlnL2NvbnN0YW50cy5qcyIsIndlYnBhY2s6Ly9tYW5nYS1pbWFnZS1iYXRjaC11c2Vyc2NyaXB0Ly4vc3JjL21vZHVsZXMvZmxvYXRpbmctYmFsbC5qcyIsIndlYnBhY2s6Ly9tYW5nYS1pbWFnZS1iYXRjaC11c2Vyc2NyaXB0Ly4vc3JjL21vZHVsZXMvaW1hZ2UtZG93bmxvYWRlci5qcyIsIndlYnBhY2s6Ly9tYW5nYS1pbWFnZS1iYXRjaC11c2Vyc2NyaXB0Ly4vc3JjL21vZHVsZXMvaW5pdGlhbGl6ZS5qcyIsIndlYnBhY2s6Ly9tYW5nYS1pbWFnZS1iYXRjaC11c2Vyc2NyaXB0Ly4vc3JjL21vZHVsZXMvbWFpbi1wYW5lbC5qcyIsIndlYnBhY2s6Ly9tYW5nYS1pbWFnZS1iYXRjaC11c2Vyc2NyaXB0Ly4vc3JjL21vZHVsZXMvcGFnZS1yZXNvdXJjZS1zY2FubmVyLmpzIiwid2VicGFjazovL21hbmdhLWltYWdlLWJhdGNoLXVzZXJzY3JpcHQvLi9zcmMvbW9kdWxlcy9wYW5lbC1jb21wb25lbnRzLmpzIiwid2VicGFjazovL21hbmdhLWltYWdlLWJhdGNoLXVzZXJzY3JpcHQvLi9zcmMvbW9kdWxlcy9yZWdleC1kZXJpdmVyLmpzIiwid2VicGFjazovL21hbmdhLWltYWdlLWJhdGNoLXVzZXJzY3JpcHQvLi9zcmMvbW9kdWxlcy9yZXNvdXJjZS1tb2RlbC5qcyIsIndlYnBhY2s6Ly9tYW5nYS1pbWFnZS1iYXRjaC11c2Vyc2NyaXB0Ly4vc3JjL21vZHVsZXMvc3RhdGUuanMiLCJ3ZWJwYWNrOi8vbWFuZ2EtaW1hZ2UtYmF0Y2gtdXNlcnNjcmlwdC8uL3NyYy91aS9zdHlsZXMuanMiLCJ3ZWJwYWNrOi8vbWFuZ2EtaW1hZ2UtYmF0Y2gtdXNlcnNjcmlwdC8uL3NyYy91dGlscy9jb21tb24uanMiLCJ3ZWJwYWNrOi8vbWFuZ2EtaW1hZ2UtYmF0Y2gtdXNlcnNjcmlwdC8uL3NyYy91dGlscy9leHByZXNzaW9uLXBhcnNlci5qcyIsIndlYnBhY2s6Ly9tYW5nYS1pbWFnZS1iYXRjaC11c2Vyc2NyaXB0Ly4vc3JjL3V0aWxzL3ppcC1jb21wcmVzc29yLmpzIiwid2VicGFjazovL21hbmdhLWltYWdlLWJhdGNoLXVzZXJzY3JpcHQvd2VicGFjay9ib290c3RyYXAiLCJ3ZWJwYWNrOi8vbWFuZ2EtaW1hZ2UtYmF0Y2gtdXNlcnNjcmlwdC93ZWJwYWNrL3J1bnRpbWUvZGVmaW5lIHByb3BlcnR5IGdldHRlcnMiLCJ3ZWJwYWNrOi8vbWFuZ2EtaW1hZ2UtYmF0Y2gtdXNlcnNjcmlwdC93ZWJwYWNrL3J1bnRpbWUvaGFzT3duUHJvcGVydHkgc2hvcnRoYW5kIiwid2VicGFjazovL21hbmdhLWltYWdlLWJhdGNoLXVzZXJzY3JpcHQvd2VicGFjay9ydW50aW1lL21ha2UgbmFtZXNwYWNlIG9iamVjdCIsIndlYnBhY2s6Ly9tYW5nYS1pbWFnZS1iYXRjaC11c2Vyc2NyaXB0Ly4vc3JjL2luZGV4LmpzIl0sInNvdXJjZXNDb250ZW50IjpbIi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuLy8g5bi46YePXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cbmV4cG9ydCBjb25zdCBTQ1JJUFRfSUQgPSAnbWFuZ2EtemlwLWhlbHBlcic7XG5leHBvcnQgY29uc3QgUkVHRVhfS0VZX1BSRUZJWCA9ICdtYW5nYV96aXBfcmVnZXhfJztcbmV4cG9ydCBjb25zdCBCQUxMX1BPU19LRVkgPSAnbWFuZ2FfemlwX2JhbGxfcG9zJztcbmV4cG9ydCBjb25zdCBTVVBQT1JURURfRVhUUyA9IG5ldyBTZXQoWydqcGcnLCAnanBlZycsICdwbmcnLCAnd2VicCcsICdnaWYnLCAnYXZpZicsICdibXAnLCAnaWNvJ10pO1xuZXhwb3J0IGNvbnN0IElNQUdFX1NPVVJDRV9UWVBFUyA9IG5ldyBTZXQoW1xuICAnaW1nJywgJ2Nzcy1pbmxpbmUnLCAnY3NzJywgJ3NyY3NldCcsICdsYXp5LXNyY3NldCcsICdsYXp5LWltZycsICdsYXp5J1xuXSk7XG5leHBvcnQgY29uc3QgRkVUQ0hfVElNRU9VVCA9IDMwMDAwO1xuZXhwb3J0IGNvbnN0IE1BWF9SRVRSSUVTID0gMjtcbmV4cG9ydCBjb25zdCBNQVhfRElBR05PU1RJQ1MgPSAzMDA7XG5leHBvcnQgY29uc3QgQkFMTF9TSVpFID0gNTI7XG4iLCJpbXBvcnQge0JBTExfUE9TX0tFWSwgQkFMTF9TSVpFfSBmcm9tICcuLi9jb25maWcvY29uc3RhbnRzLmpzJztcbmltcG9ydCB7bHNHZXQsIGxzU2V0fSBmcm9tICcuLi91dGlscy9jb21tb24uanMnO1xuXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cbi8vIOaCrOa1rueQg+aLluaLveS4juS9jee9ruiusOW/hlxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG4vKiog566h55CG5Y+v5ouW5Yqo5oKs5rWu55CD55qE5L2N572u44CB5oyB5LmF5YyW5Y+K5Lqk5LqS5LqL5Lu244CCICovXG5leHBvcnQgY2xhc3MgRmxvYXRpbmdCYWxsIHtcbiAgLyoqIEB0eXBlIHtIVE1MRWxlbWVudH0g5oKs5rWu55CD5qC56IqC54K544CCICovXG4gICNlbGVtZW50O1xuICAvKiogQHR5cGUge3twb2ludGVySWQ6IG51bWJlciwgc3RhcnRYOiBudW1iZXIsIHN0YXJ0WTogbnVtYmVyLCBsZWZ0OiBudW1iZXIsIHRvcDogbnVtYmVyLCBtb3ZlZDogYm9vbGVhbn18bnVsbH0g5b2T5YmN5oyH6ZKI5ouW5ou954q25oCB44CCICovXG4gICNkcmFnU3RhdGUgPSBudWxsO1xuICAvKiogQHR5cGUge01hcDxzdHJpbmcsIFNldDxmdW5jdGlvbihDb21wb25lbnRFdmVudCk6IHZvaWQ+Pn0g5oyJ5LqL5Lu25ZCN5L+d5a2Y55qE55uR5ZCs5Zmo6ZuG5ZCI44CCICovXG4gICNsaXN0ZW5lcnMgPSBuZXcgTWFwKCk7XG5cbiAgLyoqIOWIm+W7uuaCrOa1rueQgyBET00g6IqC54K544CCXG4gICAqIEByZXR1cm5zIHtIVE1MRWxlbWVudH0g5oKs5rWu55CD5qC56IqC54K544CCXG4gICAqL1xuICAjY3JlYXRlRWxlbWVudCgpIHtcbiAgICBjb25zdCBlbGVtZW50ID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7XG4gICAgZWxlbWVudC5jbGFzc05hbWUgPSAnYmFsbCc7XG4gICAgZWxlbWVudC5pZCA9ICdtei1iYWxsJztcbiAgICBlbGVtZW50LnRpdGxlID0gJ+a8q+eUu+WbvueJh+aJk+WMhSc7XG4gICAgZWxlbWVudC50ZXh0Q29udGVudCA9ICflm74nO1xuICAgIHJldHVybiBlbGVtZW50O1xuICB9XG5cbiAgLyoqIOWIm+W7uuaCrOa1rueQg+W5tuazqOWGjOaLluWKqOOAgeeql+WPo+S6i+S7tuOAgiAqL1xuICBjb25zdHJ1Y3RvcigpIHtcbiAgICB0aGlzLiNlbGVtZW50ID0gdGhpcy4jY3JlYXRlRWxlbWVudCgpO1xuXG4gICAgdGhpcy4jZWxlbWVudC5hZGRFdmVudExpc3RlbmVyKCdwb2ludGVyZG93bicsIHRoaXMuI29uUG9pbnRlckRvd24uYmluZCh0aGlzKSk7XG4gICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJtb3ZlJywgdGhpcy4jb25Qb2ludGVyTW92ZS5iaW5kKHRoaXMpKTtcbiAgICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcnVwJywgdGhpcy4jb25Qb2ludGVyVXAuYmluZCh0aGlzKSk7XG4gICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJjYW5jZWwnLCB0aGlzLiNvblBvaW50ZXJDYW5jZWwuYmluZCh0aGlzKSk7XG4gICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ3Jlc2l6ZScsIHRoaXMuI29uUmVzaXplLmJpbmQodGhpcykpO1xuICAgIHRoaXMuI2xvYWRQb3NpdGlvbigpO1xuICB9XG5cbiAgLyoqIEByZXR1cm5zIHtIVE1MRWxlbWVudH0g5oKs5rWu55CD5qC56IqC54K544CCICovXG4gIGdldCBlbGVtZW50KCkge1xuICAgIHJldHVybiB0aGlzLiNlbGVtZW50O1xuICB9XG5cbiAgLyoqIOiuoumYheaCrOa1rueQg+S6i+S7tuOAglxuICAgKiBAcGFyYW0ge3N0cmluZ30gZXZlbnROYW1lIOS6i+S7tuWQjeensOOAglxuICAgKiBAcGFyYW0ge2Z1bmN0aW9uKENvbXBvbmVudEV2ZW50KTogdm9pZH0gbGlzdGVuZXIg5LqL5Lu255uR5ZCs5Ye95pWw44CCXG4gICAqIEByZXR1cm5zIHt0aGlzfSDlvZPliY3lrp7kvovvvIzmlK/mjIHpk77lvI/osIPnlKjjgIJcbiAgICovXG4gIG9uKGV2ZW50TmFtZSwgbGlzdGVuZXIpIHtcbiAgICBpZiAodHlwZW9mIGxpc3RlbmVyICE9PSAnZnVuY3Rpb24nKSB7XG4gICAgICB0aHJvdyBuZXcgVHlwZUVycm9yKCfkuovku7bnm5HlkKzlmajlv4XpobvmmK/lh73mlbAnKTtcbiAgICB9XG4gICAgaWYgKCF0aGlzLiNsaXN0ZW5lcnMuaGFzKGV2ZW50TmFtZSkpIHRoaXMuI2xpc3RlbmVycy5zZXQoZXZlbnROYW1lLCBuZXcgU2V0KCkpO1xuICAgIHRoaXMuI2xpc3RlbmVycy5nZXQoZXZlbnROYW1lKS5hZGQobGlzdGVuZXIpO1xuICAgIHJldHVybiB0aGlzO1xuICB9XG5cbiAgLyoqIOWwhuaVsOWAvOmZkOWItuWcqOe7meWumui+ueeVjOWGheOAglxuICAgKiBAcGFyYW0ge251bWJlcn0gdmFsdWUg5b6F6ZmQ5Yi25pWw5YC844CCXG4gICAqIEBwYXJhbSB7bnVtYmVyfSBtaW4g5LiL55WM44CCXG4gICAqIEBwYXJhbSB7bnVtYmVyfSBtYXgg5LiK55WM44CCXG4gICAqIEByZXR1cm5zIHtudW1iZXJ9IOmZkOWItuWQjueahOaVsOWAvOOAglxuICAgKi9cbiAgI2NsYW1wKHZhbHVlLCBtaW4sIG1heCkge1xuICAgIGlmIChtYXggPCBtaW4pIG1heCA9IG1pbjtcbiAgICByZXR1cm4gTWF0aC5taW4obWF4LCBNYXRoLm1heChtaW4sIHZhbHVlKSk7XG4gIH1cblxuICAvKiog5ZCR5bey6K6i6ZiF55qE55uR5ZCs5Zmo5YiG5Y+R5LqL5Lu244CCXG4gICAqIEBwYXJhbSB7c3RyaW5nfSBldmVudE5hbWUg5LqL5Lu25ZCN56ew44CCXG4gICAqIEBwYXJhbSB7Kn0gZGV0YWlsIOS6i+S7tuaQuuW4pueahOaVsOaNruOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gICNlbWl0KGV2ZW50TmFtZSwgZGV0YWlsKSB7XG4gICAgY29uc3QgbGlzdGVuZXJzID0gdGhpcy4jbGlzdGVuZXJzLmdldChldmVudE5hbWUpO1xuICAgIGlmICghbGlzdGVuZXJzKSByZXR1cm47XG4gICAgY29uc3QgZXZlbnQgPSB7dHlwZTogZXZlbnROYW1lLCB0YXJnZXQ6IHRoaXMsIGRldGFpbDogZGV0YWlsfTtcbiAgICBBcnJheS5mcm9tKGxpc3RlbmVycykuZm9yRWFjaCgobGlzdGVuZXIpID0+IGxpc3RlbmVyKGV2ZW50KSk7XG4gIH1cblxuICAvKiog5pu05paw5oKs5rWu55CD55qE6KeG5Y+j5L2N572u44CCXG4gICAqIEBwYXJhbSB7bnVtYmVyfSBsZWZ0IOi3neinhuWPo+W3puS+p+eahOWDj+e0oOWAvOOAglxuICAgKiBAcGFyYW0ge251bWJlcn0gdG9wIOi3neinhuWPo+mhtumDqOeahOWDj+e0oOWAvOOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gICNzZXRQb3NpdGlvbihsZWZ0LCB0b3ApIHtcbiAgICB0aGlzLiNlbGVtZW50LnN0eWxlLmxlZnQgPSBsZWZ0ICsgJ3B4JztcbiAgICB0aGlzLiNlbGVtZW50LnN0eWxlLnRvcCA9IHRvcCArICdweCc7XG4gIH1cblxuICAvKiog5LuO5pys5Zyw5a2Y5YKo6K+75Y+W5bm25L+u5q2j5oKs5rWu55CD5L2N572u44CCXG4gICAqIEByZXR1cm5zIHt2b2lkfVxuICAgKi9cbiAgI2xvYWRQb3NpdGlvbigpIHtcbiAgICBjb25zdCByYXcgPSBsc0dldChCQUxMX1BPU19LRVksIG51bGwpO1xuICAgIGxldCBsZWZ0ID0gbnVsbDtcbiAgICBsZXQgdG9wID0gbnVsbDtcblxuICAgIGlmIChyYXcpIHtcbiAgICAgIHRyeSB7XG4gICAgICAgIGNvbnN0IHBvcyA9IEpTT04ucGFyc2UocmF3KTtcbiAgICAgICAgaWYgKHR5cGVvZiBwb3MubGVmdCA9PT0gJ251bWJlcicgJiYgdHlwZW9mIHBvcy50b3AgPT09ICdudW1iZXInKSB7XG4gICAgICAgICAgbGVmdCA9IHBvcy5sZWZ0O1xuICAgICAgICAgIHRvcCA9IHBvcy50b3A7XG4gICAgICAgIH1cbiAgICAgIH0gY2F0Y2ggKGUpIHtcbiAgICAgIH1cbiAgICB9XG5cbiAgICBpZiAobGVmdCA9PSBudWxsIHx8IHRvcCA9PSBudWxsKSB7XG4gICAgICBsZWZ0ID0gTWF0aC5tYXgoMCwgd2luZG93LmlubmVyV2lkdGggLSBCQUxMX1NJWkUgLSAxMik7XG4gICAgICB0b3AgPSBNYXRoLm1heCgwLCBNYXRoLm1pbigxNjAsIHdpbmRvdy5pbm5lckhlaWdodCAtIEJBTExfU0laRSAtIDEyKSk7XG4gICAgfVxuXG4gICAgbGVmdCA9IHRoaXMuI2NsYW1wKGxlZnQsIDAsIE1hdGgubWF4KDAsIHdpbmRvdy5pbm5lcldpZHRoIC0gQkFMTF9TSVpFKSk7XG4gICAgdG9wID0gdGhpcy4jY2xhbXAodG9wLCAwLCBNYXRoLm1heCgwLCB3aW5kb3cuaW5uZXJIZWlnaHQgLSBCQUxMX1NJWkUpKTtcbiAgICB0aGlzLiNzZXRQb3NpdGlvbihsZWZ0LCB0b3ApO1xuICB9XG5cbiAgLyoqIOWwhuW9k+WJjeaCrOa1rueQg+S9jee9ruS/neWtmOWIsOacrOWcsOWtmOWCqOOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gICNzYXZlUG9zaXRpb24oKSB7XG4gICAgY29uc3QgcmVjdCA9IHRoaXMuI2VsZW1lbnQuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCk7XG4gICAgY29uc3QgbGVmdCA9IHRoaXMuI2NsYW1wKHJlY3QubGVmdCwgMCwgTWF0aC5tYXgoMCwgd2luZG93LmlubmVyV2lkdGggLSBCQUxMX1NJWkUpKTtcbiAgICBjb25zdCB0b3AgPSB0aGlzLiNjbGFtcChyZWN0LnRvcCwgMCwgTWF0aC5tYXgoMCwgd2luZG93LmlubmVySGVpZ2h0IC0gQkFMTF9TSVpFKSk7XG4gICAgbHNTZXQoQkFMTF9QT1NfS0VZLCBKU09OLnN0cmluZ2lmeSh7bGVmdDogbGVmdCwgdG9wOiB0b3B9KSk7XG4gIH1cblxuICAvKiog5bCG5oKs5rWu55CD5ZC46ZmE5Yiw6KeG5Y+j6L6557yY5bm26ZmQ5Yi25Zyo5Y+v6KeG5Yy65Z+f5YaF44CCXG4gICAqIEByZXR1cm5zIHt2b2lkfVxuICAgKi9cbiAgI3NuYXBUb0VkZ2UoKSB7XG4gICAgY29uc3QgcmVjdCA9IHRoaXMuI2VsZW1lbnQuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCk7XG4gICAgY29uc3QgdncgPSB3aW5kb3cuaW5uZXJXaWR0aDtcbiAgICBjb25zdCB2aCA9IHdpbmRvdy5pbm5lckhlaWdodDtcbiAgICBsZXQgbGVmdCA9IHJlY3QubGVmdDtcbiAgICBsZXQgdG9wID0gcmVjdC50b3A7XG4gICAgY29uc3Qgc25hcCA9IDI0O1xuXG4gICAgaWYgKGxlZnQgPCBzbmFwKSBsZWZ0ID0gMDtcbiAgICBlbHNlIGlmIChsZWZ0ICsgQkFMTF9TSVpFID4gdncgLSBzbmFwKSBsZWZ0ID0gdncgLSBCQUxMX1NJWkU7XG5cbiAgICBpZiAodG9wIDwgc25hcCkgdG9wID0gMDtcbiAgICBlbHNlIGlmICh0b3AgKyBCQUxMX1NJWkUgPiB2aCAtIHNuYXApIHRvcCA9IHZoIC0gQkFMTF9TSVpFO1xuXG4gICAgbGVmdCA9IHRoaXMuI2NsYW1wKGxlZnQsIDAsIE1hdGgubWF4KDAsIHZ3IC0gQkFMTF9TSVpFKSk7XG4gICAgdG9wID0gdGhpcy4jY2xhbXAodG9wLCAwLCBNYXRoLm1heCgwLCB2aCAtIEJBTExfU0laRSkpO1xuICAgIHRoaXMuI3NldFBvc2l0aW9uKGxlZnQsIHRvcCk7XG4gIH1cblxuICAvKiog6K6w5b2V5ouW5ou96LW354K55bm25o2V6I635rS75Yqo5oyH6ZKI44CCXG4gICAqIEBwYXJhbSB7UG9pbnRlckV2ZW50fSBlIOaMh+mSiOaMieS4i+S6i+S7tuOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gICNvblBvaW50ZXJEb3duKGUpIHtcbiAgICBpZiAoZS5idXR0b24gIT0gbnVsbCAmJiBlLmJ1dHRvbiAhPT0gMCkgcmV0dXJuO1xuICAgIGNvbnN0IHJlY3QgPSB0aGlzLiNlbGVtZW50LmdldEJvdW5kaW5nQ2xpZW50UmVjdCgpO1xuICAgIHRoaXMuI2RyYWdTdGF0ZSA9IHtcbiAgICAgIHBvaW50ZXJJZDogZS5wb2ludGVySWQsXG4gICAgICBzdGFydFg6IGUuY2xpZW50WCxcbiAgICAgIHN0YXJ0WTogZS5jbGllbnRZLFxuICAgICAgbGVmdDogcmVjdC5sZWZ0LFxuICAgICAgdG9wOiByZWN0LnRvcCxcbiAgICAgIG1vdmVkOiBmYWxzZVxuICAgIH07XG4gICAgdHJ5IHtcbiAgICAgIHRoaXMuI2VsZW1lbnQuc2V0UG9pbnRlckNhcHR1cmUoZS5wb2ludGVySWQpO1xuICAgIH0gY2F0Y2ggKGVycikge1xuICAgIH1cbiAgICBlLnByZXZlbnREZWZhdWx0KCk7XG4gIH1cblxuICAvKiog5qC55o2u5oyH6ZKI56e75Yqo5pu05paw5oKs5rWu55CD5L2N572u44CCXG4gICAqIEBwYXJhbSB7UG9pbnRlckV2ZW50fSBlIOaMh+mSiOenu+WKqOS6i+S7tuOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gICNvblBvaW50ZXJNb3ZlKGUpIHtcbiAgICBjb25zdCBkcmFnU3RhdGUgPSB0aGlzLiNkcmFnU3RhdGU7XG4gICAgaWYgKCFkcmFnU3RhdGUgfHwgZS5wb2ludGVySWQgIT09IGRyYWdTdGF0ZS5wb2ludGVySWQpIHJldHVybjtcbiAgICBjb25zdCBkeCA9IGUuY2xpZW50WCAtIGRyYWdTdGF0ZS5zdGFydFg7XG4gICAgY29uc3QgZHkgPSBlLmNsaWVudFkgLSBkcmFnU3RhdGUuc3RhcnRZO1xuXG4gICAgaWYgKCFkcmFnU3RhdGUubW92ZWQgJiYgKE1hdGguYWJzKGR4KSA+IDUgfHwgTWF0aC5hYnMoZHkpID4gNSkpIHtcbiAgICAgIGRyYWdTdGF0ZS5tb3ZlZCA9IHRydWU7XG4gICAgfVxuICAgIGlmICghZHJhZ1N0YXRlLm1vdmVkKSByZXR1cm47XG5cbiAgICBjb25zdCBsZWZ0ID0gdGhpcy4jY2xhbXAoXG4gICAgICBkcmFnU3RhdGUubGVmdCArIGR4LFxuICAgICAgMCxcbiAgICAgIE1hdGgubWF4KDAsIHdpbmRvdy5pbm5lcldpZHRoIC0gQkFMTF9TSVpFKVxuICAgICk7XG4gICAgY29uc3QgdG9wID0gdGhpcy4jY2xhbXAoXG4gICAgICBkcmFnU3RhdGUudG9wICsgZHksXG4gICAgICAwLFxuICAgICAgTWF0aC5tYXgoMCwgd2luZG93LmlubmVySGVpZ2h0IC0gQkFMTF9TSVpFKVxuICAgICk7XG4gICAgdGhpcy4jc2V0UG9zaXRpb24obGVmdCwgdG9wKTtcbiAgfVxuXG4gIC8qKiDnu5PmnZ/mi5bmi73vvIzkv53lrZjkvY3nva7miJbop6blj5Hngrnlh7vkuovku7bjgIJcbiAgICogQHBhcmFtIHtQb2ludGVyRXZlbnR9IGUg5oyH6ZKI5oqs6LW35LqL5Lu244CCXG4gICAqIEByZXR1cm5zIHt2b2lkfVxuICAgKi9cbiAgI29uUG9pbnRlclVwKGUpIHtcbiAgICBjb25zdCBkcmFnU3RhdGUgPSB0aGlzLiNkcmFnU3RhdGU7XG4gICAgaWYgKCFkcmFnU3RhdGUgfHwgZS5wb2ludGVySWQgIT09IGRyYWdTdGF0ZS5wb2ludGVySWQpIHJldHVybjtcbiAgICB0cnkge1xuICAgICAgdGhpcy4jZWxlbWVudC5yZWxlYXNlUG9pbnRlckNhcHR1cmUoZS5wb2ludGVySWQpO1xuICAgIH0gY2F0Y2ggKGVycikge1xuICAgIH1cbiAgICB0aGlzLiNkcmFnU3RhdGUgPSBudWxsO1xuXG4gICAgaWYgKGRyYWdTdGF0ZS5tb3ZlZCkge1xuICAgICAgdGhpcy4jc25hcFRvRWRnZSgpO1xuICAgICAgdGhpcy4jc2F2ZVBvc2l0aW9uKCk7XG4gICAgICBjb25zdCByZWN0ID0gdGhpcy4jZWxlbWVudC5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKTtcbiAgICAgIHRoaXMuI2VtaXQoJ2RyYWdlbmQnLCB7bGVmdDogcmVjdC5sZWZ0LCB0b3A6IHJlY3QudG9wfSk7XG4gICAgfSBlbHNlIHtcbiAgICAgIHRoaXMuI2VtaXQoJ2NsaWNrJyk7XG4gICAgfVxuICB9XG5cbiAgLyoqIOWkhOeQhuiiq+WPlua2iOeahOaMh+mSiOaTjeS9nOW5tua4hemZpOaLluaLveeKtuaAgeOAglxuICAgKiBAcGFyYW0ge1BvaW50ZXJFdmVudH0gZSDmjIfpkojlj5bmtojkuovku7bjgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICAjb25Qb2ludGVyQ2FuY2VsKGUpIHtcbiAgICBpZiAoIXRoaXMuI2RyYWdTdGF0ZSB8fCBlLnBvaW50ZXJJZCAhPT0gdGhpcy4jZHJhZ1N0YXRlLnBvaW50ZXJJZCkgcmV0dXJuO1xuICAgIHRyeSB7XG4gICAgICB0aGlzLiNlbGVtZW50LnJlbGVhc2VQb2ludGVyQ2FwdHVyZShlLnBvaW50ZXJJZCk7XG4gICAgfSBjYXRjaCAoZXJyKSB7XG4gICAgfVxuICAgIHRoaXMuI2RyYWdTdGF0ZSA9IG51bGw7XG4gIH1cblxuICAvKiog6KeG5Y+j5bC65a+45Y+Y5YyW5pe25bCG5oKs5rWu55CD6ZmQ5Yi25Zyo5Y+v6KeB6IyD5Zu044CCXG4gICAqIEByZXR1cm5zIHt2b2lkfVxuICAgKi9cbiAgI29uUmVzaXplKCkge1xuICAgIGNvbnN0IHJlY3QgPSB0aGlzLiNlbGVtZW50LmdldEJvdW5kaW5nQ2xpZW50UmVjdCgpO1xuICAgIGNvbnN0IGxlZnQgPSB0aGlzLiNjbGFtcChyZWN0LmxlZnQsIDAsIE1hdGgubWF4KDAsIHdpbmRvdy5pbm5lcldpZHRoIC0gQkFMTF9TSVpFKSk7XG4gICAgY29uc3QgdG9wID0gdGhpcy4jY2xhbXAocmVjdC50b3AsIDAsIE1hdGgubWF4KDAsIHdpbmRvdy5pbm5lckhlaWdodCAtIEJBTExfU0laRSkpO1xuICAgIHRoaXMuI3NldFBvc2l0aW9uKGxlZnQsIHRvcCk7XG4gIH1cbn1cbiIsImltcG9ydCB7RkVUQ0hfVElNRU9VVCwgTUFYX1JFVFJJRVN9IGZyb20gJy4uL2NvbmZpZy9jb25zdGFudHMuanMnO1xuaW1wb3J0IHtzdGF0ZX0gZnJvbSAnLi9zdGF0ZS5qcyc7XG5cbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuLy8g5LiL6L29XG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cbi8qKiDlubblj5HkuIvovb3otYTmupDjgIHor4bliKvlm77niYfmoLzlvI/lubbmsYfmgLvku7vliqHnu5PmnpzjgIIgKi9cbmV4cG9ydCBjbGFzcyBJbWFnZURvd25sb2FkZXIge1xuICAvKiog562J5b6F5oyH5a6a5pe26ZW/5ZCO57un57ut5byC5q2l5Lu75Yqh44CCXG4gICAqIEBwYXJhbSB7bnVtYmVyfSBtcyDnrYnlvoXmr6vnp5LmlbDjgIJcbiAgICogQHJldHVybnMge1Byb21pc2U8dm9pZD59IOetieW+heWujOaIkOeahCBQcm9taXNl44CCXG4gICAqL1xuICAjc2xlZXAobXMpIHtcbiAgICByZXR1cm4gbmV3IFByb21pc2UoKHJlc29sdmUpID0+IHNldFRpbWVvdXQocmVzb2x2ZSwgbXMpKTtcbiAgfVxuXG4gIC8qKiDmoLnmja4gSFRUUCBDb250ZW50LVR5cGUg6I635Y+W5bey5pSv5oyB55qE5Zu+54mH5omp5bGV5ZCN44CCXG4gICAqIEBwYXJhbSB7c3RyaW5nfG51bGx9IGNvbnRlbnRUeXBlIOWTjeW6lCBDb250ZW50LVR5cGXjgIJcbiAgICogQHJldHVybnMge3N0cmluZ30g6K+G5Yir5Yiw55qE5omp5bGV5ZCN77yb5LiN5pSv5oyB5pe25Li656m65a2X56ym5Liy44CCXG4gICAqL1xuICAjZ2V0RXh0ZW5zaW9uRnJvbUNvbnRlbnRUeXBlKGNvbnRlbnRUeXBlKSB7XG4gICAgY29uc3QgdHlwZSA9IFN0cmluZyhjb250ZW50VHlwZSB8fCAnJykuc3BsaXQoJzsnKVswXS50cmltKCkudG9Mb3dlckNhc2UoKTtcbiAgICBjb25zdCBleHRlbnNpb25zID0ge1xuICAgICAgJ2ltYWdlL2pwZWcnOiAnanBnJyxcbiAgICAgICdpbWFnZS9qcGcnOiAnanBnJyxcbiAgICAgICdpbWFnZS9wbmcnOiAncG5nJyxcbiAgICAgICdpbWFnZS93ZWJwJzogJ3dlYnAnLFxuICAgICAgJ2ltYWdlL2dpZic6ICdnaWYnLFxuICAgICAgJ2ltYWdlL2F2aWYnOiAnYXZpZicsXG4gICAgICAnaW1hZ2UvYm1wJzogJ2JtcCcsXG4gICAgICAnaW1hZ2UveC1pY29uJzogJ2ljbycsXG4gICAgICAnaW1hZ2Uvdm5kLm1pY3Jvc29mdC5pY29uJzogJ2ljbydcbiAgICB9O1xuICAgIHJldHVybiBleHRlbnNpb25zW3R5cGVdIHx8ICcnO1xuICB9XG5cbiAgLyoqIOagueaNruWbvueJh+aWh+S7tuWktOetvuWQjeivhuWIq+agvOW8j+OAglxuICAgKiBAcGFyYW0ge1VpbnQ4QXJyYXl9IGJ5dGVzIOWbvueJh+WTjeW6lOaVsOaNruOAglxuICAgKiBAcmV0dXJucyB7c3RyaW5nfSDor4bliKvliLDnmoTmianlsZXlkI3vvJvml6Dms5Xor4bliKvml7bkuLrnqbrlrZfnrKbkuLLjgIJcbiAgICovXG4gICNnZXRFeHRlbnNpb25Gcm9tSW1hZ2VEYXRhKGJ5dGVzKSB7XG4gICAgaWYgKGJ5dGVzLmxlbmd0aCA+PSAzICYmIGJ5dGVzWzBdID09PSAweEZGICYmIGJ5dGVzWzFdID09PSAweEQ4ICYmIGJ5dGVzWzJdID09PSAweEZGKSByZXR1cm4gJ2pwZyc7XG4gICAgaWYgKFxuICAgICAgYnl0ZXMubGVuZ3RoID49IDggJiYgYnl0ZXNbMF0gPT09IDB4ODkgJiYgYnl0ZXNbMV0gPT09IDB4NTAgJiZcbiAgICAgIGJ5dGVzWzJdID09PSAweDRFICYmIGJ5dGVzWzNdID09PSAweDQ3ICYmIGJ5dGVzWzRdID09PSAweDBEICYmXG4gICAgICBieXRlc1s1XSA9PT0gMHgwQSAmJiBieXRlc1s2XSA9PT0gMHgxQSAmJiBieXRlc1s3XSA9PT0gMHgwQVxuICAgICkgcmV0dXJuICdwbmcnO1xuICAgIGlmIChieXRlcy5sZW5ndGggPj0gNikge1xuICAgICAgY29uc3Qgc2lnbmF0dXJlID0gU3RyaW5nLmZyb21DaGFyQ29kZS5hcHBseShudWxsLCBieXRlcy5zdWJhcnJheSgwLCA2KSk7XG4gICAgICBpZiAoc2lnbmF0dXJlID09PSAnR0lGODdhJyB8fCBzaWduYXR1cmUgPT09ICdHSUY4OWEnKSByZXR1cm4gJ2dpZic7XG4gICAgfVxuICAgIGlmIChieXRlcy5sZW5ndGggPj0gMTIpIHtcbiAgICAgIGNvbnN0IHJpZmYgPSBTdHJpbmcuZnJvbUNoYXJDb2RlLmFwcGx5KG51bGwsIGJ5dGVzLnN1YmFycmF5KDAsIDQpKTtcbiAgICAgIGNvbnN0IHdlYnAgPSBTdHJpbmcuZnJvbUNoYXJDb2RlLmFwcGx5KG51bGwsIGJ5dGVzLnN1YmFycmF5KDgsIDEyKSk7XG4gICAgICBpZiAocmlmZiA9PT0gJ1JJRkYnICYmIHdlYnAgPT09ICdXRUJQJykgcmV0dXJuICd3ZWJwJztcbiAgICAgIGNvbnN0IGJveFR5cGUgPSBTdHJpbmcuZnJvbUNoYXJDb2RlLmFwcGx5KG51bGwsIGJ5dGVzLnN1YmFycmF5KDQsIDgpKTtcbiAgICAgIGNvbnN0IGJyYW5kID0gU3RyaW5nLmZyb21DaGFyQ29kZS5hcHBseShudWxsLCBieXRlcy5zdWJhcnJheSg4LCAxMikpO1xuICAgICAgaWYgKGJveFR5cGUgPT09ICdmdHlwJyAmJiAoYnJhbmQgPT09ICdhdmlmJyB8fCBicmFuZCA9PT0gJ2F2aXMnKSkgcmV0dXJuICdhdmlmJztcbiAgICB9XG4gICAgaWYgKGJ5dGVzLmxlbmd0aCA+PSAyICYmIGJ5dGVzWzBdID09PSAweDQyICYmIGJ5dGVzWzFdID09PSAweDREKSByZXR1cm4gJ2JtcCc7XG4gICAgaWYgKGJ5dGVzLmxlbmd0aCA+PSA0ICYmIGJ5dGVzWzBdID09PSAwICYmIGJ5dGVzWzFdID09PSAwICYmIGJ5dGVzWzJdID09PSAxICYmIGJ5dGVzWzNdID09PSAwKSByZXR1cm4gJ2ljbyc7XG4gICAgcmV0dXJuICcnO1xuICB9XG5cbiAgLyoqIOS4i+i9veWNleS4qui1hOa6kO+8jOaMiemFjee9rumHjeivleW5tuiusOW9leWksei0peWOn+WboOOAglxuICAgKiBAcGFyYW0ge1Jlc291cmNlSXRlbX0gcmVzb3VyY2Ug5b6F5LiL6L296LWE5rqQ44CCXG4gICAqIEBwYXJhbSB7RGlhZ25vc3RpY0VudHJ5W119IHRhc2tFcnJvcnMg5pys5qyh5Lu75Yqh5YWx5Lqr55qE6ZSZ6K+v6K6w5b2V44CCXG4gICAqIEByZXR1cm5zIHtQcm9taXNlPHtvazogYm9vbGVhbiwgYnVmZmVyPzogQXJyYXlCdWZmZXIsIGVycm9yVHlwZT86IHN0cmluZywgaHR0cFN0YXR1cz86IG51bWJlcnxudWxsLCBhdHRlbXB0cz86IG51bWJlcn0+fSDkuIvovb3nu5PmnpzjgIJcbiAgICovXG4gIGFzeW5jICNkb3dubG9hZFdpdGhSZXRyeShyZXNvdXJjZSwgdGFza0Vycm9ycykge1xuICAgIGNvbnN0IG1heEF0dGVtcHRzID0gTUFYX1JFVFJJRVMgKyAxO1xuXG4gICAgZm9yIChsZXQgYXR0ZW1wdCA9IDA7IGF0dGVtcHQgPCBtYXhBdHRlbXB0czsgYXR0ZW1wdCsrKSB7XG4gICAgICBjb25zdCBjb250cm9sbGVyID0gbmV3IEFib3J0Q29udHJvbGxlcigpO1xuICAgICAgbGV0IHRpbWVkT3V0ID0gZmFsc2U7XG4gICAgICBsZXQgZmFpbHVyZSA9IG51bGw7XG4gICAgICBsZXQgYnVmZmVyID0gbnVsbDtcbiAgICAgIGNvbnN0IHRpbWVyID0gc2V0VGltZW91dCgoKSA9PiB7XG4gICAgICAgIHRpbWVkT3V0ID0gdHJ1ZTtcbiAgICAgICAgY29udHJvbGxlci5hYm9ydCgpO1xuICAgICAgfSwgRkVUQ0hfVElNRU9VVCk7XG5cbiAgICAgIHRyeSB7XG4gICAgICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgZmV0Y2gocmVzb3VyY2Uub3JpZ2luYWxVcmwsIHtcbiAgICAgICAgICBtZXRob2Q6ICdHRVQnLFxuICAgICAgICAgIHNpZ25hbDogY29udHJvbGxlci5zaWduYWwsXG4gICAgICAgICAgY3JlZGVudGlhbHM6ICdzYW1lLW9yaWdpbicsXG4gICAgICAgICAgY2FjaGU6ICdkZWZhdWx0J1xuICAgICAgICB9KTtcblxuICAgICAgICBpZiAoIXJlc3BvbnNlLm9rKSB7XG4gICAgICAgICAgZmFpbHVyZSA9IHtodHRwU3RhdHVzOiByZXNwb25zZS5zdGF0dXN9O1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIGJ1ZmZlciA9IGF3YWl0IHJlc3BvbnNlLmFycmF5QnVmZmVyKCk7XG4gICAgICAgICAgaWYgKCFyZXNvdXJjZS5leHRlbnNpb24pIHtcbiAgICAgICAgICAgIGNvbnN0IGJ5dGVzID0gbmV3IFVpbnQ4QXJyYXkoYnVmZmVyKTtcbiAgICAgICAgICAgIGNvbnN0IGV4dCA9IHRoaXMuI2dldEV4dGVuc2lvbkZyb21Db250ZW50VHlwZShyZXNwb25zZS5oZWFkZXJzLmdldCgnQ29udGVudC1UeXBlJykpIHx8XG4gICAgICAgICAgICAgIHRoaXMuI2dldEV4dGVuc2lvbkZyb21JbWFnZURhdGEoYnl0ZXMpO1xuICAgICAgICAgICAgcmVzb3VyY2Uuc2V0RGV0ZWN0ZWRFeHRlbnNpb24oZXh0KTtcbiAgICAgICAgICAgIGlmICghZXh0KSBmYWlsdXJlID0ge25hbWU6ICdVbnN1cHBvcnRlZEltYWdlVHlwZUVycm9yJ307XG4gICAgICAgICAgfVxuICAgICAgICB9XG4gICAgICB9IGNhdGNoIChlcnIpIHtcbiAgICAgICAgZmFpbHVyZSA9IGVycjtcbiAgICAgIH0gZmluYWxseSB7XG4gICAgICAgIGNsZWFyVGltZW91dCh0aW1lcik7XG4gICAgICB9XG5cbiAgICAgIGlmICghZmFpbHVyZSkgcmV0dXJuIHtvazogdHJ1ZSwgYnVmZmVyOiBidWZmZXJ9O1xuXG4gICAgICBsZXQgZXJyb3JUeXBlO1xuICAgICAgbGV0IGh0dHBTdGF0dXMgPSBudWxsO1xuICAgICAgaWYgKHRpbWVkT3V0IHx8IChmYWlsdXJlICYmIGZhaWx1cmUubmFtZSA9PT0gJ0Fib3J0RXJyb3InKSkge1xuICAgICAgICBlcnJvclR5cGUgPSAn5LiL6L296LaF5pe2JztcbiAgICAgIH0gZWxzZSBpZiAoZmFpbHVyZSAmJiBmYWlsdXJlLmh0dHBTdGF0dXMpIHtcbiAgICAgICAgZXJyb3JUeXBlID0gJ0hUVFAg6K+35rGC5aSx6LSlJztcbiAgICAgICAgaHR0cFN0YXR1cyA9IGZhaWx1cmUuaHR0cFN0YXR1cztcbiAgICAgIH0gZWxzZSBpZiAoZmFpbHVyZSAmJiBmYWlsdXJlLm5hbWUgPT09ICdVbnN1cHBvcnRlZEltYWdlVHlwZUVycm9yJykge1xuICAgICAgICBlcnJvclR5cGUgPSAn5LiN5pSv5oyB5oiW5peg5rOV6K+G5Yir55qE5Zu+54mH5qC85byPJztcbiAgICAgIH0gZWxzZSBpZiAoZmFpbHVyZSAmJiBmYWlsdXJlLm5hbWUgPT09ICdUeXBlRXJyb3InKSB7XG4gICAgICAgIC8vIOa1j+iniOWZqOaXoOazleWHhuehruWMuuWIhiBDT1JTIOS4juWFtuS7lue9kee7nOmUmeivr++8jOS4jeS8qumAoOWFt+S9k+WOn+WboFxuICAgICAgICBlcnJvclR5cGUgPSAn572R57uc6K6/6Zeu5byC5bi4JztcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGVycm9yVHlwZSA9ICflm77niYfmlbDmja7or7vlj5blvILluLgnO1xuICAgICAgfVxuXG4gICAgICBjb25zdCBpc0xhc3QgPSBhdHRlbXB0ID09PSBtYXhBdHRlbXB0cyAtIDE7XG4gICAgICB0YXNrRXJyb3JzLnB1c2goe1xuICAgICAgICB0aW1lOiBuZXcgRGF0ZSgpLnRvSVNPU3RyaW5nKCksXG4gICAgICAgIHN0YWdlOiAn5LiL6L29JyxcbiAgICAgICAgdXJsOiByZXNvdXJjZS5ub3JtYWxpemVkVXJsLFxuICAgICAgICB0eXBlOiBlcnJvclR5cGUsXG4gICAgICAgIGh0dHBTdGF0dXM6IGh0dHBTdGF0dXMsXG4gICAgICAgIHJldHJ5Q291bnQ6IGF0dGVtcHQsXG4gICAgICAgIHJlc3VsdDogaXNMYXN0ID8gJ+Wksei0pScgOiAn5bCG6YeN6K+VJ1xuICAgICAgfSk7XG5cbiAgICAgIGlmIChpc0xhc3QpIHtcbiAgICAgICAgcmV0dXJuIHtcbiAgICAgICAgICBvazogZmFsc2UsXG4gICAgICAgICAgZXJyb3JUeXBlOiBlcnJvclR5cGUsXG4gICAgICAgICAgaHR0cFN0YXR1czogaHR0cFN0YXR1cyxcbiAgICAgICAgICBhdHRlbXB0czogYXR0ZW1wdCArIDFcbiAgICAgICAgfTtcbiAgICAgIH1cblxuICAgICAgYXdhaXQgdGhpcy4jc2xlZXAoNTAwICogKGF0dGVtcHQgKyAxKSk7XG4gICAgfVxuXG4gICAgcmV0dXJuIHtvazogZmFsc2UsIGVycm9yVHlwZTogJ+acquefpemUmeivrycsIGF0dGVtcHRzOiBtYXhBdHRlbXB0c307XG4gIH1cblxuICAvKiog5Lul5oyH5a6a5bm25Y+R5pWw5omn6KGM5byC5q2l5bel5L2c5Ye95pWw44CCXG4gICAqIEBwYXJhbSB7UmVzb3VyY2VJdGVtW119IGl0ZW1zIOW+heWkhOeQhui1hOa6kOOAglxuICAgKiBAcGFyYW0ge251bWJlcn0gbGltaXQg5pyA5aSn5bm25Y+R5pWw44CCXG4gICAqIEBwYXJhbSB7KHJlc291cmNlOiBSZXNvdXJjZUl0ZW0sIGluZGV4OiBudW1iZXIpID0+IFByb21pc2U8dm9pZD58dm9pZH0gd29ya2VyIOWNlemhueWkhOeQhuWHveaVsOOAglxuICAgKiBAcmV0dXJucyB7UHJvbWlzZTx2b2lkPn0g5omA5pyJ5bel5L2c6aG55a6M5oiQ5ZCO55qEIFByb21pc2XjgIJcbiAgICovXG4gIGFzeW5jICNydW5Qb29sKGl0ZW1zLCBsaW1pdCwgd29ya2VyKSB7XG4gICAgbGV0IG5leHQgPSAwO1xuICAgIGNvbnN0IGNvdW50ID0gTWF0aC5taW4oTWF0aC5tYXgoMSwgbGltaXQpLCBpdGVtcy5sZW5ndGgpO1xuICAgIGNvbnN0IHdvcmtlcnMgPSBbXTtcblxuICAgIGZvciAobGV0IHcgPSAwOyB3IDwgY291bnQ7IHcrKykge1xuICAgICAgd29ya2Vycy5wdXNoKChhc3luYyAoKSA9PiB7XG4gICAgICAgIHdoaWxlICh0cnVlKSB7XG4gICAgICAgICAgY29uc3QgaSA9IG5leHQrKztcbiAgICAgICAgICBpZiAoaSA+PSBpdGVtcy5sZW5ndGgpIGJyZWFrO1xuICAgICAgICAgIGF3YWl0IHdvcmtlcihpdGVtc1tpXSwgaSk7XG4gICAgICAgIH1cbiAgICAgIH0pKCkpO1xuICAgIH1cblxuICAgIGF3YWl0IFByb21pc2UuYWxsKHdvcmtlcnMpO1xuICB9XG5cbiAgLyoqIOW5tuWPkeS4i+i9vei1hOa6kOW5tuaxh+aAu+e7k+aenOWSjOmUmeivr+OAglxuICAgKiBAcGFyYW0ge1Jlc291cmNlSXRlbVtdfSByZXNvdXJjZXMg5b6F5LiL6L296LWE5rqQ5YiX6KGo44CCXG4gICAqIEBwYXJhbSB7bnVtYmVyfSBjb25jdXJyZW5jeSDmnIDlpKflubblj5HmlbDjgIJcbiAgICogQHBhcmFtIHsocHJvZ3Jlc3M6IHtyZXNvdXJjZTogUmVzb3VyY2VJdGVtLCByZXN1bHQ6IHtvazogYm9vbGVhbiwgYnVmZmVyPzogQXJyYXlCdWZmZXIsIGVycm9yVHlwZT86IHN0cmluZywgaHR0cFN0YXR1cz86IG51bWJlcnxudWxsLCBhdHRlbXB0cz86IG51bWJlcn0sIGRvbmU6IG51bWJlciwgdG90YWw6IG51bWJlciwgc3VjY2Vzc0NvdW50OiBudW1iZXIsIGZhaWxDb3VudDogbnVtYmVyfSkgPT4gdm9pZH0gW29uUHJvZ3Jlc3NdIOavj+mhueWujOaIkOaXtueahOi/m+W6puWbnuiwg+OAglxuICAgKiBAcmV0dXJucyB7UHJvbWlzZTx7cmVzdWx0czogQXJyYXk8e29rOiBib29sZWFuLCBidWZmZXI/OiBBcnJheUJ1ZmZlciwgZXJyb3JUeXBlPzogc3RyaW5nLCBodHRwU3RhdHVzPzogbnVtYmVyfG51bGwsIGF0dGVtcHRzPzogbnVtYmVyfT4sIGVycm9yczogRGlhZ25vc3RpY0VudHJ5W10sIHN1Y2Nlc3NDb3VudDogbnVtYmVyLCBmYWlsQ291bnQ6IG51bWJlcn0+fSDkuIvovb3nu5Pmnpzlj4rnu5/orqHkv6Hmga/jgIJcbiAgICovXG4gIGFzeW5jIGRvd25sb2FkKHJlc291cmNlcywgY29uY3VycmVuY3ksIG9uUHJvZ3Jlc3MpIHtcbiAgICBjb25zdCB0YXNrRXJyb3JzID0gc3RhdGUuZGlhZ25vc3RpY3Muc2xpY2UoKTtcbiAgICBjb25zdCByZXN1bHRzID0gbmV3IEFycmF5KHJlc291cmNlcy5sZW5ndGgpO1xuICAgIGxldCBzdWNjZXNzQ291bnQgPSAwO1xuICAgIGxldCBmYWlsQ291bnQgPSAwO1xuICAgIGxldCBkb25lID0gMDtcblxuICAgIGF3YWl0IHRoaXMuI3J1blBvb2wocmVzb3VyY2VzLCBjb25jdXJyZW5jeSwgYXN5bmMgKHJlc291cmNlLCBpbmRleCkgPT4ge1xuICAgICAgY29uc3QgcmVzdWx0ID0gYXdhaXQgdGhpcy4jZG93bmxvYWRXaXRoUmV0cnkocmVzb3VyY2UsIHRhc2tFcnJvcnMpO1xuICAgICAgcmVzdWx0c1tpbmRleF0gPSByZXN1bHQ7XG4gICAgICBpZiAocmVzdWx0Lm9rKSBzdWNjZXNzQ291bnQrKztcbiAgICAgIGVsc2UgZmFpbENvdW50Kys7XG5cbiAgICAgIGRvbmUrKztcbiAgICAgIGlmIChvblByb2dyZXNzKSB7XG4gICAgICAgIG9uUHJvZ3Jlc3Moe1xuICAgICAgICAgIHJlc291cmNlOiByZXNvdXJjZSxcbiAgICAgICAgICByZXN1bHQ6IHJlc3VsdCxcbiAgICAgICAgICBkb25lOiBkb25lLFxuICAgICAgICAgIHRvdGFsOiByZXNvdXJjZXMubGVuZ3RoLFxuICAgICAgICAgIHN1Y2Nlc3NDb3VudDogc3VjY2Vzc0NvdW50LFxuICAgICAgICAgIGZhaWxDb3VudDogZmFpbENvdW50XG4gICAgICAgIH0pO1xuICAgICAgfVxuICAgIH0pO1xuXG4gICAgcmV0dXJuIHtcbiAgICAgIHJlc3VsdHM6IHJlc3VsdHMsXG4gICAgICBlcnJvcnM6IHRhc2tFcnJvcnMsXG4gICAgICBzdWNjZXNzQ291bnQ6IHN1Y2Nlc3NDb3VudCxcbiAgICAgIGZhaWxDb3VudDogZmFpbENvdW50XG4gICAgfTtcbiAgfVxufVxuIiwiaW1wb3J0IHtTQ1JJUFRfSUR9IGZyb20gJy4uL2NvbmZpZy9jb25zdGFudHMuanMnO1xuaW1wb3J0IHtDU1NfVEVYVH0gZnJvbSAnLi4vdWkvc3R5bGVzLmpzJztcbmltcG9ydCB7RmxvYXRpbmdCYWxsfSBmcm9tICcuL2Zsb2F0aW5nLWJhbGwuanMnO1xuaW1wb3J0IHtNYWluUGFuZWx9IGZyb20gJy4vbWFpbi1wYW5lbC5qcyc7XG5pbXBvcnQge0ltYWdlRG93bmxvYWRlcn0gZnJvbSAnLi9pbWFnZS1kb3dubG9hZGVyLmpzJztcblxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG4vLyDliJ3lp4vljJZcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuZXhwb3J0IGZ1bmN0aW9uIGluaXQoKSB7XG4gIGNvbnN0IGZsb2F0aW5nQmFsbCA9IG5ldyBGbG9hdGluZ0JhbGwoKTtcbiAgY29uc3QgbWFpblBhbmVsID0gbmV3IE1haW5QYW5lbChuZXcgSW1hZ2VEb3dubG9hZGVyKCkpO1xuXG4gIGNvbnN0IGhvc3QgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtcbiAgaG9zdC5pZCA9IFNDUklQVF9JRCArICctaG9zdCc7XG4gIGhvc3Quc3R5bGUuY3NzVGV4dCA9XG4gICAgJ2FsbDogaW5pdGlhbDsgcG9zaXRpb246IGZpeGVkOyBsZWZ0OiAwOyB0b3A6IDA7IHdpZHRoOiAwOyBoZWlnaHQ6IDA7JyArXG4gICAgJyB6LWluZGV4OiAyMTQ3NDgzNjQ3OyBwb2ludGVyLWV2ZW50czogbm9uZTsnO1xuICAoZG9jdW1lbnQuYm9keSB8fCBkb2N1bWVudC5kb2N1bWVudEVsZW1lbnQpLmFwcGVuZENoaWxkKGhvc3QpO1xuXG4gIGNvbnN0IHNoYWRvdyA9IGhvc3QuYXR0YWNoU2hhZG93KHttb2RlOiAnb3Blbid9KTtcbiAgY29uc3Qgc3R5bGUgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdzdHlsZScpO1xuICBzdHlsZS50ZXh0Q29udGVudCA9IENTU19URVhUO1xuICBzaGFkb3cuYXBwZW5kQ2hpbGQoc3R5bGUpO1xuXG4gIGNvbnN0IHdyYXAgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtcbiAgd3JhcC5jbGFzc05hbWUgPSAnd3JhcCc7XG4gIHdyYXAucHJlcGVuZChmbG9hdGluZ0JhbGwuZWxlbWVudCk7XG4gIHdyYXAuYXBwZW5kQ2hpbGQobWFpblBhbmVsLmVsZW1lbnQpO1xuICBzaGFkb3cuYXBwZW5kQ2hpbGQod3JhcCk7XG5cbiAgZmxvYXRpbmdCYWxsLm9uKCdjbGljaycsICgpID0+IG1haW5QYW5lbC50b2dnbGUoKSk7XG4gIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdwYWdlaGlkZScsICgpID0+IG1haW5QYW5lbC5jbGVhbnVwKCkpO1xuXG4gIC8vIOmHjeimge+8muWIneWni+WMlumYtuauteS4jeaJq+aPjyBET03vvIzkuI3lu7rnq4votYTmupDmsaBcbn1cbiIsImltcG9ydCB7Z2V0T3JpZ2luLCByYW5kb21TdHJpbmcsIHlpZWxkVG9VSX0gZnJvbSAnLi4vdXRpbHMvY29tbW9uLmpzJztcbmltcG9ydCB7YWRkRGlhZ25vc3RpYywgc3RhdGV9IGZyb20gJy4vc3RhdGUuanMnO1xuaW1wb3J0IHtJbWFnZURvd25sb2FkZXJ9IGZyb20gJy4vaW1hZ2UtZG93bmxvYWRlci5qcyc7XG5pbXBvcnQge1BhZ2VSZXNvdXJjZVNjYW5uZXJ9IGZyb20gJy4vcGFnZS1yZXNvdXJjZS1zY2FubmVyLmpzJztcbmltcG9ydCB7UmVnZXhEZXJpdmVyfSBmcm9tICcuL3JlZ2V4LWRlcml2ZXIuanMnO1xuaW1wb3J0IHtSZXNvdXJjZUNvbGxlY3Rpb259IGZyb20gJy4vcmVzb3VyY2UtbW9kZWwuanMnO1xuaW1wb3J0IHtaaXBDb21wcmVzc29yfSBmcm9tICcuLi91dGlscy96aXAtY29tcHJlc3Nvci5qcyc7XG5pbXBvcnQge01haW5QYW5lbEZvb3RlciwgTWFpblBhbmVsSGVhZGVyLCBNYWluUGFuZWxTdGF0dXMsIFJlc291cmNlTGlzdH0gZnJvbSAnLi9wYW5lbC1jb21wb25lbnRzLmpzJztcblxuLyoqIOWNj+iwg+i1hOa6kOaJq+aPj+OAgemAieaLqeOAgeS4i+i9veOAgeaJk+WMheWPiuWQhOmdouadv+WtkOe7hOS7tuOAgiAqL1xuZXhwb3J0IGNsYXNzIE1haW5QYW5lbCB7XG4gIC8qKiBAdHlwZSB7SFRNTEVsZW1lbnR9IOmdouadv+agueiKgueCueOAgiAqL1xuICAjZWxlbWVudDtcbiAgLyoqIEB0eXBlIHtNYWluUGFuZWxIZWFkZXJ9IOato+WImeS4juaTjeS9nOmhteWktOe7hOS7tuOAgiAqL1xuICAjaGVhZGVyO1xuICAvKiogQHR5cGUge01haW5QYW5lbEZvb3Rlcn0g5LiL6L295pON5L2c6aG16ISa57uE5Lu244CCICovXG4gICNmb290ZXI7XG4gIC8qKiBAdHlwZSB7TWFpblBhbmVsU3RhdHVzfSDnirbmgIHkuI7ov5vluqbnu4Tku7bjgIIgKi9cbiAgI3N0YXR1c0JhcjtcbiAgLyoqIEB0eXBlIHtSZXNvdXJjZUxpc3R9IOi1hOa6kOWIl+ihqOinhuWbvue7hOS7tuOAgiAqL1xuICAjcmVzb3VyY2VMaXN0O1xuICAvKiogQHR5cGUge0ltYWdlRG93bmxvYWRlcn0g5Zu+54mH5LiL6L295pyN5Yqh44CCICovXG4gICNkb3dubG9hZGVyO1xuICAvKiogQHR5cGUge1Jlc291cmNlQ29sbGVjdGlvbn0g5b2T5YmN6aG16Z2i6LWE5rqQ6ZuG5ZCI44CCICovXG4gICNyZXNvdXJjZXMgPSBuZXcgUmVzb3VyY2VDb2xsZWN0aW9uKCk7XG4gIC8qKiBAdHlwZSB7UGFnZVJlc291cmNlU2Nhbm5lcn0g6aG16Z2i6LWE5rqQ5omr5o+P5pyN5Yqh44CCICovXG4gICNyZXNvdXJjZVNjYW5uZXIgPSBuZXcgUGFnZVJlc291cmNlU2Nhbm5lcigpO1xuICAvKiogQHR5cGUge1JlZ2V4RGVyaXZlcn0g55Sx6YCJ5LitIFVSTCDmjqjlr7zmraPliJnnmoTmnI3liqHjgIIgKi9cbiAgI3JlZ2V4RGVyaXZlciA9IG5ldyBSZWdleERlcml2ZXIoKTtcbiAgLyoqIEB0eXBlIHtaaXBDb21wcmVzc29yfSBaSVAzMiDnlJ/miJDmnI3liqHjgIIgKi9cbiAgI3ppcENvbXByZXNzb3IgPSBuZXcgWmlwQ29tcHJlc3NvcigpO1xuICAvKiogQHR5cGUge2Jvb2xlYW59IOW9k+WJjeaYr+WQpuWtmOWcqOS4i+i9veaIluaJk+WMheS7u+WKoeOAgiAqL1xuICAjZG93bmxvYWRpbmcgPSBmYWxzZTtcblxuICAvKiog5Yid5aeL5YyW6Z2i5p2/57uE5Lu25bm26L+e5o6l57uE5Lu25LqL5Lu244CCXG4gICAqIEBwYXJhbSB7SW1hZ2VEb3dubG9hZGVyfSBkb3dubG9hZGVyIOWbvueJh+S4i+i9veacjeWKoeOAglxuICAgKi9cbiAgY29uc3RydWN0b3IoZG93bmxvYWRlcikge1xuICAgIHRoaXMuI2Rvd25sb2FkZXIgPSBkb3dubG9hZGVyO1xuICAgIHRoaXMuI2VsZW1lbnQgPSB0aGlzLiNjcmVhdGVDb250YWluZXIoKTtcbiAgICB0aGlzLiNjcmVhdGVDb21wb25lbnRzKCk7XG4gICAgdGhpcy4jYmluZEV2ZW50cygpO1xuICAgIHRoaXMuI3Jlc291cmNlTGlzdC5yZW5kZXIodGhpcy4jcmVzb3VyY2VzLmdldEFsbCgpKTtcbiAgICB0aGlzLiN1cGRhdGVTdGF0cygpO1xuICB9XG5cbiAgLyoqIOWIm+W7uuS4u+mdouadv+eahOWkluWxgiBET00g5a655Zmo44CCXG4gICAqIEByZXR1cm5zIHtIVE1MRWxlbWVudH0g6Z2i5p2/5qC56IqC54K544CCXG4gICAqL1xuICAjY3JlYXRlQ29udGFpbmVyKCkge1xuICAgIGNvbnN0IGNvbnRhaW5lciA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO1xuICAgIGNvbnRhaW5lci5pbm5lckhUTUwgPSBgXG4gICAgICA8ZGl2IGNsYXNzPVwicGFuZWwgaGlkZGVuXCIgaWQ9XCJtei1wYW5lbFwiPlxuICAgICAgICA8ZGl2IGNsYXNzPVwibWlkZGxlXCI+XG4gICAgICAgIDwvZGl2PlxuICAgICAgPC9kaXY+XG4gICAgYC50cmltKCk7XG4gICAgcmV0dXJuIGNvbnRhaW5lci5maXJzdEVsZW1lbnRDaGlsZDtcbiAgfVxuXG4gIC8qKiDliJvlu7rlubbmjILovb3pobXlpLTjgIHnirbmgIHmoI/jgIHliJfooajlkozpobXohJrlrZDnu4Tku7bjgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICAjY3JlYXRlQ29tcG9uZW50cygpIHtcbiAgICB0aGlzLiNoZWFkZXIgPSBuZXcgTWFpblBhbmVsSGVhZGVyKCk7XG4gICAgdGhpcy4jc3RhdHVzQmFyID0gbmV3IE1haW5QYW5lbFN0YXR1cygpO1xuICAgIHRoaXMuI2Zvb3RlciA9IG5ldyBNYWluUGFuZWxGb290ZXIodGhpcy4jc3RhdHVzQmFyLmVsZW1lbnQpO1xuICAgIHRoaXMuI3Jlc291cmNlTGlzdCA9IG5ldyBSZXNvdXJjZUxpc3QoKTtcblxuICAgIHRoaXMuI2VsZW1lbnQucHJlcGVuZCh0aGlzLiNoZWFkZXIuZWxlbWVudCk7XG4gICAgdGhpcy4jZWxlbWVudC5xdWVyeVNlbGVjdG9yKCcubWlkZGxlJykuYXBwZW5kQ2hpbGQodGhpcy4jcmVzb3VyY2VMaXN0LmVsZW1lbnQpO1xuICAgIHRoaXMuI2VsZW1lbnQuYXBwZW5kQ2hpbGQodGhpcy4jZm9vdGVyLmVsZW1lbnQpO1xuICB9XG5cbiAgLyoqIOi/nuaOpeWtkOe7hOS7tuS6i+S7tuS4jumdouadv+S4muWKoeWkhOeQhuaWueazleOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gICNiaW5kRXZlbnRzKCkge1xuICAgIHRoaXMuI3Jlc291cmNlTGlzdC5vbigncmVzb3VyY2VUb2dnbGUnLCAoZXZlbnQpID0+IHtcbiAgICAgIGlmICh0aGlzLiNyZXNvdXJjZXMudG9nZ2xlU2VsZWN0aW9uQXQoZXZlbnQuZGV0YWlsLmluZGV4KSkgdGhpcy4jdXBkYXRlU3RhdHMoKTtcbiAgICB9KTtcbiAgICB0aGlzLiNlbGVtZW50LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgdGhpcy4jb25DbGljay5iaW5kKHRoaXMpKTtcblxuICAgIHRoaXMuI2hlYWRlci5vbigncG9zaXRpdmVNYXRjaCcsIChldmVudCkgPT4gdGhpcy4jbWF0Y2goZXZlbnQuZGV0YWlsLnJlZ2V4KSk7XG4gICAgdGhpcy4jaGVhZGVyLm9uKCdyZXZlcnNlRGVyaXZlJywgKCkgPT4gdGhpcy4jcmV2ZXJzZURlcml2ZSgpKTtcbiAgICB0aGlzLiNoZWFkZXIub24oJ3NhdmVSZWdleCcsIChldmVudCkgPT4gdGhpcy4jc2F2ZVJlZ2V4KGV2ZW50LmRldGFpbC5yZWdleCkpO1xuICAgIHRoaXMuI2hlYWRlci5vbignY2xvc2UnLCAoKSA9PiB0aGlzLnRvZ2dsZSgpKTtcblxuICAgIHRoaXMuI2Zvb3Rlci5vbigncmVsb2FkJywgKCkgPT4gdGhpcy4jcmVsb2FkUmVzb3VyY2VzKCkpO1xuICAgIHRoaXMuI2Zvb3Rlci5vbignZG93bmxvYWQnLCAoKSA9PiB0aGlzLiNkb3dubG9hZFNlbGVjdGVkKCkpO1xuICAgIHRoaXMuI2Zvb3Rlci5vbigncmV0cnlGYWlsZWQnLCAoKSA9PiB0aGlzLiNyZXRyeUZhaWxlZCgpKTtcbiAgfVxuXG4gIC8qKiBAcmV0dXJucyB7SFRNTEVsZW1lbnR9IOS4u+mdouadv+agueiKgueCueOAgiAqL1xuICBnZXQgZWxlbWVudCgpIHtcbiAgICByZXR1cm4gdGhpcy4jZWxlbWVudDtcbiAgfVxuXG4gIC8qKiDmm7TmlrDpnaLmnb/nirbmgIHmj5DnpLrjgIJcbiAgICogQHBhcmFtIHtzdHJpbmd9IHRleHQg54q25oCB5paH5a2X44CCXG4gICAqIEBwYXJhbSB7Ym9vbGVhbn0gW2lzRXJyb3I9ZmFsc2VdIOaYr+WQpuaYvuekuuS4uumUmeivr+OAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gICNzZXRTdGF0dXModGV4dCwgaXNFcnJvcikge1xuICAgIHRoaXMuI3N0YXR1c0Jhci5zZXRTdGF0dXModGV4dCwgaXNFcnJvcik7XG4gIH1cblxuICAvKiog5L+d5a2Y5b2T5YmN56uZ54K555qE5q2j5YiZ6KGo6L6+5byP6YWN572u44CCXG4gICAqIEBwYXJhbSB7c3RyaW5nfSByZWdleCDmraPliJnooajovr7lvI/mlofmnKzjgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICAjc2F2ZVJlZ2V4KHJlZ2V4KSB7XG4gICAgY29uc3Qga2V5ID0gUkVHRVhfS0VZX1BSRUZJWCArIGdldE9yaWdpbigpO1xuICAgIGlmIChsc1NldChrZXksIHJlZ2V4KSkge1xuICAgICAgdGhpcy4jc2V0U3RhdHVzKCfmraPliJnooajovr7lvI/lt7Lkv53lrZgnKTtcbiAgICB9IGVsc2Uge1xuICAgICAgYWRkRGlhZ25vc3RpYygn6YWN572uJywgJ2xvY2FsU3RvcmFnZSDlhpnlhaXlvILluLgnLCB7cmVzdWx0OiAn5aSx6LSlJ30pO1xuICAgICAgdGhpcy4jc2V0U3RhdHVzKCfkv53lrZjlpLHotKXvvJpsb2NhbFN0b3JhZ2Ug5LiN5Y+v55SoJywgdHJ1ZSk7XG4gICAgfVxuICB9XG5cbiAgLyoqIOabtOaWsOS7u+WKoeeKtuaAge+8jOW5tuWQjOatpeaMiemSruWSjOe7n+iuoeS/oeaBr+OAglxuICAgKiBAcGFyYW0ge2Jvb2xlYW59IGRvd25sb2FkaW5nIOaYr+WQpuato+WcqOS4i+i9veaIluaJk+WMheOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gICNzZXREb3dubG9hZGluZyhkb3dubG9hZGluZykge1xuICAgIHRoaXMuI2Rvd25sb2FkaW5nID0gZG93bmxvYWRpbmc7XG4gICAgdGhpcy4jZm9vdGVyLnNldERvd25sb2FkaW5nKGRvd25sb2FkaW5nKTtcbiAgICB0aGlzLiN1cGRhdGVTdGF0cygpO1xuICB9XG5cbiAgLyoqIOagueaNrui1hOa6kOmbhuWQiOWIt+aWsOaVsOmHj+e7n+iuoeWPiuWksei0pemHjeivleaMiemSruOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gICN1cGRhdGVTdGF0cygpIHtcbiAgICBjb25zdCBmYWlsZWQgPSB0aGlzLiNyZXNvdXJjZXMuZ2V0RmFpbGVkKCkubGVuZ3RoO1xuICAgIHRoaXMuI3N0YXR1c0Jhci5zZXRSZXNvdXJjZVN0YXRzKFxuICAgICAgdGhpcy4jcmVzb3VyY2VzLmNvdW50LFxuICAgICAgdGhpcy4jcmVzb3VyY2VzLmdldFNlbGVjdGVkKCkubGVuZ3RoLFxuICAgICAgZmFpbGVkXG4gICAgKTtcbiAgICB0aGlzLiNmb290ZXIuc2V0RmFpbGVkQ291bnQoZmFpbGVkLCB0aGlzLiNkb3dubG9hZGluZyk7XG4gIH1cblxuICAvKiog5YiH5o2i5Li76Z2i5p2/55qE5pi+56S654q25oCB44CCXG4gICAqIEByZXR1cm5zIHt2b2lkfVxuICAgKi9cbiAgdG9nZ2xlKCkge1xuICAgIHRoaXMuI2VsZW1lbnQuY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJyk7XG4gIH1cblxuICAvKiog6YeK5pS+5LiK5LiA5qyh55Sf5oiQ55qEIFpJUCDlr7nosaEgVVJM44CCXG4gICAqIEByZXR1cm5zIHt2b2lkfVxuICAgKi9cbiAgY2xlYW51cCgpIHtcbiAgICBpZiAoc3RhdGUubGFzdFppcFVybCkge1xuICAgICAgdHJ5IHtcbiAgICAgICAgVVJMLnJldm9rZU9iamVjdFVSTChzdGF0ZS5sYXN0WmlwVXJsKTtcbiAgICAgIH0gY2F0Y2ggKGUpIHtcbiAgICAgIH1cbiAgICAgIHN0YXRlLmxhc3RaaXBVcmwgPSBudWxsO1xuICAgIH1cbiAgfVxuXG4gIC8qKiDlpITnkIbotYTmupDpobnlhoXnmoTljZXpobnph43or5XmjInpkq7ngrnlh7vjgIJcbiAgICogQHBhcmFtIHtNb3VzZUV2ZW50fSBldmVudCBET00g54K55Ye75LqL5Lu244CCXG4gICAqIEByZXR1cm5zIHt2b2lkfVxuICAgKi9cbiAgI29uQ2xpY2soZXZlbnQpIHtcbiAgICBjb25zdCB0YXJnZXQgPSBldmVudC50YXJnZXQ7XG4gICAgaWYgKCF0YXJnZXQgfHwgIXRhcmdldC5jbG9zZXN0KSByZXR1cm47XG5cbiAgICBjb25zdCByZXRyeUJ1dHRvbiA9IHRhcmdldC5jbG9zZXN0KCcucmV0cnktYnRuJyk7XG4gICAgaWYgKHJldHJ5QnV0dG9uICYmIHRoaXMuI2VsZW1lbnQuY29udGFpbnMocmV0cnlCdXR0b24pKSB7XG4gICAgICBjb25zdCBpbmRleCA9IE51bWJlcihyZXRyeUJ1dHRvbi5kYXRhc2V0LnJldHJ5SW5kZXgpO1xuICAgICAgaWYgKCFpc05hTihpbmRleCkpIHRoaXMuI3JldHJ5U2luZ2xlKGluZGV4KTtcbiAgICB9XG4gIH1cblxuICAvKiog57yW6K+R6L6T5YWl5q2j5YiZ5bm25pu05paw6LWE5rqQ6YCJ5oup54q25oCB44CCXG4gICAqIEBwYXJhbSB7c3RyaW5nfSByZWdleCDmraPliJnooajovr7lvI/mlofmnKzjgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICAjbWF0Y2gocmVnZXgpIHtcbiAgICBpZiAodGhpcy4jZG93bmxvYWRpbmcpIHtcbiAgICAgIHRoaXMuI3NldFN0YXR1cygn5LiL6L295Lu75Yqh6L+b6KGM5Lit77yM6K+356iN5YCZJywgdHJ1ZSk7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgbGV0IHJlO1xuICAgIHRyeSB7XG4gICAgICByZSA9IG5ldyBSZWdFeHAoJ14oPzonICsgcmVnZXggKyAnKSQnKTtcbiAgICB9IGNhdGNoIChlcnIpIHtcbiAgICAgIGFkZERpYWdub3N0aWMoJ+ato+WImeetm+mAiScsICfmraPliJnooajovr7lvI/lvILluLgnLCB7cmVzdWx0OiAn5aSx6LSlJ30pO1xuICAgICAgdGhpcy4jc2V0U3RhdHVzKFxuICAgICAgICAn5q2j5YiZ6KGo6L6+5byP5peg5pWI77yaJyArIChlcnIgJiYgZXJyLm1lc3NhZ2UgPyBlcnIubWVzc2FnZSA6ICfor63ms5XplJnor68nKSxcbiAgICAgICAgdHJ1ZVxuICAgICAgKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICBjb25zdCBtYXRjaGVkID0gdGhpcy4jcmVzb3VyY2VzLnNlbGVjdE1hdGNoaW5nKHJlKTtcbiAgICB0aGlzLiN1cGRhdGVTdGF0cygpO1xuICAgIHRoaXMuI3NldFN0YXR1cygn5q2j5ZCR5Yy56YWN5a6M5oiQ77yM6YCJ5LitICcgKyBtYXRjaGVkICsgJyDlvKDlm77niYcnKTtcbiAgfVxuXG4gIC8qKiDmoLnmja7lt7LpgInotYTmupDmjqjlr7zmraPliJnlubblm57loavpobXlpLTovpPlhaXmoYbjgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICAjcmV2ZXJzZURlcml2ZSgpIHtcbiAgICBjb25zdCBzZWxlY3RlZCA9IHRoaXMuI3Jlc291cmNlcy5nZXRTZWxlY3RlZCgpO1xuICAgIGlmICghc2VsZWN0ZWQubGVuZ3RoKSB7XG4gICAgICB0aGlzLiNzZXRTdGF0dXMoJ+ivt+WFiOmAieaLqeWbvueJh++8jOWGjei/m+ihjOWPjeWQkeaOqOWvvCcsIHRydWUpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIHRyeSB7XG4gICAgICB0aGlzLiNoZWFkZXIuc2V0UmVnZXgodGhpcy4jcmVnZXhEZXJpdmVyLmRlcml2ZShzZWxlY3RlZC5tYXAoKHJlc291cmNlKSA9PiByZXNvdXJjZS5ub3JtYWxpemVkVXJsKSkpO1xuICAgICAgdGhpcy4jc2V0U3RhdHVzKCflt7LnlJ/miJDmraPliJnlubblm57loavovpPlhaXmoYbvvIzor7fngrnlh7vmraPlkJHljLnphY0nKTtcbiAgICB9IGNhdGNoIChlcnIpIHtcbiAgICAgIGFkZERpYWdub3N0aWMoJ+ato+WImeetm+mAiScsICflj43lkJHmjqjlr7zlvILluLgnLCB7cmVzdWx0OiAn5aSx6LSlJ30pO1xuICAgICAgdGhpcy4jc2V0U3RhdHVzKFxuICAgICAgICAn5Y+N5ZCR5o6o5a+85aSx6LSl77yaJyArIChlcnIgJiYgZXJyLm1lc3NhZ2UgPyBlcnIubWVzc2FnZSA6ICfmnKrnn6XplJnor68nKSxcbiAgICAgICAgdHJ1ZVxuICAgICAgKTtcbiAgICB9XG4gIH1cblxuICAvKiog5omr5o+P5b2T5YmN6aG16Z2i5bm25pu/5o2i6LWE5rqQ6ZuG5ZCI5Y+K5YiX6KGo6KeG5Zu+44CCXG4gICAqIEByZXR1cm5zIHtQcm9taXNlPHZvaWQ+fSDmiavmj4/mtYHnqIvlrozmiJDlkI7nmoQgUHJvbWlzZeOAglxuICAgKi9cbiAgYXN5bmMgI3JlbG9hZFJlc291cmNlcygpIHtcbiAgICBpZiAodGhpcy4jZG93bmxvYWRpbmcpIHtcbiAgICAgIHRoaXMuI3NldFN0YXR1cygn5LiL6L295Lu75Yqh6L+b6KGM5Lit77yM6K+356iN5YCZJywgdHJ1ZSk7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgdGhpcy4jc2V0U3RhdHVzKCfmraPlnKjmiavmj4/lvZPliY3pobXpnaLlt7LlrZjlnKjnmoTlm77niYfotYTmupAuLi4nKTtcbiAgICB0aGlzLiNmb290ZXIuc2V0UmVsb2FkRGlzYWJsZWQodHJ1ZSk7XG4gICAgdHJ5IHtcbiAgICAgIGF3YWl0IHlpZWxkVG9VSSgpO1xuICAgICAgdGhpcy4jcmVzb3VyY2VzLmNsZWFyU2VsZWN0aW9uKCk7XG4gICAgICB0aGlzLiN1cGRhdGVTdGF0cygpO1xuICAgICAgdGhpcy4jcmVzb3VyY2VzLnJlcGxhY2VBbGwoYXdhaXQgdGhpcy4jcmVzb3VyY2VTY2FubmVyLnNjYW4oKSk7XG4gICAgICB0aGlzLiNyZXNvdXJjZUxpc3QucmVuZGVyKHRoaXMuI3Jlc291cmNlcy5nZXRBbGwoKSk7XG4gICAgICB0aGlzLiN1cGRhdGVTdGF0cygpO1xuICAgICAgdGhpcy4jc2V0U3RhdHVzKFxuICAgICAgICAn5bey6YeN5paw5Yqg6L2977yM6LWE5rqQ5rGg5YWxICcgKyB0aGlzLiNyZXNvdXJjZXMuY291bnQgKyAnIOW8oOWbvueJh+OAguivt+eCueWHu+ato+WQkeWMuemFjei/m+ihjOetm+mAieOAgidcbiAgICAgICk7XG4gICAgfSBjYXRjaCAoZXJyKSB7XG4gICAgICBhZGREaWFnbm9zdGljKCfotYTmupDph4fpm4YnLCAn6aG16Z2i5omr5o+P5byC5bi4Jywge3Jlc3VsdDogJ+Wksei0pSd9KTtcbiAgICAgIHRoaXMuI3NldFN0YXR1cyhcbiAgICAgICAgJ+mHh+mbhuWksei0pe+8micgKyAoZXJyICYmIGVyci5tZXNzYWdlID8gZXJyLm1lc3NhZ2UgOiAn5pyq55+l6ZSZ6K+vJyksXG4gICAgICAgIHRydWVcbiAgICAgICk7XG4gICAgfSBmaW5hbGx5IHtcbiAgICAgIHRoaXMuI2Zvb3Rlci5zZXRSZWxvYWREaXNhYmxlZCh0aGlzLiNkb3dubG9hZGluZyk7XG4gICAgfVxuICB9XG5cbiAgLyoqIOWwhuS7u+WKoee7n+iuoeWSjOmUmeivr+adoeebruagvOW8j+WMluS4uiBaSVAg5YaF55qE5paH5pys5pel5b+X44CCXG4gICAqIEBwYXJhbSB7RG93bmxvYWRMb2dJbmZvfSBpbmZvIOS4i+i9veS7u+WKoee7n+iuoeWPiuiviuaWreiusOW9leOAglxuICAgKiBAcmV0dXJucyB7c3RyaW5nfSDplJnor6/ml6Xlv5fmlofmnKzjgIJcbiAgICovXG4gICNidWlsZEVycm9yTG9nKGluZm8pIHtcbiAgICBjb25zdCBsaW5lcyA9IFtdO1xuICAgIGxpbmVzLnB1c2goJ+a8q+eUu+WbvueJh+aJuemHj+S4i+i9vemUmeivr+aXpeW/lycpO1xuICAgIGxpbmVzLnB1c2goJz09PT09PT09PT09PT09PT09PT09PT09PScpO1xuICAgIGxpbmVzLnB1c2goJ+S7u+WKoeW8gOWni+aXtumXtDogJyArIGluZm8uc3RhcnRUaW1lLnRvSVNPU3RyaW5nKCkpO1xuICAgIGxpbmVzLnB1c2goJ+S7u+WKoee7k+adn+aXtumXtDogJyArIGluZm8uZW5kVGltZS50b0lTT1N0cmluZygpKTtcbiAgICBsaW5lcy5wdXNoKCfnvZHnq5kgb3JpZ2luOiAnICsgaW5mby5vcmlnaW4pO1xuICAgIGxpbmVzLnB1c2goJ+i1hOa6kOaxoOaAu+aVsDogJyArIGluZm8ucG9vbFRvdGFsKTtcbiAgICBsaW5lcy5wdXNoKCfnlKjmiLfpgInkuK3mlbDph486ICcgKyBpbmZvLnNlbGVjdGVkQ291bnQpO1xuICAgIGxpbmVzLnB1c2goJ+S4i+i9veaIkOWKn+aVsOmHjzogJyArIGluZm8uc3VjY2Vzc0NvdW50KTtcbiAgICBsaW5lcy5wdXNoKCfkuIvovb3lpLHotKXmlbDph486ICcgKyBpbmZvLmZhaWxDb3VudCk7XG4gICAgbGluZXMucHVzaCgnWklQIOWGheWbvueJh+aVsOmHjzogJyArIGluZm8uemlwSW1hZ2VDb3VudCk7XG4gICAgbGluZXMucHVzaCgnJyk7XG4gICAgbGluZXMucHVzaCgn6ZSZ6K+v6K6w5b2VOicpO1xuXG4gICAgaWYgKCFpbmZvLmVycm9ycyB8fCBpbmZvLmVycm9ycy5sZW5ndGggPT09IDApIHtcbiAgICAgIGxpbmVzLnB1c2goJ+aXoOmUmeivr+iusOW9lScpO1xuICAgIH0gZWxzZSB7XG4gICAgICBmb3IgKGxldCBpID0gMDsgaSA8IGluZm8uZXJyb3JzLmxlbmd0aDsgaSsrKSB7XG4gICAgICAgIGNvbnN0IGVycm9yID0gaW5mby5lcnJvcnNbaV07XG4gICAgICAgIGxldCBsaW5lID0gJ1snICsgKGVycm9yLnRpbWUgfHwgJycpICsgJ10g6Zi25q61PScgKyAoZXJyb3Iuc3RhZ2UgfHwgJycpICtcbiAgICAgICAgICAnIHwgVVJMPScgKyAoZXJyb3IudXJsIHx8ICco5pegKScpICtcbiAgICAgICAgICAnIHwg57G75Z6LPScgKyAoZXJyb3IudHlwZSB8fCAnJyk7XG5cbiAgICAgICAgaWYgKGVycm9yLmh0dHBTdGF0dXMgIT0gbnVsbCkgbGluZSArPSAnIHwgSFRUUOeKtuaAgT0nICsgZXJyb3IuaHR0cFN0YXR1cztcbiAgICAgICAgaWYgKGVycm9yLnJldHJ5Q291bnQgIT0gbnVsbCkgbGluZSArPSAnIHwg6YeN6K+V5qyh5pWwPScgKyBlcnJvci5yZXRyeUNvdW50O1xuICAgICAgICBsaW5lICs9ICcgfCDnu5Pmnpw9JyArIChlcnJvci5yZXN1bHQgfHwgJycpO1xuICAgICAgICBsaW5lcy5wdXNoKGxpbmUpO1xuICAgICAgfVxuICAgIH1cblxuICAgIGxpbmVzLnB1c2goJycpO1xuICAgIGxpbmVzLnB1c2goJ+ivtOaYjjog5pel5b+X5LuF5L2/55So5qCH5YeG5YyWIFVSTO+8iOW3suWOu+mZpCBxdWVyeSDlkowgaGFzaO+8ie+8jOS4jeiusOW9lSBDb29raWXjgIFUb2tlbiDnrYnmlY/mhJ/kv6Hmga/jgIInKTtcbiAgICByZXR1cm4gbGluZXMuam9pbignXFxuJyk7XG4gIH1cblxuICAvKiog5ZCv5Yqo5a+55omA5pyJ5bey6YCJ6LWE5rqQ55qE5LiL6L295Lu75Yqh44CCXG4gICAqIEByZXR1cm5zIHtQcm9taXNlPHZvaWQ+fVxuICAgKi9cbiAgYXN5bmMgI2Rvd25sb2FkU2VsZWN0ZWQoKSB7XG4gICAgaWYgKHRoaXMuI2Rvd25sb2FkaW5nKSByZXR1cm47XG4gICAgY29uc3Qgc2VsZWN0ZWQgPSB0aGlzLiNyZXNvdXJjZXMuZ2V0U2VsZWN0ZWQoKTtcbiAgICBpZiAoIXNlbGVjdGVkLmxlbmd0aCkge1xuICAgICAgdGhpcy4jc2V0U3RhdHVzKCfor7flhYjpgInmi6nopoHkuIvovb3nmoTlm77niYcnLCB0cnVlKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgYXdhaXQgdGhpcy4jcnVuRG93bmxvYWRUYXNrKHNlbGVjdGVkKTtcbiAgfVxuXG4gIC8qKiDlkK/liqjlr7nmiYDmnInlpLHotKXotYTmupDnmoTph43or5Xku7vliqHjgIJcbiAgICogQHJldHVybnMge1Byb21pc2U8dm9pZD59XG4gICAqL1xuICBhc3luYyAjcmV0cnlGYWlsZWQoKSB7XG4gICAgaWYgKHRoaXMuI2Rvd25sb2FkaW5nKSByZXR1cm47XG4gICAgY29uc3QgZmFpbGVkID0gdGhpcy4jcmVzb3VyY2VzLmdldEZhaWxlZCgpO1xuICAgIGlmICghZmFpbGVkLmxlbmd0aCkge1xuICAgICAgdGhpcy4jc2V0U3RhdHVzKCfmsqHmnInlpLHotKXpobnnm64nLCB0cnVlKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgYXdhaXQgdGhpcy4jcnVuRG93bmxvYWRUYXNrKGZhaWxlZCk7XG4gIH1cblxuICAvKiog6YeN6K+V5oyH5a6a57Si5byV5LiU5b2T5YmN5aSx6LSl55qE6LWE5rqQ44CCXG4gICAqIEBwYXJhbSB7bnVtYmVyfSBpbmRleCDotYTmupDliJfooajkuK3nmoTpm7bln7rntKLlvJXjgIJcbiAgICogQHJldHVybnMge1Byb21pc2U8dm9pZD59XG4gICAqL1xuICBhc3luYyAjcmV0cnlTaW5nbGUoaW5kZXgpIHtcbiAgICBpZiAodGhpcy4jZG93bmxvYWRpbmcpIHJldHVybjtcbiAgICBjb25zdCByZXNvdXJjZSA9IHRoaXMuI3Jlc291cmNlcy5nZXRBdChpbmRleCk7XG4gICAgaWYgKCFyZXNvdXJjZSkgcmV0dXJuO1xuICAgIGlmIChyZXNvdXJjZS5kb3dubG9hZFN0YXR1cyAhPT0gJ2ZhaWxlZCcpIHtcbiAgICAgIHRoaXMuI3NldFN0YXR1cygn6K+l5Zu+54mH5b2T5YmN5LiN5piv5aSx6LSl54q25oCBJywgdHJ1ZSk7XG4gICAgICByZXR1cm47XG4gICAgfVxuICAgIGF3YWl0IHRoaXMuI3J1bkRvd25sb2FkVGFzayhbcmVzb3VyY2VdKTtcbiAgfVxuXG4gIC8qKiDmiafooYzkuIvovb3jgIHnlJ/miJDml6Xlv5fkuI4gWklQ77yM5bm25pu05paw6Z2i5p2/6L+b5bqm44CCXG4gICAqIEBwYXJhbSB7UmVzb3VyY2VJdGVtW119IHJlc291cmNlcyDmnKzmrKHku7vliqHopoHkuIvovb3nmoTotYTmupDjgIJcbiAgICogQHJldHVybnMge1Byb21pc2U8dm9pZD59XG4gICAqL1xuICBhc3luYyAjcnVuRG93bmxvYWRUYXNrKHJlc291cmNlcykge1xuICAgIGlmICh0aGlzLiNkb3dubG9hZGluZykgcmV0dXJuO1xuICAgIGlmICghcmVzb3VyY2VzLmxlbmd0aCkge1xuICAgICAgdGhpcy4jc2V0U3RhdHVzKCfmsqHmnInlj6/kuIvovb3nmoTlm77niYcnLCB0cnVlKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICB0aGlzLiNzZXREb3dubG9hZGluZyh0cnVlKTtcbiAgICBjb25zdCBzdGFydFRpbWUgPSBuZXcgRGF0ZSgpO1xuICAgIGNvbnN0IHRvdGFsID0gcmVzb3VyY2VzLmxlbmd0aDtcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IHRvdGFsOyBpKyspIHtcbiAgICAgIHJlc291cmNlc1tpXS5zZXREb3dubG9hZFN0YXR1cygncGVuZGluZycpO1xuICAgIH1cblxuICAgIHRoaXMuI3NldFN0YXR1cygn5byA5aeL5LiL6L29ICcgKyB0b3RhbCArICcg5byg5Zu+54mHLi4uJyk7XG4gICAgdGhpcy4jc3RhdHVzQmFyLnNldERvd25sb2FkUHJvZ3Jlc3MoMCwgdG90YWwpO1xuICAgIHRoaXMuI3N0YXR1c0Jhci5zZXRQYWNrUHJvZ3Jlc3MoJ3dhaXRpbmcnKTtcbiAgICB0aGlzLiNyZXNvdXJjZUxpc3QucmVuZGVyKHRoaXMuI3Jlc291cmNlcy5nZXRBbGwoKSk7XG4gICAgdGhpcy4jdXBkYXRlU3RhdHMoKTtcblxuICAgIHRyeSB7XG4gICAgICBjb25zdCBkb3dubG9hZFJlc3VsdCA9IGF3YWl0IHRoaXMuI2Rvd25sb2FkZXIuZG93bmxvYWQoXG4gICAgICAgIHJlc291cmNlcyxcbiAgICAgICAgdGhpcy4jZm9vdGVyLmdldENvbmN1cnJlbmN5KCksXG4gICAgICAgIChwcm9ncmVzcykgPT4ge1xuICAgICAgICAgIGNvbnN0IHJlc291cmNlID0gcHJvZ3Jlc3MucmVzb3VyY2U7XG4gICAgICAgICAgaWYgKHByb2dyZXNzLnJlc3VsdC5vaykge1xuICAgICAgICAgICAgcmVzb3VyY2Uuc2V0RG93bmxvYWRTdGF0dXMoJ3N1Y2Nlc3MnKTtcbiAgICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgICAgcmVzb3VyY2Uuc2V0RG93bmxvYWRTdGF0dXMoJ2ZhaWxlZCcpO1xuICAgICAgICAgIH1cbiAgICAgICAgICB0aGlzLiNzdGF0dXNCYXIuc2V0RG93bmxvYWRQcm9ncmVzcyhwcm9ncmVzcy5kb25lLCBwcm9ncmVzcy50b3RhbCk7XG4gICAgICAgICAgdGhpcy4jdXBkYXRlU3RhdHMoKTtcbiAgICAgICAgfVxuICAgICAgKTtcblxuICAgICAgY29uc3Qgc3VjY2Vzc0l0ZW1zID0gW107XG4gICAgICBmb3IgKGxldCBpID0gMDsgaSA8IHJlc291cmNlcy5sZW5ndGg7IGkrKykge1xuICAgICAgICBpZiAocmVzb3VyY2VzW2ldLmRvd25sb2FkU3RhdHVzID09PSAnc3VjY2VzcycgJiYgZG93bmxvYWRSZXN1bHQucmVzdWx0c1tpXS5idWZmZXIpIHtcbiAgICAgICAgICBzdWNjZXNzSXRlbXMucHVzaCh7XG4gICAgICAgICAgICByZXNvdXJjZTogcmVzb3VyY2VzW2ldLFxuICAgICAgICAgICAgZGF0YTogbmV3IFVpbnQ4QXJyYXkoZG93bmxvYWRSZXN1bHQucmVzdWx0c1tpXS5idWZmZXIpXG4gICAgICAgICAgfSk7XG4gICAgICAgIH1cbiAgICAgIH1cblxuICAgICAgY29uc3QgbG9nVGV4dCA9IHRoaXMuI2J1aWxkRXJyb3JMb2coe1xuICAgICAgICBzdGFydFRpbWU6IHN0YXJ0VGltZSxcbiAgICAgICAgZW5kVGltZTogbmV3IERhdGUoKSxcbiAgICAgICAgb3JpZ2luOiBnZXRPcmlnaW4oKSxcbiAgICAgICAgcG9vbFRvdGFsOiB0aGlzLiNyZXNvdXJjZXMuY291bnQsXG4gICAgICAgIHNlbGVjdGVkQ291bnQ6IHRvdGFsLFxuICAgICAgICBzdWNjZXNzQ291bnQ6IGRvd25sb2FkUmVzdWx0LnN1Y2Nlc3NDb3VudCxcbiAgICAgICAgZmFpbENvdW50OiBkb3dubG9hZFJlc3VsdC5mYWlsQ291bnQsXG4gICAgICAgIHppcEltYWdlQ291bnQ6IHN1Y2Nlc3NJdGVtcy5sZW5ndGgsXG4gICAgICAgIGVycm9yczogZG93bmxvYWRSZXN1bHQuZXJyb3JzXG4gICAgICB9KTtcblxuICAgICAgdGhpcy4jc2V0U3RhdHVzKCfmraPlnKjnlJ/miJAgWklQLi4uJyk7XG4gICAgICBjb25zdCBlbnRyaWVzID0gc3VjY2Vzc0l0ZW1zLm1hcCgoaXRlbSwgaW5kZXgpID0+ICh7XG4gICAgICAgIG5hbWU6IFN0cmluZyhpbmRleCArIDEpLnBhZFN0YXJ0KDMsICcwJykgKyAnLicgKyBpdGVtLnJlc291cmNlLmV4dGVuc2lvbixcbiAgICAgICAgZGF0YTogaXRlbS5kYXRhXG4gICAgICB9KSk7XG4gICAgICBlbnRyaWVzLnB1c2goe1xuICAgICAgICBuYW1lOiAnZXJyb3JfbG9nLnR4dCcsXG4gICAgICAgIGRhdGE6IG5ldyBUZXh0RW5jb2RlcigpLmVuY29kZShsb2dUZXh0KVxuICAgICAgfSk7XG5cbiAgICAgIGNvbnN0IHppcEJsb2IgPSBhd2FpdCB0aGlzLiN6aXBDb21wcmVzc29yLmJ1aWxkKFxuICAgICAgICBlbnRyaWVzLFxuICAgICAgICAocGVyY2VudCkgPT4gdGhpcy4jc3RhdHVzQmFyLnNldFBhY2tQcm9ncmVzcygncGFja2luZycsIHBlcmNlbnQpXG4gICAgICApO1xuICAgICAgdGhpcy4jc3RhdHVzQmFyLnNldFBhY2tQcm9ncmVzcygnY29tcGxldGUnKTtcblxuICAgICAgY29uc3QgemlwTmFtZSA9ICdtYW5nYV8nICsgcmFuZG9tU3RyaW5nKDgpICsgJy56aXAnO1xuICAgICAgdGhpcy4jc2V0RG93bmxvYWRMaW5rKFVSTC5jcmVhdGVPYmplY3RVUkwoemlwQmxvYiksIHppcE5hbWUpO1xuICAgICAgdGhpcy4jc2V0U3RhdHVzKFxuICAgICAgICAn5a6M5oiQ77ya5oiQ5YqfICcgKyBkb3dubG9hZFJlc3VsdC5zdWNjZXNzQ291bnQgKyAnIOW8oO+8jOWksei0pSAnICtcbiAgICAgICAgZG93bmxvYWRSZXN1bHQuZmFpbENvdW50ICsgJyDlvKDjgIJaSVAg5bey55Sf5oiQ44CCJ1xuICAgICAgKTtcbiAgICB9IGNhdGNoIChlcnIpIHtcbiAgICAgIGlmIChlcnIgJiYgZXJyLm5hbWUgPT09ICdaaXBMaW1pdEVycm9yJykge1xuICAgICAgICBhZGREaWFnbm9zdGljKCdaSVAg5omT5YyFJywgJ1pJUDMyIOWuuemHj+mZkOWItuW8guW4uCcsIHtyZXN1bHQ6ICflpLHotKUnfSk7XG4gICAgICAgIHRoaXMuI3NldFN0YXR1cyhcbiAgICAgICAgICAnWklQMzIg5a656YeP6LaF6ZmQ77yaJyArIChlcnIubWVzc2FnZSB8fCAnJykgK1xuICAgICAgICAgICfjgILor7flh4/lsJHlm77niYfmlbDph4/lkI7liIbmibnkuIvovb3jgIInLFxuICAgICAgICAgIHRydWVcbiAgICAgICAgKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGFkZERpYWdub3N0aWMoJ1pJUCDmiZPljIUnLCAnWklQIOeUn+aIkOW8guW4uCcsIHtyZXN1bHQ6ICflpLHotKUnfSk7XG4gICAgICAgIHRoaXMuI3NldFN0YXR1cygn5omT5YyF5aSx6LSl77yaJyArIChlcnIgJiYgZXJyLm1lc3NhZ2UgPyBlcnIubWVzc2FnZSA6ICfmnKrnn6XplJnor68nKSwgdHJ1ZSk7XG4gICAgICB9XG4gICAgICB0aGlzLiNzdGF0dXNCYXIuc2V0UGFja1Byb2dyZXNzKCdmYWlsZWQnKTtcbiAgICB9IGZpbmFsbHkge1xuICAgICAgdGhpcy4jc2V0RG93bmxvYWRpbmcoZmFsc2UpO1xuICAgICAgdGhpcy4jcmVzb3VyY2VMaXN0LnJlbmRlcih0aGlzLiNyZXNvdXJjZXMuZ2V0QWxsKCkpO1xuICAgICAgdGhpcy4jdXBkYXRlU3RhdHMoKTtcbiAgICB9XG4gIH1cblxuICAvKiog5pu/5o2i5penIFpJUCDlr7nosaEgVVJMIOW5tuWcqOmhteiEmuaYvuekuuaWsOeahOS4i+i9vemTvuaOpeOAglxuICAgKiBAcGFyYW0ge3N0cmluZ30gdXJsIOaWsCBaSVAg5paH5Lu255qE5a+56LGhIFVSTOOAglxuICAgKiBAcGFyYW0ge3N0cmluZ30gbmFtZSDkuIvovb3mlofku7blkI3jgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICAjc2V0RG93bmxvYWRMaW5rKHVybCwgbmFtZSkge1xuICAgIGlmIChzdGF0ZS5sYXN0WmlwVXJsKSB7XG4gICAgICB0cnkge1xuICAgICAgICBVUkwucmV2b2tlT2JqZWN0VVJMKHN0YXRlLmxhc3RaaXBVcmwpO1xuICAgICAgfSBjYXRjaCAoZSkge1xuICAgICAgfVxuICAgIH1cbiAgICBzdGF0ZS5sYXN0WmlwVXJsID0gdXJsO1xuICAgIHRoaXMuI2Zvb3Rlci5yZW5kZXJEb3dubG9hZExpbmsodXJsLCBuYW1lKTtcbiAgfVxufVxuIiwiaW1wb3J0IHt5aWVsZFRvVUl9IGZyb20gJy4uL3V0aWxzL2NvbW1vbi5qcyc7XG5pbXBvcnQge2FkZERpYWdub3N0aWN9IGZyb20gJy4vc3RhdGUuanMnO1xuaW1wb3J0IHtSZXNvdXJjZUl0ZW19IGZyb20gJy4vcmVzb3VyY2UtbW9kZWwuanMnO1xuXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cbi8vIOmhtemdoui1hOa6kOaJq+aPj1xuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG4vKiog5omr5o+P5b2T5YmN5paH5qGj5bm25bCG5pyJ5pWI44CB5Y676YeN5ZCO55qE5YCZ6YCJ5Zyw5Z2A6L2s5o2i5Li66LWE5rqQ5qih5Z6L44CCICovXG5leHBvcnQgY2xhc3MgUGFnZVJlc291cmNlU2Nhbm5lciB7XG4gIC8qKiBAdHlwZSB7c3RyaW5nW119IOWPr+iDveWtmOWCqOaHkuWKoOi9veWbvueJh+WcsOWdgOeahOWxnuaAp+WQjeOAgiAqL1xuICAjbGF6eUF0dHJpYnV0ZXMgPSBbXG4gICAgJ2RhdGEtc3JjJyxcbiAgICAnZGF0YS1vcmlnaW5hbCcsXG4gICAgJ2RhdGEtbGF6eS1zcmMnLFxuICAgICdkYXRhLW9yaWdpbmFsLXNyYycsXG4gICAgJ2RhdGEtdXJsJyxcbiAgICAnZGF0YS1lY2hvJyxcbiAgICAnZGF0YS1sYXp5JyxcbiAgICAnZGF0YS1pbWcnLFxuICAgICdkYXRhLWltYWdlJyxcbiAgICAnZGF0YS1vcmlnaW5hbC1pbWFnZScsXG4gICAgJ2RhdGEtc3Jjc2V0JyxcbiAgICAnZGF0YS1sYXp5LXNyY3NldCdcbiAgXTtcblxuICAvKiog5LuOIENTUyDmlofmnKzkuK3mj5Dlj5YgdXJsKC4uLikg5Zyw5Z2A44CCXG4gICAqIEBwYXJhbSB7c3RyaW5nfSBjc3NUZXh0IENTUyDlo7DmmI7mlofmnKzjgIJcbiAgICogQHJldHVybnMge3N0cmluZ1tdfSDmj5Dlj5blh7rnmoQgVVJMIOWIl+ihqOOAglxuICAgKi9cbiAgI2V4dHJhY3RDc3NVcmxzKGNzc1RleHQpIHtcbiAgICBjb25zdCBvdXQgPSBbXTtcbiAgICBpZiAoIWNzc1RleHQpIHJldHVybiBvdXQ7XG4gICAgY29uc3QgcmUgPSAvdXJsXFwoXFxzKihbJ1wiXT8pKC4qPylcXDFcXHMqXFwpL2dpO1xuICAgIGxldCBtYXRjaDtcbiAgICB3aGlsZSAoKG1hdGNoID0gcmUuZXhlYyhjc3NUZXh0KSkpIHtcbiAgICAgIGNvbnN0IHVybCA9IG1hdGNoWzJdO1xuICAgICAgaWYgKHVybCkgb3V0LnB1c2godXJsKTtcbiAgICB9XG4gICAgcmV0dXJuIG91dDtcbiAgfVxuXG4gIC8qKiDop6PmnpAgc3Jjc2V0IOaWh+acrOW5tui/lOWbnuWFtuS4reeahCBVUkzjgIJcbiAgICogQHBhcmFtIHtzdHJpbmd9IHNyY3NldCBzcmNzZXQg5bGe5oCn5YC844CCXG4gICAqIEByZXR1cm5zIHtzdHJpbmdbXX0g5o+Q5Y+W5Ye655qE5YCZ6YCJIFVSTOOAglxuICAgKi9cbiAgI3BhcnNlU3Jjc2V0KHNyY3NldCkge1xuICAgIGNvbnN0IG91dCA9IFtdO1xuICAgIGlmICghc3Jjc2V0KSByZXR1cm4gb3V0O1xuICAgIGNvbnN0IHBhcnRzID0gU3RyaW5nKHNyY3NldCkuc3BsaXQoJywnKTtcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IHBhcnRzLmxlbmd0aDsgaSsrKSB7XG4gICAgICBjb25zdCBwYXJ0ID0gcGFydHNbaV0udHJpbSgpO1xuICAgICAgaWYgKCFwYXJ0KSBjb250aW51ZTtcbiAgICAgIGNvbnN0IHVybCA9IHBhcnQuc3BsaXQoL1xccysvKVswXTtcbiAgICAgIGlmICh1cmwpIG91dC5wdXNoKHVybCk7XG4gICAgfVxuICAgIHJldHVybiBvdXQ7XG4gIH1cblxuICAvKiog6aqM6K+B5YCZ6YCJ5Zyw5Z2A44CB5Y676YeN5bm25bCG6LWE5rqQ5Y+K5p2l5rqQIERPTSDmmKDlsITliqDlhaXmiavmj4/nu5PmnpzjgIJcbiAgICogQHBhcmFtIHtzdHJpbmd9IHJhd1VybCDljp/lp4vlgJnpgInlnLDlnYDjgIJcbiAgICogQHBhcmFtIHtzdHJpbmd9IHNvdXJjZVR5cGUg6LWE5rqQ55qE6YeH6ZuG5p2l5rqQ57G75Z6L44CCXG4gICAqIEBwYXJhbSB7UmVzb3VyY2VJdGVtW119IHJlc291cmNlcyDlvZPliY3miavmj4/nu5PmnpzliJfooajjgIJcbiAgICogQHBhcmFtIHtNYXA8c3RyaW5nLCBSZXNvdXJjZUl0ZW0+fSBtYXAg5oyJ6KeE6IyD5YyWIFVSTCDljrvph43nmoTntKLlvJXjgIJcbiAgICogQHBhcmFtIHtFbGVtZW50fG51bGx9IGVsZW1lbnQg5Y+R546w6K+l5Zyw5Z2A55qEIERPTSDlhYPntKDjgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICAjYWRkQ2FuZGlkYXRlKHJhd1VybCwgc291cmNlVHlwZSwgcmVzb3VyY2VzLCBtYXAsIGVsZW1lbnQpIHtcbiAgICBjb25zdCByZXNvdXJjZSA9IG5ldyBSZXNvdXJjZUl0ZW0ocmF3VXJsLCBzb3VyY2VUeXBlLCByZXNvdXJjZXMubGVuZ3RoKTtcbiAgICBjb25zdCBub3JtYWxpemVkVXJsID0gcmVzb3VyY2Uubm9ybWFsaXplZFVybDtcbiAgICBpZiAoIW5vcm1hbGl6ZWRVcmwgfHwgbWFwLmhhcyhub3JtYWxpemVkVXJsKSkgcmV0dXJuO1xuXG4gICAgaWYgKGVsZW1lbnQpIGVsZW1lbnQuc2V0QXR0cmlidXRlKCdkYXRhLXhoLWlkJywgcmVzb3VyY2UuaWQpO1xuICAgIG1hcC5zZXQobm9ybWFsaXplZFVybCwgcmVzb3VyY2UpO1xuICAgIHJlc291cmNlcy5wdXNoKHJlc291cmNlKTtcbiAgfVxuXG4gIC8qKiDmiavmj4/lvZPliY3mlofmoaPkuK3nmoTlm77niYfjgIHog4zmma/lm77lj4rluLjop4Hmh5LliqDovb3lsZ7mgKfjgIJcbiAgICogQHJldHVybnMge1Byb21pc2U8UmVzb3VyY2VJdGVtW10+fSDljrvph43lkI7nmoTotYTmupDliJfooajjgIJcbiAgICovXG4gIGFzeW5jIHNjYW4oKSB7XG4gICAgY29uc3QgbWFwID0gbmV3IE1hcCgpO1xuICAgIGNvbnN0IHJlc291cmNlcyA9IFtdO1xuXG4gICAgLy8gZG9jdW1lbnQuaW1hZ2VzIOaPkOS+m+mhtemdouS4reeahCA8aW1nPiDpm4blkIjvvJvlhaggRE9NIOmBjeWOhuS7jeeUqOS6juiDjOaZr+WbvuWSjOaHkuWKoOi9veWxnuaAp+OAglxuICAgIGNvbnN0IGltYWdlRWxlbWVudHMgPSBuZXcgU2V0KEFycmF5LnByb3RvdHlwZS5zbGljZS5jYWxsKGRvY3VtZW50LmltYWdlcykpO1xuICAgIGNvbnN0IGVsZW1lbnRzID0gZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbCgnKicpO1xuICAgIGNvbnN0IGlnbm9yZVRhZ3MgPSBuZXcgU2V0KFsnU0NSSVBUJywgJ1NUWUxFJywgJ0xJTksnLCAnTUVUQScsICdIRUFEJywgJ1RJVExFJywgJ05PU0NSSVBUJywgJ1RFTVBMQVRFJ10pO1xuXG4gICAgZm9yIChsZXQgaWR4ID0gMDsgaWR4IDwgZWxlbWVudHMubGVuZ3RoOyBpZHgrKykge1xuICAgICAgY29uc3QgZWxlbWVudCA9IGVsZW1lbnRzW2lkeF07XG4gICAgICBjb25zdCB0YWcgPSBlbGVtZW50LnRhZ05hbWU7XG4gICAgICBpZiAoaWdub3JlVGFncy5oYXModGFnKSkgY29udGludWU7XG5cbiAgICAgIHRyeSB7XG4gICAgICAgIGlmICh0YWcgPT09ICdJTUcnICYmIGltYWdlRWxlbWVudHMuaGFzKGVsZW1lbnQpKSB7XG4gICAgICAgICAgY29uc3QgbWFpbiA9IGVsZW1lbnQuY3VycmVudFNyYyB8fCBlbGVtZW50LnNyYyB8fCBlbGVtZW50LmdldEF0dHJpYnV0ZSgnc3JjJykgfHwgJyc7XG4gICAgICAgICAgaWYgKG1haW4pIHRoaXMuI2FkZENhbmRpZGF0ZShtYWluLCAnaW1nJywgcmVzb3VyY2VzLCBtYXAsIGVsZW1lbnQpO1xuICAgICAgICB9XG5cbiAgICAgICAgbGV0IGlubGluZUJnID0gJyc7XG4gICAgICAgIHRyeSB7XG4gICAgICAgICAgaW5saW5lQmcgPSBlbGVtZW50LnN0eWxlICYmIGVsZW1lbnQuc3R5bGUuYmFja2dyb3VuZEltYWdlID8gZWxlbWVudC5zdHlsZS5iYWNrZ3JvdW5kSW1hZ2UgOiAnJztcbiAgICAgICAgfSBjYXRjaCAoZSkge1xuICAgICAgICB9XG4gICAgICAgIGlmIChpbmxpbmVCZyAmJiBpbmxpbmVCZyAhPT0gJ25vbmUnICYmIGlubGluZUJnLnRvTG93ZXJDYXNlKCkuaW5kZXhPZigndXJsKCcpICE9PSAtMSkge1xuICAgICAgICAgIGNvbnN0IHVybHMgPSB0aGlzLiNleHRyYWN0Q3NzVXJscyhpbmxpbmVCZyk7XG4gICAgICAgICAgZm9yIChsZXQgaSA9IDA7IGkgPCB1cmxzLmxlbmd0aDsgaSsrKSB7XG4gICAgICAgICAgICB0aGlzLiNhZGRDYW5kaWRhdGUodXJsc1tpXSwgJ2Nzcy1pbmxpbmUnLCByZXNvdXJjZXMsIG1hcCwgZWxlbWVudCk7XG4gICAgICAgICAgfVxuICAgICAgICB9XG5cbiAgICAgICAgbGV0IGNvbXB1dGVkQmcgPSAnJztcbiAgICAgICAgdHJ5IHtcbiAgICAgICAgICBjb21wdXRlZEJnID0gZ2V0Q29tcHV0ZWRTdHlsZShlbGVtZW50KS5iYWNrZ3JvdW5kSW1hZ2U7XG4gICAgICAgIH0gY2F0Y2ggKGUpIHtcbiAgICAgICAgfVxuICAgICAgICBpZiAoY29tcHV0ZWRCZyAmJiBjb21wdXRlZEJnICE9PSAnbm9uZScgJiYgY29tcHV0ZWRCZy50b0xvd2VyQ2FzZSgpLmluZGV4T2YoJ3VybCgnKSAhPT0gLTEpIHtcbiAgICAgICAgICBjb25zdCB1cmxzID0gdGhpcy4jZXh0cmFjdENzc1VybHMoY29tcHV0ZWRCZyk7XG4gICAgICAgICAgZm9yIChsZXQgaSA9IDA7IGkgPCB1cmxzLmxlbmd0aDsgaSsrKSB7XG4gICAgICAgICAgICB0aGlzLiNhZGRDYW5kaWRhdGUodXJsc1tpXSwgJ2NzcycsIHJlc291cmNlcywgbWFwLCBlbGVtZW50KTtcbiAgICAgICAgICB9XG4gICAgICAgIH1cblxuICAgICAgICBmb3IgKGxldCBpID0gMDsgaSA8IHRoaXMuI2xhenlBdHRyaWJ1dGVzLmxlbmd0aDsgaSsrKSB7XG4gICAgICAgICAgY29uc3QgYXR0ciA9IHRoaXMuI2xhenlBdHRyaWJ1dGVzW2ldO1xuICAgICAgICAgIGlmIChlbGVtZW50Lmhhc0F0dHJpYnV0ZSAmJiBlbGVtZW50Lmhhc0F0dHJpYnV0ZShhdHRyKSkge1xuICAgICAgICAgICAgY29uc3QgdmFsdWUgPSBlbGVtZW50LmdldEF0dHJpYnV0ZShhdHRyKTtcbiAgICAgICAgICAgIGlmICh2YWx1ZSkge1xuICAgICAgICAgICAgICBpZiAoYXR0ci5pbmRleE9mKCdzcmNzZXQnKSAhPT0gLTEpIHtcbiAgICAgICAgICAgICAgICBjb25zdCB1cmxzID0gdGhpcy4jcGFyc2VTcmNzZXQodmFsdWUpO1xuICAgICAgICAgICAgICAgIGZvciAobGV0IGogPSAwOyBqIDwgdXJscy5sZW5ndGg7IGorKykge1xuICAgICAgICAgICAgICAgICAgdGhpcy4jYWRkQ2FuZGlkYXRlKHVybHNbal0sICdsYXp5LXNyY3NldCcsIHJlc291cmNlcywgbWFwLCBlbGVtZW50KTtcbiAgICAgICAgICAgICAgICB9XG4gICAgICAgICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgICAgICAgdGhpcy4jYWRkQ2FuZGlkYXRlKHZhbHVlLCB0YWcgPT09ICdJTUcnID8gJ2xhenktaW1nJyA6ICdsYXp5JywgcmVzb3VyY2VzLCBtYXAsIGVsZW1lbnQpO1xuICAgICAgICAgICAgICB9XG4gICAgICAgICAgICB9XG4gICAgICAgICAgfVxuICAgICAgICB9XG5cbiAgICAgICAgaWYgKHRhZyA9PT0gJ0lNRycpIHtcbiAgICAgICAgICBjb25zdCBtYWluID0gZWxlbWVudC5jdXJyZW50U3JjIHx8IGVsZW1lbnQuc3JjIHx8IGVsZW1lbnQuZ2V0QXR0cmlidXRlKCdzcmMnKSB8fCAnJztcbiAgICAgICAgICBjb25zdCBtYWluVXNhYmxlID0gbWFpbiAmJiAhL14oZGF0YTp8YmxvYjopL2kudGVzdChtYWluLnRyaW0oKSk7XG4gICAgICAgICAgaWYgKCFtYWluVXNhYmxlICYmIGVsZW1lbnQuZ2V0QXR0cmlidXRlKCdzcmNzZXQnKSkge1xuICAgICAgICAgICAgY29uc3QgdXJscyA9IHRoaXMuI3BhcnNlU3Jjc2V0KGVsZW1lbnQuZ2V0QXR0cmlidXRlKCdzcmNzZXQnKSk7XG4gICAgICAgICAgICBmb3IgKGxldCBpID0gMDsgaSA8IHVybHMubGVuZ3RoOyBpKyspIHtcbiAgICAgICAgICAgICAgdGhpcy4jYWRkQ2FuZGlkYXRlKHVybHNbaV0sICdzcmNzZXQnLCByZXNvdXJjZXMsIG1hcCwgZWxlbWVudCk7XG4gICAgICAgICAgICB9XG4gICAgICAgICAgfVxuICAgICAgICB9IGVsc2UgaWYgKHRhZyA9PT0gJ1NPVVJDRScpIHtcbiAgICAgICAgICBjb25zdCBzcmNzZXQgPSBlbGVtZW50LmdldEF0dHJpYnV0ZSgnc3Jjc2V0Jyk7XG4gICAgICAgICAgaWYgKHNyY3NldCkge1xuICAgICAgICAgICAgY29uc3QgdXJscyA9IHRoaXMuI3BhcnNlU3Jjc2V0KHNyY3NldCk7XG4gICAgICAgICAgICBmb3IgKGxldCBpID0gMDsgaSA8IHVybHMubGVuZ3RoOyBpKyspIHtcbiAgICAgICAgICAgICAgdGhpcy4jYWRkQ2FuZGlkYXRlKHVybHNbaV0sICdzcmNzZXQnLCByZXNvdXJjZXMsIG1hcCwgZWxlbWVudCk7XG4gICAgICAgICAgICB9XG4gICAgICAgICAgfVxuICAgICAgICB9XG4gICAgICB9IGNhdGNoIChlKSB7XG4gICAgICAgIGFkZERpYWdub3N0aWMoJ+i1hOa6kOmHh+mbhicsICdET00g6LWE5rqQ5o+Q5Y+W5byC5bi4Jywge3Jlc3VsdDogJ+i3s+i/hyd9KTtcbiAgICAgIH1cblxuICAgICAgaWYgKGlkeCA+IDAgJiYgaWR4ICUgMjAwID09PSAwKSBhd2FpdCB5aWVsZFRvVUkoKTtcbiAgICB9XG5cbiAgICByZXR1cm4gcmVzb3VyY2VzO1xuICB9XG59XG4iLCJpbXBvcnQge1JFR0VYX0tFWV9QUkVGSVh9IGZyb20gJy4uL2NvbmZpZy9jb25zdGFudHMuanMnO1xuaW1wb3J0IHtnZXRPcmlnaW4sIGxzR2V0fSBmcm9tICcuLi91dGlscy9jb21tb24uanMnO1xuaW1wb3J0IHtQYXJzZXJ9IGZyb20gJy4uL3V0aWxzL2V4cHJlc3Npb24tcGFyc2VyLmpzJztcblxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG4vLyDnlYzpnaLmqKHmnb/kuI7moLflvI9cbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuLyoqIOWxleekuui1hOa6kOe7n+iuoeOAgeS4i+i9vei/m+W6puOAgeaJk+WMhei/m+W6puWSjOeKtuaAgea2iOaBr+OAgiAqL1xuZXhwb3J0IGNsYXNzIE1haW5QYW5lbFN0YXR1cyB7XG4gIC8qKiBAdHlwZSB7SFRNTEVsZW1lbnR9IOeKtuaAgeagj+agueiKgueCueOAgiAqL1xuICAjZWxlbWVudDtcbiAgLyoqIEB0eXBlIHt7dG90YWw6IEhUTUxFbGVtZW50LCBzZWxlY3RlZDogSFRNTEVsZW1lbnQsIHByb2dyZXNzOiBIVE1MRWxlbWVudCwgZmFpbHVyZXM6IEhUTUxFbGVtZW50LCBwYWNrOiBIVE1MRWxlbWVudCwgbWVzc2FnZTogSFRNTEVsZW1lbnR9fSDnirbmgIHmoI/lkITmlbDmja7pobnnmoQgRE9NIOW8leeUqOOAgiAqL1xuICAjcmVmcztcblxuICAvKiog5Yib5bu654q25oCB5qCP5bm257yT5a2Y5YW25bGV56S66IqC54K544CCICovXG4gIGNvbnN0cnVjdG9yKCkge1xuICAgIHRoaXMuI2VsZW1lbnQgPSB0aGlzLiNjcmVhdGVFbGVtZW50KCk7XG4gICAgdGhpcy4jcmVmcyA9IHtcbiAgICAgIHRvdGFsOiB0aGlzLiNlbGVtZW50LnF1ZXJ5U2VsZWN0b3IoJyNtei10b3RhbCcpLFxuICAgICAgc2VsZWN0ZWQ6IHRoaXMuI2VsZW1lbnQucXVlcnlTZWxlY3RvcignI216LXNlbGVjdGVkJyksXG4gICAgICBwcm9ncmVzczogdGhpcy4jZWxlbWVudC5xdWVyeVNlbGVjdG9yKCcjbXotcHJvZ3Jlc3MnKSxcbiAgICAgIGZhaWx1cmVzOiB0aGlzLiNlbGVtZW50LnF1ZXJ5U2VsZWN0b3IoJyNtei1mYWlsJyksXG4gICAgICBwYWNrOiB0aGlzLiNlbGVtZW50LnF1ZXJ5U2VsZWN0b3IoJyNtei1wYWNrJyksXG4gICAgICBtZXNzYWdlOiB0aGlzLiNlbGVtZW50LnF1ZXJ5U2VsZWN0b3IoJyNtei1zdGF0dXMnKVxuICAgIH07XG4gIH1cblxuICAvKiogQHJldHVybnMge0hUTUxFbGVtZW50fSDnirbmgIHmoI/moLnoioLngrnjgIIgKi9cbiAgZ2V0IGVsZW1lbnQoKSB7XG4gICAgcmV0dXJuIHRoaXMuI2VsZW1lbnQ7XG4gIH1cblxuICAvKiog5pu05paw54q25oCB5o+Q56S65paH5a2X5ZKM6ZSZ6K+v5qC35byP44CCXG4gICAqIEBwYXJhbSB7c3RyaW5nfSB0ZXh0IOimgeWxleekuueahOeKtuaAgeaWh+Wtl+OAglxuICAgKiBAcGFyYW0ge2Jvb2xlYW59IFtpc0Vycm9yPWZhbHNlXSDmmK/lkKbmmL7npLrkuLrplJnor6/jgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICBzZXRTdGF0dXModGV4dCwgaXNFcnJvcikge1xuICAgIHRoaXMuI3JlZnMubWVzc2FnZS50ZXh0Q29udGVudCA9IHRleHQ7XG4gICAgdGhpcy4jcmVmcy5tZXNzYWdlLmNsYXNzTGlzdC50b2dnbGUoJ2Vycm9yJywgISFpc0Vycm9yKTtcbiAgfVxuXG4gIC8qKiDmm7TmlrDotYTmupDmgLvmlbDjgIHpgInkuK3mlbDlkozlpLHotKXmlbDjgIJcbiAgICogQHBhcmFtIHtudW1iZXJ9IHRvdGFsIOi1hOa6kOaAu+aVsOOAglxuICAgKiBAcGFyYW0ge251bWJlcn0gc2VsZWN0ZWQg5bey6YCJ6LWE5rqQ5pWw44CCXG4gICAqIEBwYXJhbSB7bnVtYmVyfSBmYWlsdXJlcyDkuIvovb3lpLHotKXmlbDjgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICBzZXRSZXNvdXJjZVN0YXRzKHRvdGFsLCBzZWxlY3RlZCwgZmFpbHVyZXMpIHtcbiAgICB0aGlzLiNyZWZzLnRvdGFsLnRleHRDb250ZW50ID0gJ+aAu+aVsO+8micgKyB0b3RhbDtcbiAgICB0aGlzLiNyZWZzLnNlbGVjdGVkLnRleHRDb250ZW50ID0gJ+W3sumAie+8micgKyBzZWxlY3RlZDtcbiAgICB0aGlzLiNyZWZzLmZhaWx1cmVzLnRleHRDb250ZW50ID0gJ+Wksei0pe+8micgKyBmYWlsdXJlcztcbiAgfVxuXG4gIC8qKiDmm7TmlrDkuIvovb3ov5vluqbmloflrZfjgIJcbiAgICogQHBhcmFtIHtudW1iZXJ9IGRvbmUg5bey5a6M5oiQ5pWw6YeP44CCXG4gICAqIEBwYXJhbSB7bnVtYmVyfSB0b3RhbCDmnKzmrKHku7vliqHmgLvmlbDjgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICBzZXREb3dubG9hZFByb2dyZXNzKGRvbmUsIHRvdGFsKSB7XG4gICAgdGhpcy4jcmVmcy5wcm9ncmVzcy50ZXh0Q29udGVudCA9ICfkuIvovb3ov5vluqbvvJrlt7LkuIvovb0gJyArIGRvbmUgKyAnLycgKyB0b3RhbDtcbiAgfVxuXG4gIC8qKiDmm7TmlrAgWklQIOaJk+WMhei/m+W6pueKtuaAgeOAglxuICAgKiBAcGFyYW0geyd3YWl0aW5nJ3wncGFja2luZyd8J2NvbXBsZXRlJ3wnZmFpbGVkJ30gc3RhdHVzIOaJk+WMhemYtuauteOAglxuICAgKiBAcGFyYW0ge251bWJlcn0gW3BlcmNlbnRdIOaJk+WMheeZvuWIhuavlO+8jOS7heaJk+WMheS4reS9v+eUqOOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gIHNldFBhY2tQcm9ncmVzcyhzdGF0dXMsIHBlcmNlbnQpIHtcbiAgICBsZXQgdGV4dCA9ICfmiZPljIXov5vluqbvvJrnrYnlvoUnO1xuICAgIGlmIChzdGF0dXMgPT09ICdwYWNraW5nJykge1xuICAgICAgdGV4dCA9ICfmiZPljIXov5vluqbvvJrmiZPljIXkuK0gJyArIHBlcmNlbnQgKyAnJSc7XG4gICAgfSBlbHNlIGlmIChzdGF0dXMgPT09ICdjb21wbGV0ZScpIHtcbiAgICAgIHRleHQgPSAn5omT5YyF6L+b5bqm77yaMTAwJSc7XG4gICAgfSBlbHNlIGlmIChzdGF0dXMgPT09ICdmYWlsZWQnKSB7XG4gICAgICB0ZXh0ID0gJ+aJk+WMhei/m+W6pu+8muWksei0pSc7XG4gICAgfVxuICAgIHRoaXMuI3JlZnMucGFjay50ZXh0Q29udGVudCA9IHRleHQ7XG4gIH1cblxuICAvKiog5Yib5bu654q25oCB5qCPIERPTSDnu5PmnoTjgIJcbiAgICogQHJldHVybnMge0hUTUxFbGVtZW50fSDnirbmgIHmoI/moLnoioLngrnjgIJcbiAgICovXG4gICNjcmVhdGVFbGVtZW50KCkge1xuICAgIGNvbnN0IGNvbnRhaW5lciA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO1xuICAgIGNvbnRhaW5lci5jbGFzc05hbWUgPSAncGFuZWwtc3RhdHVzJztcbiAgICBjb250YWluZXIuaW5uZXJIVE1MID0gYFxuICAgICAgICA8ZGl2IGNsYXNzPVwic3RhdHNcIj5cbiAgICAgICAgICA8c3BhbiBpZD1cIm16LXRvdGFsXCI+5oC75pWw77yaMDwvc3Bhbj5cbiAgICAgICAgICA8c3BhbiBpZD1cIm16LXNlbGVjdGVkXCI+5bey6YCJ77yaMDwvc3Bhbj5cbiAgICAgICAgICA8c3BhbiBpZD1cIm16LXByb2dyZXNzXCI+5LiL6L296L+b5bqm77ya562J5b6FPC9zcGFuPlxuICAgICAgICAgIDxzcGFuIGlkPVwibXotZmFpbFwiPuWksei0pe+8mjA8L3NwYW4+XG4gICAgICAgICAgPHNwYW4gaWQ9XCJtei1wYWNrXCI+5omT5YyF6L+b5bqm77ya562J5b6FPC9zcGFuPlxuICAgICAgICA8L2Rpdj5cbiAgICAgICAgPGRpdiBpZD1cIm16LXN0YXR1c1wiIGNsYXNzPVwic3RhdHVzXCI+5bCa5pyq5Yqg6L296LWE5rqQ77yM6K+354K55Ye76YeN5paw5Yqg6L2944CCPC9kaXY+XG4gICAgICBgLnRyaW0oKTtcbiAgICByZXR1cm4gY29udGFpbmVyO1xuICB9XG59XG5cbi8qKiDnrqHnkIbpnaLmnb/lupXpg6jkuIvovb3mk43kvZzjgIHlubblj5Horr7nva7lkowgWklQIOS4i+i9vemTvuaOpeOAgiAqL1xuZXhwb3J0IGNsYXNzIE1haW5QYW5lbEZvb3RlciB7XG4gIC8qKiBAdHlwZSB7SFRNTEVsZW1lbnR9IOmhteiEmuagueiKgueCueOAgiAqL1xuICAjZWxlbWVudDtcbiAgLyoqIEB0eXBlIHt7Y29uY3VycmVuY3lTZWxlY3Q6IEhUTUxTZWxlY3RFbGVtZW50LCByZWxvYWRCdXR0b246IEhUTUxCdXR0b25FbGVtZW50LCBkb3dubG9hZEJ1dHRvbjogSFRNTEJ1dHRvbkVsZW1lbnQsIHJldHJ5RmFpbGVkQnV0dG9uOiBIVE1MQnV0dG9uRWxlbWVudCwgZG93bmxvYWRBcmVhOiBIVE1MRWxlbWVudH19IOmhteiEmuaOp+S7tueahCBET00g5byV55So44CCICovXG4gICNyZWZzO1xuICAvKiogQHR5cGUge01hcDxzdHJpbmcsIFNldDxmdW5jdGlvbihDb21wb25lbnRFdmVudCk6IHZvaWQ+Pn0g5oyJ5LqL5Lu25ZCN5L+d5a2Y55qE55uR5ZCs5Zmo6ZuG5ZCI44CCICovXG4gICNsaXN0ZW5lcnMgPSBuZXcgTWFwKCk7XG5cbiAgLyoqIOWIm+W7uumhteiEmuaOp+S7tuW5tuaKiueKtuaAgeagj+aUvuWFpemhteiEmuW4g+WxgOOAglxuICAgKiBAcGFyYW0ge0hUTUxFbGVtZW50fSBzdGF0dXNFbGVtZW50IOeKtuaAgeagj+agueiKgueCueOAglxuICAgKi9cbiAgY29uc3RydWN0b3Ioc3RhdHVzRWxlbWVudCkge1xuICAgIHRoaXMuI2VsZW1lbnQgPSB0aGlzLiNjcmVhdGVFbGVtZW50KCk7XG4gICAgdGhpcy4jcmVmcyA9IHtcbiAgICAgIGNvbmN1cnJlbmN5U2VsZWN0OiB0aGlzLiNlbGVtZW50LnF1ZXJ5U2VsZWN0b3IoJyNtei1jb25jdXJyZW5jeScpLFxuICAgICAgcmVsb2FkQnV0dG9uOiB0aGlzLiNlbGVtZW50LnF1ZXJ5U2VsZWN0b3IoJyNtei1yZWxvYWQnKSxcbiAgICAgIGRvd25sb2FkQnV0dG9uOiB0aGlzLiNlbGVtZW50LnF1ZXJ5U2VsZWN0b3IoJyNtei1kb3dubG9hZCcpLFxuICAgICAgcmV0cnlGYWlsZWRCdXR0b246IHRoaXMuI2VsZW1lbnQucXVlcnlTZWxlY3RvcignI216LXJldHJ5LWZhaWxlZCcpLFxuICAgICAgZG93bmxvYWRBcmVhOiB0aGlzLiNlbGVtZW50LnF1ZXJ5U2VsZWN0b3IoJyNtei1kb3dubG9hZC1hcmVhJylcbiAgICB9O1xuICAgIHRoaXMuI3JlZnMuZG93bmxvYWRBcmVhLmJlZm9yZShzdGF0dXNFbGVtZW50KTtcbiAgICB0aGlzLiNlbGVtZW50LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgdGhpcy4jb25DbGljay5iaW5kKHRoaXMpKTtcbiAgfVxuXG4gIC8qKiBAcmV0dXJucyB7SFRNTEVsZW1lbnR9IOmhteiEmuagueiKgueCueOAgiAqL1xuICBnZXQgZWxlbWVudCgpIHtcbiAgICByZXR1cm4gdGhpcy4jZWxlbWVudDtcbiAgfVxuXG4gIC8qKiDor7vlj5blubbpmZDliLbkuIvovb3lubblj5HmlbDjgIJcbiAgICogQHJldHVybnMge251bWJlcn0gMSDliLAgNSDkuYvpl7TnmoTlubblj5HmlbDjgIJcbiAgICovXG4gIGdldENvbmN1cnJlbmN5KCkge1xuICAgIGxldCBjb25jdXJyZW5jeSA9IHBhcnNlSW50KHRoaXMuI3JlZnMuY29uY3VycmVuY3lTZWxlY3QudmFsdWUsIDEwKTtcbiAgICBpZiAoaXNOYU4oY29uY3VycmVuY3kpKSBjb25jdXJyZW5jeSA9IDM7XG4gICAgcmV0dXJuIE1hdGgubWluKDUsIE1hdGgubWF4KDEsIGNvbmN1cnJlbmN5KSk7XG4gIH1cblxuICAvKiog5pu05paw5LiL6L295Lit55u45YWz5oyJ6ZKu55qE5Y+v55So54q25oCB44CCXG4gICAqIEBwYXJhbSB7Ym9vbGVhbn0gZG93bmxvYWRpbmcg5piv5ZCm5q2j5Zyo5LiL6L2944CCXG4gICAqIEByZXR1cm5zIHt2b2lkfVxuICAgKi9cbiAgc2V0RG93bmxvYWRpbmcoZG93bmxvYWRpbmcpIHtcbiAgICB0aGlzLiNyZWZzLmRvd25sb2FkQnV0dG9uLmRpc2FibGVkID0gZG93bmxvYWRpbmc7XG4gICAgdGhpcy5zZXRSZWxvYWREaXNhYmxlZChkb3dubG9hZGluZyk7XG4gIH1cblxuICAvKiog6K6+572u6YeN5paw5Yqg6L295oyJ6ZKu55qE56aB55So54q25oCB44CCXG4gICAqIEBwYXJhbSB7Ym9vbGVhbn0gZGlzYWJsZWQg5piv5ZCm56aB55So44CCXG4gICAqIEByZXR1cm5zIHt2b2lkfVxuICAgKi9cbiAgc2V0UmVsb2FkRGlzYWJsZWQoZGlzYWJsZWQpIHtcbiAgICB0aGlzLiNyZWZzLnJlbG9hZEJ1dHRvbi5kaXNhYmxlZCA9IGRpc2FibGVkO1xuICB9XG5cbiAgLyoqIOabtOaWsOWksei0pemHjeivleaMiemSrueahOaWh+Wtl+WSjOWPr+eUqOeKtuaAgeOAglxuICAgKiBAcGFyYW0ge251bWJlcn0gY291bnQg5aSx6LSl6LWE5rqQ5pWw6YeP44CCXG4gICAqIEBwYXJhbSB7Ym9vbGVhbn0gZG93bmxvYWRpbmcg5piv5ZCm5q2j5Zyo5LiL6L2944CCXG4gICAqIEByZXR1cm5zIHt2b2lkfVxuICAgKi9cbiAgc2V0RmFpbGVkQ291bnQoY291bnQsIGRvd25sb2FkaW5nKSB7XG4gICAgdGhpcy4jcmVmcy5yZXRyeUZhaWxlZEJ1dHRvbi5kaXNhYmxlZCA9IGRvd25sb2FkaW5nIHx8IGNvdW50ID09PSAwO1xuICAgIHRoaXMuI3JlZnMucmV0cnlGYWlsZWRCdXR0b24udGV4dENvbnRlbnQgPSBjb3VudCA+IDBcbiAgICAgID8gJ+mHjeivleWksei0pSgnICsgY291bnQgKyAnKSdcbiAgICAgIDogJ+mHjeivleWksei0pSc7XG4gIH1cblxuICAvKiog5bGV56S6IFpJUCDkuIvovb3pk77mjqXlubblsJ3or5Xoh6rliqjop6blj5HkuIvovb3jgIJcbiAgICogQHBhcmFtIHtzdHJpbmd9IHVybCBaSVAgQmxvYiDlr7nosaEgVVJM44CCXG4gICAqIEBwYXJhbSB7c3RyaW5nfSBuYW1lIOS4i+i9veaWh+S7tuWQjeOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gIHJlbmRlckRvd25sb2FkTGluayh1cmwsIG5hbWUpIHtcbiAgICB0aGlzLiNyZWZzLmRvd25sb2FkQXJlYS5pbm5lckhUTUwgPSAnJztcblxuICAgIGNvbnN0IGxpbmsgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdhJyk7XG4gICAgbGluay5ocmVmID0gdXJsO1xuICAgIGxpbmsuZG93bmxvYWQgPSBuYW1lO1xuICAgIGxpbmsudGV4dENvbnRlbnQgPSAn5LiL6L29IFpJUO+8micgKyBuYW1lO1xuICAgIGxpbmsuY2xhc3NOYW1lID0gJ2Rvd25sb2FkLWxpbmsnO1xuICAgIHRoaXMuI3JlZnMuZG93bmxvYWRBcmVhLmFwcGVuZENoaWxkKGxpbmspO1xuXG4gICAgdHJ5IHtcbiAgICAgIGxpbmsuY2xpY2soKTtcbiAgICB9IGNhdGNoIChlKSB7XG4gICAgfVxuICB9XG5cbiAgLyoqIOiuoumYhemhteiEmuaMiemSruS6i+S7tuOAglxuICAgKiBAcGFyYW0ge3N0cmluZ30gZXZlbnROYW1lIOS6i+S7tuWQjeensOOAglxuICAgKiBAcGFyYW0ge2Z1bmN0aW9uKENvbXBvbmVudEV2ZW50KTogdm9pZH0gbGlzdGVuZXIg5LqL5Lu255uR5ZCs5Ye95pWw44CCXG4gICAqIEByZXR1cm5zIHt0aGlzfSDlvZPliY3lrp7kvovvvIzmlK/mjIHpk77lvI/osIPnlKjjgIJcbiAgICovXG4gIG9uKGV2ZW50TmFtZSwgbGlzdGVuZXIpIHtcbiAgICBpZiAodHlwZW9mIGxpc3RlbmVyICE9PSAnZnVuY3Rpb24nKSB7XG4gICAgICB0aHJvdyBuZXcgVHlwZUVycm9yKCfkuovku7bnm5HlkKzlmajlv4XpobvmmK/lh73mlbAnKTtcbiAgICB9XG4gICAgaWYgKCF0aGlzLiNsaXN0ZW5lcnMuaGFzKGV2ZW50TmFtZSkpIHRoaXMuI2xpc3RlbmVycy5zZXQoZXZlbnROYW1lLCBuZXcgU2V0KCkpO1xuICAgIHRoaXMuI2xpc3RlbmVycy5nZXQoZXZlbnROYW1lKS5hZGQobGlzdGVuZXIpO1xuICAgIHJldHVybiB0aGlzO1xuICB9XG5cbiAgLyoqIOWIm+W7uumhteiEmuaMiemSruS4juS4i+i9vemTvuaOpeWMuuWfn+OAglxuICAgKiBAcmV0dXJucyB7SFRNTEVsZW1lbnR9IOmhteiEmuagueiKgueCueOAglxuICAgKi9cbiAgI2NyZWF0ZUVsZW1lbnQoKSB7XG4gICAgY29uc3QgY29udGFpbmVyID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7XG4gICAgY29udGFpbmVyLmlubmVySFRNTCA9IGBcbiAgICAgICAgPGRpdiBjbGFzcz1cImJvdHRvbVwiPlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJidG4tZ3JpZFwiPlxuICAgICAgICAgICAgPGJ1dHRvbiBpZD1cIm16LXJlbG9hZFwiIGNsYXNzPVwiYnRuXCIgdHlwZT1cImJ1dHRvblwiPumHjeaWsOWKoOi9vTwvYnV0dG9uPlxuICAgICAgICAgICAgPGJ1dHRvbiBpZD1cIm16LWRvd25sb2FkXCIgY2xhc3M9XCJidG5cIiB0eXBlPVwiYnV0dG9uXCI+5LiL6L295Zu+54mHPC9idXR0b24+XG4gICAgICAgICAgICA8bGFiZWwgY2xhc3M9XCJjb25jdXJyZW5jeS1sYWJlbFwiPuW5tuWPkVxuICAgICAgICAgICAgICA8c2VsZWN0IGlkPVwibXotY29uY3VycmVuY3lcIiBzdHlsZT1cInBhZGRpbmc6IDZweFwiPlxuICAgICAgICAgICAgICAgIDxvcHRpb24gdmFsdWU9XCIxXCI+MTwvb3B0aW9uPlxuICAgICAgICAgICAgICAgIDxvcHRpb24gdmFsdWU9XCIzXCIgc2VsZWN0ZWQ+Mzwvb3B0aW9uPlxuICAgICAgICAgICAgICAgIDxvcHRpb24gdmFsdWU9XCI1XCI+NTwvb3B0aW9uPlxuICAgICAgICAgICAgICA8L3NlbGVjdD5cbiAgICAgICAgICAgIDwvbGFiZWw+XG4gICAgICAgICAgICA8YnV0dG9uIGlkPVwibXotcmV0cnktZmFpbGVkXCIgY2xhc3M9XCJidG5cIiB0eXBlPVwiYnV0dG9uXCIgZGlzYWJsZWQ+6YeN6K+V5aSx6LSlPC9idXR0b24+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgPGRpdiBpZD1cIm16LWRvd25sb2FkLWFyZWFcIiBjbGFzcz1cImRvd25sb2FkLWFyZWFcIj48L2Rpdj5cbiAgICAgICAgPC9kaXY+XG4gICAgICBgLnRyaW0oKTtcbiAgICByZXR1cm4gY29udGFpbmVyLmZpcnN0RWxlbWVudENoaWxkO1xuICB9XG5cbiAgLyoqIOWQkeWvueW6lOebkeWQrOWZqOWIhuWPkeS4jeW4pui9veiNt+eahOmhteiEmuS6i+S7tuOAglxuICAgKiBAcGFyYW0ge3N0cmluZ30gZXZlbnROYW1lIOS6i+S7tuWQjeensOOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gICNlbWl0KGV2ZW50TmFtZSkge1xuICAgIGNvbnN0IGxpc3RlbmVycyA9IHRoaXMuI2xpc3RlbmVycy5nZXQoZXZlbnROYW1lKTtcbiAgICBpZiAoIWxpc3RlbmVycykgcmV0dXJuO1xuICAgIGNvbnN0IGV2ZW50ID0ge3R5cGU6IGV2ZW50TmFtZSwgdGFyZ2V0OiB0aGlzLCBkZXRhaWw6IHVuZGVmaW5lZH07XG4gICAgQXJyYXkuZnJvbShsaXN0ZW5lcnMpLmZvckVhY2goKGxpc3RlbmVyKSA9PiBsaXN0ZW5lcihldmVudCkpO1xuICB9XG5cbiAgLyoqIOWwhumhteiEmuaMiemSrueCueWHu+i9rOaNouS4uuivreS5ieWMluS6i+S7tuOAglxuICAgKiBAcGFyYW0ge01vdXNlRXZlbnR9IGV2ZW50IERPTSDngrnlh7vkuovku7bjgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICAjb25DbGljayhldmVudCkge1xuICAgIGNvbnN0IGJ1dHRvbiA9IGV2ZW50LnRhcmdldC5jbG9zZXN0ICYmIGV2ZW50LnRhcmdldC5jbG9zZXN0KCdidXR0b24nKTtcbiAgICBpZiAoIWJ1dHRvbiB8fCAhdGhpcy4jZWxlbWVudC5jb250YWlucyhidXR0b24pKSByZXR1cm47XG5cbiAgICBpZiAoYnV0dG9uLmlkID09PSAnbXotcmVsb2FkJykgdGhpcy4jZW1pdCgncmVsb2FkJyk7XG4gICAgZWxzZSBpZiAoYnV0dG9uLmlkID09PSAnbXotZG93bmxvYWQnKSB0aGlzLiNlbWl0KCdkb3dubG9hZCcpO1xuICAgIGVsc2UgaWYgKGJ1dHRvbi5pZCA9PT0gJ216LXJldHJ5LWZhaWxlZCcpIHRoaXMuI2VtaXQoJ3JldHJ5RmFpbGVkJyk7XG4gIH1cbn1cblxuLyoqIOeuoeeQhuato+WImei+k+WFpeWSjOmdouadv+mhtumDqOaTjeS9nO+8jOW5tuWQkeWkluWIhuWPkeeUqOaIt+aEj+WbvuOAgiAqL1xuZXhwb3J0IGNsYXNzIE1haW5QYW5lbEhlYWRlciB7XG4gIC8qKiBAdHlwZSB7SFRNTEVsZW1lbnR9IOmhteWktOagueiKgueCueOAgiAqL1xuICAjZWxlbWVudDtcbiAgLyoqIEB0eXBlIHtIVE1MSW5wdXRFbGVtZW50fSDmraPliJnovpPlhaXmoYbjgIIgKi9cbiAgI3JlZ2V4SW5wdXQ7XG4gIC8qKiBAdHlwZSB7TWFwPHN0cmluZywgU2V0PGZ1bmN0aW9uKENvbXBvbmVudEV2ZW50KTogdm9pZD4+fSDmjInkuovku7blkI3kv53lrZjnmoTnm5HlkKzlmajpm4blkIjjgIIgKi9cbiAgI2xpc3RlbmVycyA9IG5ldyBNYXAoKTtcblxuICAvKiog5Yib5bu66aG15aS05o6n5Lu25bm25Yqg6L295b2T5YmN56uZ54K55L+d5a2Y55qE5q2j5YiZ6YWN572u44CCICovXG4gIGNvbnN0cnVjdG9yKCkge1xuICAgIHRoaXMuI2VsZW1lbnQgPSB0aGlzLiNjcmVhdGVFbGVtZW50KCk7XG4gICAgdGhpcy4jcmVnZXhJbnB1dCA9IHRoaXMuI2VsZW1lbnQucXVlcnlTZWxlY3RvcignI216LXJlZ2V4Jyk7XG4gICAgdGhpcy4jZWxlbWVudC5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIHRoaXMuI29uQ2xpY2suYmluZCh0aGlzKSk7XG5cbiAgICBjb25zdCBzYXZlZFJlZ2V4ID0gbHNHZXQoUkVHRVhfS0VZX1BSRUZJWCArIGdldE9yaWdpbigpLCBudWxsKTtcbiAgICB0aGlzLnNldFJlZ2V4KHNhdmVkUmVnZXggIT0gbnVsbCA/IHNhdmVkUmVnZXggOiAnLionKTtcbiAgfVxuXG4gIC8qKiBAcmV0dXJucyB7SFRNTEVsZW1lbnR9IOmhteWktOagueiKgueCueOAgiAqL1xuICBnZXQgZWxlbWVudCgpIHtcbiAgICByZXR1cm4gdGhpcy4jZWxlbWVudDtcbiAgfVxuXG4gIC8qKiDor7vlj5bmraPliJnovpPlhaXmoYblhoXlrrnjgIJcbiAgICogQHJldHVybnMge3N0cmluZ30g5b2T5YmN6L6T5YWl55qE5q2j5YiZ6KGo6L6+5byP44CCXG4gICAqL1xuICBnZXRSZWdleCgpIHtcbiAgICByZXR1cm4gdGhpcy4jcmVnZXhJbnB1dC52YWx1ZTtcbiAgfVxuXG4gIC8qKiDorr7nva7mraPliJnovpPlhaXmoYblhoXlrrnjgIJcbiAgICogQHBhcmFtIHtzdHJpbmd9IHZhbHVlIOimgeiuvue9rueahOato+WImeihqOi+vuW8j+aWh+acrOOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gIHNldFJlZ2V4KHZhbHVlKSB7XG4gICAgdGhpcy4jcmVnZXhJbnB1dC52YWx1ZSA9IFN0cmluZyh2YWx1ZSA9PSBudWxsID8gJycgOiB2YWx1ZSk7XG4gIH1cblxuICAvKiog6K6i6ZiF6aG15aS05pON5L2c5LqL5Lu244CCXG4gICAqIEBwYXJhbSB7c3RyaW5nfSBldmVudE5hbWUg5LqL5Lu25ZCN56ew44CCXG4gICAqIEBwYXJhbSB7ZnVuY3Rpb24oQ29tcG9uZW50RXZlbnQpOiB2b2lkfSBsaXN0ZW5lciDkuovku7bnm5HlkKzlh73mlbDjgIJcbiAgICogQHJldHVybnMge3RoaXN9IOW9k+WJjeWunuS+i++8jOaUr+aMgemTvuW8j+iwg+eUqOOAglxuICAgKi9cbiAgb24oZXZlbnROYW1lLCBsaXN0ZW5lcikge1xuICAgIGlmICh0eXBlb2YgbGlzdGVuZXIgIT09ICdmdW5jdGlvbicpIHtcbiAgICAgIHRocm93IG5ldyBUeXBlRXJyb3IoJ+S6i+S7tuebkeWQrOWZqOW/hemhu+aYr+WHveaVsCcpO1xuICAgIH1cbiAgICBpZiAoIXRoaXMuI2xpc3RlbmVycy5oYXMoZXZlbnROYW1lKSkgdGhpcy4jbGlzdGVuZXJzLnNldChldmVudE5hbWUsIG5ldyBTZXQoKSk7XG4gICAgdGhpcy4jbGlzdGVuZXJzLmdldChldmVudE5hbWUpLmFkZChsaXN0ZW5lcik7XG4gICAgcmV0dXJuIHRoaXM7XG4gIH1cblxuICAvKiog5Yib5bu65q2j5YiZ6L6T5YWl5qGG5ZKM5pON5L2c5oyJ6ZKu44CCXG4gICAqIEByZXR1cm5zIHtIVE1MRWxlbWVudH0g6aG15aS05qC56IqC54K544CCXG4gICAqL1xuICAjY3JlYXRlRWxlbWVudCgpIHtcbiAgICBjb25zdCBjb250YWluZXIgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtcbiAgICBjb250YWluZXIuaW5uZXJIVE1MID0gYFxuICAgICAgICA8ZGl2IGNsYXNzPVwidG9wXCI+XG4gICAgICAgICAgPGlucHV0IGlkPVwibXotcmVnZXhcIiBjbGFzcz1cInJlZ2V4LWlucHV0XCIgdHlwZT1cInRleHRcIiBzcGVsbGNoZWNrPVwiZmFsc2VcIiBwbGFjZWhvbGRlcj1cIuato+WImeihqOi+vuW8j++8jOm7mOiupCAuKlwiIC8+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cImJ0bi1yb3dcIj5cbiAgICAgICAgICAgIDxidXR0b24gaWQ9XCJtei1tYXRjaFwiIGNsYXNzPVwiYnRuXCIgdHlwZT1cImJ1dHRvblwiPuato+WQkeWMuemFjTwvYnV0dG9uPlxuICAgICAgICAgICAgPGJ1dHRvbiBpZD1cIm16LXJldmVyc2VcIiBjbGFzcz1cImJ0blwiIHR5cGU9XCJidXR0b25cIj7lj43lkJHmjqjlr7w8L2J1dHRvbj5cbiAgICAgICAgICAgIDxidXR0b24gaWQ9XCJtei1zYXZlXCIgY2xhc3M9XCJidG5cIiB0eXBlPVwiYnV0dG9uXCI+5L+d5a2Y6YWN572uPC9idXR0b24+XG4gICAgICAgICAgICA8YnV0dG9uIGlkPVwibXotY2xvc2VcIiBjbGFzcz1cImJ0blwiIHR5cGU9XCJidXR0b25cIj7lhbPpl63nqpflj6M8L2J1dHRvbj5cbiAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgPC9kaXY+XG4gICAgICBgLnRyaW0oKTtcbiAgICByZXR1cm4gY29udGFpbmVyLmZpcnN0RWxlbWVudENoaWxkO1xuICB9XG5cbiAgLyoqIOWQkeWvueW6lOebkeWQrOWZqOWIhuWPkemhteWktOS6i+S7tuOAglxuICAgKiBAcGFyYW0ge3N0cmluZ30gZXZlbnROYW1lIOS6i+S7tuWQjeensOOAglxuICAgKiBAcGFyYW0geyp9IGRldGFpbCDkuovku7bmkLrluKbnmoTmlbDmja7jgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICAjZW1pdChldmVudE5hbWUsIGRldGFpbCkge1xuICAgIGNvbnN0IGxpc3RlbmVycyA9IHRoaXMuI2xpc3RlbmVycy5nZXQoZXZlbnROYW1lKTtcbiAgICBpZiAoIWxpc3RlbmVycykgcmV0dXJuO1xuICAgIGNvbnN0IGV2ZW50ID0ge3R5cGU6IGV2ZW50TmFtZSwgdGFyZ2V0OiB0aGlzLCBkZXRhaWw6IGRldGFpbH07XG4gICAgQXJyYXkuZnJvbShsaXN0ZW5lcnMpLmZvckVhY2goKGxpc3RlbmVyKSA9PiBsaXN0ZW5lcihldmVudCkpO1xuICB9XG5cbiAgLyoqIOWwhumhteWktOaMiemSrueCueWHu+i9rOaNouS4uuivreS5ieWMluS6i+S7tuOAglxuICAgKiBAcGFyYW0ge01vdXNlRXZlbnR9IGV2ZW50IERPTSDngrnlh7vkuovku7bjgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICAjb25DbGljayhldmVudCkge1xuICAgIGNvbnN0IGJ1dHRvbiA9IGV2ZW50LnRhcmdldC5jbG9zZXN0ICYmIGV2ZW50LnRhcmdldC5jbG9zZXN0KCdidXR0b24nKTtcbiAgICBpZiAoIWJ1dHRvbiB8fCAhdGhpcy4jZWxlbWVudC5jb250YWlucyhidXR0b24pKSByZXR1cm47XG5cbiAgICBjb25zdCBkZXRhaWwgPSB7cmVnZXg6IHRoaXMuZ2V0UmVnZXgoKX07XG4gICAgaWYgKGJ1dHRvbi5pZCA9PT0gJ216LW1hdGNoJykgdGhpcy4jZW1pdCgncG9zaXRpdmVNYXRjaCcsIGRldGFpbCk7XG4gICAgZWxzZSBpZiAoYnV0dG9uLmlkID09PSAnbXotcmV2ZXJzZScpIHRoaXMuI2VtaXQoJ3JldmVyc2VEZXJpdmUnLCBkZXRhaWwpO1xuICAgIGVsc2UgaWYgKGJ1dHRvbi5pZCA9PT0gJ216LWNsb3NlJykgdGhpcy4jZW1pdCgnY2xvc2UnKTtcbiAgICBlbHNlIGlmIChidXR0b24uaWQgPT09ICdtei1zYXZlJykgdGhpcy4jZW1pdCgnc2F2ZVJlZ2V4JywgZGV0YWlsKTtcbiAgfVxufVxuXG4vKiog5qC55o2u6LWE5rqQ5qih5Z6L5riy5p+T5YiX6KGo77yM5bm25bCG6LWE5rqQ54K55Ye76L2s5o2i5Li66YCJ5oup5LqL5Lu244CCICovXG5leHBvcnQgY2xhc3MgUmVzb3VyY2VMaXN0IHtcbiAgLyoqIEB0eXBlIHtIVE1MRWxlbWVudH0g6LWE5rqQ5YiX6KGo57uE5Lu25qC56IqC54K544CCICovXG4gICNlbGVtZW50O1xuICAvKiogQHR5cGUge0hUTUxJbnB1dEVsZW1lbnR9IOi1hOa6kOWwuuWvuOi/h+a7pOihqOi+vuW8j+i+k+WFpeahhuOAgiAqL1xuICAjZmlsdGVySW5wdXQ7XG4gIC8qKiBAdHlwZSB7UGFyc2VyfSDotYTmupDlsLrlr7jov4fmu6Tooajovr7lvI/op6PmnpDlmajjgIIgKi9cbiAgI3BhcnNlcjtcbiAgLyoqIEB0eXBlIHtIVE1MRWxlbWVudH0g5a6e6ZmF5om/6L296LWE5rqQ6aG555qE5YiX6KGo6IqC54K544CCICovXG4gICNsaXN0O1xuICAvKiogQHR5cGUge01hcDxzdHJpbmcsIFNldDxmdW5jdGlvbihDb21wb25lbnRFdmVudCk6IHZvaWQ+Pn0g5oyJ5LqL5Lu25ZCN5L+d5a2Y55qE55uR5ZCs5Zmo6ZuG5ZCI44CCICovXG4gICNsaXN0ZW5lcnMgPSBuZXcgTWFwKCk7XG5cbiAgLyoqIOWIm+W7uuWIl+ihqOinhuWbvuW5tue7keWumui1hOa6kOmhueeCueWHu+S6i+S7tuOAgiAqL1xuICBjb25zdHJ1Y3RvcigpIHtcbiAgICB0aGlzLiNlbGVtZW50ID0gdGhpcy4jY3JlYXRlRWxlbWVudCgpO1xuICAgIHRoaXMuI2ZpbHRlcklucHV0ID0gdGhpcy4jZWxlbWVudC5xdWVyeVNlbGVjdG9yKCcuZmlsdGVyLWlucHV0Jyk7XG4gICAgdGhpcy4jcGFyc2VyID0gbmV3IFBhcnNlcih7XG4gICAgICAnPic6IChhLCBiKSA9PiBOdW1iZXIoYSgpKSA+IE51bWJlcihiKCkpLFxuICAgICAgJzwnOiAoYSwgYikgPT4gTnVtYmVyKGEoKSkgPCBOdW1iZXIoYigpKSxcbiAgICAgICc9PSc6IChhLCBiKSA9PiBOdW1iZXIoYSgpKSA9PT0gTnVtYmVyKGIoKSksXG4gICAgICAnIT0nOiAoYSwgYikgPT4gTnVtYmVyKGEoKSkgIT09IE51bWJlcihiKCkpLFxuICAgICAgYW5kOiAoYSwgYikgPT4gQm9vbGVhbihhKCkpICYmIEJvb2xlYW4oYigpKSxcbiAgICAgIG9yOiAoYSwgYikgPT4gQm9vbGVhbihhKCkpIHx8IEJvb2xlYW4oYigpKVxuICAgIH0pO1xuICAgIHRoaXMuI2xpc3QgPSB0aGlzLiNlbGVtZW50LnF1ZXJ5U2VsZWN0b3IoJy5saXN0Jyk7XG4gICAgdGhpcy4jZWxlbWVudC5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIHRoaXMuI29uQ2xpY2suYmluZCh0aGlzKSk7XG4gIH1cblxuICAvKiogQHJldHVybnMge0hUTUxFbGVtZW50fSDotYTmupDliJfooajnu4Tku7bmoLnoioLngrnjgIIgKi9cbiAgZ2V0IGVsZW1lbnQoKSB7XG4gICAgcmV0dXJuIHRoaXMuI2VsZW1lbnQ7XG4gIH1cblxuICAvKiog6YeN5bu65YiX6KGo6KeG5Zu+77yb6ZuG5ZCI5ZKM6LWE5rqQ54q25oCB55Sx6LCD55So5pa5566h55CG44CCXG4gICAqIEBwYXJhbSB7UmVzb3VyY2VJdGVtW119IHJlc291cmNlcyDopoHlsZXnpLrnmoTotYTmupDjgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICByZW5kZXIocmVzb3VyY2VzKSB7XG4gICAgcmVzb3VyY2VzID0gQXJyYXkuaXNBcnJheShyZXNvdXJjZXMpID8gcmVzb3VyY2VzIDogW107XG4gICAgdGhpcy4jbGlzdC5pbm5lckhUTUwgPSAnJztcblxuICAgIGxldCB2YWxpZGF0ZSA9IG51bGw7XG4gICAgY29uc3QgZXhwcmVzc2lvbiA9IHRoaXMuI2ZpbHRlcklucHV0LnZhbHVlO1xuICAgIHRoaXMuI2ZpbHRlcklucHV0LnJlbW92ZUF0dHJpYnV0ZSgnYXJpYS1pbnZhbGlkJyk7XG4gICAgdGhpcy4jZmlsdGVySW5wdXQudGl0bGUgPSAnJztcbiAgICBpZiAoZXhwcmVzc2lvbi50cmltKCkpIHtcbiAgICAgIHRyeSB7XG4gICAgICAgIHZhbGlkYXRlID0gdGhpcy4jcGFyc2VyLmNvbXBpbGUoZXhwcmVzc2lvbik7XG4gICAgICB9IGNhdGNoIChlcnJvcikge1xuICAgICAgICB0aGlzLiNmaWx0ZXJJbnB1dC5zZXRBdHRyaWJ1dGUoJ2FyaWEtaW52YWxpZCcsICd0cnVlJyk7XG4gICAgICAgIHRoaXMuI2ZpbHRlcklucHV0LnRpdGxlID0gZXJyb3IgJiYgZXJyb3IubWVzc2FnZSA/IGVycm9yLm1lc3NhZ2UgOiAn6L+H5ruk6KGo6L6+5byP5peg5pWIJztcbiAgICAgIH1cblxuICAgIH1cblxuICAgIGlmIChyZXNvdXJjZXMubGVuZ3RoID09PSAwKSB7XG4gICAgICBjb25zdCBlbXB0eSA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO1xuICAgICAgZW1wdHkuY2xhc3NOYW1lID0gJ2VtcHR5JztcbiAgICAgIGVtcHR5LnRleHRDb250ZW50ID0gJ+WwmuacquWKoOi9vei1hOa6kO+8jOivt+eCueWHu+mHjeaWsOWKoOi9veOAgic7XG4gICAgICB0aGlzLiNsaXN0LmFwcGVuZENoaWxkKGVtcHR5KTtcbiAgICB9IGVsc2Uge1xuICAgICAgY29uc3QgZnJhZ21lbnQgPSBkb2N1bWVudC5jcmVhdGVEb2N1bWVudEZyYWdtZW50KCk7XG4gICAgICBmb3IgKGxldCBpID0gMDsgaSA8IHJlc291cmNlcy5sZW5ndGg7IGkrKykge1xuICAgICAgICBjb25zdCBpdGVtID0gcmVzb3VyY2VzW2ldLmNyZWF0ZUVsZW1lbnQodmFsaWRhdGUpO1xuICAgICAgICBpZiAoaXRlbSkgZnJhZ21lbnQuYXBwZW5kQ2hpbGQoaXRlbSk7XG4gICAgICB9XG4gICAgICBpZiAoZnJhZ21lbnQuY2hpbGRFbGVtZW50Q291bnQgPT09IDApIHtcbiAgICAgICAgY29uc3QgZW1wdHkgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtcbiAgICAgICAgZW1wdHkuY2xhc3NOYW1lID0gJ2VtcHR5JztcbiAgICAgICAgZW1wdHkudGV4dENvbnRlbnQgPSAn5rKh5pyJ56ym5ZCI6L+H5ruk5p2h5Lu255qE6LWE5rqQ44CCJztcbiAgICAgICAgZnJhZ21lbnQuYXBwZW5kQ2hpbGQoZW1wdHkpO1xuICAgICAgfVxuICAgICAgdGhpcy4jbGlzdC5hcHBlbmRDaGlsZChmcmFnbWVudCk7XG4gICAgfVxuICB9XG5cbiAgLyoqIOiuoumYheWIl+ihqOS6pOS6kuS6i+S7tuOAglxuICAgKiBAcGFyYW0ge3N0cmluZ30gZXZlbnROYW1lIOS6i+S7tuWQjeensOOAglxuICAgKiBAcGFyYW0ge2Z1bmN0aW9uKENvbXBvbmVudEV2ZW50KTogdm9pZH0gbGlzdGVuZXIg5LqL5Lu255uR5ZCs5Ye95pWw44CCXG4gICAqIEByZXR1cm5zIHt0aGlzfSDlvZPliY3lrp7kvovvvIzmlK/mjIHpk77lvI/osIPnlKjjgIJcbiAgICovXG4gIG9uKGV2ZW50TmFtZSwgbGlzdGVuZXIpIHtcbiAgICBpZiAodHlwZW9mIGxpc3RlbmVyICE9PSAnZnVuY3Rpb24nKSB7XG4gICAgICB0aHJvdyBuZXcgVHlwZUVycm9yKCfkuovku7bnm5HlkKzlmajlv4XpobvmmK/lh73mlbAnKTtcbiAgICB9XG4gICAgaWYgKCF0aGlzLiNsaXN0ZW5lcnMuaGFzKGV2ZW50TmFtZSkpIHRoaXMuI2xpc3RlbmVycy5zZXQoZXZlbnROYW1lLCBuZXcgU2V0KCkpO1xuICAgIHRoaXMuI2xpc3RlbmVycy5nZXQoZXZlbnROYW1lKS5hZGQobGlzdGVuZXIpO1xuICAgIHJldHVybiB0aGlzO1xuICB9XG5cbiAgLyoqIOWIm+W7uui1hOa6kOWIl+ihqOWuueWZqCBET03jgIJcbiAgICogQHJldHVybnMge0hUTUxFbGVtZW50fSDliJfooajnu4Tku7bmoLnoioLngrnjgIJcbiAgICovXG4gICNjcmVhdGVFbGVtZW50KCkge1xuICAgIGNvbnN0IGNvbnRhaW5lciA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO1xuICAgIGNvbnRhaW5lci5pbm5lckhUTUwgPSBgXG4gICAgICAgIDxkaXYgY2xhc3M9XCJyZXNvdXJjZS1saXN0XCI+XG4gICAgICAgICAgPGlucHV0IGNsYXNzPVwiZmlsdGVyLWlucHV0XCIgdHlwZT1cInRleHRcIiBzcGVsbGNoZWNrPVwiZmFsc2VcIiBwbGFjZWhvbGRlcj1cIuWwuuWvuOi/h+a7pO+8jOS+i+WmgiAoJHdpZHRoID4gMTAwMCkgYW5kICgkaGVpZ2h0ID4gNTAwKVwiIGFyaWEtbGFiZWw9XCLotYTmupDlsLrlr7jov4fmu6Tooajovr7lvI9cIiAvPlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJsaXN0LXdyYXBcIj5cbiAgICAgICAgICAgIDxkaXYgY2xhc3M9XCJsaXN0XCI+PC9kaXY+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgIDwvZGl2PlxuICAgICAgYC50cmltKCk7XG4gICAgcmV0dXJuIGNvbnRhaW5lci5maXJzdEVsZW1lbnRDaGlsZDtcbiAgfVxuXG4gIC8qKiDlkJHlr7nlupTnm5HlkKzlmajliIblj5HliJfooajkuovku7bjgIJcbiAgICogQHBhcmFtIHtzdHJpbmd9IGV2ZW50TmFtZSDkuovku7blkI3np7DjgIJcbiAgICogQHBhcmFtIHsqfSBkZXRhaWwg5LqL5Lu25pC65bim55qE5pWw5o2u44CCXG4gICAqIEByZXR1cm5zIHt2b2lkfVxuICAgKi9cbiAgI2VtaXQoZXZlbnROYW1lLCBkZXRhaWwpIHtcbiAgICBjb25zdCBsaXN0ZW5lcnMgPSB0aGlzLiNsaXN0ZW5lcnMuZ2V0KGV2ZW50TmFtZSk7XG4gICAgaWYgKCFsaXN0ZW5lcnMpIHJldHVybjtcbiAgICBjb25zdCBldmVudCA9IHt0eXBlOiBldmVudE5hbWUsIHRhcmdldDogdGhpcywgZGV0YWlsOiBkZXRhaWx9O1xuICAgIEFycmF5LmZyb20obGlzdGVuZXJzKS5mb3JFYWNoKChsaXN0ZW5lcikgPT4gbGlzdGVuZXIoZXZlbnQpKTtcbiAgfVxuXG4gIC8qKiDlsIbotYTmupDpobnngrnlh7vovazmjaLkuLrotYTmupDpgInmi6nliIfmjaLkuovku7bjgIJcbiAgICogQHBhcmFtIHtNb3VzZUV2ZW50fSBldmVudCBET00g54K55Ye75LqL5Lu244CCXG4gICAqIEByZXR1cm5zIHt2b2lkfVxuICAgKi9cbiAgI29uQ2xpY2soZXZlbnQpIHtcbiAgICBjb25zdCB0YXJnZXQgPSBldmVudC50YXJnZXQ7XG4gICAgaWYgKCF0YXJnZXQgfHwgIXRhcmdldC5jbG9zZXN0KSByZXR1cm47XG5cbiAgICBpZiAodGFyZ2V0LmNsb3Nlc3QoJ2J1dHRvbicpKSByZXR1cm47XG5cbiAgICBjb25zdCBpdGVtID0gdGFyZ2V0LmNsb3Nlc3QoJy5pdGVtJyk7XG4gICAgaWYgKCFpdGVtIHx8ICF0aGlzLiNlbGVtZW50LmNvbnRhaW5zKGl0ZW0pKSByZXR1cm47XG4gICAgY29uc3QgaW5kZXggPSBOdW1iZXIoaXRlbS5kYXRhc2V0LmlkKTtcbiAgICBpZiAoIU51bWJlci5pc0ludGVnZXIoaW5kZXgpIHx8IGluZGV4IDwgMCkgcmV0dXJuO1xuICAgIHRoaXMuI2VtaXQoJ3Jlc291cmNlVG9nZ2xlJywge2luZGV4OiBpbmRleH0pO1xuICB9XG59XG4iLCIvLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cbi8vIOWPjeWQkeaOqOWvvOato+WImVxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG4vKiog5qC55o2u5LiA57uEIFVSTCDnmoTlhbHlkIznibnlvoHmjqjlr7zljLnphY3mraPliJnjgIIgKi9cbmV4cG9ydCBjbGFzcyBSZWdleERlcml2ZXIge1xuICAvKiog6L2s5LmJ5a2X56ym5Liy5Lit55qE5q2j5YiZ5YWD5a2X56ym44CCXG4gICAqIEBwYXJhbSB7c3RyaW5nfSBzdHIg5b6F6L2s5LmJ5paH5pys44CCXG4gICAqIEByZXR1cm5zIHtzdHJpbmd9IOWPr+aMieWtl+mdouWAvOWMuemFjeeahOato+WImeeJh+auteOAglxuICAgKi9cbiAgI2VzY2FwZVJlZ0V4cChzdHIpIHtcbiAgICByZXR1cm4gU3RyaW5nKHN0cikucmVwbGFjZSgvWy4qKz9eJHt9KCl8W1xcXVxcXFxdL2csIChjaCkgPT4ge1xuICAgICAgaWYgKGNoID09PSAnfCcpIHJldHVybiAnXFxcXHg3Yyc7XG4gICAgICByZXR1cm4gJ1xcXFwnICsgY2g7XG4gICAgfSk7XG4gIH1cblxuICAvKiog6K+G5YirIFVSTCDot6/lvoTniYfmrrXkuK3nmoTluLjop4Hml6XmnJ/moLzlvI/jgIJcbiAgICogQHBhcmFtIHtzdHJpbmdbXX0gbWlkZGxlcyDlvoXmr5TovoPnmoTniYfmrrXkuK3pl7Tpg6jliIbjgIJcbiAgICogQHJldHVybnMge3N0cmluZ3xudWxsfSDml6XmnJ/mraPliJnniYfmrrXvvJvml6Dms5Xor4bliKvml7bov5Tlm54gbnVsbOOAglxuICAgKi9cbiAgI2RldGVjdERhdGVQYXR0ZXJuKG1pZGRsZXMpIHtcbiAgICBjb25zdCBub25FbXB0eSA9IG1pZGRsZXMuZmlsdGVyKChtKSA9PiBtICE9PSAnJyk7XG4gICAgaWYgKCFub25FbXB0eS5sZW5ndGgpIHJldHVybiBudWxsO1xuXG4gICAgY29uc3QgcGF0dGVybnMgPSBbXG4gICAgICB7cmU6IC9eXFxkezR9LVxcZHsyfS1cXGR7Mn0kLywgb3V0OiAnXFxcXGR7NH0tXFxcXGR7Mn0tXFxcXGR7Mn0nfSxcbiAgICAgIHtyZTogL15cXGR7NH1fXFxkezJ9X1xcZHsyfSQvLCBvdXQ6ICdcXFxcZHs0fV9cXFxcZHsyfV9cXFxcZHsyfSd9LFxuICAgICAge3JlOiAvXlxcZHs0fVxcLlxcZHsyfVxcLlxcZHsyfSQvLCBvdXQ6ICdcXFxcZHs0fVxcXFwuXFxcXGR7Mn1cXFxcLlxcXFxkezJ9J31cbiAgICBdO1xuXG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBwYXR0ZXJucy5sZW5ndGg7IGkrKykge1xuICAgICAgaWYgKG5vbkVtcHR5LmV2ZXJ5KChtKSA9PiBwYXR0ZXJuc1tpXS5yZS50ZXN0KG0pKSkge1xuICAgICAgICByZXR1cm4gcGF0dGVybnNbaV0ub3V0O1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIOWuveadvuaXpeacn++8mjQg5L2N5bm0ICsg5Y+v6YCJ5YiG6ZqUICsgMiDkvY3mnIggKyDlj6/pgInliIbpmpQgKyAyIOS9jeaXpVxuICAgIGlmIChub25FbXB0eS5ldmVyeSgobSkgPT4gL15cXGR7NH1bLV9dP1xcZHsyfVstX10/XFxkezJ9JC8udGVzdChtKSkpIHtcbiAgICAgIHJldHVybiAnXFxcXGR7NH1bLV9dP1xcXFxkezJ9Wy1fXT9cXFxcZHsyfSc7XG4gICAgfVxuXG4gICAgcmV0dXJuIG51bGw7XG4gIH1cblxuICAvKiog5Li65LiA57uE5LiN5ZCM6Lev5b6E54mH5q615o6o5a+85a6J5YWo55qE5q2j5YiZ6KGo6L6+5byP44CCXG4gICAqIEBwYXJhbSB7c3RyaW5nW119IHZhbHMg5ZCM5LiAIFVSTCDot6/lvoTkvY3nva7kuIrnmoTniYfmrrXlgLzjgIJcbiAgICogQHJldHVybnMge3N0cmluZ30g5a+56L+Z5Lqb54mH5q616L+b6KGM5Yy56YWN55qE5q2j5YiZ6YOo5YiG44CCXG4gICAqL1xuICAjZGVyaXZlU2VnbWVudFBhdHRlcm4odmFscykge1xuICAgIC8vIOmBv+WFjeS7u+S9leaDheWGteS4i+eUn+aIkCBcInxcIlxuICAgIGlmICh2YWxzLnNvbWUoKHYpID0+IHYuaW5kZXhPZignfCcpICE9PSAtMSkpIHtcbiAgICAgIHJldHVybiAnW14vXSsnO1xuICAgIH1cblxuICAgIGNvbnN0IG1pbkxlbiA9IE1hdGgubWluLmFwcGx5KG51bGwsIHZhbHMubWFwKCh2KSA9PiB2Lmxlbmd0aCkpO1xuXG4gICAgbGV0IHByZWZpeExlbiA9IDA7XG4gICAgd2hpbGUgKFxuICAgICAgcHJlZml4TGVuIDwgbWluTGVuICYmXG4gICAgICB2YWxzLmV2ZXJ5KCh2KSA9PiB2W3ByZWZpeExlbl0gPT09IHZhbHNbMF1bcHJlZml4TGVuXSlcbiAgICAgICkge1xuICAgICAgcHJlZml4TGVuKys7XG4gICAgfVxuXG4gICAgbGV0IHN1ZmZpeExlbiA9IDA7XG4gICAgd2hpbGUgKFxuICAgICAgc3VmZml4TGVuIDwgbWluTGVuIC0gcHJlZml4TGVuICYmXG4gICAgICB2YWxzLmV2ZXJ5KCh2KSA9PiB2W3YubGVuZ3RoIC0gMSAtIHN1ZmZpeExlbl0gPT09IHZhbHNbMF1bdmFsc1swXS5sZW5ndGggLSAxIC0gc3VmZml4TGVuXSlcbiAgICAgICkge1xuICAgICAgc3VmZml4TGVuKys7XG4gICAgfVxuXG4gICAgY29uc3QgcHJlZml4ID0gdmFsc1swXS5zbGljZSgwLCBwcmVmaXhMZW4pO1xuICAgIGNvbnN0IHN1ZmZpeCA9IHN1ZmZpeExlbiA+IDAgPyB2YWxzWzBdLnNsaWNlKHZhbHNbMF0ubGVuZ3RoIC0gc3VmZml4TGVuKSA6ICcnO1xuICAgIGNvbnN0IG1pZGRsZXMgPSB2YWxzLm1hcCgodikgPT4gdi5zbGljZShwcmVmaXhMZW4sIHYubGVuZ3RoIC0gc3VmZml4TGVuKSk7XG5cbiAgICBsZXQgbWlkUGF0dGVybiA9ICcnO1xuICAgIGNvbnN0IGFsbEVtcHR5ID0gbWlkZGxlcy5ldmVyeSgobSkgPT4gbSA9PT0gJycpO1xuXG4gICAgaWYgKCFhbGxFbXB0eSkge1xuICAgICAgY29uc3QgaGFzRW1wdHkgPSBtaWRkbGVzLnNvbWUoKG0pID0+IG0gPT09ICcnKTtcbiAgICAgIGNvbnN0IGFsbERpZ2l0cyA9IG1pZGRsZXMuZXZlcnkoKG0pID0+IG0gPT09ICcnIHx8IC9eXFxkKyQvLnRlc3QobSkpO1xuXG4gICAgICBpZiAoYWxsRGlnaXRzKSB7XG4gICAgICAgIC8vIOaVsOWtl+mDqOWIhuS8mOWFiOS9v+eUqCBcXGQrXG4gICAgICAgIG1pZFBhdHRlcm4gPSBoYXNFbXB0eSA/ICdcXFxcZConIDogJ1xcXFxkKyc7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICBjb25zdCBkYXRlUGF0dGVybiA9IHRoaXMuI2RldGVjdERhdGVQYXR0ZXJuKG1pZGRsZXMpO1xuICAgICAgICBpZiAoZGF0ZVBhdHRlcm4pIHtcbiAgICAgICAgICBtaWRQYXR0ZXJuID0gZGF0ZVBhdHRlcm47XG4gICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgLy8g5q615YaF6YCa6YWN77yM6YG/5YWN6LeoIFwiL1wiXG4gICAgICAgICAgbWlkUGF0dGVybiA9IGhhc0VtcHR5ID8gJ1teL10qJyA6ICdbXi9dKyc7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG5cbiAgICBsZXQgcmVzdWx0ID0gdGhpcy4jZXNjYXBlUmVnRXhwKHByZWZpeCkgKyBtaWRQYXR0ZXJuICsgdGhpcy4jZXNjYXBlUmVnRXhwKHN1ZmZpeCk7XG5cbiAgICAvLyDmnIDnu4jkv53lupXvvIznoa7kv53kuI3ljIXlkKsgXCJ8XCJcbiAgICBpZiAocmVzdWx0LmluZGV4T2YoJ3wnKSAhPT0gLTEpIHJlc3VsdCA9ICdbXi9dKyc7XG4gICAgcmV0dXJuIHJlc3VsdDtcbiAgfVxuXG4gIC8qKiDmoLnmja7kuIDnu4QgVVJMIOaOqOWvvOWPr+WMuemFjeWug+S7rOeahOato+WImeihqOi+vuW8j+OAglxuICAgKiBAcGFyYW0ge3N0cmluZ1tdfSB1cmxzIOW3sumAiei1hOa6kOeahOinhOiMg+WMliBVUkzjgIJcbiAgICogQHJldHVybnMge3N0cmluZ30g5o6o5a+85Ye655qE5q2j5YiZ6KGo6L6+5byP5paH5pys44CCXG4gICAqL1xuICBkZXJpdmUodXJscykge1xuICAgIGNvbnN0IGFycmF5cyA9IHVybHMubWFwKCh1KSA9PiB1LnNwbGl0KCcvJykpO1xuICAgIGNvbnN0IG1pbkxlbiA9IE1hdGgubWluLmFwcGx5KG51bGwsIGFycmF5cy5tYXAoKGEpID0+IGEubGVuZ3RoKSk7XG5cbiAgICAvLyAxLiDmib7miYDmnIkgVVJMIOebuOWQjOeahOWFrOWFseWJjee8gOautVxuICAgIGxldCBwcmVmaXhMZW4gPSAwO1xuICAgIHdoaWxlIChwcmVmaXhMZW4gPCBtaW5MZW4pIHtcbiAgICAgIGNvbnN0IHNlZyA9IGFycmF5c1swXVtwcmVmaXhMZW5dO1xuICAgICAgaWYgKGFycmF5cy5ldmVyeSgoYSkgPT4gYVtwcmVmaXhMZW5dID09PSBzZWcpKSB7XG4gICAgICAgIHByZWZpeExlbisrO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgYnJlYWs7XG4gICAgICB9XG4gICAgfVxuXG4gICAgY29uc3QgYWxsU2FtZUxlbmd0aCA9IGFycmF5cy5ldmVyeSgoYSkgPT4gYS5sZW5ndGggPT09IGFycmF5c1swXS5sZW5ndGgpO1xuXG4gICAgLy8g5Y+q5pyJ5LiA5byg5Zu+54mH77yM5oiW5omA5pyJIFVSTCDlrozlhajkuIDoh7TvvJrnsr7noa7ljLnphY1cbiAgICBpZiAocHJlZml4TGVuID09PSBhcnJheXNbMF0ubGVuZ3RoICYmIGFsbFNhbWVMZW5ndGgpIHtcbiAgICAgIHJldHVybiB0aGlzLiNlc2NhcGVSZWdFeHAodXJsc1swXSk7XG4gICAgfVxuXG4gICAgY29uc3Qgb3V0ID0gW107XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBwcmVmaXhMZW47IGkrKykge1xuICAgICAgb3V0LnB1c2godGhpcy4jZXNjYXBlUmVnRXhwKGFycmF5c1swXVtpXSkpO1xuICAgIH1cblxuICAgIGNvbnN0IG1heExlbiA9IE1hdGgubWF4LmFwcGx5KG51bGwsIGFycmF5cy5tYXAoKGEpID0+IGEubGVuZ3RoKSk7XG4gICAgbGV0IGVuZGVkQnlNaXNzaW5nID0gZmFsc2U7XG5cbiAgICBmb3IgKGxldCBpID0gcHJlZml4TGVuOyBpIDwgbWF4TGVuOyBpKyspIHtcbiAgICAgIGNvbnN0IHZhbHMgPSBhcnJheXMubWFwKChhKSA9PiBpIDwgYS5sZW5ndGggPyBhW2ldIDogbnVsbCk7XG5cbiAgICAgIC8vIFVSTCDmrrXmlbDkuI3lkIzvvJrliankvZnpg6jliIbnlKjlj6/pgInpgJrphY3lrrnplJlcbiAgICAgIGlmICh2YWxzLnNvbWUoKHYpID0+IHYgPT09IG51bGwpKSB7XG4gICAgICAgIGVuZGVkQnlNaXNzaW5nID0gdHJ1ZTtcbiAgICAgICAgYnJlYWs7XG4gICAgICB9XG5cbiAgICAgIGNvbnN0IGFsbFNhbWUgPSB2YWxzLmV2ZXJ5KCh2KSA9PiB2ID09PSB2YWxzWzBdKTtcbiAgICAgIGlmIChhbGxTYW1lKSB7XG4gICAgICAgIG91dC5wdXNoKHRoaXMuI2VzY2FwZVJlZ0V4cCh2YWxzWzBdKSk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICBvdXQucHVzaCh0aGlzLiNkZXJpdmVTZWdtZW50UGF0dGVybih2YWxzKSk7XG4gICAgICB9XG4gICAgfVxuXG4gICAgbGV0IHJlc3VsdCA9IG91dC5qb2luKCcvJyk7XG4gICAgaWYgKGVuZGVkQnlNaXNzaW5nKSB7XG4gICAgICBpZiAoIXJlc3VsdCkgcmVzdWx0ID0gJy4qJztcbiAgICAgIGVsc2UgcmVzdWx0ICs9ICcoPzovLiopPyc7XG4gICAgfVxuXG4gICAgLy8g5Lil5qC856aB5q2i57uT5p6c5YyF5ZCrIFwifFwiXG4gICAgaWYgKHJlc3VsdC5pbmRleE9mKCd8JykgIT09IC0xKSB7XG4gICAgICByZXN1bHQgPSByZXN1bHQucmVwbGFjZSgvXFx8L2csICdcXFxceDdjJyk7XG4gICAgfVxuICAgIHJldHVybiByZXN1bHQ7XG4gIH1cbn1cbiIsImltcG9ydCB7SU1BR0VfU09VUkNFX1RZUEVTLCBTVVBQT1JURURfRVhUU30gZnJvbSAnLi4vY29uZmlnL2NvbnN0YW50cy5qcyc7XG5pbXBvcnQge3JhbmRvbVN0cmluZ30gZnJvbSAnLi4vdXRpbHMvY29tbW9uLmpzJztcbmltcG9ydCB7YWRkRGlhZ25vc3RpY30gZnJvbSAnLi9zdGF0ZS5qcyc7XG5cbi8qKiBAdHlwZWRlZiB7J3BlbmRpbmcnfCdzdWNjZXNzJ3wnZmFpbGVkJ3xudWxsfSBEb3dubG9hZFN0YXR1cyDotYTmupDnmoTkuIvovb3nirbmgIHjgIIgKi9cbi8qKiBAdHlwZWRlZiB7e3R5cGU6IHN0cmluZywgdGFyZ2V0OiBPYmplY3QsIGRldGFpbDogKn19IENvbXBvbmVudEV2ZW50IOe7hOS7tuS5i+mXtOS8oOmAkueahOS6i+S7tuWvueixoeOAgiAqL1xuLyoqIEB0eXBlZGVmIHt7bmFtZTogc3RyaW5nLCBkYXRhOiBVaW50OEFycmF5fEFycmF5QnVmZmVyfX0gWmlwRW50cnkg5b6F5YaZ5YWlIFpJUCDnmoTmlofku7bmnaHnm67jgIIgKi9cbi8qKiBAdHlwZWRlZiB7e3RpbWU6IHN0cmluZywgc3RhZ2U6IHN0cmluZywgdXJsOiBzdHJpbmcsIHR5cGU6IHN0cmluZywgaHR0cFN0YXR1czogbnVtYmVyfG51bGwsIHJldHJ5Q291bnQ6IG51bWJlcnxudWxsLCByZXN1bHQ6IHN0cmluZ319IERpYWdub3N0aWNFbnRyeSDor4rmlq3ml6Xlv5fmnaHnm67jgIIgKi9cblxuLyoqIEB0eXBlZGVmIHt7c3RhcnRUaW1lOiBEYXRlLCBlbmRUaW1lOiBEYXRlLCBvcmlnaW46IHN0cmluZywgcG9vbFRvdGFsOiBudW1iZXIsIHNlbGVjdGVkQ291bnQ6IG51bWJlciwgc3VjY2Vzc0NvdW50OiBudW1iZXIsIGZhaWxDb3VudDogbnVtYmVyLCB6aXBJbWFnZUNvdW50OiBudW1iZXIsIGVycm9yczogRGlhZ25vc3RpY0VudHJ5W119fSBEb3dubG9hZExvZ0luZm8g5LiL6L295Lu75Yqh55qE6ZSZ6K+v5pel5b+X57uf6K6h5pWw5o2u44CCICovXG5cbi8qKiDljZXkuKrpobXpnaLotYTmupDnmoTnirbmgIHmqKHlnovvvIzotJ/otKPoh6rouqvliJfooajop4blm77lj4rmnaXmupDoioLngrnpq5jkuq7jgIIgKi9cbmV4cG9ydCBjbGFzcyBSZXNvdXJjZUl0ZW0ge1xuICAvKiogQHR5cGUge251bWJlcn0g6LWE5rqQ5Zyo5YiX6KGo5Lit55qE6Zu25Z+657Si5byV44CCICovXG4gICNpbmRleDtcbiAgLyoqIEB0eXBlIHtzdHJpbmd8dW5kZWZpbmVkfSDnlKjkuo7pooTop4jlkozkuIvovb3nmoTlrozmlbQgVVJM44CCICovXG4gICNvcmlnaW5hbFVybDtcbiAgLyoqIEB0eXBlIHtzdHJpbmd8dW5kZWZpbmVkfSDnlKjkuo7ljLnphY3kuI7ljrvph43nmoTop4TojIPljJYgVVJM44CCICovXG4gICNub3JtYWxpemVkVXJsO1xuICAvKiogQHR5cGUge3N0cmluZ3x1bmRlZmluZWR9IFVSTCDnmoTot6/lvoTpg6jliIbjgIIgKi9cbiAgI3BhdGhuYW1lO1xuICAvKiogQHR5cGUge3N0cmluZ3x1bmRlZmluZWR9IOWbvueJh+aWh+S7tuaJqeWxleWQje+8jOS4jeWQq+eCue+8m1VSTCDml6DmlYjml7bmnKrlrprkuYnjgIIgKi9cbiAgI2V4dDtcbiAgLyoqIEB0eXBlIHtzdHJpbmd9IOi1hOa6kOeahOmHh+mbhuadpea6kOexu+Wei+OAgiAqL1xuICAjc291cmNlVHlwZTtcbiAgLyoqIEB0eXBlIHtudW1iZXJ8bnVsbH0g6aKE6KeI5Zu+55qE6Ieq54S25a695bqm44CCICovXG4gICN3aWR0aDtcbiAgLyoqIEB0eXBlIHtudW1iZXJ8bnVsbH0g6aKE6KeI5Zu+55qE6Ieq54S26auY5bqm44CCICovXG4gICNoZWlnaHQ7XG4gIC8qKiBAdHlwZSB7Ym9vbGVhbn0g6aKE6KeI5Zu+5piv5ZCm5Yqg6L295aSx6LSl44CCICovXG4gICN0aHVtYm5haWxGYWlsZWQ7XG4gIC8qKiBAdHlwZSB7Ym9vbGVhbn0g6LWE5rqQ5piv5ZCm5bey6YCJ5Lit44CCICovXG4gICNzZWxlY3RlZDtcbiAgLyoqIEB0eXBlIHtEb3dubG9hZFN0YXR1c30g5b2T5YmN5LiL6L2954q25oCB44CCICovXG4gICNkb3dubG9hZFN0YXR1cztcbiAgLyoqIEB0eXBlIHtzdHJpbmd9IOaYoOWwhOadpea6kCBET00g6IqC54K555qE5ZSv5LiA5qCH6K+G44CCICovXG4gICNpZDtcbiAgLyoqIEB0eXBlIHtIVE1MRWxlbWVudHxudWxsfSDlvZPliY3otYTmupDpobnlr7nlupTnmoTliJfooaggRE9NIOiKgueCueOAgiAqL1xuICAjZWxlbWVudCA9IG51bGw7XG5cbiAgLyoqXG4gICAqIOWIm+W7uui1hOa6kOaooeWei+W5tuino+aekOWAmemAiSBVUkzjgIJcbiAgICogQHBhcmFtIHtzdHJpbmd9IHJhd1VybCDpobXpnaLkuK3lj5HnjrDnmoTlgJnpgInlnLDlnYDjgIJcbiAgICogQHBhcmFtIHtzdHJpbmd9IHNvdXJjZVR5cGUg6LWE5rqQ55qE6YeH6ZuG5p2l5rqQ57G75Z6L44CCXG4gICAqIEBwYXJhbSB7bnVtYmVyfSBpbmRleCDotYTmupDlnKjliJfooajkuK3nmoTpm7bln7rntKLlvJXjgIJcbiAgICovXG4gIGNvbnN0cnVjdG9yKHJhd1VybCwgc291cmNlVHlwZSwgaW5kZXgpIHtcbiAgICB0aGlzLiNpbmRleCA9IGluZGV4O1xuICAgIHRoaXMuI3NvdXJjZVR5cGUgPSBzb3VyY2VUeXBlIHx8ICd1bmtub3duJztcbiAgICB0aGlzLiNpZCA9IHJhbmRvbVN0cmluZygxMik7XG4gICAgdGhpcy4jd2lkdGggPSBudWxsO1xuICAgIHRoaXMuI2hlaWdodCA9IG51bGw7XG4gICAgdGhpcy4jdGh1bWJuYWlsRmFpbGVkID0gZmFsc2U7XG4gICAgdGhpcy4jc2VsZWN0ZWQgPSBmYWxzZTtcbiAgICB0aGlzLiNkb3dubG9hZFN0YXR1cyA9IG51bGw7XG5cbiAgICBjb25zdCB0cmltbWVkID0gU3RyaW5nKHJhd1VybCB8fCAnJykudHJpbSgpO1xuICAgIGlmICghdHJpbW1lZCB8fCAvXihkYXRhOnxibG9iOnxqYXZhc2NyaXB0OnxhYm91dDopL2kudGVzdCh0cmltbWVkKSkgcmV0dXJuO1xuXG4gICAgbGV0IHBhcnNlZDtcbiAgICB0cnkge1xuICAgICAgcGFyc2VkID0gbmV3IFVSTCh0cmltbWVkLCBkb2N1bWVudC5iYXNlVVJJKTtcbiAgICB9IGNhdGNoIChlKSB7XG4gICAgICAvLyDpmpDnp4HopoHmsYLvvJrkuI3orrDlvZXljp/lp4sgVVJMXG4gICAgICBhZGREaWFnbm9zdGljKCfotYTmupDph4fpm4YnLCAnVVJMIOino+aekOW8guW4uCcsIHtyZXN1bHQ6ICfot7Pov4cnfSk7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKHBhcnNlZC5wcm90b2NvbCAhPT0gJ2h0dHA6JyAmJiBwYXJzZWQucHJvdG9jb2wgIT09ICdodHRwczonKSByZXR1cm47XG5cbiAgICBjb25zdCBleHRNYXRjaCA9IHBhcnNlZC5wYXRobmFtZS5tYXRjaCgvXFwuKFthLXpBLVowLTldKykkLyk7XG4gICAgY29uc3QgZGV0ZWN0ZWRFeHQgPSBleHRNYXRjaCA/IGV4dE1hdGNoWzFdLnRvTG93ZXJDYXNlKCkgOiAnJztcbiAgICBjb25zdCBpbWFnZVNvdXJjZSA9IElNQUdFX1NPVVJDRV9UWVBFUy5oYXModGhpcy4jc291cmNlVHlwZSk7XG4gICAgaWYgKGRldGVjdGVkRXh0ICYmICFTVVBQT1JURURfRVhUUy5oYXMoZGV0ZWN0ZWRFeHQpICYmXG4gICAgICAoIWltYWdlU291cmNlIHx8IGRldGVjdGVkRXh0ID09PSAnc3ZnJykpIHJldHVybjtcblxuICAgIHRoaXMuI29yaWdpbmFsVXJsID0gcGFyc2VkLmhyZWY7XG4gICAgdGhpcy4jbm9ybWFsaXplZFVybCA9IHBhcnNlZC5vcmlnaW4gKyBwYXJzZWQucGF0aG5hbWU7XG4gICAgdGhpcy4jcGF0aG5hbWUgPSBwYXJzZWQucGF0aG5hbWU7XG4gICAgdGhpcy4jZXh0ID0gU1VQUE9SVEVEX0VYVFMuaGFzKGRldGVjdGVkRXh0KSA/IGRldGVjdGVkRXh0IDogJyc7XG4gIH1cblxuICAvKiogQHJldHVybnMge3N0cmluZ3x1bmRlZmluZWR9IOWujOaVtOi1hOa6kCBVUkzjgIIgKi9cbiAgZ2V0IG9yaWdpbmFsVXJsKCkge1xuICAgIHJldHVybiB0aGlzLiNvcmlnaW5hbFVybDtcbiAgfVxuXG4gIC8qKiBAcmV0dXJucyB7c3RyaW5nfHVuZGVmaW5lZH0g5Y676ZmkIHF1ZXJ5L2hhc2gg5ZCO55qE6KeE6IyD5YyWIFVSTOOAgiAqL1xuICBnZXQgbm9ybWFsaXplZFVybCgpIHtcbiAgICByZXR1cm4gdGhpcy4jbm9ybWFsaXplZFVybDtcbiAgfVxuXG4gIC8qKiBAcmV0dXJucyB7c3RyaW5nfHVuZGVmaW5lZH0g5b2T5YmN6K+G5Yir5Yiw55qE5paH5Lu25omp5bGV5ZCN44CCICovXG4gIGdldCBleHRlbnNpb24oKSB7XG4gICAgcmV0dXJuIHRoaXMuI2V4dDtcbiAgfVxuXG4gIC8qKiBAcmV0dXJucyB7Ym9vbGVhbn0g6LWE5rqQ5b2T5YmN5piv5ZCm6YCJ5Lit44CCICovXG4gIGdldCBzZWxlY3RlZCgpIHtcbiAgICByZXR1cm4gdGhpcy4jc2VsZWN0ZWQ7XG4gIH1cblxuICAvKiogQHJldHVybnMge0Rvd25sb2FkU3RhdHVzfSDlvZPliY3kuIvovb3nirbmgIHjgIIgKi9cbiAgZ2V0IGRvd25sb2FkU3RhdHVzKCkge1xuICAgIHJldHVybiB0aGlzLiNkb3dubG9hZFN0YXR1cztcbiAgfVxuXG4gIC8qKiBAcmV0dXJucyB7c3RyaW5nfSDnlKjkuo7lrprkvY3mnaXmupAgRE9NIOiKgueCueeahOWUr+S4gCBJROOAgiAqL1xuICBnZXQgaWQoKSB7XG4gICAgcmV0dXJuIHRoaXMuI2lkO1xuICB9XG5cbiAgLyoqXG4gICAqIOiuvue9ruW3suS7juWTjeW6lOWktOaIluWbvueJh+aVsOaNruS4reivhuWIq+WHuueahOaJqeWxleWQjeOAglxuICAgKiBAcGFyYW0ge3N0cmluZ30gZXh0ZW5zaW9uIOS4jeWQq+eCueeahOaJqeWxleWQjeOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gIHNldERldGVjdGVkRXh0ZW5zaW9uKGV4dGVuc2lvbikge1xuICAgIGlmIChTVVBQT1JURURfRVhUUy5oYXMoZXh0ZW5zaW9uKSkgdGhpcy4jZXh0ID0gZXh0ZW5zaW9uO1xuICB9XG5cbiAgLyoqIOabtOaWsOmihOiniOWwuuWvuOW5tuWQjOatpeWIl+ihqOinhuWbvuOAglxuICAgKiBAcGFyYW0ge251bWJlcn0gd2lkdGgg5Zu+54mH5a695bqm44CCXG4gICAqIEBwYXJhbSB7bnVtYmVyfSBoZWlnaHQg5Zu+54mH6auY5bqm44CCXG4gICAqIEByZXR1cm5zIHt2b2lkfVxuICAgKi9cbiAgI3NldERpbWVuc2lvbnMod2lkdGgsIGhlaWdodCkge1xuICAgIHRoaXMuI3dpZHRoID0gd2lkdGg7XG4gICAgdGhpcy4jaGVpZ2h0ID0gaGVpZ2h0O1xuICAgIHRoaXMuI3VwZGF0ZURpbWVuc2lvbnNWaWV3KCk7XG4gIH1cblxuICAvKiog5pu05paw6aKE6KeI5aSx6LSl54q25oCB5bm25Yi35paw5bC65a+45o+Q56S644CCXG4gICAqIEBwYXJhbSB7Ym9vbGVhbn0gZmFpbGVkIOmihOiniOaYr+WQpuWksei0peOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gICNzZXRUaHVtYm5haWxGYWlsZWQoZmFpbGVkKSB7XG4gICAgdGhpcy4jdGh1bWJuYWlsRmFpbGVkID0gQm9vbGVhbihmYWlsZWQpO1xuICAgIGlmICh0aGlzLiNlbGVtZW50KSB7XG4gICAgICBjb25zdCB0aHVtYm5haWwgPSB0aGlzLiNlbGVtZW50LnF1ZXJ5U2VsZWN0b3IoJy50aHVtYm5haWwnKTtcbiAgICAgIGlmICh0aHVtYm5haWwpIHRodW1ibmFpbC5oaWRkZW4gPSB0aGlzLiN0aHVtYm5haWxGYWlsZWQ7XG4gICAgfVxuICAgIHRoaXMuI3VwZGF0ZURpbWVuc2lvbnNWaWV3KCk7XG4gIH1cblxuICAvKiog6K6+572u6YCJ5Lit54q25oCB5bm25ZCM5q2l5YiX6KGo5Y+K5p2l5rqQIERPTSDpq5jkuq7jgIJcbiAgICogQHBhcmFtIHtib29sZWFufSBzZWxlY3RlZCDmmK/lkKbpgInkuK3jgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICBzZXRTZWxlY3RlZChzZWxlY3RlZCkge1xuICAgIHRoaXMuI3NlbGVjdGVkID0gQm9vbGVhbihzZWxlY3RlZCk7XG4gICAgdGhpcy4jdXBkYXRlU2VsZWN0aW9uVmlldygpO1xuICAgIHRoaXMuI3JlbmRlckRPTUhpZ2hsaWdodCgpO1xuICB9XG5cbiAgLyoqIOWIh+aNoumAieS4reeKtuaAgeOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gIHRvZ2dsZVNlbGVjdGVkKCkge1xuICAgIHRoaXMuc2V0U2VsZWN0ZWQoIXRoaXMuI3NlbGVjdGVkKTtcbiAgfVxuXG4gIC8qKiDmm7TmlrDkuIvovb3nirbmgIHlubbliLfmlrDliJfooajop4blm77jgIJcbiAgICogQHBhcmFtIHtEb3dubG9hZFN0YXR1c30gc3RhdHVzIOaWsOeahOS4i+i9veeKtuaAgeOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gIHNldERvd25sb2FkU3RhdHVzKHN0YXR1cykge1xuICAgIHRoaXMuI2Rvd25sb2FkU3RhdHVzID0gc3RhdHVzO1xuICAgIHRoaXMuI3VwZGF0ZURvd25sb2FkU3RhdHVzKCk7XG4gIH1cblxuICAvKiog5Yib5bu66LWE5rqQ6aG5IERPTe+8jOW5tue7keWumumihOiniOWbvuS6i+S7tuOAglxuICAgKiBAcGFyYW0geygoY29udGV4dDoge3dpZHRoOiBudW1iZXIsIGhlaWdodDogbnVtYmVyfSkgPT4gYm9vbGVhbil8bnVsbH0gW3ZhbGlkYXRlXSDotYTmupDlsLrlr7jmoKHpqozlh73mlbDjgIJcbiAgICogQHJldHVybnMge0hUTUxFbGVtZW50fSDotYTmupDpobnmoLnoioLngrnjgIJcbiAgICovXG4gIGNyZWF0ZUVsZW1lbnQodmFsaWRhdGUpIHtcbiAgICBjb25zdCBjb250YWluZXIgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtcbiAgICBjb250YWluZXIuaW5uZXJIVE1MID0gYFxuICAgICAgICA8ZGl2IGNsYXNzPVwiaXRlbSR7dGhpcy4jc2VsZWN0ZWQgPyAnIHNlbGVjdGVkJyA6ICcnfVwiIGRhdGEtaWQ9XCIke3RoaXMuI2luZGV4fVwiPlxuICAgICAgICAgIDxzcGFuIGNsYXNzPVwiY2hlY2tcIj4ke3RoaXMuI3NlbGVjdGVkID8gJ+KckycgOiAnJ308L3NwYW4+XG4gICAgICAgICAgPHNwYW4gY2xhc3M9XCJpZHhcIj4ke1N0cmluZyh0aGlzLiNpbmRleCArIDEpLnBhZFN0YXJ0KDMsICcwJyl9PC9zcGFuPlxuICAgICAgICAgIDxpbWcgY2xhc3M9XCJ0aHVtYm5haWxcIiBhbHQ9XCJcIiBsb2FkaW5nPVwibGF6eVwiIGRlY29kaW5nPVwiYXN5bmNcIiBhcmlhLWhpZGRlbj1cInRydWVcIiR7dGhpcy4jdGh1bWJuYWlsRmFpbGVkID8gJyBoaWRkZW4nIDogJyd9PlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJpdGVtLWRldGFpbHNcIj5cbiAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwidXJsXCIgdGl0bGU9XCIke3RoaXMuI2VzY2FwZUh0bWwodGhpcy4jbm9ybWFsaXplZFVybCl9XCI+JHt0aGlzLiNlc2NhcGVIdG1sKHRoaXMuI3BhdGhuYW1lIHx8IHRoaXMuI25vcm1hbGl6ZWRVcmwpfTwvc3Bhbj5cbiAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwiZGltZW5zaW9uc1wiPiR7dGhpcy4jZXNjYXBlSHRtbCh0aGlzLiNnZXREaW1lbnNpb25zVGV4dCgpKX08L3NwYW4+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgPHNwYW4gY2xhc3M9XCJ0YWdcIj4ke3RoaXMuI2VzY2FwZUh0bWwodGhpcy4jc291cmNlVHlwZSl9PC9zcGFuPlxuICAgICAgICAgIDxzcGFuIGNsYXNzPVwic3RhdGVcIj48L3NwYW4+XG4gICAgICAgIDwvZGl2PlxuICAgICAgYC50cmltKCk7XG4gICAgY29uc3QgaXRlbSA9IGNvbnRhaW5lci5maXJzdEVsZW1lbnRDaGlsZDtcbiAgICBjb25zdCB0aHVtYm5haWwgPSBpdGVtLnF1ZXJ5U2VsZWN0b3IoJy50aHVtYm5haWwnKTtcblxuICAgIHRoaXMuI2VsZW1lbnQgPSBpdGVtO1xuICAgIHRoaXMuI3VwZGF0ZVNlbGVjdGlvblZpZXcoKTtcbiAgICB0aGlzLiN1cGRhdGVEb3dubG9hZFN0YXR1cygpO1xuICAgIHRoaXMuI3JlbmRlckRPTUhpZ2hsaWdodCgpO1xuXG4gICAgaWYgKCF0aGlzLiN0aHVtYm5haWxGYWlsZWQpIHtcbiAgICAgIGl0ZW0uaGlkZGVuID0gdHJ1ZTtcbiAgICAgIHRodW1ibmFpbC5hZGRFdmVudExpc3RlbmVyKCdsb2FkJywgKCkgPT4ge1xuICAgICAgICBpZiAoIXRodW1ibmFpbC5uYXR1cmFsV2lkdGggfHwgIXRodW1ibmFpbC5uYXR1cmFsSGVpZ2h0KSByZXR1cm47XG4gICAgICAgIHRoaXMuI3NldERpbWVuc2lvbnModGh1bWJuYWlsLm5hdHVyYWxXaWR0aCwgdGh1bWJuYWlsLm5hdHVyYWxIZWlnaHQpO1xuICAgICAgICBpZiAodmFsaWRhdGUgJiYgdHlwZW9mIHZhbGlkYXRlID09PSAnZnVuY3Rpb24nKSB7XG4gICAgICAgICAgdHJ5IHtcbiAgICAgICAgICAgIGl0ZW0uaGlkZGVuID0gIXZhbGlkYXRlKHt3aWR0aDogdGh1bWJuYWlsLm5hdHVyYWxXaWR0aCwgaGVpZ2h0OiB0aHVtYm5haWwubmF0dXJhbEhlaWdodH0pO1xuICAgICAgICAgIH0gY2F0Y2ggKGVycm9yKSB7XG4gICAgICAgICAgICAvLyDlv73nlaXotYTmupDlsLrlr7jmoKHpqozlvILluLjvvIzpgb/lhY3kuK3mlq3liJfooajmuLLmn5PjgIJcbiAgICAgICAgICB9XG4gICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgaXRlbS5oaWRkZW4gPSBmYWxzZTtcbiAgICAgICAgfVxuICAgICAgfSk7XG4gICAgICB0aHVtYm5haWwuYWRkRXZlbnRMaXN0ZW5lcignZXJyb3InLCAoKSA9PiB0aGlzLiNzZXRUaHVtYm5haWxGYWlsZWQodHJ1ZSkpO1xuICAgICAgdGh1bWJuYWlsLnNyYyA9IHRoaXMuI29yaWdpbmFsVXJsO1xuICAgIH1cblxuICAgIHJldHVybiBpdGVtO1xuICB9XG5cbiAgLyoqIOWQjOatpeS4i+i9veeKtuaAgeaWh+acrOWPiuWksei0pemHjeivleaMiemSruOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gICN1cGRhdGVEb3dubG9hZFN0YXR1cygpIHtcbiAgICBpZiAoIXRoaXMuI2VsZW1lbnQpIHJldHVybjtcblxuICAgIGNvbnN0IHN0YXRlRWwgPSB0aGlzLiNlbGVtZW50LnF1ZXJ5U2VsZWN0b3IoJy5zdGF0ZScpO1xuICAgIHRoaXMuI3JlbmRlckRvd25sb2FkU3RhdHVzKHN0YXRlRWwpO1xuXG4gICAgbGV0IHJldHJ5ID0gdGhpcy4jZWxlbWVudC5xdWVyeVNlbGVjdG9yKCcucmV0cnktYnRuJyk7XG4gICAgaWYgKHRoaXMuI2Rvd25sb2FkU3RhdHVzID09PSAnZmFpbGVkJykge1xuICAgICAgaWYgKCFyZXRyeSkge1xuICAgICAgICBjb25zdCBjb250YWluZXIgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtcbiAgICAgICAgY29udGFpbmVyLmlubmVySFRNTCA9IGA8YnV0dG9uIGNsYXNzPVwicmV0cnktYnRuXCIgdHlwZT1cImJ1dHRvblwiIGRhdGEtcmV0cnktaW5kZXg9XCIke3RoaXMuI2luZGV4fVwiPumHjeivlTwvYnV0dG9uPmA7XG4gICAgICAgIHRoaXMuI2VsZW1lbnQuYXBwZW5kQ2hpbGQoY29udGFpbmVyLmZpcnN0RWxlbWVudENoaWxkKTtcbiAgICAgIH1cbiAgICB9IGVsc2UgaWYgKHJldHJ5KSB7XG4gICAgICByZXRyeS5yZW1vdmUoKTtcbiAgICB9XG4gIH1cblxuICAvKiog6L2s5LmJ5o+S5YWlIEhUTUwg5qih5p2/55qE5Yqo5oCB5paH5pys44CCXG4gICAqIEBwYXJhbSB7Kn0gdmFsdWUg5b6F6L2s5LmJ5YaF5a6544CCXG4gICAqIEByZXR1cm5zIHtzdHJpbmd9IEhUTUwg5a6J5YWo5paH5pys44CCXG4gICAqL1xuICAjZXNjYXBlSHRtbCh2YWx1ZSkge1xuICAgIHJldHVybiBTdHJpbmcodmFsdWUpLnJlcGxhY2UoL1smPD5cIiddL2csIChjaGFyYWN0ZXIpID0+ICh7XG4gICAgICAnJic6ICcmYW1wOycsXG4gICAgICAnPCc6ICcmbHQ7JyxcbiAgICAgICc+JzogJyZndDsnLFxuICAgICAgJ1wiJzogJyZxdW90OycsXG4gICAgICBcIidcIjogJyYjMzk7J1xuICAgIH0pW2NoYXJhY3Rlcl0pO1xuICB9XG5cbiAgLyoqIOiOt+WPluWIl+ihqOS4reaYvuekuueahOWwuuWvuOaIlumihOiniOeKtuaAgeaWh+acrOOAglxuICAgKiBAcmV0dXJucyB7c3RyaW5nfSDlsLrlr7jmj4/ov7DjgIJcbiAgICovXG4gICNnZXREaW1lbnNpb25zVGV4dCgpIHtcbiAgICByZXR1cm4gdGhpcy4jd2lkdGggJiYgdGhpcy4jaGVpZ2h0XG4gICAgICA/IHRoaXMuI3dpZHRoICsgJyDDlyAnICsgdGhpcy4jaGVpZ2h0ICsgJyBweCdcbiAgICAgIDogKHRoaXMuI3RodW1ibmFpbEZhaWxlZCA/ICfpooTop4jkuI3lj6/nlKgnIDogJ+ato+WcqOivu+WPluWwuuWvuOKApicpO1xuICB9XG5cbiAgLyoqIOWwhuW9k+WJjeWwuuWvuOeKtuaAgeWQjOatpeWIsOi1hOa6kOmhuSBET03jgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICAjdXBkYXRlRGltZW5zaW9uc1ZpZXcoKSB7XG4gICAgaWYgKCF0aGlzLiNlbGVtZW50KSByZXR1cm47XG4gICAgY29uc3QgZGltZW5zaW9ucyA9IHRoaXMuI2VsZW1lbnQucXVlcnlTZWxlY3RvcignLmRpbWVuc2lvbnMnKTtcbiAgICBpZiAoZGltZW5zaW9ucykgZGltZW5zaW9ucy50ZXh0Q29udGVudCA9IHRoaXMuI2dldERpbWVuc2lvbnNUZXh0KCk7XG4gIH1cblxuICAvKiog5bCG5b2T5YmN6YCJ5Lit54q25oCB5ZCM5q2l5Yiw6LWE5rqQ6aG5IERPTeOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gICN1cGRhdGVTZWxlY3Rpb25WaWV3KCkge1xuICAgIGlmICghdGhpcy4jZWxlbWVudCkgcmV0dXJuO1xuICAgIHRoaXMuI2VsZW1lbnQuY2xhc3NMaXN0LnRvZ2dsZSgnc2VsZWN0ZWQnLCB0aGlzLiNzZWxlY3RlZCk7XG4gICAgY29uc3QgY2hlY2sgPSB0aGlzLiNlbGVtZW50LnF1ZXJ5U2VsZWN0b3IoJy5jaGVjaycpO1xuICAgIGlmIChjaGVjaykgY2hlY2sudGV4dENvbnRlbnQgPSB0aGlzLiNzZWxlY3RlZCA/ICfinJMnIDogJyc7XG4gIH1cblxuICAvKiog5riy5p+T5LiL6L2954q25oCB5qCH562+44CCXG4gICAqIEBwYXJhbSB7SFRNTEVsZW1lbnR9IHN0YXRlRWwg54q25oCB5qCH562+6IqC54K544CCXG4gICAqIEByZXR1cm5zIHt2b2lkfVxuICAgKi9cbiAgI3JlbmRlckRvd25sb2FkU3RhdHVzKHN0YXRlRWwpIHtcbiAgICBzdGF0ZUVsLmNsYXNzTmFtZSA9ICdzdGF0ZSc7XG4gICAgc3RhdGVFbC50ZXh0Q29udGVudCA9ICcnO1xuXG4gICAgaWYgKHRoaXMuI2Rvd25sb2FkU3RhdHVzID09PSAnc3VjY2VzcycpIHtcbiAgICAgIHN0YXRlRWwudGV4dENvbnRlbnQgPSAn5oiQ5YqfJztcbiAgICAgIHN0YXRlRWwuY2xhc3NMaXN0LmFkZCgnb2snKTtcbiAgICB9IGVsc2UgaWYgKHRoaXMuI2Rvd25sb2FkU3RhdHVzID09PSAnZmFpbGVkJykge1xuICAgICAgc3RhdGVFbC50ZXh0Q29udGVudCA9ICflpLHotKUnO1xuICAgICAgc3RhdGVFbC5jbGFzc0xpc3QuYWRkKCdmYWlsJyk7XG4gICAgfSBlbHNlIGlmICh0aGlzLiNkb3dubG9hZFN0YXR1cyA9PT0gJ3BlbmRpbmcnKSB7XG4gICAgICBzdGF0ZUVsLnRleHRDb250ZW50ID0gJ+etieW+hSc7XG4gICAgfVxuICB9XG5cbiAgLyoqIOagueaNrumAieaLqeeKtuaAgemrmOS6ruaIlui/mOWOn+adpea6kCBET00g6IqC54K544CCXG4gICAqIEByZXR1cm5zIHt2b2lkfVxuICAgKi9cbiAgI3JlbmRlckRPTUhpZ2hsaWdodCgpIHtcbiAgICBpZiAoIXRoaXMuI2lkKSByZXR1cm47XG4gICAgLyoqIEB0eXBlIHtIVE1MRWxlbWVudHxTVkdFbGVtZW50fG51bGx9ICovXG4gICAgY29uc3QgZWxlbWVudCA9IGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3IoJ1tkYXRhLXhoLWlkPVwiJyArIHRoaXMuI2lkICsgJ1wiXScpO1xuICAgIGlmICghZWxlbWVudCkgcmV0dXJuO1xuICAgIGNvbnN0IGlzU2VsZWN0ZWQgPSB0aGlzLiNzZWxlY3RlZDtcbiAgICBpZiAoaXNTZWxlY3RlZCAmJiBlbGVtZW50LmdldEF0dHJpYnV0ZSgnZGF0YS14aC1oaWdobGlnaHRlZCcpICE9PSAndHJ1ZScpIHtcbiAgICAgIHRoaXMuI3NldFN0eWxlKGVsZW1lbnQsIHtib3JkZXI6ICcxcHggc29saWQgcmVkJywgcGFkZGluZzogJzVweCd9KTtcbiAgICAgIGVsZW1lbnQuc2V0QXR0cmlidXRlKCdkYXRhLXhoLWhpZ2hsaWdodGVkJywgJ3RydWUnKTtcbiAgICB9IGVsc2UgaWYgKCFpc1NlbGVjdGVkICYmIGVsZW1lbnQuZ2V0QXR0cmlidXRlKCdkYXRhLXhoLWhpZ2hsaWdodGVkJykgPT09ICd0cnVlJykge1xuICAgICAgdGhpcy4jcmVzdG9yZVN0eWxlKGVsZW1lbnQsIFsnYm9yZGVyJywgJ3BhZGRpbmcnXSk7XG4gICAgICBlbGVtZW50LnJlbW92ZUF0dHJpYnV0ZSgnZGF0YS14aC1oaWdobGlnaHRlZCcpO1xuICAgIH1cbiAgfVxuXG4gIC8qKiDorr7nva7mnaXmupDlhYPntKDmoLflvI/lubbkv53lrZjlhbbljp/lp4vlgLzjgIJcbiAgICogQHBhcmFtIHtIVE1MRWxlbWVudHxTVkdFbGVtZW50fSBlbGVtZW50IOadpea6kCBET00g6IqC54K544CCXG4gICAqIEBwYXJhbSB7UmVjb3JkPHN0cmluZywgc3RyaW5nPn0gc3R5bGVzIOimgeW6lOeUqOeahOihjOWGheagt+W8j+OAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gICNzZXRTdHlsZShlbGVtZW50LCBzdHlsZXMpIHtcbiAgICBpZiAoIWVsZW1lbnQgfHwgIXN0eWxlcykgcmV0dXJuO1xuXG4gICAgY29uc3QgYmFja3VwID0ge307XG4gICAgZm9yIChjb25zdCBba2V5LCB2YWx1ZV0gb2YgT2JqZWN0LmVudHJpZXMoc3R5bGVzKSkge1xuICAgICAgaWYgKGVsZW1lbnQuc3R5bGVba2V5XSkgYmFja3VwW2tleV0gPSBlbGVtZW50LnN0eWxlW2tleV07XG4gICAgICBlbGVtZW50LnN0eWxlW2tleV0gPSB2YWx1ZTtcbiAgICB9XG4gICAgZWxlbWVudC5zZXRBdHRyaWJ1dGUoJ2RhdGEteGgtYmFja3VwJywgSlNPTi5zdHJpbmdpZnkoYmFja3VwKSk7XG4gIH1cblxuICAvKiog6L+Y5Y6f5p2l5rqQ5YWD57Sg55qE5qC35byP5bm25riF6Zmk5Li05pe25aSH5Lu944CCXG4gICAqIEBwYXJhbSB7SFRNTEVsZW1lbnR8U1ZHRWxlbWVudH0gZWxlbWVudCDmnaXmupAgRE9NIOiKgueCueOAglxuICAgKiBAcGFyYW0ge3N0cmluZ1tdfSBrZXlzIOimgei/mOWOn+eahOagt+W8j+WxnuaAp+WQjeOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gICNyZXN0b3JlU3R5bGUoZWxlbWVudCwga2V5cykge1xuICAgIGlmICghZWxlbWVudCB8fCAha2V5cyB8fCAhQXJyYXkuaXNBcnJheShrZXlzKSkgcmV0dXJuO1xuXG4gICAga2V5cy5mb3JFYWNoKChrZXkpID0+IGVsZW1lbnQuc3R5bGUucmVtb3ZlUHJvcGVydHkoa2V5KSk7XG4gICAgY29uc3QgYmFja3VwID0gSlNPTi5wYXJzZShlbGVtZW50LmdldEF0dHJpYnV0ZSgnZGF0YS14aC1iYWNrdXAnKSB8fCAne30nKTtcbiAgICBmb3IgKGNvbnN0IFtrZXksIHZhbHVlXSBvZiBPYmplY3QuZW50cmllcyhiYWNrdXApKSB7XG4gICAgICBlbGVtZW50LnN0eWxlW2tleV0gPSB2YWx1ZTtcbiAgICB9XG4gICAgZWxlbWVudC5yZW1vdmVBdHRyaWJ1dGUoJ2RhdGEteGgtYmFja3VwJyk7XG4gIH1cbn1cblxuLyoqIOeuoeeQhuW9k+WJjemhtemdoueahOi1hOa6kOmbhuWQiO+8jOW5tuaPkOS+m+aJuemHj+mAieaLqeWSjOeKtuaAgeafpeivouOAgiAqL1xuZXhwb3J0IGNsYXNzIFJlc291cmNlQ29sbGVjdGlvbiB7XG4gIC8qKiBAdHlwZSB7UmVzb3VyY2VJdGVtW119IOW9k+WJjeeuoeeQhueahOi1hOa6kOaooeWei+WIl+ihqOOAgiAqL1xuICAjaXRlbXMgPSBbXTtcblxuICAvKiog5pu/5o2i6ZuG5ZCI5Lit55qE5YWo6YOo6LWE5rqQ44CCXG4gICAqIEBwYXJhbSB7UmVzb3VyY2VJdGVtW119IGl0ZW1zIOaWsOi1hOa6kOWIl+ihqOOAglxuICAgKiBAcmV0dXJucyB7dm9pZH1cbiAgICovXG4gIHJlcGxhY2VBbGwoaXRlbXMpIHtcbiAgICB0aGlzLiNpdGVtcyA9IEFycmF5LmlzQXJyYXkoaXRlbXMpID8gaXRlbXMgOiBbXTtcbiAgfVxuXG4gIC8qKiDmuIXpmaTmiYDmnInotYTmupDnmoTpgInmi6nnirbmgIHjgIJcbiAgICogQHJldHVybnMge3ZvaWR9XG4gICAqL1xuICBjbGVhclNlbGVjdGlvbigpIHtcbiAgICB0aGlzLiNpdGVtcy5mb3JFYWNoKChyZXNvdXJjZSkgPT4gcmVzb3VyY2Uuc2V0U2VsZWN0ZWQoZmFsc2UpKTtcbiAgfVxuXG4gIC8qKiDojrflj5botYTmupDliJfooajnmoTmtYXmi7fotJ3vvIzpgb/lhY3lpJbpg6jnm7TmjqXmlLnliqjpm4blkIjjgIJcbiAgICogQHJldHVybnMge1Jlc291cmNlSXRlbVtdfSDotYTmupDliJfooajlia/mnKzjgIJcbiAgICovXG4gIGdldEFsbCgpIHtcbiAgICByZXR1cm4gdGhpcy4jaXRlbXMuc2xpY2UoKTtcbiAgfVxuXG4gIC8qKiDmjInpm7bln7rntKLlvJXor7vlj5botYTmupDjgIJcbiAgICogQHBhcmFtIHtudW1iZXJ9IGluZGV4IOi1hOa6kOe0ouW8leOAglxuICAgKiBAcmV0dXJucyB7UmVzb3VyY2VJdGVtfG51bGx9IOWvueW6lOi1hOa6kO+8m+e0ouW8leaXoOaViOaXtui/lOWbniBudWxs44CCXG4gICAqL1xuICBnZXRBdChpbmRleCkge1xuICAgIHJldHVybiB0aGlzLiNpdGVtc1tpbmRleF0gfHwgbnVsbDtcbiAgfVxuXG4gIC8qKiBAcmV0dXJucyB7bnVtYmVyfSDpm4blkIjkuK3nmoTotYTmupDmlbDph4/jgIIgKi9cbiAgZ2V0IGNvdW50KCkge1xuICAgIHJldHVybiB0aGlzLiNpdGVtcy5sZW5ndGg7XG4gIH1cblxuICAvKiog6I635Y+W5omA5pyJ5bey6YCJ6LWE5rqQ44CCXG4gICAqIEByZXR1cm5zIHtSZXNvdXJjZUl0ZW1bXX0g5bey6YCJ6LWE5rqQ5YiX6KGo44CCXG4gICAqL1xuICBnZXRTZWxlY3RlZCgpIHtcbiAgICByZXR1cm4gdGhpcy4jaXRlbXMuZmlsdGVyKChyZXNvdXJjZSkgPT4gcmVzb3VyY2Uuc2VsZWN0ZWQpO1xuICB9XG5cbiAgLyoqIOiOt+WPluaJgOacieS4i+i9veWksei0peeahOi1hOa6kOOAglxuICAgKiBAcmV0dXJucyB7UmVzb3VyY2VJdGVtW119IOWksei0pei1hOa6kOWIl+ihqOOAglxuICAgKi9cbiAgZ2V0RmFpbGVkKCkge1xuICAgIHJldHVybiB0aGlzLiNpdGVtcy5maWx0ZXIoKHJlc291cmNlKSA9PiByZXNvdXJjZS5kb3dubG9hZFN0YXR1cyA9PT0gJ2ZhaWxlZCcpO1xuICB9XG5cbiAgLyoqIOagueaNruato+WImeWMuemFjeinhOiMg+WMliBVUkwg5bm25pu05paw5q+P6aG56YCJ5oup54q25oCB44CCXG4gICAqIEBwYXJhbSB7UmVnRXhwfSByZWdleCDnlKjkuo7lrozmlbTljLnphY0gVVJMIOeahOato+WImeihqOi+vuW8j+OAglxuICAgKiBAcmV0dXJucyB7bnVtYmVyfSDljLnphY3lubbpgInkuK3nmoTotYTmupDmlbDph4/jgIJcbiAgICovXG4gIHNlbGVjdE1hdGNoaW5nKHJlZ2V4KSB7XG4gICAgbGV0IG1hdGNoZWQgPSAwO1xuICAgIHRoaXMuI2l0ZW1zLmZvckVhY2goKHJlc291cmNlKSA9PiB7XG4gICAgICByZWdleC5sYXN0SW5kZXggPSAwO1xuICAgICAgcmVzb3VyY2Uuc2V0U2VsZWN0ZWQocmVnZXgudGVzdChyZXNvdXJjZS5ub3JtYWxpemVkVXJsKSk7XG4gICAgICBpZiAocmVzb3VyY2Uuc2VsZWN0ZWQpIG1hdGNoZWQrKztcbiAgICB9KTtcbiAgICByZXR1cm4gbWF0Y2hlZDtcbiAgfVxuXG4gIC8qKiDliIfmjaLmjIflrprntKLlvJXotYTmupDnmoTpgInkuK3nirbmgIHjgIJcbiAgICogQHBhcmFtIHtudW1iZXJ9IGluZGV4IOi1hOa6kOe0ouW8leOAglxuICAgKiBAcmV0dXJucyB7Ym9vbGVhbn0g5om+5Yiw6LWE5rqQ5bm25a6M5oiQ5YiH5o2i5pe25Li6IHRydWXjgIJcbiAgICovXG4gIHRvZ2dsZVNlbGVjdGlvbkF0KGluZGV4KSB7XG4gICAgY29uc3QgcmVzb3VyY2UgPSB0aGlzLmdldEF0KGluZGV4KTtcbiAgICBpZiAoIXJlc291cmNlKSByZXR1cm4gZmFsc2U7XG4gICAgcmVzb3VyY2UudG9nZ2xlU2VsZWN0ZWQoKTtcbiAgICByZXR1cm4gdHJ1ZTtcbiAgfVxufVxuIiwiaW1wb3J0IHtNQVhfRElBR05PU1RJQ1N9IGZyb20gJy4uL2NvbmZpZy9jb25zdGFudHMuanMnO1xuXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cbi8vIOWFqOWxgOeKtuaAgVxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG5leHBvcnQgY29uc3Qgc3RhdGUgPSB7XG4gIGRpYWdub3N0aWNzOiBbXSxcbiAgbGFzdFppcFVybDogbnVsbFxufTtcblxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG4vLyDor4rmlq3plJnor6/orrDlvZXvvIjlhpnlhaUgWklQIOWGhSBlcnJvcl9sb2cudHh077yJXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cbmV4cG9ydCBmdW5jdGlvbiBhZGREaWFnbm9zdGljKHN0YWdlLCB0eXBlLCBleHRyYSkge1xuICBleHRyYSA9IGV4dHJhIHx8IHt9O1xuICBpZiAoc3RhdGUuZGlhZ25vc3RpY3MubGVuZ3RoID49IE1BWF9ESUFHTk9TVElDUykge1xuICAgIHN0YXRlLmRpYWdub3N0aWNzLnNoaWZ0KCk7XG4gIH1cbiAgc3RhdGUuZGlhZ25vc3RpY3MucHVzaCh7XG4gICAgdGltZTogbmV3IERhdGUoKS50b0lTT1N0cmluZygpLFxuICAgIHN0YWdlOiBzdGFnZSxcbiAgICB1cmw6IGV4dHJhLnVybCB8fCAnJyxcbiAgICB0eXBlOiB0eXBlLFxuICAgIGh0dHBTdGF0dXM6IGV4dHJhLmh0dHBTdGF0dXMgIT0gbnVsbCA/IGV4dHJhLmh0dHBTdGF0dXMgOiBudWxsLFxuICAgIHJldHJ5Q291bnQ6IGV4dHJhLnJldHJ5Q291bnQgIT0gbnVsbCA/IGV4dHJhLnJldHJ5Q291bnQgOiBudWxsLFxuICAgIHJlc3VsdDogZXh0cmEucmVzdWx0IHx8ICflpLHotKUnXG4gIH0pO1xufVxuIiwiZXhwb3J0IGNvbnN0IENTU19URVhUID0gYFxuICAgIDpob3N0IHsgYWxsOiBpbml0aWFsOyB9XG4gICAgKiB7IGJveC1zaXppbmc6IGJvcmRlci1ib3g7IH1cbiAgICAud3JhcCB7XG4gICAgICBwb3NpdGlvbjogZml4ZWQ7XG4gICAgICBpbnNldDogMDtcbiAgICAgIHotaW5kZXg6IDIxNDc0ODM2NDc7XG4gICAgICBjb2xvcjogIzIyMjtcbiAgICAgIGZvbnQ6IDEzcHggQXJpYWwsIHNhbnMtc2VyaWY7XG4gICAgICBwb2ludGVyLWV2ZW50czogbm9uZTtcbiAgICB9XG4gICAgLmJhbGwge1xuICAgICAgcG9zaXRpb246IGZpeGVkO1xuICAgICAgei1pbmRleDogMjtcbiAgICAgIGRpc3BsYXk6IGZsZXg7XG4gICAgICBhbGlnbi1pdGVtczogY2VudGVyO1xuICAgICAganVzdGlmeS1jb250ZW50OiBjZW50ZXI7XG4gICAgICB3aWR0aDogNTJweDtcbiAgICAgIGhlaWdodDogNTJweDtcbiAgICAgIGJvcmRlcjogMXB4IHNvbGlkICNlMmU4ZjA7XG4gICAgICBib3JkZXItcmFkaXVzOiA1MCU7XG4gICAgICBib3gtc2hhZG93OiAwIDEycHggNDBweCByZ2JhKDAsIDAsIDAsIDAuMTgpLCAwIDRweCAxMnB4IHJnYmEoMCwgMCwgMCwgMC4wOCk7XG4gICAgICBiYWNrZ3JvdW5kOiAjZmZmO1xuICAgICAgY29sb3I6ICMyMjI7XG4gICAgICBjdXJzb3I6IHBvaW50ZXI7XG4gICAgICBwb2ludGVyLWV2ZW50czogYXV0bztcbiAgICAgIHRvdWNoLWFjdGlvbjogbm9uZTtcbiAgICAgIHVzZXItc2VsZWN0OiBub25lO1xuICAgICAgLXdlYmtpdC11c2VyLXNlbGVjdDogbm9uZTtcbiAgICB9XG4gICAgLnBhbmVsIHtcbiAgICAgIHBvc2l0aW9uOiBmaXhlZDtcbiAgICAgIHotaW5kZXg6IDM7XG4gICAgICB0b3A6IDUwJTtcbiAgICAgIGxlZnQ6IDUwJTtcbiAgICAgIGRpc3BsYXk6IGZsZXg7XG4gICAgICBmbGV4LWRpcmVjdGlvbjogY29sdW1uO1xuICAgICAgd2lkdGg6IG1pbig0NjBweCwgY2FsYygxMDB2dyAtIDE2cHgpKTtcbiAgICAgIGhlaWdodDogbWluKDYwMHB4LCBjYWxjKDEwMHZoIC0gMjRweCkpO1xuICAgICAgbWF4LWhlaWdodDogY2FsYygxMDB2aCAtIDI0cHgpO1xuICAgICAgdHJhbnNmb3JtOiB0cmFuc2xhdGUoLTUwJSwgLTUwJSk7XG4gICAgICBvdmVyZmxvdzogaGlkZGVuOyAgICAgXG4gICAgICBib3JkZXI6IDFweCBzb2xpZCAjZTJlOGYwO1xuICAgICAgYm94LXNoYWRvdzogMCAxMnB4IDQwcHggcmdiYSgwLCAwLCAwLCAwLjE4KSwgMCA0cHggMTJweCByZ2JhKDAsIDAsIDAsIDAuMDgpOyAgICAgXG4gICAgICBiYWNrZ3JvdW5kOiAjZmZmO1xuICAgICAgcG9pbnRlci1ldmVudHM6IGF1dG87XG4gICAgfVxuICAgIC5wYW5lbC5oaWRkZW4geyBkaXNwbGF5OiBub25lICFpbXBvcnRhbnQ7IH1cbiAgICAudG9wLCAuYm90dG9tIHsgZmxleDogMCAwIGF1dG87IHBhZGRpbmc6IDhweDsgfVxuICAgIC50b3AgeyBib3JkZXItYm90dG9tOiAxcHggc29saWQgI2RkZDsgfVxuICAgIC5yZWdleC1pbnB1dCB7XG4gICAgICB3aWR0aDogMTAwJTtcbiAgICAgIG1pbi13aWR0aDogMDtcbiAgICAgIHBhZGRpbmc6IDdweDtcbiAgICAgIGJvcmRlcjogMXB4IHNvbGlkICNhYWE7XG4gICAgICBmb250OiBpbmhlcml0O1xuICAgIH1cbiAgICAuZmlsdGVyLWlucHV0IHtcbiAgICAgIHdpZHRoOiBjYWxjKDEwMCUgLSAxNnB4KTtcbiAgICAgIG1hcmdpbjogOHB4O1xuICAgICAgcGFkZGluZzogN3B4O1xuICAgICAgYm9yZGVyOiAxcHggc29saWQgI2FhYTtcbiAgICAgIGZvbnQ6IGluaGVyaXQ7XG4gICAgfVxuICAgIC5maWx0ZXItaW5wdXRbYXJpYS1pbnZhbGlkPVwidHJ1ZVwiXSB7IGJvcmRlci1jb2xvcjogI2IyMjsgfVxuICAgIC5idG4tcm93LCAuYnRuLWdyaWQgeyBkaXNwbGF5OiBmbGV4OyBhbGlnbi1pdGVtczogY2VudGVyOyBnYXA6IDZweDsgZmxleC13cmFwOiB3cmFwOyB9XG4gICAgLmJ0bi1yb3cgeyBtYXJnaW4tdG9wOiA2cHg7IH1cbiAgICAuYnRuLWdyaWQgeyBtYXJnaW4tYm90dG9tOiA2cHg7IH1cbiAgICAuYnRuIHtcbiAgICAgIHBhZGRpbmc6IDZweCA5cHg7XG4gICAgICBib3JkZXI6IDFweCBzb2xpZCAjOTk5O1xuICAgICAgYmFja2dyb3VuZDogI2ZmZjtcbiAgICAgIGNvbG9yOiAjMjIyO1xuICAgICAgZm9udDogaW5oZXJpdDtcbiAgICAgIGN1cnNvcjogcG9pbnRlcjtcbiAgICAgIHdoaXRlLXNwYWNlOiBub3dyYXA7XG4gICAgfVxuICAgIC5idG46ZGlzYWJsZWQgeyBvcGFjaXR5OiAuNTU7IGN1cnNvcjogbm90LWFsbG93ZWQ7IH1cbiAgICAubWlkZGxlIHsgZGlzcGxheTogZmxleDsgZmxleDogMTsgbWluLWhlaWdodDogMDsgZmxleC1kaXJlY3Rpb246IGNvbHVtbjsgfVxuICAgIC5yZXNvdXJjZS1saXN0IHsgZGlzcGxheTogZmxleDsgZmxleDogMTsgbWluLWhlaWdodDogMDsgZmxleC1kaXJlY3Rpb246IGNvbHVtbjsgfVxuICAgIC5saXN0LXdyYXAge1xuICAgICAgZmxleDogMTtcbiAgICAgIG1pbi1oZWlnaHQ6IDA7XG4gICAgICBvdmVyZmxvdy15OiBhdXRvO1xuICAgICAgb3ZlcnNjcm9sbC1iZWhhdmlvcjogY29udGFpbjtcbiAgICAgIC13ZWJraXQtb3ZlcmZsb3ctc2Nyb2xsaW5nOiB0b3VjaDtcbiAgICB9XG4gICAgLmxpc3QgeyBtaW4taGVpZ2h0OiAxMDAlOyB9XG4gICAgLmVtcHR5IHsgcGFkZGluZzogMjRweCAxMnB4OyBjb2xvcjogIzc3NzsgdGV4dC1hbGlnbjogY2VudGVyOyB9XG4gICAgLml0ZW0ge1xuICAgICAgZGlzcGxheTogZmxleDtcbiAgICAgIGFsaWduLWl0ZW1zOiBjZW50ZXI7XG4gICAgICBnYXA6IDZweDtcbiAgICAgIHBhZGRpbmc6IDVweCA4cHg7XG4gICAgICBib3JkZXItYm90dG9tOiAxcHggc29saWQgI2VlZTtcbiAgICAgIGZvbnQtc2l6ZTogMTJweDtcbiAgICAgIGN1cnNvcjogcG9pbnRlcjtcbiAgICAgIHVzZXItc2VsZWN0OiBub25lO1xuICAgICAgLXdlYmtpdC11c2VyLXNlbGVjdDogbm9uZTtcbiAgICB9XG4gICAgLml0ZW1baGlkZGVuXSB7IGRpc3BsYXk6IG5vbmU7IH1cbiAgICAuaXRlbS5zZWxlY3RlZCB7IGJhY2tncm91bmQ6ICNlZWU7IH1cbiAgICAuaXRlbSAuY2hlY2sge1xuICAgICAgZGlzcGxheTogZmxleDtcbiAgICAgIGZsZXg6IDAgMCAxNnB4O1xuICAgICAgYWxpZ24taXRlbXM6IGNlbnRlcjtcbiAgICAgIGp1c3RpZnktY29udGVudDogY2VudGVyO1xuICAgICAgd2lkdGg6IDE2cHg7XG4gICAgICBoZWlnaHQ6IDE2cHg7XG4gICAgICBib3JkZXI6IDFweCBzb2xpZCAjODg4O1xuICAgIH1cbiAgICAuaXRlbS5zZWxlY3RlZCAuY2hlY2sgeyBiYWNrZ3JvdW5kOiAjZGRkOyB9XG4gICAgLml0ZW0gLmlkeCB7IGZsZXg6IDAgMCAzNnB4OyBjb2xvcjogIzc3NzsgdGV4dC1hbGlnbjogcmlnaHQ7IH1cbiAgICAuaXRlbSAudGh1bWJuYWlsIHtcbiAgICAgIGZsZXg6IDAgMCA0NHB4O1xuICAgICAgd2lkdGg6IDQ0cHg7XG4gICAgICBoZWlnaHQ6IDU2cHg7XG4gICAgICBvYmplY3QtZml0OiBjb250YWluO1xuICAgICAgYmFja2dyb3VuZDogI2Y1ZjVmNTtcbiAgICB9XG4gICAgLml0ZW0gLml0ZW0tZGV0YWlscyB7IGRpc3BsYXk6IGZsZXg7IGZsZXg6IDE7IG1pbi13aWR0aDogMDsgZmxleC1kaXJlY3Rpb246IGNvbHVtbjsgZ2FwOiAzcHg7IH1cbiAgICAuaXRlbSAudXJsIHsgb3ZlcmZsb3c6IGhpZGRlbjsgdGV4dC1vdmVyZmxvdzogZWxsaXBzaXM7IHdoaXRlLXNwYWNlOiBub3dyYXA7IH1cbiAgICAuaXRlbSAuZGltZW5zaW9ucyB7IGNvbG9yOiAjNzc3OyBmb250LXNpemU6IDEwcHg7IHdoaXRlLXNwYWNlOiBub3dyYXA7IH1cbiAgICAuaXRlbSAudGFnLCAuaXRlbSAuc3RhdGUgeyBmbGV4OiAwIDAgYXV0bzsgZm9udC1zaXplOiAxMHB4OyB9XG4gICAgLml0ZW0gLnRhZyB7IG1heC13aWR0aDogNzBweDsgb3ZlcmZsb3c6IGhpZGRlbjsgcGFkZGluZzogMXB4IDRweDsgYmFja2dyb3VuZDogI2VlZTsgdGV4dC1vdmVyZmxvdzogZWxsaXBzaXM7IHdoaXRlLXNwYWNlOiBub3dyYXA7IH1cbiAgICAuaXRlbSAuc3RhdGUgeyBjb2xvcjogIzc3NzsgfVxuICAgIC5pdGVtIC5zdGF0ZS5vayB7IGNvbG9yOiAjMjg3MDJiOyB9XG4gICAgLml0ZW0gLnN0YXRlLmZhaWwsIC5zdGF0dXMuZXJyb3IgeyBjb2xvcjogI2IyMjsgfVxuICAgIC5pdGVtIC5yZXRyeS1idG4ge1xuICAgICAgZmxleDogMCAwIGF1dG87XG4gICAgICBwYWRkaW5nOiAycHggNnB4O1xuICAgICAgYm9yZGVyOiAxcHggc29saWQgIzk5OTtcbiAgICAgIGJhY2tncm91bmQ6ICNmZmY7XG4gICAgICBjdXJzb3I6IHBvaW50ZXI7XG4gICAgfVxuICAgIC5ib3R0b20geyBib3JkZXItdG9wOiAxcHggc29saWQgI2RkZDsgfVxuICAgIC5jb25jdXJyZW5jeS1sYWJlbCB7IGRpc3BsYXk6IGlubGluZS1mbGV4OyBhbGlnbi1pdGVtczogY2VudGVyOyBnYXA6IDRweDsgY29sb3I6ICM1NTU7IGZvbnQtc2l6ZTogMTJweDsgfVxuICAgIC5jb25jdXJyZW5jeS1sYWJlbCBzZWxlY3QgeyBwYWRkaW5nOiAzcHggNHB4OyBib3JkZXI6IDFweCBzb2xpZCAjYWFhOyBiYWNrZ3JvdW5kOiAjZmZmOyB9XG4gICAgLnN0YXRzIHsgZGlzcGxheTogZmxleDsgZmxleC13cmFwOiB3cmFwOyBnYXA6IDRweCAxMHB4OyBtYXJnaW4tdG9wOiAycHg7IGNvbG9yOiAjNDQ0OyBmb250LXNpemU6IDEycHg7IH1cbiAgICAuc3RhdHVzIHsgbWluLWhlaWdodDogMThweDsgbWFyZ2luLXRvcDogNnB4OyBjb2xvcjogIzMzMzsgZm9udC1zaXplOiAxMnB4OyBsaW5lLWhlaWdodDogMS40OyB3b3JkLWJyZWFrOiBicmVhay13b3JkOyB9XG4gICAgLmRvd25sb2FkLWFyZWEgeyBtaW4taGVpZ2h0OiAwOyBtYXJnaW4tdG9wOiA2cHg7IGZvbnQtc2l6ZTogMTJweDsgfVxuICAgIC5kb3dubG9hZC1saW5rIHsgZGlzcGxheTogaW5saW5lLWJsb2NrOyBwYWRkaW5nOiAycHggMDsgY29sb3I6ICMzMzM7IHRleHQtZGVjb3JhdGlvbjogdW5kZXJsaW5lOyB3b3JkLWJyZWFrOiBicmVhay1hbGw7IH1cbiAgICBAbWVkaWEgKG1heC13aWR0aDogNjQwcHgpIHtcbiAgICAgIC5wYW5lbCB7XG4gICAgICAgIHdpZHRoOiBjYWxjKDEwMHZ3IC0gMTJweCk7XG4gICAgICAgIGhlaWdodDogbWluKDcydmgsIDYwMHB4KTtcbiAgICAgICAgbWF4LWhlaWdodDogY2FsYygxMDB2aCAtIDEycHgpO1xuICAgICAgfVxuICAgICAgLnJlZ2V4LWlucHV0LCAuZmlsdGVyLWlucHV0IHsgZm9udC1zaXplOiAxNnB4OyB9XG4gICAgICAuYnRuIHsgcGFkZGluZzogOHB4OyB9XG4gICAgfVxuICBgO1xuIiwiLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG4vLyDln7rnoYDlt6Xlhbdcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxuZXhwb3J0IGZ1bmN0aW9uIHlpZWxkVG9VSSgpIHtcbiAgcmV0dXJuIG5ldyBQcm9taXNlKChyZXNvbHZlKSA9PiBzZXRUaW1lb3V0KHJlc29sdmUsIDApKTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGdldE9yaWdpbigpIHtcbiAgdHJ5IHtcbiAgICBpZiAobG9jYXRpb24ub3JpZ2luICYmIGxvY2F0aW9uLm9yaWdpbiAhPT0gJ251bGwnKSByZXR1cm4gbG9jYXRpb24ub3JpZ2luO1xuICAgIHJldHVybiBsb2NhdGlvbi5wcm90b2NvbCArICcvLycgKyBsb2NhdGlvbi5ob3N0O1xuICB9IGNhdGNoIChlKSB7XG4gICAgcmV0dXJuICd1bmtub3duJztcbiAgfVxufVxuXG5leHBvcnQgZnVuY3Rpb24gbHNHZXQoa2V5LCBmYWxsYmFjaykge1xuICB0cnkge1xuICAgIGNvbnN0IHYgPSBsb2NhbFN0b3JhZ2UuZ2V0SXRlbShrZXkpO1xuICAgIHJldHVybiB2ID09IG51bGwgPyBmYWxsYmFjayA6IHY7XG4gIH0gY2F0Y2ggKGUpIHtcbiAgICByZXR1cm4gZmFsbGJhY2s7XG4gIH1cbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGxzU2V0KGtleSwgdmFsdWUpIHtcbiAgdHJ5IHtcbiAgICBsb2NhbFN0b3JhZ2Uuc2V0SXRlbShrZXksIHZhbHVlKTtcbiAgICByZXR1cm4gdHJ1ZTtcbiAgfSBjYXRjaCAoZSkge1xuICAgIHJldHVybiBmYWxzZTtcbiAgfVxufVxuXG5leHBvcnQgZnVuY3Rpb24gcmFuZG9tU3RyaW5nKGxlbikge1xuICBjb25zdCBjaGFycyA9ICdhYmNkZWZnaGlqa2xtbm9wcXJzdHV2d3h5ejAxMjM0NTY3ODknO1xuICBsZXQgb3V0ID0gJyc7XG4gIHRyeSB7XG4gICAgY29uc3QgYXJyID0gbmV3IFVpbnQzMkFycmF5KGxlbik7XG4gICAgY3J5cHRvLmdldFJhbmRvbVZhbHVlcyhhcnIpO1xuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgbGVuOyBpKyspIG91dCArPSBjaGFyc1thcnJbaV0gJSBjaGFycy5sZW5ndGhdO1xuICB9IGNhdGNoIChlKSB7XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBsZW47IGkrKykgb3V0ICs9IGNoYXJzW01hdGguZmxvb3IoTWF0aC5yYW5kb20oKSAqIGNoYXJzLmxlbmd0aCldO1xuICB9XG4gIHJldHVybiBvdXQ7XG59XG4iLCJjbGFzcyBUb2tlblR5cGUge1xufVxuXG5jb25zdCBUb2tlblR5cGVzID0gT2JqZWN0LmZyZWV6ZSh7XG4gIEZVTjogbmV3IFRva2VuVHlwZSgpLFxuICBTVFI6IG5ldyBUb2tlblR5cGUoKSxcbiAgVkFSOiBuZXcgVG9rZW5UeXBlKCksXG4gIExQQVJFTjogbmV3IFRva2VuVHlwZSgpLFxuICBSUEFSRU46IG5ldyBUb2tlblR5cGUoKVxufSk7XG5cbmNsYXNzIFRva2VuIHtcbiAgLyoqXG4gICAqIEBwYXJhbSB7VG9rZW5UeXBlfSB0eXBlIOivjeazleWNleWFg+exu+Wei+OAglxuICAgKiBAcGFyYW0ge3N0cmluZ3xudWxsfSB2YWx1ZSDor43ms5XljZXlhYPlgLzjgIJcbiAgICogQHBhcmFtIHtudW1iZXJ9IHBvc2l0aW9uIOivjeazleWNleWFg+WcqOa6kOihqOi+vuW8j+S4reeahOi1t+Wni+S9jee9ruOAglxuICAgKi9cbiAgY29uc3RydWN0b3IodHlwZSwgdmFsdWUsIHBvc2l0aW9uKSB7XG4gICAgdGhpcy50eXBlID0gdHlwZTtcbiAgICB0aGlzLnZhbHVlID0gdmFsdWU7XG4gICAgdGhpcy5wb3NpdGlvbiA9IHBvc2l0aW9uO1xuICB9XG59XG5cbmNsYXNzIEZ1bmN0aW9uRGVmIHtcbiAgLyoqXG4gICAqIEBwYXJhbSB7c3RyaW5nfSBuYW1lIOWHveaVsOWQjeOAglxuICAgKiBAcGFyYW0ge0Z1bmN0aW9ufSBib2R5IOaMieWPguaVsOmhuuW6j+aJp+ihjOeahOWHveaVsOWbnuiwg+OAglxuICAgKiBAcGFyYW0ge251bWJlcn0gYXJpdHkg5Ye95pWw6ZyA6KaB55qE5Y+C5pWw5pWw6YeP77yb6buY6K6k5Y+W5Zue6LCD55qE5Y+C5pWw5pWw6YeP44CCXG4gICAqL1xuICBjb25zdHJ1Y3RvcihuYW1lLCBib2R5LCBhcml0eSA9IGJvZHkubGVuZ3RoKSB7XG4gICAgdGhpcy5uYW1lID0gbmFtZTtcbiAgICB0aGlzLmFyaXR5ID0gYXJpdHk7XG4gICAgdGhpcy5ib2R5ID0gYm9keTtcbiAgfVxufVxuXG5jbGFzcyBGdW5jdGlvbk9iaiB7XG4gIC8qKlxuICAgKiBAcGFyYW0ge0Z1bmN0aW9uRGVmfSBmbiDlh73mlbDlrprkuYnjgIJcbiAgICogQHBhcmFtIHtGdW5jdGlvbltdfSBhcmdzIOWHveaVsOe7keWumueahOWPguaVsOOAglxuICAgKiBAcGFyYW0ge2Jvb2xlYW59IGlzVmFyIOaYr+WQpuaYr+WPmOmHj+OAglxuICAgKi9cbiAgY29uc3RydWN0b3IoZm4sIGFyZ3MgPSBbXSwgaXNWYXIgPSBmYWxzZSkge1xuICAgIHRoaXMuZm4gPSBmbjtcbiAgICB0aGlzLmFyZ3MgPSBhcmdzO1xuICAgIHRoaXMuaXNWYXIgPSBpc1ZhcjtcbiAgfVxufVxuXG5jbGFzcyBUb2tlbml6ZXIge1xuICAvKipcbiAgICogQHBhcmFtIHtzdHJpbmd9IHNvdXJjZSDlvoXor7vlj5bnmoTooajovr7lvI/jgIJcbiAgICogQHBhcmFtIHtSZWNvcmQ8c3RyaW5nLCBGdW5jdGlvbkRlZj59IGZ1bmN0aW9ucyDlh73mlbDms6jlhozooajjgIJcbiAgICovXG4gIGNvbnN0cnVjdG9yKHNvdXJjZSwgZnVuY3Rpb25zKSB7XG4gICAgdGhpcy4jc291cmNlID0gc291cmNlO1xuICAgIHRoaXMuI2Z1bmN0aW9ucyA9IGZ1bmN0aW9ucztcbiAgICB0aGlzLiNwb3NpdGlvbiA9IDA7XG4gIH1cblxuICAvKiogQHR5cGUge3N0cmluZ30gKi9cbiAgI3NvdXJjZTtcbiAgLyoqIEB0eXBlIHtSZWNvcmQ8c3RyaW5nLCBGdW5jdGlvbkRlZj59ICovXG4gICNmdW5jdGlvbnM7XG4gIC8qKiBAdHlwZSB7bnVtYmVyfSAqL1xuICAjcG9zaXRpb247XG4gIC8qKiBAdHlwZSB7VG9rZW58bnVsbHx1bmRlZmluZWR9ICovXG4gICNwZWVrZWRUb2tlbjtcblxuICAvKiogQHJldHVybnMge1Rva2VufG51bGx9IOS4i+S4gOS4quivjeazleWNleWFg++8m+iLpeW3suWIsOacq+WwvuWImei/lOWbniBudWxs44CCICovXG4gIHBlZWsoKSB7XG4gICAgaWYgKHRoaXMuI3BlZWtlZFRva2VuID09PSB1bmRlZmluZWQpIHRoaXMuI3BlZWtlZFRva2VuID0gdGhpcy4jcmVhZFRva2VuKCk7XG4gICAgcmV0dXJuIHRoaXMuI3BlZWtlZFRva2VuO1xuICB9XG5cbiAgLyoqIEByZXR1cm5zIHtib29sZWFufSDmmK/lkKbku43mnInmnKror7vlj5bnmoTor43ms5XljZXlhYPjgIIgKi9cbiAgaGFzTmV4dCgpIHtcbiAgICByZXR1cm4gdGhpcy5wZWVrKCkgIT09IG51bGw7XG4gIH1cblxuICAvKiogQHJldHVybnMge1Rva2VufG51bGx9IOivu+WPluW5tui/lOWbnuS4i+S4gOS4quivjeazleWNleWFg+OAgiAqL1xuICBuZXh0KCkge1xuICAgIGNvbnN0IHRva2VuID0gdGhpcy5wZWVrKCk7XG4gICAgdGhpcy4jcGVla2VkVG9rZW4gPSB1bmRlZmluZWQ7XG4gICAgcmV0dXJuIHRva2VuO1xuICB9XG5cbiAgLyoqIOS7juihqOi+vuW8j+ivu+WPluS4i+S4gOS4quivjeazleWNleWFg+OAgiAqL1xuICAjcmVhZFRva2VuKCkge1xuICAgIHdoaWxlICh0aGlzLiNwb3NpdGlvbiA8IHRoaXMuI3NvdXJjZS5sZW5ndGggJiYgL1xccy8udGVzdCh0aGlzLiNzb3VyY2VbdGhpcy4jcG9zaXRpb25dKSkge1xuICAgICAgdGhpcy4jcG9zaXRpb24rKztcbiAgICB9XG4gICAgaWYgKHRoaXMuI3Bvc2l0aW9uID49IHRoaXMuI3NvdXJjZS5sZW5ndGgpIHJldHVybiBudWxsO1xuXG4gICAgY29uc3QgcG9zaXRpb24gPSB0aGlzLiNwb3NpdGlvbjtcbiAgICBjb25zdCBjaGFyYWN0ZXIgPSB0aGlzLiNzb3VyY2VbdGhpcy4jcG9zaXRpb24rK107XG4gICAgaWYgKGNoYXJhY3RlciA9PT0gJygnKSByZXR1cm4gbmV3IFRva2VuKFRva2VuVHlwZXMuTFBBUkVOLCBudWxsLCBwb3NpdGlvbik7XG4gICAgaWYgKGNoYXJhY3RlciA9PT0gJyknKSByZXR1cm4gbmV3IFRva2VuKFRva2VuVHlwZXMuUlBBUkVOLCBudWxsLCBwb3NpdGlvbik7XG5cbiAgICBpZiAoY2hhcmFjdGVyID09PSAnQCcpIHtcbiAgICAgIGNvbnN0IGRlbGltaXRlciA9IHRoaXMuI3NvdXJjZVt0aGlzLiNwb3NpdGlvbisrXTtcbiAgICAgIGlmIChkZWxpbWl0ZXIgPT09IHVuZGVmaW5lZCkgdGhyb3cgbmV3IFN5bnRheEVycm9yKGDkvY3nva4gJHtwb3NpdGlvbn0g55qE5Y6f5aeL5a2X56ym5Liy57y65bCR5YiG6ZqU56ymYCk7XG4gICAgICBjb25zdCBzdGFydCA9IHRoaXMuI3Bvc2l0aW9uO1xuICAgICAgd2hpbGUgKHRoaXMuI3Bvc2l0aW9uIDwgdGhpcy4jc291cmNlLmxlbmd0aCAmJiB0aGlzLiNzb3VyY2VbdGhpcy4jcG9zaXRpb25dICE9PSBkZWxpbWl0ZXIpIHtcbiAgICAgICAgdGhpcy4jcG9zaXRpb24rKztcbiAgICAgIH1cbiAgICAgIGlmICh0aGlzLiNwb3NpdGlvbiA+PSB0aGlzLiNzb3VyY2UubGVuZ3RoKSB7XG4gICAgICAgIHRocm93IG5ldyBTeW50YXhFcnJvcihg5L2N572uICR7cG9zaXRpb259IOeahOWOn+Wni+Wtl+espuS4suacqumXreWQiO+8jOe7k+adn+WIhumalOespuS4uiAke2RlbGltaXRlcn1gKTtcbiAgICAgIH1cbiAgICAgIGNvbnN0IHZhbHVlID0gdGhpcy4jc291cmNlLnNsaWNlKHN0YXJ0LCB0aGlzLiNwb3NpdGlvbik7XG4gICAgICB0aGlzLiNwb3NpdGlvbisrO1xuICAgICAgcmV0dXJuIG5ldyBUb2tlbihUb2tlblR5cGVzLlNUUiwgdmFsdWUsIHBvc2l0aW9uKTtcbiAgICB9XG5cbiAgICB3aGlsZSAodGhpcy4jcG9zaXRpb24gPCB0aGlzLiNzb3VyY2UubGVuZ3RoICYmICEvW1xccygpXS8udGVzdCh0aGlzLiNzb3VyY2VbdGhpcy4jcG9zaXRpb25dKSkge1xuICAgICAgdGhpcy4jcG9zaXRpb24rKztcbiAgICB9XG4gICAgY29uc3QgdmFsdWUgPSB0aGlzLiNzb3VyY2Uuc2xpY2UocG9zaXRpb24sIHRoaXMuI3Bvc2l0aW9uKTtcbiAgICBpZiAodmFsdWUuc3RhcnRzV2l0aCgnJCcpKSByZXR1cm4gbmV3IFRva2VuKFRva2VuVHlwZXMuVkFSLCB2YWx1ZS5zbGljZSgxKSwgcG9zaXRpb24pO1xuICAgIGlmIChPYmplY3QuaGFzT3duKHRoaXMuI2Z1bmN0aW9ucywgdmFsdWUpKSByZXR1cm4gbmV3IFRva2VuKFRva2VuVHlwZXMuRlVOLCB2YWx1ZSwgcG9zaXRpb24pO1xuICAgIHJldHVybiBuZXcgVG9rZW4oVG9rZW5UeXBlcy5TVFIsIHZhbHVlLCBwb3NpdGlvbik7XG4gIH1cbn1cblxuZXhwb3J0IGNsYXNzIFBhcnNlciB7XG4gIC8qKiBAcGFyYW0ge1JlY29yZDxzdHJpbmcsIEZ1bmN0aW9uPn0gZnVuY3Rpb25zIOWHveaVsOazqOWGjOihqOOAgiAqL1xuICBjb25zdHJ1Y3RvcihmdW5jdGlvbnMpIHtcbiAgICB0aGlzLiNmdW5jdGlvbnMgPSB0aGlzLiNjcmVhdGVGdW5jdGlvblJlZ2lzdHJ5KGZ1bmN0aW9ucyk7XG4gIH1cblxuICAvKiogQHBhcmFtIHtSZWNvcmQ8c3RyaW5nLCBGdW5jdGlvbj59IGZ1bmN0aW9ucyAqL1xuICAjY3JlYXRlRnVuY3Rpb25SZWdpc3RyeShmdW5jdGlvbnMpIHtcbiAgICAvKiogQHR5cGUge1JlY29yZDxzdHJpbmcsIEZ1bmN0aW9uRGVmPn0gKi9cbiAgICBjb25zdCByZWdpc3RyeSA9IHt9O1xuICAgIE9iamVjdC5lbnRyaWVzKGZ1bmN0aW9ucykuZm9yRWFjaCgoW25hbWUsIGZuXSkgPT4ge1xuICAgICAgcmVnaXN0cnlbbmFtZV0gPSBuZXcgRnVuY3Rpb25EZWYobmFtZSwgZm4pO1xuICAgIH0pO1xuICAgIHJldHVybiByZWdpc3RyeTtcbiAgfVxuXG4gIC8qKiBAdHlwZSB7UmVjb3JkPHN0cmluZywgRnVuY3Rpb25EZWY+fSAqL1xuICAjZnVuY3Rpb25zO1xuXG4gIC8qKlxuICAgKiDop6PmnpDlvZPliY3ooajovr7lvI/miJbmi6zlj7fliIbnu4TjgIJcbiAgICogQHBhcmFtIHtUb2tlbml6ZXJ9IHRva2VuaXplciDor43ms5XliIbmnpDlmajjgIJcbiAgICogQHBhcmFtIHtudW1iZXJ8bnVsbH0gb3BlbmluZ1Bvc2l0aW9uIOaJgOWxnuW3puaLrOWPt+eahOS9jee9ru+8m+mhtuWxguino+aekOaXtuS4uiBudWxs44CCXG4gICAqIEByZXR1cm5zIHtmdW5jdGlvbn0g6KGo6L6+5byP6K6h566X57uT5p6c44CCXG4gICAqL1xuICAjZXhwcih0b2tlbml6ZXIsIG9wZW5pbmdQb3NpdGlvbiA9IG51bGwpIHtcbiAgICAvKiogQHR5cGUge0Z1bmN0aW9uT2JqW119ICovXG4gICAgY29uc3QgZnVuQnVmID0gW107XG4gICAgLyoqIEB0eXBlIHtmdW5jdGlvbltdfSAqL1xuICAgIGNvbnN0IGFyZ0J1ZiA9IFtdO1xuICAgIGxldCBpc0Nsb3NlZCA9IGZhbHNlO1xuICAgIHdoaWxlICh0b2tlbml6ZXIuaGFzTmV4dCgpKSB7XG4gICAgICBjb25zdCB0b2tlbiA9IHRva2VuaXplci5uZXh0KCk7XG4gICAgICBpZiAodG9rZW4udHlwZSA9PT0gVG9rZW5UeXBlcy5TVFIpIHtcbiAgICAgICAgY29uc3QgdmFsdWUgPSB0b2tlbi52YWx1ZTtcbiAgICAgICAgYXJnQnVmLnB1c2goKCkgPT4gdmFsdWUpO1xuICAgICAgfSBlbHNlIGlmICh0b2tlbi50eXBlID09PSBUb2tlblR5cGVzLkZVTikge1xuICAgICAgICBmdW5CdWYucHVzaChuZXcgRnVuY3Rpb25PYmoodGhpcy4jZnVuY3Rpb25zW3Rva2VuLnZhbHVlXSkpO1xuICAgICAgfSBlbHNlIGlmICh0b2tlbi50eXBlID09PSBUb2tlblR5cGVzLlZBUikge1xuICAgICAgICBjb25zdCBuYW1lID0gdG9rZW4udmFsdWU7XG4gICAgICAgIGZ1bkJ1Zi5wdXNoKG5ldyBGdW5jdGlvbk9iaihuZXcgRnVuY3Rpb25EZWYobmFtZSwgKGN0eCkgPT4gY3R4W25hbWVdLCAwKSwgW10sIHRydWUpKTtcbiAgICAgIH0gZWxzZSBpZiAodG9rZW4udHlwZSA9PT0gVG9rZW5UeXBlcy5MUEFSRU4pIHtcbiAgICAgICAgY29uc3QgdmFsdWUgPSB0aGlzLiNleHByKHRva2VuaXplciwgdG9rZW4ucG9zaXRpb24pO1xuICAgICAgICBhcmdCdWYucHVzaCh2YWx1ZSk7XG4gICAgICB9IGVsc2UgaWYgKHRva2VuLnR5cGUgPT09IFRva2VuVHlwZXMuUlBBUkVOKSB7XG4gICAgICAgIGlmIChvcGVuaW5nUG9zaXRpb24gPT09IG51bGwpIHtcbiAgICAgICAgICB0aHJvdyBuZXcgU3ludGF4RXJyb3IoYOS9jee9riAke3Rva2VuLnBvc2l0aW9ufSDlh7rnjrDkuobmsqHmnInljLnphY3lt6bmi6zlj7fnmoTlj7Pmi6zlj7dgKTtcbiAgICAgICAgfVxuICAgICAgICBpc0Nsb3NlZCA9IHRydWU7XG4gICAgICAgIGJyZWFrO1xuICAgICAgfVxuXG4gICAgICB3aGlsZSAoZnVuQnVmLmxlbmd0aCA+IDApIHtcbiAgICAgICAgY29uc3Qge2ZuLCBhcmdzLCBpc1Zhcn0gPSBmdW5CdWZbZnVuQnVmLmxlbmd0aCAtIDFdO1xuICAgICAgICBpZiAoYXJnQnVmLmxlbmd0aCA+IDApIHtcbiAgICAgICAgICBjb25zdCB0ZW1wID0gW107XG4gICAgICAgICAgd2hpbGUgKGFyZ0J1Zi5sZW5ndGggPiAwICYmIChhcmdzLmxlbmd0aCArIHRlbXAubGVuZ3RoKSA8IGZuLmFyaXR5KSB7XG4gICAgICAgICAgICB0ZW1wLnB1c2goYXJnQnVmLnBvcCgpKTtcbiAgICAgICAgICB9XG4gICAgICAgICAgdGVtcC5yZXZlcnNlKCkuZm9yRWFjaCh2YWx1ZSA9PiBhcmdzLnB1c2godmFsdWUpKTtcbiAgICAgICAgfVxuXG4gICAgICAgIGlmIChhcmdzLmxlbmd0aCAhPT0gZm4uYXJpdHkpIGJyZWFrO1xuXG4gICAgICAgIGZ1bkJ1Zi5wb3AoKTtcbiAgICAgICAgY29uc3QgdmFsdWUgPSBmdW5jdGlvbiAoKSB7XG4gICAgICAgICAgaWYgKGlzVmFyKSByZXR1cm4gZm4uYm9keSh0aGlzKTtcbiAgICAgICAgICBpZiAoYXJncy5sZW5ndGggPT09IDApIHJldHVybiBmbi5ib2R5KCk7XG4gICAgICAgICAgY29uc3QgYXJndiA9IGFyZ3MubWFwKGFyZyA9PiBhcmcuYmluZCh0aGlzKSk7XG4gICAgICAgICAgcmV0dXJuIGZuLmJvZHkoLi4uYXJndik7XG4gICAgICAgIH07XG4gICAgICAgIGFyZ0J1Zi5wdXNoKHZhbHVlKTtcbiAgICAgIH1cbiAgICB9XG4gICAgaWYgKG9wZW5pbmdQb3NpdGlvbiAhPT0gbnVsbCAmJiAhaXNDbG9zZWQpIHtcbiAgICAgIHRocm93IG5ldyBTeW50YXhFcnJvcihg5L2N572uICR7b3BlbmluZ1Bvc2l0aW9ufSDnmoTlt6bmi6zlj7fmsqHmnInpl63lkIhgKTtcbiAgICB9XG4gICAgaWYgKGZ1bkJ1Zi5sZW5ndGggPiAwKSB7XG4gICAgICBjb25zdCB7Zm4sIGFyZ3N9ID0gZnVuQnVmW2Z1bkJ1Zi5sZW5ndGggLSAxXTtcbiAgICAgIHRocm93IG5ldyBTeW50YXhFcnJvcihg5Ye95pWwJyR7Zm4ubmFtZX0n5Y+C5pWw5LiN6Laz77ya6ZyA6KaBICR7Zm4uYXJpdHl9IOS4quWPguaVsO+8jOW9k+WJjeWPquaciSAke2FyZ3MubGVuZ3RofSDkuKpgKTtcbiAgICB9XG4gICAgaWYgKGFyZ0J1Zi5sZW5ndGggIT09IDEpIHtcbiAgICAgIHRocm93IG5ldyBTeW50YXhFcnJvcihg6KGo6L6+5byP57uT5p6c5pWw6YeP6ZSZ6K+v77ya6aKE5pyfIDEg5Liq5YC877yM5a6e6ZmF5b6X5YiwICR7YXJnQnVmLmxlbmd0aH0g5LiqYCk7XG4gICAgfVxuICAgIHJldHVybiBhcmdCdWZbMF07XG4gIH1cblxuICAvKipcbiAgICog57yW6K+R6KGo6L6+5byP44CCXG4gICAqIEBwYXJhbSB7c3RyaW5nfSBzb3VyY2Ug5b6F6Kej5p6Q55qE6KGo6L6+5byP44CCXG4gICAqIEByZXR1cm5zIHtGdW5jdGlvbn0g6KGo6L6+5byP55qE6K6h566X57uT5p6c44CCXG4gICAqL1xuICBjb21waWxlKHNvdXJjZSkge1xuICAgIGNvbnN0IHRva2VuaXplciA9IG5ldyBUb2tlbml6ZXIoc291cmNlLCB0aGlzLiNmdW5jdGlvbnMpO1xuICAgIGlmICghdG9rZW5pemVyLmhhc05leHQoKSkgdGhyb3cgbmV3IFN5bnRheEVycm9yKCfooajovr7lvI/kuI3og73kuLrnqbonKTtcbiAgICBjb25zdCBmbiA9IHRoaXMuI2V4cHIodG9rZW5pemVyKTtcbiAgICByZXR1cm4gY3R4ID0+IGZuLmNhbGwoY3R4KTtcbiAgfVxufVxuIiwiaW1wb3J0IHt5aWVsZFRvVUl9IGZyb20gJy4vY29tbW9uLmpzJztcblxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG4vLyBDUkMzMiAvIERPUyDml7bpl7QgLyBaSVAzMlxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XG4vKiog5L2/55SoIFpJUDMyIFN0b3JlIOagvOW8j+WSjCBDUkMzMiDlsIbmlofku7bmnaHnm67nu4Too4XkuLogQmxvYuOAgiAqL1xuZXhwb3J0IGNsYXNzIFppcENvbXByZXNzb3Ige1xuICAvKiogQHR5cGUge251bWJlcn0gWklQMzIg5Y+v6KGo56S655qE5pyA5aSn5peg56ym5Y+35YC844CCICovXG4gICN6aXAzMk1heCA9IDB4RkZGRkZGRkY7XG4gIC8qKiBAdHlwZSB7bnVtYmVyfSBaSVAzMiDmlK/mjIHnmoTmnIDlpKfmlofku7bmnaHnm67mlbDjgIIgKi9cbiAgI21heEVudHJpZXMgPSA2NTUzNTtcbiAgLyoqIEB0eXBlIHtVaW50MzJBcnJheX0g55So5LqOIENSQzMyIOiuoeeul+eahOafpeaJvuihqOOAgiAqL1xuICAjY3JjVGFibGUgPSAoKCkgPT4ge1xuICAgIGNvbnN0IHRhYmxlID0gbmV3IFVpbnQzMkFycmF5KDI1Nik7XG4gICAgZm9yIChsZXQgbiA9IDA7IG4gPCAyNTY7IG4rKykge1xuICAgICAgbGV0IGMgPSBuO1xuICAgICAgZm9yIChsZXQgayA9IDA7IGsgPCA4OyBrKyspIHtcbiAgICAgICAgLy8gbm9pbnNwZWN0aW9uIEpTQml0d2lzZU9wZXJhdG9yVXNhZ2VcbiAgICAgICAgYyA9IChjICYgMSkgPyAoMHhFREI4ODMyMCBeIChjID4+PiAxKSkgOiAoYyA+Pj4gMSk7XG4gICAgICB9XG4gICAgICB0YWJsZVtuXSA9IGMgPj4+IDA7XG4gICAgfVxuICAgIHJldHVybiB0YWJsZTtcbiAgfSkoKTtcblxuICAvKiog5Yib5bu65bim5pyJ5oyH5a6a5ZCN56ew55qEIFpJUCDplJnor6/jgIJcbiAgICogQHBhcmFtIHtzdHJpbmd9IG5hbWUg6ZSZ6K+v5ZCN56ew44CCXG4gICAqIEBwYXJhbSB7c3RyaW5nfSBtZXNzYWdlIOmUmeivr+ivtOaYjuOAglxuICAgKiBAcmV0dXJucyB7RXJyb3J9IOmFjee9ruWlveeahOmUmeivr+WvueixoeOAglxuICAgKi9cbiAgI2NyZWF0ZUVycm9yKG5hbWUsIG1lc3NhZ2UpIHtcbiAgICBjb25zdCBlcnJvciA9IG5ldyBFcnJvcihtZXNzYWdlKTtcbiAgICBlcnJvci5uYW1lID0gbmFtZTtcbiAgICByZXR1cm4gZXJyb3I7XG4gIH1cblxuICAvKiog6K6h566X5paH5Lu25pWw5o2u55qEIENSQzMyIOagoemqjOWAvOOAglxuICAgKiBAcGFyYW0ge1VpbnQ4QXJyYXl9IGRhdGEg5paH5Lu25a2X6IqC5pWw5o2u44CCXG4gICAqIEByZXR1cm5zIHtudW1iZXJ9IOaXoOespuWPtyBDUkMzMiDlgLzjgIJcbiAgICovXG4gICNjcmMzMihkYXRhKSB7XG4gICAgbGV0IGNyYyA9IDB4RkZGRkZGRkY7XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBkYXRhLmxlbmd0aDsgaSsrKSB7XG4gICAgICBjcmMgPSB0aGlzLiNjcmNUYWJsZVsoY3JjIF4gZGF0YVtpXSkgJiAweEZGXSBeIChjcmMgPj4+IDgpO1xuICAgIH1cbiAgICByZXR1cm4gKGNyYyBeIDB4RkZGRkZGRkYpID4+PiAwO1xuICB9XG5cbiAgLyoqIOWwhuaXpeacn+i9rOaNouS4uiBaSVAg5L2/55So55qEIERPUyDml6XmnJ/lkozml7bpl7TlrZfmrrXjgIJcbiAgICogQHBhcmFtIHtEYXRlfSBkYXRlIOW+hee8lueggeaXpeacn+OAglxuICAgKiBAcmV0dXJucyB7e3RpbWU6IG51bWJlciwgZGF0ZTogbnVtYmVyfX0gWklQIERPUyDml7bpl7TkuI7ml6XmnJ/lgLzjgIJcbiAgICovXG4gICNnZXREb3NEYXRlVGltZShkYXRlKSB7XG4gICAgY29uc3QgeWVhciA9IE1hdGgubWF4KDE5ODAsIE1hdGgubWluKDIxMDcsIGRhdGUuZ2V0RnVsbFllYXIoKSkpO1xuICAgIGNvbnN0IG1vbnRoID0gZGF0ZS5nZXRNb250aCgpICsgMTtcbiAgICBjb25zdCBkYXkgPSBkYXRlLmdldERhdGUoKTtcbiAgICBjb25zdCBob3VycyA9IGRhdGUuZ2V0SG91cnMoKTtcbiAgICBjb25zdCBtaW51dGVzID0gZGF0ZS5nZXRNaW51dGVzKCk7XG4gICAgY29uc3Qgc2Vjb25kcyA9IE1hdGguZmxvb3IoZGF0ZS5nZXRTZWNvbmRzKCkgLyAyKTtcblxuICAgIGNvbnN0IHRpbWUgPSAoaG91cnMgPDwgMTEpIHwgKG1pbnV0ZXMgPDwgNSkgfCBzZWNvbmRzO1xuICAgIGNvbnN0IGRhdGVWYWwgPSAoKHllYXIgLSAxOTgwKSA8PCA5KSB8IChtb250aCA8PCA1KSB8IGRheTtcbiAgICByZXR1cm4ge3RpbWU6IHRpbWUsIGRhdGU6IGRhdGVWYWx9O1xuICB9XG5cbiAgLyoqIOWIm+W7uuWNleS4quaWh+S7tueahCBaSVAg5pys5Zyw5paH5Lu25aS05Y+K5Lit5aSu55uu5b2V5YWD5pWw5o2u44CCXG4gICAqIEBwYXJhbSB7WmlwRW50cnl9IGVudHJ5IOaWh+S7tuWQjeS4juaWh+S7tuaVsOaNruOAglxuICAgKiBAcGFyYW0ge251bWJlcn0gb2Zmc2V0IOacrOWcsOaWh+S7tuWktOWcqCBaSVAg5Lit55qE5YGP56e76YeP44CCXG4gICAqIEBwYXJhbSB7e3RpbWU6IG51bWJlciwgZGF0ZTogbnVtYmVyfX0gZG9zIERPUyDml7bpl7TkuI7ml6XmnJ/lrZfmrrXjgIJcbiAgICogQHBhcmFtIHtUZXh0RW5jb2Rlcn0gZW5jb2RlciBVVEYtOCDmlofku7blkI3nvJbnoIHlmajjgIJcbiAgICogQHJldHVybnMge3toZWFkZXI6IFVpbnQ4QXJyYXksIGRhdGE6IFVpbnQ4QXJyYXksIG5leHRPZmZzZXQ6IG51bWJlciwgY2VudHJhbEVudHJ5OiB7bmFtZUJ5dGVzOiBVaW50OEFycmF5LCBjcmM6IG51bWJlciwgc2l6ZTogbnVtYmVyLCBvZmZzZXQ6IG51bWJlciwgdGltZTogbnVtYmVyLCBkYXRlOiBudW1iZXJ9fX0g5pys5Zyw5paH5Lu25YaF5a655Y+K5ZCO57ut57Si5byV5L+h5oGv44CCXG4gICAqL1xuICAjY3JlYXRlTG9jYWxGaWxlKGVudHJ5LCBvZmZzZXQsIGRvcywgZW5jb2Rlcikge1xuICAgIGNvbnN0IG5hbWVCeXRlcyA9IGVuY29kZXIuZW5jb2RlKGVudHJ5Lm5hbWUpO1xuICAgIGlmIChuYW1lQnl0ZXMubGVuZ3RoID4gMHhGRkZGKSB7XG4gICAgICB0aHJvdyB0aGlzLiNjcmVhdGVFcnJvcignWmlwTGltaXRFcnJvcicsICdaSVAg5YaF5paH5Lu25ZCN6L+H6ZW/Jyk7XG4gICAgfVxuXG4gICAgY29uc3QgZGF0YSA9IGVudHJ5LmRhdGEgaW5zdGFuY2VvZiBVaW50OEFycmF5XG4gICAgICA/IGVudHJ5LmRhdGFcbiAgICAgIDogbmV3IFVpbnQ4QXJyYXkoZW50cnkuZGF0YSk7XG4gICAgaWYgKGRhdGEubGVuZ3RoID49IHRoaXMuI3ppcDMyTWF4KSB7XG4gICAgICB0aHJvdyB0aGlzLiNjcmVhdGVFcnJvcignWmlwTGltaXRFcnJvcicsICfljZXkuKrmlofku7botoXov4cgWklQMzIg5aSn5bCP6ZmQ5Yi2Jyk7XG4gICAgfVxuXG4gICAgbGV0IGNyYztcbiAgICB0cnkge1xuICAgICAgY3JjID0gdGhpcy4jY3JjMzIoZGF0YSk7XG4gICAgfSBjYXRjaCAoZSkge1xuICAgICAgdGhyb3cgdGhpcy4jY3JlYXRlRXJyb3IoJ1ppcEVycm9yJywgJ0NSQzMyIOiuoeeul+W8guW4uCcpO1xuICAgIH1cblxuICAgIGNvbnN0IGhlYWRlclNpemUgPSAzMCArIG5hbWVCeXRlcy5sZW5ndGg7XG4gICAgaWYgKG9mZnNldCArIGhlYWRlclNpemUgKyBkYXRhLmxlbmd0aCA+PSB0aGlzLiN6aXAzMk1heCkge1xuICAgICAgdGhyb3cgdGhpcy4jY3JlYXRlRXJyb3IoJ1ppcExpbWl0RXJyb3InLCAnWklQIOaAu+Wkp+Wwj+i2hei/hyBaSVAzMiDpmZDliLYnKTtcbiAgICB9XG5cbiAgICBjb25zdCBoZWFkZXIgPSBuZXcgVWludDhBcnJheShoZWFkZXJTaXplKTtcbiAgICBjb25zdCBkdiA9IG5ldyBEYXRhVmlldyhoZWFkZXIuYnVmZmVyKTtcbiAgICBkdi5zZXRVaW50MzIoMCwgMHgwNDAzNGI1MCwgdHJ1ZSk7IC8vIExvY2FsIEZpbGUgSGVhZGVyIOetvuWQjVxuICAgIGR2LnNldFVpbnQxNig0LCAyMCwgdHJ1ZSk7ICAgICAgICAgLy8gdmVyc2lvbiBuZWVkZWRcbiAgICBkdi5zZXRVaW50MTYoNiwgMHgwODAwLCB0cnVlKTsgICAgIC8vIFVURi04IOaWh+S7tuWQjVxuICAgIGR2LnNldFVpbnQxNig4LCAwLCB0cnVlKTsgICAgICAgICAgLy8gU3RvcmVcbiAgICBkdi5zZXRVaW50MTYoMTAsIGRvcy50aW1lLCB0cnVlKTtcbiAgICBkdi5zZXRVaW50MTYoMTIsIGRvcy5kYXRlLCB0cnVlKTtcbiAgICBkdi5zZXRVaW50MzIoMTQsIGNyYywgdHJ1ZSk7XG4gICAgZHYuc2V0VWludDMyKDE4LCBkYXRhLmxlbmd0aCwgdHJ1ZSk7XG4gICAgZHYuc2V0VWludDMyKDIyLCBkYXRhLmxlbmd0aCwgdHJ1ZSk7XG4gICAgZHYuc2V0VWludDE2KDI2LCBuYW1lQnl0ZXMubGVuZ3RoLCB0cnVlKTtcbiAgICBkdi5zZXRVaW50MTYoMjgsIDAsIHRydWUpOyAgICAgICAgIC8vIGV4dHJhIGxlbmd0aFxuICAgIGhlYWRlci5zZXQobmFtZUJ5dGVzLCAzMCk7XG5cbiAgICByZXR1cm4ge1xuICAgICAgaGVhZGVyOiBoZWFkZXIsXG4gICAgICBkYXRhOiBkYXRhLFxuICAgICAgbmV4dE9mZnNldDogb2Zmc2V0ICsgaGVhZGVyU2l6ZSArIGRhdGEubGVuZ3RoLFxuICAgICAgY2VudHJhbEVudHJ5OiB7XG4gICAgICAgIG5hbWVCeXRlczogbmFtZUJ5dGVzLFxuICAgICAgICBjcmM6IGNyYyxcbiAgICAgICAgc2l6ZTogZGF0YS5sZW5ndGgsXG4gICAgICAgIG9mZnNldDogb2Zmc2V0LFxuICAgICAgICB0aW1lOiBkb3MudGltZSxcbiAgICAgICAgZGF0ZTogZG9zLmRhdGVcbiAgICAgIH1cbiAgICB9O1xuICB9XG5cbiAgLyoqIOmhuuW6j+aehOW7uiBaSVAg5pys5Zyw5paH5Lu25Yy677yM5bm26YCQ6aG55oql5ZGK6L+b5bqm44CCXG4gICAqIEBwYXJhbSB7WmlwRW50cnlbXX0gZW50cmllcyBaSVAg5paH5Lu25p2h55uu44CCXG4gICAqIEBwYXJhbSB7VGV4dEVuY29kZXJ9IGVuY29kZXIgVVRGLTgg5paH5Lu25ZCN57yW56CB5Zmo44CCXG4gICAqIEBwYXJhbSB7e3RpbWU6IG51bWJlciwgZGF0ZTogbnVtYmVyfX0gZG9zIERPUyDml7bpl7TkuI7ml6XmnJ/lrZfmrrXjgIJcbiAgICogQHBhcmFtIHsocGVyY2VudDogbnVtYmVyKSA9PiB2b2lkfSBbb25Qcm9ncmVzc10g5Y+v6YCJ55qE6L+b5bqm5Zue6LCD44CCXG4gICAqIEByZXR1cm5zIHtQcm9taXNlPHtjaHVua3M6IFVpbnQ4QXJyYXlbXSwgY2VudHJhbDogQXJyYXk8e25hbWVCeXRlczogVWludDhBcnJheSwgY3JjOiBudW1iZXIsIHNpemU6IG51bWJlciwgb2Zmc2V0OiBudW1iZXIsIHRpbWU6IG51bWJlciwgZGF0ZTogbnVtYmVyfT4sIG9mZnNldDogbnVtYmVyfT59IOacrOWcsOaWh+S7tuWMuuaVsOaNruS4juebruW9leWFg+S/oeaBr+OAglxuICAgKi9cbiAgYXN5bmMgI2J1aWxkTG9jYWxGaWxlcyhlbnRyaWVzLCBlbmNvZGVyLCBkb3MsIG9uUHJvZ3Jlc3MpIHtcbiAgICBjb25zdCBjaHVua3MgPSBbXTtcbiAgICBjb25zdCBjZW50cmFsID0gW107XG4gICAgbGV0IG9mZnNldCA9IDA7XG5cbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IGVudHJpZXMubGVuZ3RoOyBpKyspIHtcbiAgICAgIGNvbnN0IGZpbGUgPSB0aGlzLiNjcmVhdGVMb2NhbEZpbGUoZW50cmllc1tpXSwgb2Zmc2V0LCBkb3MsIGVuY29kZXIpO1xuICAgICAgY2h1bmtzLnB1c2goZmlsZS5oZWFkZXIsIGZpbGUuZGF0YSk7XG4gICAgICBjZW50cmFsLnB1c2goZmlsZS5jZW50cmFsRW50cnkpO1xuICAgICAgb2Zmc2V0ID0gZmlsZS5uZXh0T2Zmc2V0O1xuXG4gICAgICBpZiAob25Qcm9ncmVzcykge1xuICAgICAgICBvblByb2dyZXNzKE1hdGguZmxvb3IoKChpICsgMSkgLyBlbnRyaWVzLmxlbmd0aCkgKiAxMDApKTtcbiAgICAgIH1cbiAgICAgIGlmIChpICUgNSA9PT0gMCkge1xuICAgICAgICBhd2FpdCB5aWVsZFRvVUkoKTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICByZXR1cm4ge2NodW5rczogY2h1bmtzLCBjZW50cmFsOiBjZW50cmFsLCBvZmZzZXQ6IG9mZnNldH07XG4gIH1cblxuICAvKiog5Li65LiA5Liq5paH5Lu25p2h55uu55Sf5oiQIFpJUCDkuK3lpK7nm67lvZXlpLTjgIJcbiAgICogQHBhcmFtIHt7bmFtZUJ5dGVzOiBVaW50OEFycmF5LCBjcmM6IG51bWJlciwgc2l6ZTogbnVtYmVyLCBvZmZzZXQ6IG51bWJlciwgdGltZTogbnVtYmVyLCBkYXRlOiBudW1iZXJ9fSBlbnRyeSDkuK3lpK7nm67lvZXmnaHnm67jgIJcbiAgICogQHJldHVybnMge1VpbnQ4QXJyYXl9IOS4reWkruebruW9leWktOWtl+iKguaVsOaNruOAglxuICAgKi9cbiAgI2NyZWF0ZUNlbnRyYWxEaXJlY3RvcnlIZWFkZXIoZW50cnkpIHtcbiAgICBjb25zdCBoZWFkZXIgPSBuZXcgVWludDhBcnJheSg0NiArIGVudHJ5Lm5hbWVCeXRlcy5sZW5ndGgpO1xuICAgIGNvbnN0IGR2ID0gbmV3IERhdGFWaWV3KGhlYWRlci5idWZmZXIpO1xuICAgIGR2LnNldFVpbnQzMigwLCAweDAyMDE0YjUwLCB0cnVlKTsgLy8gQ2VudHJhbCBEaXJlY3Rvcnkg562+5ZCNXG4gICAgZHYuc2V0VWludDE2KDQsIDIwLCB0cnVlKTsgICAgICAgICAvLyB2ZXJzaW9uIG1hZGUgYnlcbiAgICBkdi5zZXRVaW50MTYoNiwgMjAsIHRydWUpOyAgICAgICAgIC8vIHZlcnNpb24gbmVlZGVkXG4gICAgZHYuc2V0VWludDE2KDgsIDB4MDgwMCwgdHJ1ZSk7ICAgICAvLyBVVEYtOFxuICAgIGR2LnNldFVpbnQxNigxMCwgMCwgdHJ1ZSk7ICAgICAgICAgLy8gU3RvcmVcbiAgICBkdi5zZXRVaW50MTYoMTIsIGVudHJ5LnRpbWUsIHRydWUpO1xuICAgIGR2LnNldFVpbnQxNigxNCwgZW50cnkuZGF0ZSwgdHJ1ZSk7XG4gICAgZHYuc2V0VWludDMyKDE2LCBlbnRyeS5jcmMsIHRydWUpO1xuICAgIGR2LnNldFVpbnQzMigyMCwgZW50cnkuc2l6ZSwgdHJ1ZSk7XG4gICAgZHYuc2V0VWludDMyKDI0LCBlbnRyeS5zaXplLCB0cnVlKTtcbiAgICBkdi5zZXRVaW50MTYoMjgsIGVudHJ5Lm5hbWVCeXRlcy5sZW5ndGgsIHRydWUpO1xuICAgIGR2LnNldFVpbnQxNigzMCwgMCwgdHJ1ZSk7ICAgICAgICAgLy8gZXh0cmFcbiAgICBkdi5zZXRVaW50MTYoMzIsIDAsIHRydWUpOyAgICAgICAgIC8vIGNvbW1lbnRcbiAgICBkdi5zZXRVaW50MTYoMzQsIDAsIHRydWUpOyAgICAgICAgIC8vIGRpc2sgbnVtYmVyIHN0YXJ0XG4gICAgZHYuc2V0VWludDE2KDM2LCAwLCB0cnVlKTsgICAgICAgICAvLyBpbnRlcm5hbCBhdHRyc1xuICAgIGR2LnNldFVpbnQzMigzOCwgMCwgdHJ1ZSk7ICAgICAgICAgLy8gZXh0ZXJuYWwgYXR0cnNcbiAgICBkdi5zZXRVaW50MzIoNDIsIGVudHJ5Lm9mZnNldCwgdHJ1ZSk7IC8vIGxvY2FsIGhlYWRlciBvZmZzZXRcbiAgICBoZWFkZXIuc2V0KGVudHJ5Lm5hbWVCeXRlcywgNDYpO1xuICAgIHJldHVybiBoZWFkZXI7XG4gIH1cblxuICAvKiog55Sf5oiQ5Lit5aSu55uu5b2V5bm26L+95Yqg5YiwIFpJUCDmlbDmja7lnZfjgIJcbiAgICogQHBhcmFtIHtBcnJheTx7bmFtZUJ5dGVzOiBVaW50OEFycmF5LCBjcmM6IG51bWJlciwgc2l6ZTogbnVtYmVyLCBvZmZzZXQ6IG51bWJlciwgdGltZTogbnVtYmVyLCBkYXRlOiBudW1iZXJ9Pn0gY2VudHJhbCDkuK3lpK7nm67lvZXmnaHnm67liJfooajjgIJcbiAgICogQHBhcmFtIHtVaW50OEFycmF5W119IGNodW5rcyBaSVAg6L6T5Ye65pWw5o2u5Z2X44CCXG4gICAqIEBwYXJhbSB7bnVtYmVyfSBvZmZzZXQg5Lit5aSu55uu5b2V6LW35aeL5YGP56e76YeP44CCXG4gICAqIEByZXR1cm5zIHt7Y2RTdGFydDogbnVtYmVyLCBjZFNpemU6IG51bWJlciwgb2Zmc2V0OiBudW1iZXJ9fSDkuK3lpK7nm67lvZXovrnnlYzlj4ogWklQIOaWsOWBj+enu+mHj+OAglxuICAgKi9cbiAgI2J1aWxkQ2VudHJhbERpcmVjdG9yeShjZW50cmFsLCBjaHVua3MsIG9mZnNldCkge1xuICAgIGNvbnN0IGNkU3RhcnQgPSBvZmZzZXQ7XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBjZW50cmFsLmxlbmd0aDsgaSsrKSB7XG4gICAgICBjb25zdCBlbnRyeSA9IGNlbnRyYWxbaV07XG4gICAgICBjb25zdCBoZWFkZXJTaXplID0gNDYgKyBlbnRyeS5uYW1lQnl0ZXMubGVuZ3RoO1xuICAgICAgaWYgKG9mZnNldCArIGhlYWRlclNpemUgPj0gdGhpcy4jemlwMzJNYXgpIHtcbiAgICAgICAgdGhyb3cgdGhpcy4jY3JlYXRlRXJyb3IoJ1ppcExpbWl0RXJyb3InLCAnWklQIENlbnRyYWwgRGlyZWN0b3J5IOi2hei/hyBaSVAzMiDpmZDliLYnKTtcbiAgICAgIH1cbiAgICAgIGNodW5rcy5wdXNoKHRoaXMuI2NyZWF0ZUNlbnRyYWxEaXJlY3RvcnlIZWFkZXIoZW50cnkpKTtcbiAgICAgIG9mZnNldCArPSBoZWFkZXJTaXplO1xuICAgIH1cblxuICAgIGNvbnN0IGNkU2l6ZSA9IG9mZnNldCAtIGNkU3RhcnQ7XG4gICAgaWYgKGNlbnRyYWwubGVuZ3RoID4gdGhpcy4jbWF4RW50cmllcykge1xuICAgICAgdGhyb3cgdGhpcy4jY3JlYXRlRXJyb3IoJ1ppcExpbWl0RXJyb3InLCAnWklQIOadoeebruaVsOmHj+i2hei/hyBaSVAzMiDpmZDliLYnKTtcbiAgICB9XG4gICAgaWYgKGNkU3RhcnQgPj0gdGhpcy4jemlwMzJNYXggfHwgY2RTaXplID49IHRoaXMuI3ppcDMyTWF4KSB7XG4gICAgICB0aHJvdyB0aGlzLiNjcmVhdGVFcnJvcignWmlwTGltaXRFcnJvcicsICdaSVAgQ2VudHJhbCBEaXJlY3Rvcnkg6LaF6L+HIFpJUDMyIOmZkOWIticpO1xuICAgIH1cblxuICAgIHJldHVybiB7Y2RTdGFydDogY2RTdGFydCwgY2RTaXplOiBjZFNpemUsIG9mZnNldDogb2Zmc2V0fTtcbiAgfVxuXG4gIC8qKiDnlJ/miJAgWklQIOaWh+S7tuacq+WwvueahOS4reWkruebruW9lee7k+adn+iusOW9leOAglxuICAgKiBAcGFyYW0ge251bWJlcn0gZW50cnlDb3VudCDmlofku7bmnaHnm67mlbDph4/jgIJcbiAgICogQHBhcmFtIHtudW1iZXJ9IG9mZnNldCDnu5PmnZ/orrDlvZXlnKggWklQIOS4reeahOWBj+enu+mHj+OAglxuICAgKiBAcGFyYW0ge251bWJlcn0gY2RTdGFydCDkuK3lpK7nm67lvZXotbflp4vlgY/np7vph4/jgIJcbiAgICogQHBhcmFtIHtudW1iZXJ9IGNkU2l6ZSDkuK3lpK7nm67lvZXlrZfoioLmlbDjgIJcbiAgICogQHJldHVybnMge1VpbnQ4QXJyYXl9IOe7k+adn+iusOW9leWtl+iKguaVsOaNruOAglxuICAgKi9cbiAgI2NyZWF0ZUVuZE9mQ2VudHJhbERpcmVjdG9yeShlbnRyeUNvdW50LCBvZmZzZXQsIGNkU3RhcnQsIGNkU2l6ZSkge1xuICAgIGNvbnN0IGVvY2RTaXplID0gMjI7XG4gICAgaWYgKG9mZnNldCArIGVvY2RTaXplID49IHRoaXMuI3ppcDMyTWF4KSB7XG4gICAgICB0aHJvdyB0aGlzLiNjcmVhdGVFcnJvcignWmlwTGltaXRFcnJvcicsICdaSVAg5oC75aSn5bCP6LaF6L+HIFpJUDMyIOmZkOWIticpO1xuICAgIH1cblxuICAgIGNvbnN0IGVvY2QgPSBuZXcgVWludDhBcnJheShlb2NkU2l6ZSk7XG4gICAgY29uc3QgZHYgPSBuZXcgRGF0YVZpZXcoZW9jZC5idWZmZXIpO1xuICAgIGR2LnNldFVpbnQzMigwLCAweDA2MDU0YjUwLCB0cnVlKTsgICAgICAgLy8gRU9DRCDnrb7lkI1cbiAgICBkdi5zZXRVaW50MTYoNCwgMCwgdHJ1ZSk7ICAgICAgICAgICAgICAgIC8vIGRpc2sgbnVtYmVyXG4gICAgZHYuc2V0VWludDE2KDYsIDAsIHRydWUpOyAgICAgICAgICAgICAgICAvLyBDRCBkaXNrXG4gICAgZHYuc2V0VWludDE2KDgsIGVudHJ5Q291bnQsIHRydWUpOyAgICAgICAvLyBlbnRyaWVzIG9uIGRpc2tcbiAgICBkdi5zZXRVaW50MTYoMTAsIGVudHJ5Q291bnQsIHRydWUpOyAgICAgIC8vIHRvdGFsIGVudHJpZXNcbiAgICBkdi5zZXRVaW50MzIoMTIsIGNkU2l6ZSwgdHJ1ZSk7XG4gICAgZHYuc2V0VWludDMyKDE2LCBjZFN0YXJ0LCB0cnVlKTtcbiAgICBkdi5zZXRVaW50MTYoMjAsIDAsIHRydWUpOyAgICAgICAgICAgICAgIC8vIGNvbW1lbnQgbGVuZ3RoXG4gICAgcmV0dXJuIGVvY2Q7XG4gIH1cblxuICAvKiog55Sf5oiQIFpJUDMy77yIU3RvcmXvvIzkuI3ljovnvKnvvInmoLzlvI/nmoTmlofku7YgQmxvYuOAglxuICAgKiBAcGFyYW0ge1ppcEVudHJ5W119IGVudHJpZXMg6KaB5omT5YyF55qE5paH5Lu25p2h55uu44CCXG4gICAqIEBwYXJhbSB7KHBlcmNlbnQ6IG51bWJlcikgPT4gdm9pZH0gW29uUHJvZ3Jlc3NdIOWPr+mAieeahOaJk+WMhei/m+W6puWbnuiwg+OAglxuICAgKiBAcmV0dXJucyB7UHJvbWlzZTxCbG9iPn0g5a6M5pW0IFpJUCDmlofku7bjgIJcbiAgICovXG4gIGFzeW5jIGJ1aWxkKGVudHJpZXMsIG9uUHJvZ3Jlc3MpIHtcbiAgICBjb25zdCBlbmNvZGVyID0gbmV3IFRleHRFbmNvZGVyKCk7XG4gICAgY29uc3QgZG9zID0gdGhpcy4jZ2V0RG9zRGF0ZVRpbWUobmV3IERhdGUoKSk7XG4gICAgaWYgKGVudHJpZXMubGVuZ3RoID4gdGhpcy4jbWF4RW50cmllcykge1xuICAgICAgdGhyb3cgdGhpcy4jY3JlYXRlRXJyb3IoJ1ppcExpbWl0RXJyb3InLCAnWklQIOadoeebruaVsOmHj+i2hei/hyBaSVAzMiDpmZDliLbvvIg2NTUzNe+8iScpO1xuICAgIH1cblxuICAgIGNvbnN0IGxvY2FsRmlsZXMgPSBhd2FpdCB0aGlzLiNidWlsZExvY2FsRmlsZXMoZW50cmllcywgZW5jb2RlciwgZG9zLCBvblByb2dyZXNzKTtcbiAgICBjb25zdCBkaXJlY3RvcnkgPSB0aGlzLiNidWlsZENlbnRyYWxEaXJlY3RvcnkobG9jYWxGaWxlcy5jZW50cmFsLCBsb2NhbEZpbGVzLmNodW5rcywgbG9jYWxGaWxlcy5vZmZzZXQpO1xuICAgIGxvY2FsRmlsZXMuY2h1bmtzLnB1c2godGhpcy4jY3JlYXRlRW5kT2ZDZW50cmFsRGlyZWN0b3J5KFxuICAgICAgbG9jYWxGaWxlcy5jZW50cmFsLmxlbmd0aCxcbiAgICAgIGRpcmVjdG9yeS5vZmZzZXQsXG4gICAgICBkaXJlY3RvcnkuY2RTdGFydCxcbiAgICAgIGRpcmVjdG9yeS5jZFNpemVcbiAgICApKTtcblxuICAgIGlmIChvblByb2dyZXNzKSBvblByb2dyZXNzKDEwMCk7XG5cbiAgICByZXR1cm4gbmV3IEJsb2IobG9jYWxGaWxlcy5jaHVua3MsIHt0eXBlOiAnYXBwbGljYXRpb24vemlwJ30pO1xuICB9XG59XG4iLCIvLyBUaGUgbW9kdWxlIGNhY2hlXG52YXIgX193ZWJwYWNrX21vZHVsZV9jYWNoZV9fID0ge307XG5cbi8vIFRoZSByZXF1aXJlIGZ1bmN0aW9uXG5mdW5jdGlvbiBfX3dlYnBhY2tfcmVxdWlyZV9fKG1vZHVsZUlkKSB7XG5cdC8vIENoZWNrIGlmIG1vZHVsZSBpcyBpbiBjYWNoZVxuXHR2YXIgY2FjaGVkTW9kdWxlID0gX193ZWJwYWNrX21vZHVsZV9jYWNoZV9fW21vZHVsZUlkXTtcblx0aWYgKGNhY2hlZE1vZHVsZSAhPT0gdW5kZWZpbmVkKSB7XG5cdFx0cmV0dXJuIGNhY2hlZE1vZHVsZS5leHBvcnRzO1xuXHR9XG5cdC8vIENyZWF0ZSBhIG5ldyBtb2R1bGUgKGFuZCBwdXQgaXQgaW50byB0aGUgY2FjaGUpXG5cdHZhciBtb2R1bGUgPSBfX3dlYnBhY2tfbW9kdWxlX2NhY2hlX19bbW9kdWxlSWRdID0ge1xuXHRcdC8vIG5vIG1vZHVsZS5pZCBuZWVkZWRcblx0XHQvLyBubyBtb2R1bGUubG9hZGVkIG5lZWRlZFxuXHRcdGV4cG9ydHM6IHt9XG5cdH07XG5cblx0Ly8gRXhlY3V0ZSB0aGUgbW9kdWxlIGZ1bmN0aW9uXG5cdGlmICghKG1vZHVsZUlkIGluIF9fd2VicGFja19tb2R1bGVzX18pKSB7XG5cdFx0ZGVsZXRlIF9fd2VicGFja19tb2R1bGVfY2FjaGVfX1ttb2R1bGVJZF07XG5cdFx0dmFyIGUgPSBuZXcgRXJyb3IoXCJDYW5ub3QgZmluZCBtb2R1bGUgJ1wiICsgbW9kdWxlSWQgKyBcIidcIik7XG5cdFx0ZS5jb2RlID0gJ01PRFVMRV9OT1RfRk9VTkQnO1xuXHRcdHRocm93IGU7XG5cdH1cblx0X193ZWJwYWNrX21vZHVsZXNfX1ttb2R1bGVJZF0obW9kdWxlLCBtb2R1bGUuZXhwb3J0cywgX193ZWJwYWNrX3JlcXVpcmVfXyk7XG5cblx0Ly8gUmV0dXJuIHRoZSBleHBvcnRzIG9mIHRoZSBtb2R1bGVcblx0cmV0dXJuIG1vZHVsZS5leHBvcnRzO1xufVxuXG4iLCIvLyBkZWZpbmUgZ2V0dGVyL3ZhbHVlIGZ1bmN0aW9ucyBmb3IgaGFybW9ueSBleHBvcnRzXG5fX3dlYnBhY2tfcmVxdWlyZV9fLmQgPSAoZXhwb3J0cywgZGVmaW5pdGlvbikgPT4ge1xuXHRmb3IodmFyIGtleSBpbiBkZWZpbml0aW9uKSB7XG5cdFx0aWYoX193ZWJwYWNrX3JlcXVpcmVfXy5vKGRlZmluaXRpb24sIGtleSkgJiYgIV9fd2VicGFja19yZXF1aXJlX18ubyhleHBvcnRzLCBrZXkpKSB7XG5cdFx0XHRPYmplY3QuZGVmaW5lUHJvcGVydHkoZXhwb3J0cywga2V5LCB7IGVudW1lcmFibGU6IHRydWUsIGdldDogZGVmaW5pdGlvbltrZXldIH0pO1xuXHRcdH1cblx0fVxufTsiLCJfX3dlYnBhY2tfcmVxdWlyZV9fLm8gPSAob2JqLCBwcm9wKSA9PiAoT2JqZWN0LnByb3RvdHlwZS5oYXNPd25Qcm9wZXJ0eS5jYWxsKG9iaiwgcHJvcCkpOyIsIi8vIGRlZmluZSBfX2VzTW9kdWxlIG9uIGV4cG9ydHNcbl9fd2VicGFja19yZXF1aXJlX18uciA9IChleHBvcnRzKSA9PiAoT2JqZWN0LmRlZmluZVByb3BlcnRpZXMoZXhwb3J0cywgeyBbU3ltYm9sLnRvU3RyaW5nVGFnXTogeyB2YWx1ZTogJ01vZHVsZScgfSwgX19lc01vZHVsZTogeyB2YWx1ZTogdHJ1ZSB9IH0pKTsiLCJpbXBvcnQge2luaXR9IGZyb20gJy4vbW9kdWxlcy9pbml0aWFsaXplLmpzJztcblxuaWYgKGRvY3VtZW50LnJlYWR5U3RhdGUgPT09ICdsb2FkaW5nJykge1xuICBkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKCdET01Db250ZW50TG9hZGVkJywgaW5pdCwge29uY2U6IHRydWV9KTtcbn0gZWxzZSB7XG4gIGluaXQoKTtcbn1cbiJdLCJuYW1lcyI6W10sInNvdXJjZVJvb3QiOiIifQ==
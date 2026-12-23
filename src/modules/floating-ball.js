import {BALL_POS_KEY, BALL_SIZE} from '../config/constants.js';
import {lsGet, lsSet} from '../utils/common.js';

// ============================================================
// 悬浮球拖拽与位置记忆
// ============================================================
/** 管理可拖动悬浮球的位置、持久化及交互事件。 */
export class FloatingBall {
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

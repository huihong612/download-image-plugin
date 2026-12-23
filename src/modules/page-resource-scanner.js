import {yieldToUI} from '../utils/common.js';
import {addDiagnostic} from './state.js';
import {ResourceItem} from './resource-model.js';

// ============================================================
// 页面资源扫描
// ============================================================
/** 扫描当前文档并将有效、去重后的候选地址转换为资源模型。 */
export class PageResourceScanner {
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

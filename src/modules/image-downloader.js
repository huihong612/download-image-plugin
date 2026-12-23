import {FETCH_TIMEOUT, MAX_RETRIES} from '../config/constants.js';
import {state} from './state.js';

// ============================================================
// 下载
// ============================================================
/** 并发下载资源、识别图片格式并汇总任务结果。 */
export class ImageDownloader {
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

import {getOrigin, randomString, yieldToUI} from '../utils/common.js';
import {addDiagnostic, state} from './state.js';
import {ImageDownloader} from './image-downloader.js';
import {PageResourceScanner} from './page-resource-scanner.js';
import {RegexDeriver} from './regex-deriver.js';
import {ResourceCollection} from './resource-model.js';
import {ZipCompressor} from '../utils/zip-compressor.js';
import {MainPanelFooter, MainPanelHeader, MainPanelStatus, ResourceList} from './panel-components.js';

/** 协调资源扫描、选择、下载、打包及各面板子组件。 */
export class MainPanel {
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
        '已重新加载，资源池共 ' + this.#resources.count + ' 张图片。请点击正向匹配进行筛选。'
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

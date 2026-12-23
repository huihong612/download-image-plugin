import {SCRIPT_ID} from '../config/constants.js';
import {CSS_TEXT} from '../ui/styles.js';
import {FloatingBall} from './floating-ball.js';
import {MainPanel} from './main-panel.js';
import {ImageDownloader} from './image-downloader.js';

// ============================================================
// 初始化
// ============================================================
export function init() {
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

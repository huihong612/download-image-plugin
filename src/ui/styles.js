export const CSS_TEXT = `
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

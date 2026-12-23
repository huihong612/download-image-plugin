import {MAX_DIAGNOSTICS} from '../config/constants.js';

// ============================================================
// 全局状态
// ============================================================
export const state = {
  diagnostics: [],
  lastZipUrl: null
};

// ============================================================
// 诊断错误记录（写入 ZIP 内 error_log.txt）
// ============================================================
export function addDiagnostic(stage, type, extra) {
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

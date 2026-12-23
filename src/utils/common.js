// ============================================================
// 基础工具
// ============================================================
export function yieldToUI() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function getOrigin() {
  try {
    if (location.origin && location.origin !== 'null') return location.origin;
    return location.protocol + '//' + location.host;
  } catch (e) {
    return 'unknown';
  }
}

export function lsGet(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : v;
  } catch (e) {
    return fallback;
  }
}

export function lsSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    return false;
  }
}

export function randomString(len) {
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

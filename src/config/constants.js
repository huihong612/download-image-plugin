// ============================================================
// 常量
// ============================================================
export const SCRIPT_ID = 'manga-zip-helper';
export const REGEX_KEY_PREFIX = 'manga_zip_regex_';
export const BALL_POS_KEY = 'manga_zip_ball_pos';
export const SUPPORTED_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp', 'ico']);
export const IMAGE_SOURCE_TYPES = new Set([
  'img', 'css-inline', 'css', 'srcset', 'lazy-srcset', 'lazy-img', 'lazy'
]);
export const FETCH_TIMEOUT = 30000;
export const MAX_RETRIES = 2;
export const MAX_DIAGNOSTICS = 300;
export const BALL_SIZE = 52;

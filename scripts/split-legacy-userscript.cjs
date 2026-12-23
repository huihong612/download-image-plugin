const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const sourcePath = path.join(root, 'index.js');
const source = fs.readFileSync(sourcePath, 'utf8');
const lines = source.split(/\r?\n/);

function section(start, end) {
  return lines.slice(start - 1, end).join('\n') + '\n';
}

function exportDeclarations(content, names, kind) {
  for (const name of names) {
    const declaration = new RegExp(`^  ${kind} ${name}\\b`, 'm');
    if (!declaration.test(content)) {
      throw new Error(`Could not find ${kind} ${name} in the legacy source`);
    }
    content = content.replace(declaration, `  export ${kind} ${name}`);
  }
  return content;
}

function writeModule(relativePath, imports, start, end, exports = [], kind = 'class', extraExports = []) {
  let content = section(start, end);
  if (exports.length) content = exportDeclarations(content, exports, kind);
  if (extraExports.length) content = exportDeclarations(content, extraExports, 'const');
  const filePath = path.join(root, 'src', relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${imports}${imports ? '\n\n' : ''}${content}`, 'utf8');
}

writeModule('config/constants.js', '', 19, 32, [
  'SCRIPT_ID', 'REGEX_KEY_PREFIX', 'BALL_POS_KEY', 'SUPPORTED_EXTS',
  'IMAGE_SOURCE_TYPES', 'FETCH_TIMEOUT', 'MAX_RETRIES', 'MAX_DIAGNOSTICS', 'BALL_SIZE'
], 'const');

writeModule('utils/common.js', '', 34, 79,
    ['yieldToUI', 'getOrigin', 'lsGet', 'lsSet', 'randomString'], 'function');

writeModule('modules/state.js', "import { MAX_DIAGNOSTICS } from '../config/constants.js';", 81, 106,
    ['addDiagnostic'], 'function', ['state']);

writeModule('utils/expression-parser.js', '', 108, 330, ['Parser']);

writeModule('modules/resource-model.js', [
  "import { IMAGE_SOURCE_TYPES, SUPPORTED_EXTS } from '../config/constants.js';",
  "import { randomString } from '../utils/common.js';",
  "import { addDiagnostic } from './state.js';"
].join('\n'), 332, 756, ['ResourceItem', 'ResourceCollection']);

writeModule('modules/page-resource-scanner.js', [
  "import { yieldToUI } from '../utils/common.js';",
  "import { addDiagnostic } from './state.js';",
  "import { ResourceItem } from './resource-model.js';"
].join('\n'), 758, 918, ['PageResourceScanner']);

writeModule('modules/regex-deriver.js', '', 920, 1087, ['RegexDeriver']);

writeModule('modules/zip-compressor.js', "import { yieldToUI } from '../utils/common.js';",
    1090, 1352, ['ZipCompressor']);

writeModule('modules/image-downloader.js', [
  "import { FETCH_TIMEOUT, MAX_RETRIES } from '../config/constants.js';",
  "import { state } from './state.js';"
].join('\n'), 1354, 1566, ['ImageDownloader']);

writeModule('modules/floating-ball.js', [
  "import { BALL_POS_KEY, BALL_SIZE } from '../config/constants.js';",
  "import { lsGet, lsSet } from '../utils/common.js';"
].join('\n'), 1568, 1808, ['FloatingBall']);

writeModule('modules/panel-components.js', [
  "import { REGEX_KEY_PREFIX } from '../config/constants.js';",
  "import { getOrigin, lsGet } from '../utils/common.js';",
  "import { Parser } from '../utils/expression-parser.js';"
].join('\n'), 1810, 2292,
    ['MainPanelStatus', 'MainPanelFooter', 'MainPanelHeader', 'ResourceList']);

writeModule('modules/main-panel.js', [
  "import { getOrigin, randomString, yieldToUI } from '../utils/common.js';",
  "import { addDiagnostic, state } from './state.js';",
  "import { ImageDownloader } from './image-downloader.js';",
  "import { PageResourceScanner } from './page-resource-scanner.js';",
  "import { RegexDeriver } from './regex-deriver.js';",
  "import { ResourceCollection } from './resource-model.js';",
  "import { ZipCompressor } from './zip-compressor.js';",
  "import { MainPanelFooter, MainPanelHeader, MainPanelStatus, ResourceList } from './panel-components.js';"
].join('\n'), 2294, 2744, ['MainPanel']);

writeModule('ui/styles.js', '', 2746, 2897, ['CSS_TEXT'], 'const');

writeModule('modules/initialize.js', [
  "import { SCRIPT_ID } from '../config/constants.js';",
  "import { CSS_TEXT } from '../ui/styles.js';",
  "import { FloatingBall } from './floating-ball.js';",
  "import { MainPanel } from './main-panel.js';",
  "import { ImageDownloader } from './image-downloader.js';"
].join('\n'), 2899, 2928, ['init'], 'function');

const entryPath = path.join(root, 'src', 'index.js');
fs.mkdirSync(path.dirname(entryPath), { recursive: true });
fs.writeFileSync(entryPath,
    "import { init } from './modules/initialize.js';\n\n" + section(2930, 2934), 'utf8');

console.log('Split legacy userscript into 14 ES module files.');
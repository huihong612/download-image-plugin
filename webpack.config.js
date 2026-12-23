const path = require('node:path');
const webpack = require('webpack');
const MinimizerPlugin = require('minimizer-webpack-plugin');

const userscriptMetadata = [
  '// ==UserScript==',
  '// @name         漫画图片批量提取打包',
  '// @namespace    https://example.local/manga-zip-helper',
  '// @version      2.4.0',
  '// @description  手动采集当前页面已加载图片，正则筛选，批量下载并打包为包含 error_log.txt 的 ZIP（ZIP32/Store/CRC32 手写实现）',
  '// @author       -',
  '// @match        *://*/*',
  '// @grant        none',
  '// @run-at       document-idle',
  '// @noframes',
  '// @license      MIT',
  '// @downloadURL https://update.greasyfork.org/scripts/611632/%E6%BC%AB%E7%94%BB%E5%9B%BE%E7%89%87%E6%89%B9%E9%87%8F%E6%8F%90%E5%8F%96%E6%89%93%E5%8C%85.user.js',
  '// @updateURL https://update.greasyfork.org/scripts/611632/%E6%BC%AB%E7%94%BB%E5%9B%BE%E7%89%87%E6%89%B9%E9%87%8F%E6%8F%90%E5%8F%96%E6%89%93%E5%8C%85.meta.js',
  '// ==/UserScript=='
].join('\n');

module.exports = (_env, argv) => {
  const isDevelopment = argv.mode === 'development';

  return {
    mode: isDevelopment ? 'development' : 'production',
    entry: './src/index.js',
    target: 'web',
    devtool: isDevelopment ? 'inline-source-map' : false,
    output: {
      path: path.resolve(__dirname, 'dist'),
      filename: 'userscript.js',
      iife: true,
      clean: true
    },
    optimization: {
      minimize: !isDevelopment,
      minimizer: [
        new MinimizerPlugin({
          minify: {
            implementation: MinimizerPlugin.terserMinify,
            options: {
              format: {
                comments: /^\s*(?:@|==)/
              }
            }
          },
          extractComments: false
        })
      ]
    },
    plugins: [
      new webpack.BannerPlugin({
        banner: userscriptMetadata,
        raw: true,
        entryOnly: true
      })
    ]
  };
};
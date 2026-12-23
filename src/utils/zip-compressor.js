import {yieldToUI} from './common.js';

// ============================================================
// CRC32 / DOS 时间 / ZIP32
// ============================================================
/** 使用 ZIP32 Store 格式和 CRC32 将文件条目组装为 Blob。 */
export class ZipCompressor {
  /** @type {number} ZIP32 可表示的最大无符号值。 */
  #zip32Max = 0xFFFFFFFF;
  /** @type {number} ZIP32 支持的最大文件条目数。 */
  #maxEntries = 65535;
  /** @type {Uint32Array} 用于 CRC32 计算的查找表。 */
  #crcTable = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        // noinspection JSBitwiseOperatorUsage
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[n] = c >>> 0;
    }
    return table;
  })();

  /** 创建带有指定名称的 ZIP 错误。
   * @param {string} name 错误名称。
   * @param {string} message 错误说明。
   * @returns {Error} 配置好的错误对象。
   */
  #createError(name, message) {
    const error = new Error(message);
    error.name = name;
    return error;
  }

  /** 计算文件数据的 CRC32 校验值。
   * @param {Uint8Array} data 文件字节数据。
   * @returns {number} 无符号 CRC32 值。
   */
  #crc32(data) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < data.length; i++) {
      crc = this.#crcTable[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  /** 将日期转换为 ZIP 使用的 DOS 日期和时间字段。
   * @param {Date} date 待编码日期。
   * @returns {{time: number, date: number}} ZIP DOS 时间与日期值。
   */
  #getDosDateTime(date) {
    const year = Math.max(1980, Math.min(2107, date.getFullYear()));
    const month = date.getMonth() + 1;
    const day = date.getDate();
    const hours = date.getHours();
    const minutes = date.getMinutes();
    const seconds = Math.floor(date.getSeconds() / 2);

    const time = (hours << 11) | (minutes << 5) | seconds;
    const dateVal = ((year - 1980) << 9) | (month << 5) | day;
    return {time: time, date: dateVal};
  }

  /** 创建单个文件的 ZIP 本地文件头及中央目录元数据。
   * @param {ZipEntry} entry 文件名与文件数据。
   * @param {number} offset 本地文件头在 ZIP 中的偏移量。
   * @param {{time: number, date: number}} dos DOS 时间与日期字段。
   * @param {TextEncoder} encoder UTF-8 文件名编码器。
   * @returns {{header: Uint8Array, data: Uint8Array, nextOffset: number, centralEntry: {nameBytes: Uint8Array, crc: number, size: number, offset: number, time: number, date: number}}} 本地文件内容及后续索引信息。
   */
  #createLocalFile(entry, offset, dos, encoder) {
    const nameBytes = encoder.encode(entry.name);
    if (nameBytes.length > 0xFFFF) {
      throw this.#createError('ZipLimitError', 'ZIP 内文件名过长');
    }

    const data = entry.data instanceof Uint8Array
      ? entry.data
      : new Uint8Array(entry.data);
    if (data.length >= this.#zip32Max) {
      throw this.#createError('ZipLimitError', '单个文件超过 ZIP32 大小限制');
    }

    let crc;
    try {
      crc = this.#crc32(data);
    } catch (e) {
      throw this.#createError('ZipError', 'CRC32 计算异常');
    }

    const headerSize = 30 + nameBytes.length;
    if (offset + headerSize + data.length >= this.#zip32Max) {
      throw this.#createError('ZipLimitError', 'ZIP 总大小超过 ZIP32 限制');
    }

    const header = new Uint8Array(headerSize);
    const dv = new DataView(header.buffer);
    dv.setUint32(0, 0x04034b50, true); // Local File Header 签名
    dv.setUint16(4, 20, true);         // version needed
    dv.setUint16(6, 0x0800, true);     // UTF-8 文件名
    dv.setUint16(8, 0, true);          // Store
    dv.setUint16(10, dos.time, true);
    dv.setUint16(12, dos.date, true);
    dv.setUint32(14, crc, true);
    dv.setUint32(18, data.length, true);
    dv.setUint32(22, data.length, true);
    dv.setUint16(26, nameBytes.length, true);
    dv.setUint16(28, 0, true);         // extra length
    header.set(nameBytes, 30);

    return {
      header: header,
      data: data,
      nextOffset: offset + headerSize + data.length,
      centralEntry: {
        nameBytes: nameBytes,
        crc: crc,
        size: data.length,
        offset: offset,
        time: dos.time,
        date: dos.date
      }
    };
  }

  /** 顺序构建 ZIP 本地文件区，并逐项报告进度。
   * @param {ZipEntry[]} entries ZIP 文件条目。
   * @param {TextEncoder} encoder UTF-8 文件名编码器。
   * @param {{time: number, date: number}} dos DOS 时间与日期字段。
   * @param {(percent: number) => void} [onProgress] 可选的进度回调。
   * @returns {Promise<{chunks: Uint8Array[], central: Array<{nameBytes: Uint8Array, crc: number, size: number, offset: number, time: number, date: number}>, offset: number}>} 本地文件区数据与目录元信息。
   */
  async #buildLocalFiles(entries, encoder, dos, onProgress) {
    const chunks = [];
    const central = [];
    let offset = 0;

    for (let i = 0; i < entries.length; i++) {
      const file = this.#createLocalFile(entries[i], offset, dos, encoder);
      chunks.push(file.header, file.data);
      central.push(file.centralEntry);
      offset = file.nextOffset;

      if (onProgress) {
        onProgress(Math.floor(((i + 1) / entries.length) * 100));
      }
      if (i % 5 === 0) {
        await yieldToUI();
      }
    }

    return {chunks: chunks, central: central, offset: offset};
  }

  /** 为一个文件条目生成 ZIP 中央目录头。
   * @param {{nameBytes: Uint8Array, crc: number, size: number, offset: number, time: number, date: number}} entry 中央目录条目。
   * @returns {Uint8Array} 中央目录头字节数据。
   */
  #createCentralDirectoryHeader(entry) {
    const header = new Uint8Array(46 + entry.nameBytes.length);
    const dv = new DataView(header.buffer);
    dv.setUint32(0, 0x02014b50, true); // Central Directory 签名
    dv.setUint16(4, 20, true);         // version made by
    dv.setUint16(6, 20, true);         // version needed
    dv.setUint16(8, 0x0800, true);     // UTF-8
    dv.setUint16(10, 0, true);         // Store
    dv.setUint16(12, entry.time, true);
    dv.setUint16(14, entry.date, true);
    dv.setUint32(16, entry.crc, true);
    dv.setUint32(20, entry.size, true);
    dv.setUint32(24, entry.size, true);
    dv.setUint16(28, entry.nameBytes.length, true);
    dv.setUint16(30, 0, true);         // extra
    dv.setUint16(32, 0, true);         // comment
    dv.setUint16(34, 0, true);         // disk number start
    dv.setUint16(36, 0, true);         // internal attrs
    dv.setUint32(38, 0, true);         // external attrs
    dv.setUint32(42, entry.offset, true); // local header offset
    header.set(entry.nameBytes, 46);
    return header;
  }

  /** 生成中央目录并追加到 ZIP 数据块。
   * @param {Array<{nameBytes: Uint8Array, crc: number, size: number, offset: number, time: number, date: number}>} central 中央目录条目列表。
   * @param {Uint8Array[]} chunks ZIP 输出数据块。
   * @param {number} offset 中央目录起始偏移量。
   * @returns {{cdStart: number, cdSize: number, offset: number}} 中央目录边界及 ZIP 新偏移量。
   */
  #buildCentralDirectory(central, chunks, offset) {
    const cdStart = offset;
    for (let i = 0; i < central.length; i++) {
      const entry = central[i];
      const headerSize = 46 + entry.nameBytes.length;
      if (offset + headerSize >= this.#zip32Max) {
        throw this.#createError('ZipLimitError', 'ZIP Central Directory 超过 ZIP32 限制');
      }
      chunks.push(this.#createCentralDirectoryHeader(entry));
      offset += headerSize;
    }

    const cdSize = offset - cdStart;
    if (central.length > this.#maxEntries) {
      throw this.#createError('ZipLimitError', 'ZIP 条目数量超过 ZIP32 限制');
    }
    if (cdStart >= this.#zip32Max || cdSize >= this.#zip32Max) {
      throw this.#createError('ZipLimitError', 'ZIP Central Directory 超过 ZIP32 限制');
    }

    return {cdStart: cdStart, cdSize: cdSize, offset: offset};
  }

  /** 生成 ZIP 文件末尾的中央目录结束记录。
   * @param {number} entryCount 文件条目数量。
   * @param {number} offset 结束记录在 ZIP 中的偏移量。
   * @param {number} cdStart 中央目录起始偏移量。
   * @param {number} cdSize 中央目录字节数。
   * @returns {Uint8Array} 结束记录字节数据。
   */
  #createEndOfCentralDirectory(entryCount, offset, cdStart, cdSize) {
    const eocdSize = 22;
    if (offset + eocdSize >= this.#zip32Max) {
      throw this.#createError('ZipLimitError', 'ZIP 总大小超过 ZIP32 限制');
    }

    const eocd = new Uint8Array(eocdSize);
    const dv = new DataView(eocd.buffer);
    dv.setUint32(0, 0x06054b50, true);       // EOCD 签名
    dv.setUint16(4, 0, true);                // disk number
    dv.setUint16(6, 0, true);                // CD disk
    dv.setUint16(8, entryCount, true);       // entries on disk
    dv.setUint16(10, entryCount, true);      // total entries
    dv.setUint32(12, cdSize, true);
    dv.setUint32(16, cdStart, true);
    dv.setUint16(20, 0, true);               // comment length
    return eocd;
  }

  /** 生成 ZIP32（Store，不压缩）格式的文件 Blob。
   * @param {ZipEntry[]} entries 要打包的文件条目。
   * @param {(percent: number) => void} [onProgress] 可选的打包进度回调。
   * @returns {Promise<Blob>} 完整 ZIP 文件。
   */
  async build(entries, onProgress) {
    const encoder = new TextEncoder();
    const dos = this.#getDosDateTime(new Date());
    if (entries.length > this.#maxEntries) {
      throw this.#createError('ZipLimitError', 'ZIP 条目数量超过 ZIP32 限制（65535）');
    }

    const localFiles = await this.#buildLocalFiles(entries, encoder, dos, onProgress);
    const directory = this.#buildCentralDirectory(localFiles.central, localFiles.chunks, localFiles.offset);
    localFiles.chunks.push(this.#createEndOfCentralDirectory(
      localFiles.central.length,
      directory.offset,
      directory.cdStart,
      directory.cdSize
    ));

    if (onProgress) onProgress(100);

    return new Blob(localFiles.chunks, {type: 'application/zip'});
  }
}

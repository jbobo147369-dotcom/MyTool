/**
 * 数据处理子界面特有核心功能模块（src/pages/sub-data-processor/data-processor-feature.js）
 * - 支持：删除空格、HEX转ASCII、ASCII转HEX、转为大写、转为小写
 * - 支持多格式 HEX 解析（空格/逗号/冒号/横杠分隔、0x/\x 前缀、连续十六进制串）
 * - 支持 HEX 输出分隔样式（空格 / 无分隔 / 0x前缀）、空格删除模式、按行处理模式
 * - 处理历史本地持久化 + 分栏比例/高度偏好持久化
 */
(function initDataProcessorFeature(global) {
  const HISTORY_STORAGE_KEY = 'mytool.sub-data-processor.history.v1';
  const SPLIT_RATIO_STORAGE_KEY = 'mytool.sub-data-processor.split-ratio.v1';
  const IO_HEIGHT_STORAGE_KEY = 'mytool.sub-data-processor.io-height.v3';
  const DEFAULT_SPLIT_RATIO = 0.5;
  const DEFAULT_IO_HEIGHT = null;
  const MAX_HISTORY_ITEMS = 60;

  const textEncoder = new TextEncoder();
  const utf8FatalDecoder = new TextDecoder('utf-8', { fatal: true });

  // =========================================================================
  // 字节与编解码辅助函数
  // =========================================================================

  function getUtf8ByteLength(text) {
    return textEncoder.encode(String(text ?? '')).length;
  }

  function decodeBytes(bytes) {
    const uint8 = new Uint8Array(bytes);
    try {
      return {
        text: utf8FatalDecoder.decode(uint8),
        encoding: 'UTF-8/ASCII',
      };
    } catch (_err) {
      // 非标准 UTF-8 字节序列时，按单字节逐一映射，避免丢失原始字节信息
      let fallback = '';
      for (let i = 0; i < uint8.length; i += 1) {
        fallback += String.fromCharCode(uint8[i]);
      }
      return {
        text: fallback,
        encoding: 'RAW-BYTE',
      };
    }
  }

  /**
   * 将任意常见格式的十六进制文本解析为字节数组
   * 支持示例：
   *   - "48 65 6C 6C 6F"
   *   - "48656C6C6F"
   *   - "0x48, 0x65, 0x6C"
   *   - "\\x48\\x65\\x6C"
   *   - "48:65:6C" / "48-65-6C"
   */
  function parseHexToBytes(rawInput) {
    const raw = String(rawInput ?? '').trim();
    if (!raw) {
      return [];
    }

    // 统一将 \x 转换为带空格的 0x，便于后续分段处理
    const normalized = raw.replace(/\\x/gi, ' 0x');
    const segments = normalized.split(/[\s,;:|_-]+/).filter(Boolean);
    const bytes = [];

    for (const seg of segments) {
      const hasPrefix = /^0[xX]/.test(seg);
      const body = hasPrefix ? seg.slice(2) : seg;

      if (!body) {
        throw new Error(`无效的十六进制片段：${seg}`);
      }

      const invalidMatch = body.match(/[^0-9a-fA-F]/);
      if (invalidMatch) {
        throw new Error(`包含无效的十六进制字符「${invalidMatch[0]}」`);
      }

      if (body.length === 1) {
        if (hasPrefix) {
          bytes.push(parseInt(body, 16));
          continue;
        }
        throw new Error(`十六进制长度必须为偶数（发现单字符片段：${seg}）`);
      }

      if (body.length % 2 !== 0) {
        throw new Error(`十六进制长度必须为偶数（片段「${seg}」长度为 ${body.length}）`);
      }

      for (let i = 0; i < body.length; i += 2) {
        bytes.push(parseInt(body.slice(i, i + 2), 16));
      }
    }

    return bytes;
  }

  function formatBytesAsHex(uint8Bytes, separatorMode = 'space') {
    if (!uint8Bytes || uint8Bytes.length === 0) return '';
    const hexList = [];
    for (let i = 0; i < uint8Bytes.length; i += 1) {
      const h = uint8Bytes[i].toString(16).toUpperCase().padStart(2, '0');
      hexList.push(separatorMode === '0x' ? `0x${h}` : h);
    }

    if (separatorMode === 'none') {
      return hexList.join('');
    }
    return hexList.join(' ');
  }

  // =========================================================================
  // 核心数据处理函数
  // =========================================================================

  /**
   * 1. 删除空格
   * @param {string} input
   * @param {{ spaceMode?: 'spaces' | 'all' }} options
   *   - 'spaces': 删除空格、Tab、全角空格、不换行空格，保留换行符
   *   - 'all': 删除包括换行在内的全部空白字符
   */
  function removeSpaces(input, options = {}) {
    const text = String(input ?? '');
    const spaceMode = options.spaceMode === 'all' ? 'all' : 'spaces';
    const output =
      spaceMode === 'all'
        ? text.replace(/[\s\u00A0\u3000]+/g, '')
        : text.replace(/[ \t\f\v\u00A0\u3000]+/g, '');
    const removedCount = text.length - output.length;

    return {
      ok: true,
      output,
      meta: `已删除 ${removedCount} 个${spaceMode === 'all' ? '空白字符' : '空格'}`,
    };
  }

  /**
   * 2. HEX 转 ASCII（默认按行处理，支持多行逐行独立解码）
   * @param {string} input
   * @param {{ lineByLine?: boolean }} options
   */
  function hexToAscii(input, options = {}) {
    const text = String(input ?? '');
    const lineByLine = options.lineByLine !== false;

    if (!text.trim()) {
      return { ok: true, output: '', meta: '0 字节' };
    }

    if (!lineByLine) {
      const bytes = parseHexToBytes(text);
      const decoded = decodeBytes(bytes);
      return {
        ok: true,
        output: decoded.text,
        meta: `已解码 ${bytes.length} 字节`,
      };
    }

    const lines = text.split(/\r?\n/);
    const isMultiLine = lines.length > 1;
    let totalBytes = 0;
    const outLines = lines.map((line, idx) => {
      if (!line.trim()) return '';
      try {
        const bytes = parseHexToBytes(line);
        totalBytes += bytes.length;
        return decodeBytes(bytes).text;
      } catch (err) {
        throw new Error(isMultiLine ? `第 ${idx + 1} 行：${err.message}` : err.message);
      }
    });

    return {
      ok: true,
      output: outLines.join('\n'),
      meta: isMultiLine ? `按行解码 ${totalBytes} 字节` : `已解码 ${totalBytes} 字节`,
    };
  }

  /**
   * 3. ASCII 转 HEX（默认按行处理，支持多行逐行独立编码）
   * @param {string} input
   * @param {{ hexSeparator?: 'space' | 'none' | '0x', lineByLine?: boolean }} options
   */
  function asciiToHex(input, options = {}) {
    const text = String(input ?? '');
    const separator = options.hexSeparator || 'space';
    const lineByLine = options.lineByLine !== false;

    if (!text) {
      return { ok: true, output: '', meta: '0 字节' };
    }

    if (!lineByLine) {
      const bytes = textEncoder.encode(text);
      return {
        ok: true,
        output: formatBytesAsHex(bytes, separator),
        meta: `已编码 ${bytes.length} 字节`,
      };
    }

    const lines = text.split(/\r?\n/);
    const isMultiLine = lines.length > 1;
    let totalBytes = 0;
    const outLines = lines.map((line) => {
      if (!line) return '';
      const bytes = textEncoder.encode(line);
      totalBytes += bytes.length;
      return formatBytesAsHex(bytes, separator);
    });

    return {
      ok: true,
      output: outLines.join('\n'),
      meta: isMultiLine ? `按行编码 ${totalBytes} 字节` : `已编码 ${totalBytes} 字节`,
    };
  }

  /**
   * 4. 转为大写
   */
  function toUpperCase(input) {
    const text = String(input ?? '');
    const output = text.toUpperCase();
    return {
      ok: true,
      output,
      meta: `已转换为大写（${output.length} 字符）`,
    };
  }

  /**
   * 5. 转为小写
   */
  function toLowerCase(input) {
    const text = String(input ?? '');
    const output = text.toLowerCase();
    return {
      ok: true,
      output,
      meta: `已转换为小写（${output.length} 字符）`,
    };
  }

  const OPERATION_META = {
    'remove-spaces': { label: '删除空格', run: removeSpaces },
    'hex-to-ascii': { label: 'HEX转ASCII', run: hexToAscii },
    'ascii-to-hex': { label: 'ASCII转HEX', run: asciiToHex },
    'to-upper': { label: '转为大写', run: toUpperCase },
    'to-lower': { label: '转为小写', run: toLowerCase },
  };

  function runOperation(opId, input, options = {}) {
    const spec = OPERATION_META[opId];
    if (!spec) {
      return { ok: false, error: `未知处理操作：${opId}` };
    }
    try {
      const result = spec.run(input, options);
      return {
        ...result,
        opId,
        label: spec.label,
      };
    } catch (err) {
      return {
        ok: false,
        opId,
        label: spec.label,
        error: err && err.message ? err.message : '数据处理失败',
      };
    }
  }

  function getTextStats(text) {
    const str = String(text ?? '');
    const chars = str.length;
    const bytes = getUtf8ByteLength(str);
    const lines = str ? str.split(/\r?\n/).length : 0;
    return { chars, bytes, lines };
  }

  // =========================================================================
  // 历史记录与界面偏好持久化
  // =========================================================================

  function loadHistory() {
    if (!global.CommonFeatures || !global.CommonFeatures.storage) return [];
    const list = global.CommonFeatures.storage.readJson(HISTORY_STORAGE_KEY, []);
    return Array.isArray(list) ? list : [];
  }

  function saveHistory(list) {
    const trimmed = Array.isArray(list) ? list.slice(0, MAX_HISTORY_ITEMS) : [];
    if (global.CommonFeatures && global.CommonFeatures.storage) {
      global.CommonFeatures.storage.writeJson(HISTORY_STORAGE_KEY, trimmed);
    }
    return trimmed;
  }

  function appendHistory(list, entry) {
    const now = new Date();
    const time = now.toLocaleTimeString('zh-CN', { hour12: false });
    const nextItem = {
      id: `dp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      opId: entry.opId || '',
      label: entry.label || '数据处理',
      input: String(entry.input ?? ''),
      output: String(entry.output ?? ''),
      meta: entry.meta || '',
      time,
    };

    const current = Array.isArray(list) ? list : [];
    if (
      current.length > 0 &&
      current[0].opId === nextItem.opId &&
      current[0].input === nextItem.input &&
      current[0].output === nextItem.output
    ) {
      return current;
    }

    return saveHistory([nextItem, ...current]);
  }

  function loadSplitRatio() {
    if (!global.CommonFeatures || !global.CommonFeatures.storage) return DEFAULT_SPLIT_RATIO;
    const val = Number(
      global.CommonFeatures.storage.readJson(SPLIT_RATIO_STORAGE_KEY, DEFAULT_SPLIT_RATIO)
    );
    if (!Number.isFinite(val)) return DEFAULT_SPLIT_RATIO;
    return Math.max(0.25, Math.min(0.75, val));
  }

  function saveSplitRatio(ratio) {
    const clamped = Math.max(0.25, Math.min(0.75, Number(ratio) || DEFAULT_SPLIT_RATIO));
    if (global.CommonFeatures && global.CommonFeatures.storage) {
      global.CommonFeatures.storage.writeJson(SPLIT_RATIO_STORAGE_KEY, clamped);
    }
    return clamped;
  }

  function loadIoHeight() {
    if (!global.CommonFeatures || !global.CommonFeatures.storage) return DEFAULT_IO_HEIGHT;
    const saved = global.CommonFeatures.storage.readJson(IO_HEIGHT_STORAGE_KEY, DEFAULT_IO_HEIGHT);
    if (saved === null || saved === undefined) return DEFAULT_IO_HEIGHT;
    const val = Number(saved);
    if (!Number.isFinite(val)) return DEFAULT_IO_HEIGHT;
    return Math.max(110, Math.min(900, Math.round(val)));
  }

  function saveIoHeight(heightPx) {
    if (heightPx === null || heightPx === undefined) {
      if (global.CommonFeatures && global.CommonFeatures.storage) {
        global.CommonFeatures.storage.writeJson(IO_HEIGHT_STORAGE_KEY, null);
      }
      return null;
    }
    const clamped = Math.max(110, Math.min(900, Math.round(Number(heightPx) || 240)));
    if (global.CommonFeatures && global.CommonFeatures.storage) {
      global.CommonFeatures.storage.writeJson(IO_HEIGHT_STORAGE_KEY, clamped);
    }
    return clamped;
  }

  const exported = {
    removeSpaces,
    hexToAscii,
    asciiToHex,
    toUpperCase,
    toLowerCase,
    runOperation,
    parseHexToBytes,
    getTextStats,
    OPERATION_META,
    history: {
      load: loadHistory,
      save: saveHistory,
      append: appendHistory,
    },
    prefs: {
      DEFAULT_SPLIT_RATIO,
      DEFAULT_IO_HEIGHT,
      loadSplitRatio,
      saveSplitRatio,
      loadIoHeight,
      saveIoHeight,
    },
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (global) {
    global.DataProcessorFeature = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);

/**
 * sub-serial 特有前端功能模块（存放在 src/pages/sub-serial/serial-feature.js）
 * 封装串口配置/条目持久化、HEX/ASCII 编解码、日志格式化、数据导出以及 Web Serial 通讯管理。
 */
(function initSerialFeature(global) {
  const STORAGE_KEY = 'mytool_sub_serial_v1';
  const DEFAULT_TOP_RATIO = 0.42;
  const MAX_CHUNK_MERGE_BYTES = 4096;

  const COMMON_BAUD_RATES = [
    110, 300, 600, 1200, 2400, 4800, 9600, 14400, 19200, 38400, 57600, 74880,
    115200, 128000, 230400, 250000, 256000, 460800, 500000, 576000, 921600,
    1000000, 1500000, 2000000, 3000000,
  ];

  const DEFAULT_ITEMS = [
    {
      id: 'item-default-1',
      text: '68 4F 00 4F 00 68 5A 99 99 01 00 05 8C 30 00 00 01 00 11 00 01 00 3C 60 3A 80 02 02 84 A1 09 06 07 60 85 74 05 08 01 01 8A 02 07 80',
    },
    {
      id: 'item-default-2',
      text: '68 20 00 20 00 68 5A 99 99 01 00 05 8C 30 00 00 01 00 11 00 01 00 0D C0 01 81 00 01 01 00 00 02 00 FF 02 00 91 A8 EE 16',
    },
  ];

  const DEFAULT_STATE = {
    selectedPortName: '',
    baudRate: 9600,
    dataBits: 8,
    parity: 'none',
    stopBits: '1',
    flowControl: 'none',
    frameGapMs: 20,
    hexDisplay: true,
    showRx: true,
    showTx: true,
    showRxTx: true,
    showTime: true,
    rxNewline: true,
    hexSend: true,
    appendCrlf: false,
    activeTab: 'list',
    cycleInterval: 1000,
    multilineText: '',
    topRatio: DEFAULT_TOP_RATIO,
    configCollapsed: false,
    items: DEFAULT_ITEMS,
  };

  function getStorage() {
    return global.CommonFeatures && global.CommonFeatures.storage;
  }

  function loadPrefs() {
    const storage = getStorage();
    const saved = storage ? storage.readJson(STORAGE_KEY, null) : null;
    if (!saved || typeof saved !== 'object') {
      return {
        ...DEFAULT_STATE,
        items: DEFAULT_ITEMS.map((item) => ({ ...item })),
      };
    }

    const items = Array.isArray(saved.items)
      ? saved.items
          .filter((item) => item && typeof item.text === 'string')
          .map((item, idx) => ({
            id: item.id || `item-${Date.now()}-${idx}`,
            text: item.text,
          }))
      : DEFAULT_ITEMS.map((item) => ({ ...item }));

    return {
      ...DEFAULT_STATE,
      ...saved,
      baudRate: Number(saved.baudRate) || 9600,
      dataBits: Number(saved.dataBits) || 8,
      stopBits: String(saved.stopBits || '1'),
      frameGapMs: clampFrameGap(saved.frameGapMs),
      cycleInterval: clampInterval(saved.cycleInterval),
      topRatio:
        typeof saved.topRatio === 'number' && Number.isFinite(saved.topRatio)
          ? Math.max(0.22, Math.min(0.75, saved.topRatio))
          : DEFAULT_TOP_RATIO,
      activeTab: saved.activeTab === 'multiline' ? 'multiline' : 'list',
      configCollapsed: Boolean(saved.configCollapsed),
      items,
    };
  }

  function savePrefs(prefs) {
    const storage = getStorage();
    if (!storage) return;
    storage.writeJson(STORAGE_KEY, prefs);
  }

  function clampInterval(val) {
    const num = Math.round(Number(val));
    if (!Number.isFinite(num)) return 1000;
    return Math.max(10, Math.min(3600000, num));
  }

  function clampFrameGap(val) {
    const num = Math.round(Number(val));
    if (!Number.isFinite(num)) return 20;
    return Math.max(0, Math.min(5000, num));
  }

  function parseBaudRate(raw) {
    const text = String(raw ?? '').trim();
    if (!text) {
      return { ok: false, error: '波特率不能为空' };
    }
    if (!/^\d+$/.test(text)) {
      return { ok: false, error: '波特率必须为正整数' };
    }
    const num = Number(text);
    if (!Number.isSafeInteger(num) || num < 1 || num > 20000000) {
      return { ok: false, error: '波特率范围需在 1 ~ 20000000 之间' };
    }
    return { ok: true, value: num };
  }

  function createItem(text) {
    return {
      id: `item-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      text: String(text || '').trim(),
    };
  }

  // =========================================================================
  // 编解码与日志格式化
  // =========================================================================
  function parseHexInput(rawText) {
    const cleaned = String(rawText || '')
      .replace(/0x/gi, ' ')
      .replace(/[\s,;:_-]+/g, '')
      .trim();

    if (!cleaned) {
      return { ok: false, error: '发送数据不能为空' };
    }
    if (!/^[0-9a-fA-F]+$/.test(cleaned)) {
      return { ok: false, error: 'HEX 数据包含非法字符（仅支持 0-9、A-F 及空白分隔）' };
    }
    if (cleaned.length % 2 !== 0) {
      return { ok: false, error: 'HEX 字符长度必须为偶数（每字节 2 位十六进制）' };
    }

    const bytes = new Uint8Array(cleaned.length / 2);
    for (let i = 0; i < cleaned.length; i += 2) {
      bytes[i / 2] = parseInt(cleaned.slice(i, i + 2), 16);
    }
    return { ok: true, bytes };
  }

  function encodePayload(rawText, options = {}) {
    const { hexSend = true, appendCrlf = false } = options;
    const text = String(rawText ?? '');

    if (!text.trim() && hexSend) {
      return { ok: false, error: '发送数据不能为空' };
    }
    if (text.length === 0 && !hexSend && !appendCrlf) {
      return { ok: false, error: '发送数据不能为空' };
    }

    let baseBytes;
    if (hexSend) {
      const parsed = parseHexInput(text);
      if (!parsed.ok) return parsed;
      baseBytes = parsed.bytes;
    } else {
      baseBytes = new TextEncoder().encode(text);
    }

    if (!appendCrlf) {
      return { ok: true, bytes: baseBytes };
    }

    const merged = new Uint8Array(baseBytes.length + 2);
    merged.set(baseBytes, 0);
    merged[baseBytes.length] = 0x0d;
    merged[baseBytes.length + 1] = 0x0a;
    return { ok: true, bytes: merged };
  }

  function bytesToHex(bytes) {
    if (!bytes || bytes.length === 0) return '';
    const parts = new Array(bytes.length);
    for (let i = 0; i < bytes.length; i += 1) {
      parts[i] = bytes[i].toString(16).toUpperCase().padStart(2, '0');
    }
    return parts.join(' ');
  }

  function bytesToText(bytes) {
    if (!bytes || bytes.length === 0) return '';
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }

  function formatTimestamp(date = new Date()) {
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    const ss = String(date.getSeconds()).padStart(2, '0');
    const ms = String(date.getMilliseconds()).padStart(3, '0');
    return `${hh}:${mm}:${ss}.${ms}`;
  }

  function formatLogEntry(direction, bytes, options = {}, existingText = '', timestamp = null) {
    const {
      hexDisplay = true,
      showRx = true,
      showTx = true,
      showRxTx = true,
      showTime = true,
      rxNewline = true,
    } = options;

    if (direction === 'RX' && !showRx) return '';
    if (direction === 'TX' && !showTx) return '';

    const body = hexDisplay ? bytesToHex(bytes) : bytesToText(bytes);
    if (!body) return '';

    const prefixes = [];
    if (showTime) {
      const dateObj = timestamp ? new Date(timestamp) : new Date();
      prefixes.push(`[${formatTimestamp(dateObj)}]`);
    }
    if (showRxTx) {
      prefixes.push(`[${direction}]`);
    }

    const prefixStr = prefixes.length > 0 ? `${prefixes.join(' ')} ` : '';
    const needLeadingBreak =
      existingText.length > 0 &&
      !existingText.endsWith('\n') &&
      (rxNewline || prefixStr.length > 0);
    const leading = needLeadingBreak ? '\n' : '';
    const trailing = rxNewline ? '\n' : hexDisplay ? ' ' : '';

    return `${leading}${prefixStr}${body}${trailing}`;
  }

  function concatUint8Arrays(chunks) {
    if (chunks.length === 1) return chunks[0];
    let total = 0;
    for (let i = 0; i < chunks.length; i += 1) {
      total += chunks[i].length;
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (let i = 0; i < chunks.length; i += 1) {
      merged.set(chunks[i], offset);
      offset += chunks[i].length;
    }
    return merged;
  }

  // =========================================================================
  // 接收帧超时聚合器（将间隔不超过分包超时的连续接收字节合并为一帧）
  // =========================================================================
  class RxFrameAggregator {
    constructor(onFrame) {
      this.onFrame = onFrame;
      this.gapMs = 20;
      this.chunks = [];
      this.totalBytes = 0;
      this.firstTimestamp = null;
      this.timer = null;
    }

    setGapMs(ms) {
      this.gapMs = clampFrameGap(ms);
      if (this.gapMs === 0) {
        this.flush();
      }
    }

    push(bytes, timestamp = Date.now()) {
      const chunk = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
      if (chunk.length === 0) return;

      if (this.gapMs <= 0) {
        this.emitFrame(chunk, timestamp);
        return;
      }

      if (this.chunks.length === 0) {
        this.firstTimestamp = timestamp;
      }
      this.chunks.push(chunk);
      this.totalBytes += chunk.length;

      if (this.timer !== null) {
        clearTimeout(this.timer);
        this.timer = null;
      }

      if (this.totalBytes >= MAX_CHUNK_MERGE_BYTES) {
        this.flush();
        return;
      }

      this.timer = setTimeout(() => {
        this.flush();
      }, this.gapMs);
    }

    flush() {
      if (this.timer !== null) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      if (this.chunks.length === 0) return;
      const merged = concatUint8Arrays(this.chunks);
      const ts = this.firstTimestamp || Date.now();
      this.chunks = [];
      this.totalBytes = 0;
      this.firstTimestamp = null;
      if (merged.length > 0) {
        this.emitFrame(merged, ts);
      }
    }

    clear() {
      if (this.timer !== null) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      this.chunks = [];
      this.totalBytes = 0;
      this.firstTimestamp = null;
    }

    emitFrame(bytes, timestamp) {
      if (typeof this.onFrame === 'function') {
        this.onFrame({ bytes, timestamp });
      }
    }
  }

  async function exportDataToFile(content) {
    if (!global.commonFeatures || !global.commonFeatures.file) {
      return { ok: false, error: '当前环境不支持文件导出' };
    }
    const now = new Date();
    const stamp = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
      '-',
      String(now.getHours()).padStart(2, '0'),
      String(now.getMinutes()).padStart(2, '0'),
      String(now.getSeconds()).padStart(2, '0'),
    ].join('');

    return global.commonFeatures.file.saveText({
      title: '导出串口数据',
      defaultPath: `serial-data-${stamp}.txt`,
      content: String(content ?? ''),
      filters: [
        { name: '文本/日志文件', extensions: ['txt', 'log'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
  }

  // =========================================================================
  // 串口底层连接封装（基于 Electron Web Serial API + 主进程端口枚举）
  // =========================================================================
  class SerialManager {
    constructor() {
      this.port = null;
      this.reader = null;
      this.isOpen = false;
      this.closing = false;
      this.readLoopPromise = null;
      this.writeChain = Promise.resolve();
      this.activePortInfo = null;
      this.onData = null;
      this.onDisconnect = null;
      this.onError = null;
    }

    async invokeMain(action, payload) {
      if (!global.electronAPI || !global.electronAPI.invokeSubpageFeature) {
        return { ok: false, error: '未检测到主进程串口服务' };
      }
      return global.electronAPI.invokeSubpageFeature('serial', action, payload);
    }

    async listPorts(options = {}) {
      const { scanChromium = false } = options;

      // 在用户主动点击触发时，顺带让 Chromium 刷新一遍底层端口清单
      if (scanChromium && navigator.serial && typeof navigator.serial.requestPort === 'function') {
        try {
          await this.invokeMain('prepare-select', { mode: 'scan' });
          await navigator.serial.requestPort().catch(() => {});
        } catch (_err) {
          // ignore user-gesture / cancel errors
        }
      }

      const res = await this.invokeMain('list-ports');
      if (res && res.ok && Array.isArray(res.ports)) {
        return res.ports;
      }
      return [];
    }

    validateWebSerialOptions(config) {
      const dataBits = Number(config.dataBits);
      if (dataBits !== 7 && dataBits !== 8) {
        return '当前串口驱动仅支持 7 位或 8 位数据位';
      }
      const stopBits = Number(config.stopBits);
      if (stopBits !== 1 && stopBits !== 2) {
        return '当前串口驱动仅支持 1 位或 2 位停止位';
      }
      const parity = String(config.parity || 'none');
      if (!['none', 'odd', 'even'].includes(parity)) {
        return '当前串口驱动仅支持 无校验 / 奇校验 / 偶校验';
      }
      const flowControl = String(config.flowControl || 'none');
      if (!['none', 'hardware'].includes(flowControl)) {
        return '当前串口驱动仅支持 无流控 或 硬件流控 (RTS/CTS)';
      }
      return null;
    }

    async open(config, callbacks = {}) {
      if (this.isOpen) {
        await this.close();
      }

      if (!navigator.serial || typeof navigator.serial.requestPort !== 'function') {
        throw new Error('当前运行环境不支持 Web Serial API');
      }

      if (!config.portName && !config.portId) {
        throw new Error('请先选择可用串口');
      }

      const validationErr = this.validateWebSerialOptions(config);
      if (validationErr) {
        throw new Error(validationErr);
      }

      await this.invokeMain('prepare-select', {
        mode: 'open',
        portId: config.portId || '',
        portName: config.portName || '',
      });

      let port;
      try {
        port = await navigator.serial.requestPort();
      } catch (err) {
        if (err && err.name === 'NotFoundError') {
          throw new Error(`未找到串口 ${config.portName}，请检查连接后刷新`);
        }
        throw err;
      }

      await port.open({
        baudRate: Number(config.baudRate) || 9600,
        dataBits: Number(config.dataBits) || 8,
        stopBits: Number(config.stopBits) || 1,
        parity: String(config.parity || 'none'),
        flowControl: String(config.flowControl || 'none'),
      });

      this.port = port;
      this.isOpen = true;
      this.closing = false;
      this.activePortInfo = {
        portName: config.portName,
        label: config.label || config.portName,
      };
      this.onData = callbacks.onData || null;
      this.onDisconnect = callbacks.onDisconnect || null;
      this.onError = callbacks.onError || null;

      this.invokeMain('session-opened', {
        portName: config.portName,
        label: config.label || config.portName,
        baudRate: Number(config.baudRate) || 9600,
        dataBits: Number(config.dataBits) || 8,
        parity: String(config.parity || 'none'),
        stopBits: String(config.stopBits || '1'),
        flowControl: String(config.flowControl || 'none'),
        sourceLabel: '串口通讯',
      }).catch(() => {});

      this.startReadLoop();
    }

    startReadLoop() {
      const targetPort = this.port;
      this.readLoopPromise = (async () => {
        while (this.isOpen && targetPort && targetPort.readable && !this.closing) {
          const reader = targetPort.readable.getReader();
          this.reader = reader;
          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              if (value && value.length > 0) {
                const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
                this.invokeMain('traffic', {
                  direction: 'RX',
                  bytes: chunk,
                  timestamp: Date.now(),
                }).catch(() => {});
                if (typeof this.onData === 'function') {
                  this.onData(chunk);
                }
              }
            }
          } catch (err) {
            if (!this.closing) {
              if (typeof this.onError === 'function') {
                this.onError(err);
              }
              await this.handleUnexpectedDisconnect();
            }
            break;
          } finally {
            try {
              reader.releaseLock();
            } catch (_e) {
              // ignore
            }
            if (this.reader === reader) {
              this.reader = null;
            }
          }
        }
      })();
    }

    async handleUnexpectedDisconnect() {
      if (this.closing || !this.isOpen) return;
      await this.close();
      if (typeof this.onDisconnect === 'function') {
        this.onDisconnect();
      }
    }

    write(bytes) {
      if (!this.isOpen || !this.port || !this.port.writable) {
        return Promise.reject(new Error('串口未打开'));
      }

      const payload = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      const task = this.writeChain.then(async () => {
        if (!this.isOpen || !this.port || !this.port.writable) {
          throw new Error('串口已关闭');
        }
        const writer = this.port.writable.getWriter();
        try {
          await writer.write(payload);
          this.invokeMain('traffic', {
            direction: 'TX',
            bytes: payload,
            timestamp: Date.now(),
          }).catch(() => {});
        } finally {
          try {
            writer.releaseLock();
          } catch (_e) {
            // ignore
          }
        }
      });

      this.writeChain = task.catch(() => {});
      return task;
    }

    async close() {
      if (!this.port && !this.isOpen) return;
      this.closing = true;
      this.isOpen = false;

      if (this.reader) {
        try {
          await this.reader.cancel();
        } catch (_err) {
          // ignore
        }
      }

      if (this.readLoopPromise) {
        try {
          await this.readLoopPromise;
        } catch (_err) {
          // ignore
        }
        this.readLoopPromise = null;
      }

      if (this.port) {
        const portToClose = this.port;
        this.port = null;
        try {
          await portToClose.close();
        } catch (_err) {
          // ignore
        }
      }

      this.activePortInfo = null;
      this.closing = false;
      this.invokeMain('session-closed').catch(() => {});
    }
  }

  global.SerialFeature = {
    DEFAULT_TOP_RATIO,
    COMMON_BAUD_RATES,
    loadPrefs,
    savePrefs,
    clampInterval,
    clampFrameGap,
    parseBaudRate,
    createItem,
    parseHexInput,
    encodePayload,
    bytesToHex,
    bytesToText,
    formatLogEntry,
    exportDataToFile,
    RxFrameAggregator,
    SerialManager,
  };
})(window);

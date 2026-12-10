/**
 * sub-serial-monitor 特有前端功能模块（存放在 src/pages/sub-serial-monitor/monitor-feature.js）
 * 统一非侵入式监控：
 *   - 绝不调用 CreateFile / Web Serial 打开目标串口，完全不干扰正在通讯中的串口
 *   - 自动协同主进程：本软件「串口通讯」活跃串口直接零冲突镜像；外部占用中的 USB 串口通过 Windows 内置 USB ETW 被动实时抓包
 */
(function initSerialMonitorFeature(global) {
  const STORAGE_KEY = 'mytool_sub_serial_monitor_v2';
  const MAX_FRAMES = 5000;
  const MAX_CHUNK_MERGE_BYTES = 4096;

  const DEFAULT_PREFS = {
    selectedPortName: '',
    frameGapMs: 20,
    hexDisplay: true,
    showRx: true,
    showTx: true,
    showRxTx: true,
    showTime: true,
    rxNewline: true,
    autoScroll: true,
    viewMode: 'stream', // 'stream' | 'frame'
    configCollapsed: false,
  };

  function getStorage() {
    return global.CommonFeatures && global.CommonFeatures.storage;
  }

  function clampFrameGap(val) {
    const num = Math.round(Number(val));
    if (!Number.isFinite(num)) return 20;
    return Math.max(0, Math.min(5000, num));
  }

  function loadPrefs() {
    const storage = getStorage();
    const saved = storage ? storage.readJson(STORAGE_KEY, null) : null;
    if (!saved || typeof saved !== 'object') {
      return { ...DEFAULT_PREFS };
    }
    return {
      ...DEFAULT_PREFS,
      ...saved,
      selectedPortName: String(saved.selectedPortName || ''),
      frameGapMs: clampFrameGap(saved.frameGapMs),
      viewMode: saved.viewMode === 'frame' ? 'frame' : 'stream',
      configCollapsed: Boolean(saved.configCollapsed),
    };
  }

  function savePrefs(prefs) {
    const storage = getStorage();
    if (!storage) return;
    storage.writeJson(STORAGE_KEY, prefs);
  }

  // =========================================================================
  // 字节编解码、格式化与过滤
  // =========================================================================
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

  function bytesToPrintableAscii(bytes) {
    if (!bytes || bytes.length === 0) return '';
    let out = '';
    for (let i = 0; i < bytes.length; i += 1) {
      const b = bytes[i];
      out += b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : '.';
    }
    return out;
  }

  function formatTimestamp(ms = Date.now()) {
    const date = new Date(ms);
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    const ss = String(date.getSeconds()).padStart(2, '0');
    const msec = String(date.getMilliseconds()).padStart(3, '0');
    return `${hh}:${mm}:${ss}.${msec}`;
  }

  function formatClockDuration(totalSeconds) {
    const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const hh = String(Math.floor(sec / 3600)).padStart(2, '0');
    const mm = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }

  function formatByteSize(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatSessionParams(sess) {
    if (!sess) return '';
    const parityMap = { none: 'N', odd: 'O', even: 'E', mark: 'M', space: 'S' };
    const p = parityMap[sess.parity] || 'N';
    return `${sess.baudRate} bps · ${sess.dataBits}${p}${sess.stopBits}`;
  }

  function formatFrameForStream(frame, options = {}) {
    const {
      hexDisplay = true,
      showRx = true,
      showTx = true,
      showRxTx = true,
      showTime = true,
      rxNewline = true,
    } = options;

    if (frame.direction === 'RX' && !showRx) return '';
    if (frame.direction === 'TX' && !showTx) return '';

    const body = hexDisplay ? frame.hex : frame.text;
    if (!body) return '';

    const prefixes = [];
    if (showTime) {
      prefixes.push(`[${frame.timeText}]`);
    }
    if (showRxTx) {
      prefixes.push(`[${frame.direction}]`);
    }

    const prefixStr = prefixes.length > 0 ? `${prefixes.join(' ')} ` : '';
    const trailing = rxNewline ? '\n' : hexDisplay ? ' ' : '';
    return `${prefixStr}${body}${trailing}`;
  }

  function frameMatchesFilter(frame, rawKeyword, options = {}) {
    const { showRx = true, showTx = true } = options;
    if (frame.direction === 'RX' && !showRx) return false;
    if (frame.direction === 'TX' && !showTx) return false;

    const kw = String(rawKeyword || '').trim();
    if (!kw) return true;

    const lowerKw = kw.toLowerCase();
    if (frame.hex.toLowerCase().includes(lowerKw)) return true;
    if (frame.text.toLowerCase().includes(lowerKw)) return true;
    if (frame.portName && frame.portName.toLowerCase().includes(lowerKw)) return true;

    const compactKw = lowerKw.replace(/\s+/g, '');
    if (compactKw.length >= 2 && /^[0-9a-f]+$/.test(compactKw)) {
      if (frame.hexCompact.includes(compactKw)) return true;
    }

    return false;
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

  async function exportDataToFile(content, ext = 'txt') {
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
      title: '导出串口监控数据',
      defaultPath: `serial-monitor-${stamp}.${ext}`,
      content: String(content ?? ''),
      filters: [
        { name: '文本/日志文件', extensions: ['txt', 'log'] },
        { name: 'CSV 表格文件', extensions: ['csv'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
  }

  // =========================================================================
  // 帧超时聚合器（按方向合并碎片字节为完整帧）
  // =========================================================================
  class FrameAggregator {
    constructor(onFrame) {
      this.onFrame = onFrame;
      this.gapMs = 20;
      this.buckets = new Map();
    }

    setGapMs(ms) {
      this.gapMs = clampFrameGap(ms);
      if (this.gapMs === 0) {
        this.flushAll();
      }
    }

    push({ direction, portName, bytes, timestamp }) {
      const chunk = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
      if (chunk.length === 0) return;

      if (this.gapMs <= 0) {
        this.emitFrame({
          direction,
          portName,
          bytes: chunk,
          timestamp: timestamp || Date.now(),
        });
        return;
      }

      const key = `${direction}:${portName || ''}`;
      let bucket = this.buckets.get(key);
      if (!bucket) {
        bucket = {
          direction,
          portName,
          chunks: [],
          totalBytes: 0,
          firstTimestamp: timestamp || Date.now(),
          timer: null,
        };
        this.buckets.set(key, bucket);
      }

      bucket.chunks.push(chunk);
      bucket.totalBytes += chunk.length;

      if (bucket.timer !== null) {
        clearTimeout(bucket.timer);
        bucket.timer = null;
      }

      if (bucket.totalBytes >= MAX_CHUNK_MERGE_BYTES) {
        this.flushBucket(key);
        return;
      }

      bucket.timer = setTimeout(() => {
        this.flushBucket(key);
      }, this.gapMs);
    }

    flushBucket(key) {
      const bucket = this.buckets.get(key);
      if (!bucket) return;
      if (bucket.timer !== null) {
        clearTimeout(bucket.timer);
      }
      this.buckets.delete(key);
      const merged = concatUint8Arrays(bucket.chunks);
      if (merged.length > 0) {
        this.emitFrame({
          direction: bucket.direction,
          portName: bucket.portName,
          bytes: merged,
          timestamp: bucket.firstTimestamp,
        });
      }
    }

    flushAll() {
      for (const key of Array.from(this.buckets.keys())) {
        this.flushBucket(key);
      }
    }

    clear() {
      for (const bucket of this.buckets.values()) {
        if (bucket.timer !== null) {
          clearTimeout(bucket.timer);
        }
      }
      this.buckets.clear();
    }

    emitFrame(data) {
      if (typeof this.onFrame === 'function') {
        this.onFrame(data);
      }
    }
  }

  // =========================================================================
  // 统一无干扰监控客户端
  // =========================================================================
  class UnifiedSerialMonitor {
    constructor() {
      this.isMonitoring = false;
      this.targetPortName = '';
      this.activeEngine = null; // 'app-mirror' | 'usb-etw' | 'app-standby' | null
      this.unsubs = [];
      this.onFrame = null;
      this.onSessionsChanged = null;
      this.onUnexpectedStop = null;
      this.onError = null;
      this.onMatched = null;

      this.aggregator = new FrameAggregator((frame) => {
        if (typeof this.onFrame === 'function') {
          this.onFrame(frame);
        }
      });
    }

    async invokeMain(action, payload) {
      if (!global.electronAPI || !global.electronAPI.invokeSubpageFeature) {
        return { ok: false, error: '未检测到主进程串口监控服务' };
      }
      return global.electronAPI.invokeSubpageFeature('serial-monitor', action, payload);
    }

    async subscribeHub(callbacks = {}) {
      this.onSessionsChanged = callbacks.onSessionsChanged || null;

      if (this.unsubs.length === 0 && global.electronAPI && global.electronAPI.onSubpageEvent) {
        const sub = global.electronAPI.onSubpageEvent;

        this.unsubs.push(
          sub('serial-monitor', 'sessions-changed', (sessions) => {
            if (typeof this.onSessionsChanged === 'function') {
              this.onSessionsChanged(Array.isArray(sessions) ? sessions : []);
            }
          })
        );

        // 本应用「串口通讯」镜像数据（在 usb-etw 运行时忽略以避免重复帧）
        this.unsubs.push(
          sub('serial-monitor', 'traffic', (pkt) => {
            if (!this.isMonitoring || this.activeEngine === 'usb-etw') return;
            if (!pkt || !pkt.bytes || pkt.bytes.length === 0) return;
            if (String(pkt.portName || '').toUpperCase() !== this.targetPortName) return;
            this.aggregator.push({
              direction: pkt.direction === 'TX' ? 'TX' : 'RX',
              portName: pkt.portName || this.targetPortName,
              bytes: pkt.bytes,
              timestamp: pkt.timestamp || Date.now(),
            });
          })
        );

        // Windows 内置 USB ETW 被动抓包数据
        this.unsubs.push(
          sub('serial-monitor', 'etw-traffic', (pkt) => {
            if (!this.isMonitoring || this.activeEngine !== 'usb-etw') return;
            if (!pkt || !pkt.bytes || pkt.bytes.length === 0) return;
            this.aggregator.push({
              direction: pkt.direction === 'TX' ? 'TX' : 'RX',
              portName: pkt.portName || this.targetPortName,
              bytes: pkt.bytes,
              timestamp: pkt.timestamp || Date.now(),
            });
          })
        );

        this.unsubs.push(
          sub('serial-monitor', 'etw-matched', (info) => {
            if (typeof this.onMatched === 'function') {
              this.onMatched(info);
            }
          })
        );

        this.unsubs.push(
          sub('serial-monitor', 'etw-error', (info) => {
            if (!this.isMonitoring) return;
            this.isMonitoring = false;
            this.activeEngine = null;
            if (typeof this.onError === 'function') {
              this.onError(info?.message || '系统 USB 监控异常');
            }
            if (typeof this.onUnexpectedStop === 'function') {
              this.onUnexpectedStop(info?.message || '系统监控已停止');
            }
          })
        );

        this.unsubs.push(
          sub('serial-monitor', 'etw-stopped', () => {
            if (!this.isMonitoring || this.activeEngine !== 'usb-etw') return;
            this.isMonitoring = false;
            this.activeEngine = null;
            if (typeof this.onUnexpectedStop === 'function') {
              this.onUnexpectedStop('系统 USB 监控进程已退出，监控已停止');
            }
          })
        );
      }

      const res = await this.invokeMain('subscribe');
      if (res && res.ok && Array.isArray(res.sessions)) {
        return res.sessions;
      }
      return [];
    }

    async listPorts(options = {}) {
      const { scanChromium = false } = options;
      if (scanChromium && navigator.serial && typeof navigator.serial.requestPort === 'function') {
        try {
          await this.invokeMain('prepare-select', { mode: 'scan' });
          await navigator.serial.requestPort().catch(() => {});
        } catch (_err) {
          // ignore
        }
      }
      const res = await this.invokeMain('list-ports');
      if (res && res.ok && Array.isArray(res.ports)) {
        return res.ports;
      }
      return [];
    }

    async inspectPort(portName) {
      if (!portName) return null;
      const res = await this.invokeMain('inspect-port', { portName });
      return res && res.ok ? res : null;
    }

    setFrameGapMs(ms) {
      this.aggregator.setGapMs(ms);
    }

    async start(portName, options = {}, callbacks = {}) {
      if (this.isMonitoring) {
        await this.stop();
      }

      const cleanPort = String(portName || '').trim().toUpperCase();
      if (!cleanPort) {
        throw new Error('请先选择要监控的串口');
      }

      this.onFrame = callbacks.onFrame || null;
      this.onUnexpectedStop = callbacks.onUnexpectedStop || null;
      this.onError = callbacks.onError || null;
      this.onMatched = callbacks.onMatched || null;
      this.aggregator.setGapMs(options.frameGapMs);

      const res = await this.invokeMain('start-monitor', { portName: cleanPort });
      if (!res || !res.ok) {
        throw new Error(res?.error || '启动串口监控失败');
      }

      this.targetPortName = cleanPort;
      this.activeEngine = res.engine || 'app-mirror';
      this.isMonitoring = true;
      return res;
    }

    async stop() {
      this.isMonitoring = false;
      this.activeEngine = null;
      this.targetPortName = '';
      this.aggregator.flushAll();
      await this.invokeMain('stop-monitor').catch(() => {});
    }

    dispose() {
      this.aggregator.clear();
      this.isMonitoring = false;
      this.activeEngine = null;
      for (const unsub of this.unsubs) {
        try {
          unsub();
        } catch (_e) {
          // ignore
        }
      }
      this.unsubs = [];
      this.invokeMain('unsubscribe').catch(() => {});
    }
  }

  global.SerialMonitorFeature = {
    MAX_FRAMES,
    loadPrefs,
    savePrefs,
    clampFrameGap,
    bytesToHex,
    bytesToText,
    bytesToPrintableAscii,
    formatTimestamp,
    formatClockDuration,
    formatByteSize,
    formatSessionParams,
    formatFrameForStream,
    frameMatchesFilter,
    exportDataToFile,
    UnifiedSerialMonitor,
  };
})(window);

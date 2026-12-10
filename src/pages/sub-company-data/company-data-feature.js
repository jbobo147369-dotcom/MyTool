/**
 * 公司数据处理子界面特有核心功能模块（src/pages/sub-company-data/company-data-feature.js）
 * - 支持：形成表号 / 设备地址 / 付费表密钥
 * - 支持：删除空格、软件版本号编码、时钟数据解析（DLMS 12字节 date_time）
 * - 分栏比例/高度/下拉选项偏好本地持久化
 */
(function initCompanyDataFeature(global) {
  const SPLIT_RATIO_STORAGE_KEY = 'mytool.sub-company-data.split-ratio.v1';
  const IO_HEIGHT_STORAGE_KEY = 'mytool.sub-company-data.io-height.v2';
  const METER_MODE_STORAGE_KEY = 'mytool.sub-company-data.meter-mode.v1';
  const OBIS_FORM_STORAGE_KEY = 'mytool.sub-company-data.obis-form.v1';
  const OBIS_SWAP_STORAGE_KEY = 'mytool.sub-company-data.obis-swap.v1';

  const DEFAULT_SPLIT_RATIO = 0.5;
  const DEFAULT_IO_HEIGHT = null;
  const DEFAULT_METER_MODE = 'fixed-11';
  const DEFAULT_OBIS_FORM = {
    classId: '71',
    obis: '0,0,17,0,0,255',
    attribute: '11',
    invokeId: '0',
  };
  const DEFAULT_OBIS_SWAP = {
    source: 'hex',
    value: '002D0000190400FF02',
  };
  const KEY_PAD_SEQUENCE = '0123456789';

  const METER_MODES = [
    { id: 'empty', label: '空' },
    { id: 'fixed-8', label: '8位表号:12345678', value: '12345678' },
    { id: 'fixed-11', label: '11位表号:12345678901', value: '12345678901' },
    { id: 'random-8', label: '随机表号数:8', randomLength: 8 },
    { id: 'random-11', label: '随机表号数:11', randomLength: 11 },
  ];

  const textEncoder = new TextEncoder();

  // =========================================================================
  // 1. 形成表号 / 设备地址 / 付费表密钥核心算法
  // =========================================================================

  function generateRandomDigits(length) {
    const count = Math.max(1, Number(length) || 8);
    let result = '';
    for (let i = 0; i < count; i += 1) {
      // 首位 1~9，避免前导 0；其余位 0~9
      const digit = i === 0 ? Math.floor(Math.random() * 9) + 1 : Math.floor(Math.random() * 10);
      result += String(digit);
    }
    return result;
  }

  function encodeOctetStringAscii(text) {
    const bytes = textEncoder.encode(String(text ?? ''));
    if (bytes.length > 255) {
      throw new Error(`数据长度超出单字节长度上限（当前 ${bytes.length} 字节，最大 255 字节）`);
    }
    const lenHex = bytes.length.toString(16).toUpperCase().padStart(2, '0');
    let asciiHex = '';
    for (let i = 0; i < bytes.length; i += 1) {
      asciiHex += bytes[i].toString(16).toUpperCase().padStart(2, '0');
    }
    return `09${lenHex}${asciiHex}`;
  }

  function encodeDeviceAddress(meterNo) {
    const last4 = meterNo.slice(-4);
    const addrNum = parseInt(last4, 10) + 1000;
    const addrHex = addrNum.toString(16).toUpperCase().padStart(4, '0');
    return `12${addrHex}`;
  }

  function buildPrepaymentKey(meterNo) {
    if (meterNo.length >= 16) {
      return meterNo.slice(0, 16);
    }
    const need = 16 - meterNo.length;
    let pad = '';
    for (let i = 0; i < need; i += 1) {
      pad += KEY_PAD_SEQUENCE[i % KEY_PAD_SEQUENCE.length];
    }
    return `${meterNo}${pad}`;
  }

  function extractNonEmptyLines(rawInput) {
    return String(rawInput ?? '')
      .split(/\r?\n/)
      .map((raw, idx) => ({ lineNo: idx + 1, text: raw.trim() }))
      .filter((item) => item.text.length > 0);
  }

  function formatSingleMeterBundle(meterNo) {
    const meterHex = encodeOctetStringAscii(meterNo);
    const deviceAddr = encodeDeviceAddress(meterNo);
    const prepaymentKey = buildPrepaymentKey(meterNo);
    const prepaymentKeyOctet = `0908${prepaymentKey}`;

    const output = [
      `表号(${meterNo}):`,
      meterHex,
      '设备地址:',
      deviceAddr,
      '付费表密钥:',
      prepaymentKey,
      prepaymentKeyOctet,
    ].join('\n');

    return {
      meterNo,
      meterHex,
      deviceAddr,
      prepaymentKey,
      prepaymentKeyOctet,
      output,
    };
  }

  /**
   * 按模式与输入框内容生成表号、设备地址和付费表密钥
   * - 下拉框选择「空」时，支持输入框多行表号逐行独立生成
   * @param {string} modeId - 下拉框选项 id
   * @param {string} rawInput - 左侧输入框原始文本（仅 modeId === 'empty' 时使用）
   */
  function generateMeterBundle(modeId, rawInput = '') {
    const mode = METER_MODES.find((item) => item.id === modeId) || METER_MODES[0];

    if (mode.id === 'empty') {
      const lines = extractNonEmptyLines(rawInput);
      if (lines.length === 0) {
        return {
          ok: false,
          error: '下拉列表选择「空」时，请先在左侧输入框输入对应的表号',
        };
      }

      const isMultiLine = lines.length > 1;
      const results = [];

      for (const item of lines) {
        if (!/^\d+$/.test(item.text)) {
          const msg = '表号格式无效：请输入纯数字表号（例如 12345678 或 12345678901）';
          return {
            ok: false,
            error: isMultiLine ? `第 ${item.lineNo} 行：${msg}` : msg,
          };
        }
        try {
          results.push(formatSingleMeterBundle(item.text));
        } catch (err) {
          const msg = err && err.message ? err.message : '生成表号失败';
          return {
            ok: false,
            error: isMultiLine ? `第 ${item.lineNo} 行：${msg}` : msg,
          };
        }
      }

      const first = results[0];
      return {
        ok: true,
        ...first,
        items: results,
        output: results.map((r) => r.output).join('\n\n'),
      };
    }

    let meterNo = '';
    if (typeof mode.value === 'string') {
      meterNo = mode.value;
    } else if (typeof mode.randomLength === 'number') {
      meterNo = generateRandomDigits(mode.randomLength);
    }

    try {
      const bundle = formatSingleMeterBundle(meterNo);
      return {
        ok: true,
        ...bundle,
      };
    } catch (err) {
      return {
        ok: false,
        error: err && err.message ? err.message : '生成表号失败',
      };
    }
  }

  // =========================================================================
  // 2. 其他工具：删除空格、软件版本号、时钟数据解析（均支持多行逐行独立处理）
  // =========================================================================

  /**
   * 删除空格（逐行删除半角空格、Tab、全角空格、不换行空格，保留换行）
   */
  function removeSpaces(rawInput) {
    const text = String(rawInput ?? '');
    if (!text) {
      return { ok: false, error: '请先在左侧输入待处理数据' };
    }
    const output = text.replace(/[ \t\f\v\u00A0\u3000]+/g, '');
    return {
      ok: true,
      output,
    };
  }

  /**
   * 软件版本号编码：09 + 长度(2位大写HEX) + ASCII转HEX(大写)
   * 支持多行输入，逐行独立编码
   * 示例：88899977712 -> 090B3838383939393737373132
   */
  function encodeSoftwareVersion(rawInput) {
    const lines = extractNonEmptyLines(rawInput);
    if (lines.length === 0) {
      return { ok: false, error: '请先在左侧输入软件版本号' };
    }

    const isMultiLine = lines.length > 1;
    const outLines = [];

    for (const item of lines) {
      try {
        outLines.push(encodeOctetStringAscii(item.text));
      } catch (err) {
        const msg = err && err.message ? err.message : '软件版本号编码失败';
        return {
          ok: false,
          error: isMultiLine ? `第 ${item.lineNo} 行：${msg}` : msg,
        };
      }
    }

    return {
      ok: true,
      output: outLines.join('\n'),
    };
  }

  function toHexByte(num) {
    return (num & 0xff).toString(16).toUpperCase().padStart(2, '0');
  }

  function formatDatePart(byteVal) {
    return byteVal === 0xff ? 'FF' : String(byteVal).padStart(2, '0');
  }

  function parseSingleClockLine(lineText) {
    const cleaned = String(lineText ?? '').replace(/\s+/g, '').toUpperCase();
    if (!/^[0-9A-F]+$/.test(cleaned)) {
      return { ok: false, error: '时钟数据格式无效：包含非十六进制字符' };
    }

    let hexBody = cleaned;
    if (hexBody.length === 28 && hexBody.startsWith('090C')) {
      hexBody = hexBody.slice(4);
    }

    if (hexBody.length !== 24) {
      return {
        ok: false,
        error: `时钟数据长度应为 12 字节（24 位十六进制），当前为 ${hexBody.length} 位`,
      };
    }

    const bytes = [];
    for (let i = 0; i < 24; i += 2) {
      bytes.push(parseInt(hexBody.slice(i, i + 2), 16));
    }

    const yearRaw = (bytes[0] << 8) | bytes[1];
    const yearStr = yearRaw === 0xffff ? 'FFFF' : String(yearRaw);
    const monthStr = formatDatePart(bytes[2]);
    const dayStr = formatDatePart(bytes[3]);
    const weekStr = bytes[4] === 0xff ? 'FF' : String(bytes[4]);
    const hourStr = formatDatePart(bytes[5]);
    const minuteStr = formatDatePart(bytes[6]);
    const secondStr = formatDatePart(bytes[7]);
    const hundredSecStr = toHexByte(bytes[8]);
    const deviationStr = `${toHexByte(bytes[9])}${toHexByte(bytes[10])}`;
    const clockStatusStr = toHexByte(bytes[11]);

    return {
      ok: true,
      output: [
        `${yearStr}年${monthStr}月${dayStr}日 ${hourStr}:${minuteStr}:${secondStr}`,
        `week: ${weekStr}`,
        `hundred_sec: ${hundredSecStr}`,
        `deviation_high: ${deviationStr}`,
        `clock_status: ${clockStatusStr}`,
      ].join('\n'),
    };
  }

  /**
   * 时钟数据解析（DLMS/COSEM 12 字节 date_time，兼容带 090C 前缀的 14 字节格式与含空格输入）
   * 支持多行输入，逐行独立解析
   */
  function parseClockData(rawInput) {
    const lines = extractNonEmptyLines(rawInput);
    if (lines.length === 0) {
      return { ok: false, error: '请先在左侧输入时钟十六进制数据' };
    }

    const isMultiLine = lines.length > 1;
    const blocks = [];

    for (const item of lines) {
      const res = parseSingleClockLine(item.text);
      if (!res.ok) {
        return {
          ok: false,
          error: isMultiLine ? `第 ${item.lineNo} 行：${res.error}` : res.error,
        };
      }
      blocks.push(res.output);
    }

    return {
      ok: true,
      output: blocks.join('\n\n'),
    };
  }

  // =========================================================================
  // 3. OBIS 生成（组成小电视的 obis）
  // =========================================================================

  function parseUintInRange(raw, label, min, max) {
    const text = String(raw ?? '').trim();
    if (!text) {
      return { ok: false, error: `请输入 ${label}` };
    }
    if (!/^\d+$/.test(text)) {
      return { ok: false, error: `${label} 必须为非负整数（当前：${text}）` };
    }
    const num = Number(text);
    if (!Number.isInteger(num) || num < min || num > max) {
      return { ok: false, error: `${label} 取值范围应为 ${min}~${max}（当前：${text}）` };
    }
    return { ok: true, value: num };
  }

  /**
   * 组成小电视的 OBIS（DLMS 属性描述符 + InvokeId）
   * 规则：class(2字节HEX) + obis(6字节HEX) + attribute(1字节HEX) + InvokeId(1字节HEX)
   * 示例输入：class=71, obis="0, 0, 17, 0, 0, 255", attribute=11, invokeId=0
   * 示例输出：
   *   提示:0.0.17.0.0.255:
   *   00470000110000FF0B00
   */
  function buildObisDescriptor(params = {}) {
    const clsRes = parseUintInRange(params.classId, 'class', 0, 65535);
    if (!clsRes.ok) return clsRes;

    const obisRaw = String(params.obis ?? '').trim();
    if (!obisRaw) {
      return { ok: false, error: '请输入 obis（6 段数字，如 0, 0, 17, 0, 0, 255）' };
    }

    const parts = obisRaw.split(/[\s,，.\-:*]+/).filter(Boolean);
    if (parts.length !== 6) {
      return {
        ok: false,
        error: `obis 应包含 6 段数字（当前解析到 ${parts.length} 段），示例：0, 0, 17, 0, 0, 255`,
      };
    }

    const obisBytes = [];
    for (let i = 0; i < parts.length; i += 1) {
      const segRes = parseUintInRange(parts[i], `obis 第 ${i + 1} 段`, 0, 255);
      if (!segRes.ok) return segRes;
      obisBytes.push(segRes.value);
    }

    const attrRes = parseUintInRange(params.attribute, 'attribute', 0, 255);
    if (!attrRes.ok) return attrRes;

    const invokeRes = parseUintInRange(params.invokeId, 'InvokeId', 0, 255);
    if (!invokeRes.ok) return invokeRes;

    const classHex = clsRes.value.toString(16).toUpperCase().padStart(4, '0');
    const obisHex = obisBytes.map((b) => toHexByte(b)).join('');
    const attrHex = toHexByte(attrRes.value);
    const invokeHex = toHexByte(invokeRes.value);

    const obisDotted = obisBytes.join('.');
    const hexResult = `${classHex}${obisHex}${attrHex}${invokeHex}`;

    return {
      ok: true,
      obisDotted,
      hex: hexResult,
      output: hexResult,
    };
  }

  // =========================================================================
  // 4. OBIS 互换（16进制 <-> 10进制逗号 <-> 10进制标准格式 -> 正则）
  // =========================================================================

  function buildObisSwapPayload(bytes, displayHex) {
    const [a, b, c, d, e, f] = bytes;
    const obisHex = bytes.map((v) => toHexByte(v)).join('');
    const hex = displayHex || obisHex;
    const commaDecimal = bytes.join(',');
    const dashDecimal = `${a}-${b}:${c}.${d}.${e}.${f}`;
    const regex = bytes.join('[\\s,\\t]*');
    const output = [
      `16进制: ${hex}`,
      `10进制: ${commaDecimal}`,
      `10进制: ${dashDecimal}`,
      `正则: ${regex}`,
    ].join('\n');

    return {
      ok: true,
      bytes,
      hex,
      obisHex,
      commaDecimal,
      dashDecimal,
      regex,
      output,
    };
  }

  /**
   * 从 16 进制解析 OBIS：
   * - 12 位（6字节）：纯 OBIS，例如 0000190400FF
   * - 16/18/20 位（8/9/10字节）：含 2 字节前缀（如 class 或 0906），取第 3~8 字节作为 OBIS
   *   示例：002D0000190400FF02 -> OBIS 0000190400FF -> 0, 0, 25, 4, 0, 255 / 0-0:25.4.0.255
   */
  function convertObisFromHex(rawHex) {
    const cleaned = String(rawHex ?? '').replace(/\s+/g, '').toUpperCase();
    if (!cleaned) {
      return { ok: false, empty: true, error: '请输入 16进制 OBIS 数据' };
    }
    if (!/^[0-9A-F]+$/.test(cleaned)) {
      return { ok: false, error: '16进制格式无效：包含非十六进制字符' };
    }

    let obisHex = '';
    if (cleaned.length === 12) {
      obisHex = cleaned;
    } else if (cleaned.length === 16 || cleaned.length === 18 || cleaned.length === 20) {
      obisHex = cleaned.slice(4, 16);
    } else {
      return {
        ok: false,
        error: `16进制长度应为 12位（纯OBIS）或 16/18/20位（含class/属性），当前为 ${cleaned.length} 位`,
      };
    }

    const bytes = [];
    for (let i = 0; i < 12; i += 2) {
      bytes.push(parseInt(obisHex.slice(i, i + 2), 16));
    }

    return buildObisSwapPayload(bytes, cleaned);
  }

  /**
   * 从 10 进制解析 OBIS（支持 0, 0, 25, 4, 0, 255 或 0-0:25.4.0.255 等常见分隔符）
   */
  function convertObisFromDecimal(rawDec) {
    const text = String(rawDec ?? '').trim();
    if (!text) {
      return { ok: false, empty: true, error: '请输入 10进制 OBIS 数据' };
    }

    const parts = text.split(/[\s,，.\-:*]+/).filter(Boolean);
    if (parts.length !== 6) {
      return {
        ok: false,
        error: `10进制 OBIS 应包含 6 段数字（当前解析到 ${parts.length} 段）`,
      };
    }

    const bytes = [];
    for (let i = 0; i < 6; i += 1) {
      const seg = parseUintInRange(parts[i], `OBIS 第 ${i + 1} 段`, 0, 255);
      if (!seg.ok) return seg;
      bytes.push(seg.value);
    }

    return buildObisSwapPayload(bytes, null);
  }

  /**
   * 自动识别单行或多行 OBIS（支持 16进制 / 10进制混合逐行转换）
   */
  function convertObisLines(rawInput) {
    const lines = extractNonEmptyLines(rawInput);
    if (lines.length === 0) {
      return { ok: false, empty: true, error: '请先输入 OBIS 数据' };
    }

    const isMultiLine = lines.length > 1;
    const blocks = [];

    for (const item of lines) {
      const hasDecSep = /[,，.\-:*]/.test(item.text);
      const res = hasDecSep
        ? convertObisFromDecimal(item.text)
        : convertObisFromHex(item.text).ok
          ? convertObisFromHex(item.text)
          : convertObisFromDecimal(item.text);

      if (!res.ok) {
        return {
          ok: false,
          error: isMultiLine ? `第 ${item.lineNo} 行：${res.error}` : res.error,
        };
      }
      blocks.push(res.output);
    }

    return {
      ok: true,
      output: blocks.join('\n\n'),
    };
  }

  // =========================================================================
  // 界面偏好持久化
  // =========================================================================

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

  function loadMeterMode() {
    if (!global.CommonFeatures || !global.CommonFeatures.storage) return DEFAULT_METER_MODE;
    const saved = global.CommonFeatures.storage.readJson(
      METER_MODE_STORAGE_KEY,
      DEFAULT_METER_MODE
    );
    if (typeof saved === 'string' && METER_MODES.some((item) => item.id === saved)) {
      return saved;
    }
    return DEFAULT_METER_MODE;
  }

  function saveMeterMode(modeId) {
    const valid = METER_MODES.some((item) => item.id === modeId) ? modeId : DEFAULT_METER_MODE;
    if (global.CommonFeatures && global.CommonFeatures.storage) {
      global.CommonFeatures.storage.writeJson(METER_MODE_STORAGE_KEY, valid);
    }
    return valid;
  }

  function loadObisForm() {
    if (!global.CommonFeatures || !global.CommonFeatures.storage) {
      return { ...DEFAULT_OBIS_FORM };
    }
    const saved = global.CommonFeatures.storage.readJson(OBIS_FORM_STORAGE_KEY, null);
    if (!saved || typeof saved !== 'object') {
      return { ...DEFAULT_OBIS_FORM };
    }
    return {
      classId: typeof saved.classId === 'string' ? saved.classId : DEFAULT_OBIS_FORM.classId,
      obis: typeof saved.obis === 'string' ? saved.obis : DEFAULT_OBIS_FORM.obis,
      attribute:
        typeof saved.attribute === 'string' ? saved.attribute : DEFAULT_OBIS_FORM.attribute,
      invokeId: typeof saved.invokeId === 'string' ? saved.invokeId : DEFAULT_OBIS_FORM.invokeId,
    };
  }

  function saveObisForm(form) {
    const next = {
      classId: String(form?.classId ?? ''),
      obis: String(form?.obis ?? ''),
      attribute: String(form?.attribute ?? ''),
      invokeId: String(form?.invokeId ?? ''),
    };
    if (global.CommonFeatures && global.CommonFeatures.storage) {
      global.CommonFeatures.storage.writeJson(OBIS_FORM_STORAGE_KEY, next);
    }
    return next;
  }

  function loadObisSwap() {
    if (!global.CommonFeatures || !global.CommonFeatures.storage) {
      return { ...DEFAULT_OBIS_SWAP };
    }
    const saved = global.CommonFeatures.storage.readJson(OBIS_SWAP_STORAGE_KEY, null);
    if (!saved || typeof saved !== 'object') {
      return { ...DEFAULT_OBIS_SWAP };
    }
    const validSource = ['hex', 'comma', 'dash'].includes(saved.source)
      ? saved.source
      : DEFAULT_OBIS_SWAP.source;
    return {
      source: validSource,
      value: typeof saved.value === 'string' ? saved.value : DEFAULT_OBIS_SWAP.value,
    };
  }

  function saveObisSwap(swapState) {
    const validSource = ['hex', 'comma', 'dash'].includes(swapState?.source)
      ? swapState.source
      : 'hex';
    const next = {
      source: validSource,
      value: String(swapState?.value ?? ''),
    };
    if (global.CommonFeatures && global.CommonFeatures.storage) {
      global.CommonFeatures.storage.writeJson(OBIS_SWAP_STORAGE_KEY, next);
    }
    return next;
  }

  const exported = {
    METER_MODES,
    generateRandomDigits,
    encodeOctetStringAscii,
    encodeDeviceAddress,
    buildPrepaymentKey,
    generateMeterBundle,
    removeSpaces,
    encodeSoftwareVersion,
    parseClockData,
    buildObisDescriptor,
    convertObisFromHex,
    convertObisFromDecimal,
    convertObisLines,
    prefs: {
      DEFAULT_SPLIT_RATIO,
      DEFAULT_IO_HEIGHT,
      DEFAULT_METER_MODE,
      DEFAULT_OBIS_FORM,
      DEFAULT_OBIS_SWAP,
      loadSplitRatio,
      saveSplitRatio,
      loadIoHeight,
      saveIoHeight,
      loadMeterMode,
      saveMeterMode,
      loadObisForm,
      saveObisForm,
      loadObisSwap,
      saveObisSwap,
    },
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (global) {
    global.CompanyDataFeature = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);

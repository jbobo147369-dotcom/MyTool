/**
 * 公司文件处理子界面特有核心功能模块（src/pages/sub-company-file/company-file-feature.js）
 * - 支持：升级标识选择、文件类型选择、DLMS/COSEM AXDR 升级包文件名编码与数据解析
 * - 兼容 Node.js（主进程 main-feature.js）与浏览器渲染层（window.CompanyFileFeature）双环境复用
 */
(function initCompanyFileFeature(global) {
  const UPGRADE_DATA_STORAGE_KEY = 'mytool.sub-company-file.upgrade-data.v1';
  const UPGRADE_TYPE_STORAGE_KEY = 'mytool.sub-company-file.upgrade-type.v1';
  const FILE_EXT_STORAGE_KEY = 'mytool.sub-company-file.file-ext.v1';
  const CREATE_PKG_STORAGE_KEY = 'mytool.sub-company-file.create-package.v1';

  const STRUCT_HEADER_HEX = '0203';
  const UPGRADE_FLAG_TAG_HEX = '11';
  const OCTET_STRING_TAG_HEX = '09';
  const MD5_LEN_HEX = '10';

  const UPGRADE_TYPES = [
    { code: '01', name: '全升级', label: '全升级:01' },
    { code: '28', name: '差分升级', label: '差分升级:28' },
    { code: 'C9', name: '工厂参数升级', label: '工厂参数升级:C9' },
    { code: 'CA', name: '客户参数升级', label: '客户参数升级:CA' },
  ];

  const FILE_TYPES = [
    { ext: 'bin', label: 'bin' },
    { ext: 'hex', label: 'hex' },
  ];

  const DEFAULT_UPGRADE_DATA = '';
  const DEFAULT_UPGRADE_TYPE = '28';
  const DEFAULT_FILE_EXT = 'bin';
  const DEFAULT_CREATE_PACKAGE = true;

  const textEncoder = new TextEncoder();

  function normalizePathInput(rawPath) {
    let text = String(rawPath ?? '').trim();
    if (
      (text.startsWith('"') && text.endsWith('"')) ||
      (text.startsWith("'") && text.endsWith("'"))
    ) {
      text = text.slice(1, -1).trim();
    }
    return text;
  }

  function findUpgradeType(code) {
    const normalized = String(code ?? '').trim().toUpperCase();
    return UPGRADE_TYPES.find((item) => item.code === normalized) || null;
  }

  function normalizeFileExt(ext) {
    const cleaned = String(ext ?? '').trim().toLowerCase().replace(/^\./, '');
    return FILE_TYPES.some((item) => item.ext === cleaned) ? cleaned : null;
  }

  /**
   * 将输入字符串按 UTF-8/ASCII 字节编码为 Octet-string：09 + 长度(2位大写HEX) + 数据(大写HEX)
   * 示例：HMS036097104G2601V07 -> 0914484D533033363039373130344732363031563037
   */
  function encodeOctetString(rawText) {
    const text = String(rawText ?? '').trim();
    if (!text) {
      return { ok: false, error: '请输入升级包数据（例如 HMS036097104G2601V07）' };
    }

    const bytes = textEncoder.encode(text);
    if (bytes.length > 255) {
      return {
        ok: false,
        error: `输入数据过长（当前 ${bytes.length} 字节，超出单字节长度上限 255 字节）`,
      };
    }

    const lenHex = bytes.length.toString(16).toUpperCase().padStart(2, '0');
    let dataHex = '';
    for (let i = 0; i < bytes.length; i += 1) {
      dataHex += bytes[i].toString(16).toUpperCase().padStart(2, '0');
    }

    return {
      ok: true,
      text,
      byteLength: bytes.length,
      lenHex,
      dataHex,
      encoded: `${OCTET_STRING_TAG_HEX}${lenHex}${dataHex}`,
    };
  }

  /**
   * 生成带 MD5 校验的升级包文件名及结构解析明细
   * 结构：
   *   0203
   *     11 <升级标识>
   *     09<长度HEX> <输入数据ASCII HEX>
   *     0910 <MD5 32位大写HEX>
   * 后缀：.<bin|hex>
   */
  function buildUpgradeFileSpec(params = {}) {
    const upgradeType = findUpgradeType(params.upgradeTypeCode);
    if (!upgradeType) {
      return { ok: false, error: `不支持的升级标识：${params.upgradeTypeCode}` };
    }

    const fileExt = normalizeFileExt(params.fileExt);
    if (!fileExt) {
      return { ok: false, error: `不支持的生成文件类型：${params.fileExt}` };
    }

    const dataRes = encodeOctetString(params.upgradeData);
    if (!dataRes.ok) {
      return dataRes;
    }

    const md5Hex = String(params.md5 ?? '').trim().toUpperCase();
    if (!/^[0-9A-F]{32}$/.test(md5Hex)) {
      return { ok: false, error: 'MD5 格式无效：应为 32 位十六进制字符串' };
    }

    const upgradeFlagHex = `${UPGRADE_FLAG_TAG_HEX}${upgradeType.code}`;
    const md5OctetHex = `${OCTET_STRING_TAG_HEX}${MD5_LEN_HEX}${md5Hex}`;
    const baseName = `${STRUCT_HEADER_HEX}${upgradeFlagHex}${dataRes.encoded}${md5OctetHex}`;
    const fileName = `${baseName}.${fileExt}`;

    if (fileName.length > 255) {
      return {
        ok: false,
        error: `生成的升级文件名长度（${fileName.length} 字符）超出系统单文件名上限（255 字符），请缩短输入数据`,
      };
    }

    const breakdownText = [
      STRUCT_HEADER_HEX,
      `    ${UPGRADE_FLAG_TAG_HEX} ${upgradeType.code}  （${upgradeType.name}标识）`,
      `    ${OCTET_STRING_TAG_HEX}${dataRes.lenHex} ${dataRes.dataHex}  （输入的数据）`,
      `    ${OCTET_STRING_TAG_HEX}${MD5_LEN_HEX} ${md5Hex}  （MD5）`,
    ].join('\n');

    return {
      ok: true,
      headerHex: STRUCT_HEADER_HEX,
      upgradeType,
      upgradeFlagHex,
      dataLenHex: dataRes.lenHex,
      dataHex: dataRes.dataHex,
      dataOctetHex: dataRes.encoded,
      md5Hex,
      md5OctetHex,
      fileExt,
      baseName,
      fileName,
      breakdownText,
    };
  }

  /**
   * 实时预览解析结构（MD5 尚未计算时以占位符展示）
   */
  function buildPreviewBreakdown(params = {}) {
    const upgradeType = findUpgradeType(params.upgradeTypeCode) || UPGRADE_TYPES[1];
    const fileExt = normalizeFileExt(params.fileExt) || DEFAULT_FILE_EXT;
    const rawData = String(params.upgradeData ?? '').trim();
    const md5Clean = String(params.md5 ?? '').trim().toUpperCase();
    const hasValidMd5 = /^[0-9A-F]{32}$/.test(md5Clean);

    let dataPartText = '09<长度> <待输入数据HEX>';
    let dataEncoded = '';
    if (rawData) {
      const encodedRes = encodeOctetString(rawData);
      if (encodedRes.ok) {
        dataPartText = `${OCTET_STRING_TAG_HEX}${encodedRes.lenHex} ${encodedRes.dataHex}`;
        dataEncoded = encodedRes.encoded;
      } else {
        dataPartText = `<${encodedRes.error}>`;
      }
    }

    const md5Display = hasValidMd5 ? md5Clean : '<点击“计算”后生成32位MD5>';
    const breakdownText = [
      STRUCT_HEADER_HEX,
      `    ${UPGRADE_FLAG_TAG_HEX} ${upgradeType.code}  （${upgradeType.name}标识）`,
      `    ${dataPartText}  （输入的数据）`,
      `    ${OCTET_STRING_TAG_HEX}${MD5_LEN_HEX} ${md5Display}  （MD5）`,
    ].join('\n');

    const fileName =
      dataEncoded && hasValidMd5
        ? `${STRUCT_HEADER_HEX}${UPGRADE_FLAG_TAG_HEX}${upgradeType.code}${dataEncoded}${OCTET_STRING_TAG_HEX}${MD5_LEN_HEX}${md5Clean}.${fileExt}`
        : '';

    return {
      breakdownText,
      fileName,
      isComplete: Boolean(fileName),
    };
  }

  function formatFileSize(bytes) {
    const size = Number(bytes);
    if (!Number.isFinite(size) || size < 0) return '';
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(2)} KB`;
    return `${(size / (1024 * 1024)).toFixed(2)} MB`;
  }

  // =========================================================================
  // 界面偏好持久化
  // =========================================================================

  function loadUpgradeData() {
    if (!global.CommonFeatures || !global.CommonFeatures.storage) return DEFAULT_UPGRADE_DATA;
    const saved = global.CommonFeatures.storage.readJson(
      UPGRADE_DATA_STORAGE_KEY,
      DEFAULT_UPGRADE_DATA
    );
    return typeof saved === 'string' ? saved : DEFAULT_UPGRADE_DATA;
  }

  function saveUpgradeData(value) {
    const next = String(value ?? '');
    if (global.CommonFeatures && global.CommonFeatures.storage) {
      global.CommonFeatures.storage.writeJson(UPGRADE_DATA_STORAGE_KEY, next);
    }
    return next;
  }

  function loadUpgradeType() {
    if (!global.CommonFeatures || !global.CommonFeatures.storage) return DEFAULT_UPGRADE_TYPE;
    const saved = global.CommonFeatures.storage.readJson(
      UPGRADE_TYPE_STORAGE_KEY,
      DEFAULT_UPGRADE_TYPE
    );
    return findUpgradeType(saved) ? String(saved).toUpperCase() : DEFAULT_UPGRADE_TYPE;
  }

  function saveUpgradeType(code) {
    const valid = findUpgradeType(code) ? String(code).toUpperCase() : DEFAULT_UPGRADE_TYPE;
    if (global.CommonFeatures && global.CommonFeatures.storage) {
      global.CommonFeatures.storage.writeJson(UPGRADE_TYPE_STORAGE_KEY, valid);
    }
    return valid;
  }

  function loadFileExt() {
    if (!global.CommonFeatures || !global.CommonFeatures.storage) return DEFAULT_FILE_EXT;
    const saved = global.CommonFeatures.storage.readJson(FILE_EXT_STORAGE_KEY, DEFAULT_FILE_EXT);
    return normalizeFileExt(saved) || DEFAULT_FILE_EXT;
  }

  function saveFileExt(ext) {
    const valid = normalizeFileExt(ext) || DEFAULT_FILE_EXT;
    if (global.CommonFeatures && global.CommonFeatures.storage) {
      global.CommonFeatures.storage.writeJson(FILE_EXT_STORAGE_KEY, valid);
    }
    return valid;
  }

  function loadCreatePackage() {
    if (!global.CommonFeatures || !global.CommonFeatures.storage) return DEFAULT_CREATE_PACKAGE;
    const saved = global.CommonFeatures.storage.readJson(
      CREATE_PKG_STORAGE_KEY,
      DEFAULT_CREATE_PACKAGE
    );
    return typeof saved === 'boolean' ? saved : DEFAULT_CREATE_PACKAGE;
  }

  function saveCreatePackage(checked) {
    const next = Boolean(checked);
    if (global.CommonFeatures && global.CommonFeatures.storage) {
      global.CommonFeatures.storage.writeJson(CREATE_PKG_STORAGE_KEY, next);
    }
    return next;
  }

  const exported = {
    STRUCT_HEADER_HEX,
    UPGRADE_TYPES,
    FILE_TYPES,
    normalizePathInput,
    findUpgradeType,
    normalizeFileExt,
    encodeOctetString,
    buildUpgradeFileSpec,
    buildPreviewBreakdown,
    formatFileSize,
    prefs: {
      DEFAULT_UPGRADE_DATA,
      DEFAULT_UPGRADE_TYPE,
      DEFAULT_FILE_EXT,
      DEFAULT_CREATE_PACKAGE,
      loadUpgradeData,
      saveUpgradeData,
      loadUpgradeType,
      saveUpgradeType,
      loadFileExt,
      saveFileExt,
      loadCreatePackage,
      saveCreatePackage,
    },
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (global) {
    global.CompanyFileFeature = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);

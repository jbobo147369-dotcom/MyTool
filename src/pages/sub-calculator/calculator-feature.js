/**
 * 计算器子界面统一核心功能模块（src/pages/sub-calculator/calculator-feature.js）
 * - 统一表达式求值引擎：同一表达式内无缝支持科学计算（三角/双曲/对数/幂根/阶乘/常量/浮点）
 *   与程序员计算（0x/0b/0o 进制字面量、多进制模式、64/32/16/8位 BigInt 位运算与循环移位）
 * - 支持多行按行求值（支持 Ans 引用上一有效行结果、空行/注释行跳过）
 * - 计算历史本地持久化 + 布局宽度比例持久化
 */
(function initCalculatorFeature(global) {
  const HISTORY_STORAGE_KEY = 'mytool.sub-calculator.history.v2';
  const SPLIT_RATIO_STORAGE_KEY = 'mytool.sub-calculator.split-ratio.v4';
  const DEFAULT_SPLIT_RATIO = 0.65;
  const IO_HEIGHT_STORAGE_KEY = 'mytool.sub-calculator.io-height.v4';
  const DEFAULT_IO_HEIGHT = null;
  const MAX_HISTORY_ITEMS = 80;

  const WORD_SIZES = {
    QWORD: 64,
    DWORD: 32,
    WORD: 16,
    BYTE: 8,
  };

  const VALID_BASES = [16, 10, 8, 2];

  // =========================================================================
  // 数值与位宽辅助工具
  // =========================================================================

  function getBitWidth(wordSize) {
    return WORD_SIZES[wordSize] || 64;
  }

  function toUnsignedBigInt(value, wordSize = 'QWORD') {
    const bits = getBitWidth(wordSize);
    return BigInt.asUintN(bits, BigInt(value));
  }

  function toSignedBigInt(value, wordSize = 'QWORD') {
    const bits = getBitWidth(wordSize);
    return BigInt.asIntN(bits, BigInt(value));
  }

  function normalizeProgrammerValue(value, wordSize = 'QWORD', signed = true) {
    const bits = getBitWidth(wordSize);
    const big = BigInt(value);
    return signed ? BigInt.asIntN(bits, big) : BigInt.asUintN(bits, big);
  }

  function cleanFloat(num) {
    if (!Number.isFinite(num)) return num;
    if (Object.is(num, -0) || Math.abs(num) === 0) return 0;
    const cleaned = Number(num.toPrecision(14));
    return Object.is(cleaned, -0) ? 0 : cleaned;
  }

  function groupFromRight(str, size, sep) {
    if (!str) return '0';
    const chunks = [];
    for (let i = str.length; i > 0; i -= size) {
      chunks.unshift(str.slice(Math.max(0, i - size), i));
    }
    return chunks.join(sep);
  }

  function formatScientificResult(value, forceExp = false) {
    if (!Number.isFinite(value)) {
      throw new Error('计算结果溢出或无效');
    }
    const clean = cleanFloat(value);
    if (clean === 0) return '0';

    const abs = Math.abs(clean);
    if (forceExp || abs >= 1e13 || (abs > 0 && abs < 1e-8)) {
      const expStr = clean.toExponential(8).replace('e', 'E');
      return expStr.replace(/\.?0+E/, 'E');
    }

    const str = String(clean);
    if (str.includes('e') || str.includes('E')) {
      return str.replace(/\.?0+e/i, 'E');
    }
    return str;
  }

  function formatDecimalWithCommas(str) {
    if (!str || str.includes('e') || str.includes('E') || !/^-?\d+(\.\d+)?$/.test(str)) {
      return str;
    }
    const neg = str.startsWith('-');
    const body = neg ? str.slice(1) : str;
    const [intPart, decPart] = body.split('.');
    const groupedInt = groupFromRight(intPart, 3, ',');
    return `${neg ? '-' : ''}${groupedInt}${decPart !== undefined ? `.${decPart}` : ''}`;
  }

  function parseBigIntRadix(digits, radix) {
    const clean = String(digits || '')
      .replace(/[\s,_]/g, '')
      .toUpperCase();
    if (!clean) throw new Error('数字格式无效');
    const base = BigInt(radix);
    let acc = 0n;
    for (let i = 0; i < clean.length; i += 1) {
      const d = parseInt(clean[i], radix);
      if (Number.isNaN(d) || d >= radix) {
        throw new Error(`数字 "${clean}" 包含非 ${radix} 进制字符`);
      }
      acc = acc * base + BigInt(d);
    }
    return acc;
  }

  function formatProgrammerBase(value, base, wordSize = 'QWORD', signed = true, grouped = true) {
    const normalized = normalizeProgrammerValue(value, wordSize, signed);
    const unsigned = toUnsignedBigInt(normalized, wordSize);

    if (base === 10) {
      const str = normalized.toString(10);
      if (!grouped) return str;
      const neg = str.startsWith('-');
      const body = neg ? str.slice(1) : str;
      return `${neg ? '-' : ''}${groupFromRight(body, 3, ',')}`;
    }
    if (base === 16) {
      const hex = unsigned.toString(16).toUpperCase();
      return grouped ? groupFromRight(hex, 4, ' ') : hex;
    }
    if (base === 8) {
      const oct = unsigned.toString(8);
      return grouped ? groupFromRight(oct, 3, ' ') : oct;
    }
    if (base === 2) {
      const rawBin = unsigned.toString(2);
      const padLen = Math.ceil(rawBin.length / 4) * 4;
      const padded = rawBin.padStart(padLen, '0');
      return grouped ? groupFromRight(padded, 4, ' ') : rawBin;
    }
    throw new Error(`不支持的进制: ${base}`);
  }

  function formatAllBases(value, wordSize = 'QWORD', signed = true) {
    return {
      HEX: formatProgrammerBase(value, 16, wordSize, signed, true),
      DEC: formatProgrammerBase(value, 10, wordSize, signed, true),
      OCT: formatProgrammerBase(value, 8, wordSize, signed, true),
      BIN: formatProgrammerBase(value, 2, wordSize, signed, true),
      raw: {
        HEX: formatProgrammerBase(value, 16, wordSize, signed, false),
        DEC: formatProgrammerBase(value, 10, wordSize, signed, false),
        OCT: formatProgrammerBase(value, 8, wordSize, signed, false),
        BIN: formatProgrammerBase(value, 2, wordSize, signed, false),
      },
    };
  }

  // =========================================================================
  // 程序员位操作与移位
  // =========================================================================

  function programmerShiftLeft(a, count, wordSize = 'QWORD', signed = true) {
    const bits = getBitWidth(wordSize);
    const shift = BigInt(count);
    if (shift < 0n) return programmerShiftRight(a, -shift, wordSize, signed);
    if (shift >= BigInt(bits)) return 0n;
    const u = toUnsignedBigInt(a, wordSize);
    return normalizeProgrammerValue(u << shift, wordSize, signed);
  }

  function programmerShiftRight(a, count, wordSize = 'QWORD', signed = true) {
    const bits = getBitWidth(wordSize);
    const shift = BigInt(count);
    if (shift < 0n) return programmerShiftLeft(a, -shift, wordSize, signed);
    if (signed) {
      const s = toSignedBigInt(a, wordSize);
      const capped = shift >= BigInt(bits) ? BigInt(bits - 1) : shift;
      return normalizeProgrammerValue(s >> capped, wordSize, true);
    }
    if (shift >= BigInt(bits)) return 0n;
    const u = toUnsignedBigInt(a, wordSize);
    return normalizeProgrammerValue(u >> shift, wordSize, false);
  }

  function programmerRotateLeft(a, count, wordSize = 'QWORD', signed = true) {
    const bits = BigInt(getBitWidth(wordSize));
    const k = ((BigInt(count) % bits) + bits) % bits;
    const u = toUnsignedBigInt(a, wordSize);
    if (k === 0n) return normalizeProgrammerValue(u, wordSize, signed);
    const res = (u << k) | (u >> (bits - k));
    return normalizeProgrammerValue(res, wordSize, signed);
  }

  function programmerRotateRight(a, count, wordSize = 'QWORD', signed = true) {
    const bits = BigInt(getBitWidth(wordSize));
    const k = ((BigInt(count) % bits) + bits) % bits;
    const u = toUnsignedBigInt(a, wordSize);
    if (k === 0n) return normalizeProgrammerValue(u, wordSize, signed);
    const res = (u >> k) | (u << (bits - k));
    return normalizeProgrammerValue(res, wordSize, signed);
  }

  function programmerBitwiseNot(a, wordSize = 'QWORD', signed = true) {
    const u = toUnsignedBigInt(a, wordSize);
    return normalizeProgrammerValue(~u, wordSize, signed);
  }

  function getBit(value, bitIndex, wordSize = 'QWORD') {
    const u = toUnsignedBigInt(value, wordSize);
    return Number((u >> BigInt(bitIndex)) & 1n);
  }

  function toggleBit(value, bitIndex, wordSize = 'QWORD', signed = true) {
    const bits = getBitWidth(wordSize);
    if (bitIndex < 0 || bitIndex >= bits) {
      return normalizeProgrammerValue(value, wordSize, signed);
    }
    const u = toUnsignedBigInt(value, wordSize);
    return normalizeProgrammerValue(u ^ (1n << BigInt(bitIndex)), wordSize, signed);
  }

  function setAllBits(bitVal, wordSize = 'QWORD', signed = true) {
    const bits = getBitWidth(wordSize);
    if (!bitVal) return 0n;
    return normalizeProgrammerValue((1n << BigInt(bits)) - 1n, wordSize, signed);
  }

  function getWordRangeText(wordSize, signed) {
    const bits = getBitWidth(wordSize);
    if (signed) {
      const min = -(1n << BigInt(bits - 1));
      const max = (1n << BigInt(bits - 1)) - 1n;
      return `${min.toString(10)} ~ ${max.toString(10)}`;
    }
    const max = (1n << BigInt(bits)) - 1n;
    return `0 ~ ${max.toString(10)}`;
  }

  // =========================================================================
  // 科学函数实现
  // =========================================================================

  function toRadians(val, angleMode) {
    if (angleMode === 'DEG') return (val * Math.PI) / 180;
    if (angleMode === 'GRAD') return (val * Math.PI) / 200;
    return val;
  }

  function fromRadians(rad, angleMode) {
    if (angleMode === 'DEG') return (rad * 180) / Math.PI;
    if (angleMode === 'GRAD') return (rad * 200) / Math.PI;
    return rad;
  }

  function exactTrig(fn, val, angleMode) {
    if (angleMode === 'DEG' || angleMode === 'GRAD') {
      const fullTurn = angleMode === 'DEG' ? 360 : 400;
      const quarter = fullTurn / 4;
      const norm = ((val % fullTurn) + fullTurn) % fullTurn;
      const near = (target) => Math.abs(norm - target) < 1e-12;

      if (fn === 'sin') {
        if (near(0) || near(quarter * 2) || near(fullTurn)) return 0;
        if (near(quarter)) return 1;
        if (near(quarter * 3)) return -1;
      } else if (fn === 'cos') {
        if (near(0) || near(fullTurn)) return 1;
        if (near(quarter) || near(quarter * 3)) return 0;
        if (near(quarter * 2)) return -1;
      } else if (fn === 'tan') {
        if (near(quarter) || near(quarter * 3)) {
          throw new Error('正切函数在该角度无定义');
        }
        if (near(0) || near(quarter * 2) || near(fullTurn)) return 0;
        if (near(quarter / 2) || near(quarter * 2.5)) return 1;
        if (near(quarter * 1.5) || near(quarter * 3.5)) return -1;
      }
    }

    const rad = toRadians(val, angleMode);
    if (fn === 'sin') return Math.sin(rad);
    if (fn === 'cos') return Math.cos(rad);
    if (fn === 'tan') {
      if (Math.abs(Math.cos(rad)) < 1e-15) {
        throw new Error('正切函数在该角度无定义');
      }
      return Math.tan(rad);
    }
    throw new Error(`未知三角函数: ${fn}`);
  }

  function factorial(n) {
    if (!Number.isFinite(n) || n < 0 || Math.floor(n) !== n) {
      throw new Error('阶乘仅支持非负整数');
    }
    if (n > 170) {
      throw new Error('阶乘结果超出数值范围');
    }
    let res = 1;
    for (let i = 2; i <= n; i += 1) {
      res *= i;
    }
    return res;
  }

  function applyScientificFunction(name, arg, angleMode) {
    switch (name) {
      case 'sin':
      case 'cos':
      case 'tan':
        return exactTrig(name, arg, angleMode);
      case 'asin':
        if (arg < -1 || arg > 1) throw new Error('asin 参数必须在 [-1, 1]');
        return fromRadians(Math.asin(arg), angleMode);
      case 'acos':
        if (arg < -1 || arg > 1) throw new Error('acos 参数必须在 [-1, 1]');
        return fromRadians(Math.acos(arg), angleMode);
      case 'atan':
        return fromRadians(Math.atan(arg), angleMode);
      case 'sinh':
        return Math.sinh(arg);
      case 'cosh':
        return Math.cosh(arg);
      case 'tanh':
        return Math.tanh(arg);
      case 'asinh':
        return Math.asinh(arg);
      case 'acosh':
        if (arg < 1) throw new Error('acosh 参数必须 ≥ 1');
        return Math.acosh(arg);
      case 'atanh':
        if (arg <= -1 || arg >= 1) throw new Error('atanh 参数必须在 (-1, 1)');
        return Math.atanh(arg);
      case 'ln':
        if (arg <= 0) throw new Error('对数参数必须大于 0');
        return Math.log(arg);
      case 'log':
        if (arg <= 0) throw new Error('对数参数必须大于 0');
        return Math.log10(arg);
      case 'log2':
        if (arg <= 0) throw new Error('对数参数必须大于 0');
        return Math.log2(arg);
      case 'sqrt':
        if (arg < 0) throw new Error('负数无法开平方根');
        return Math.sqrt(arg);
      case 'cbrt':
        return Math.cbrt(arg);
      case 'abs':
        return Math.abs(arg);
      case 'exp':
        return Math.exp(arg);
      case 'floor':
        return Math.floor(arg);
      case 'ceil':
        return Math.ceil(arg);
      case 'round':
        return Math.round(arg);
      case 'neg':
        return -arg;
      default:
        throw new Error(`未知函数: ${name}`);
    }
  }

  // =========================================================================
  // 统一表达式词法与语法求值引擎（支持混合科学 + 程序员运算）
  // 内部值表示：{ kind: 'int', value: BigInt } | { kind: 'float', value: Number }
  // =========================================================================

  const UNARY_FUNCTIONS = new Set([
    'sin',
    'cos',
    'tan',
    'asin',
    'acos',
    'atan',
    'sinh',
    'cosh',
    'tanh',
    'asinh',
    'acosh',
    'atanh',
    'ln',
    'log',
    'log2',
    'sqrt',
    'cbrt',
    'abs',
    'exp',
    'floor',
    'ceil',
    'round',
    'neg',
    'not',
  ]);

  const BINARY_FUNCTIONS = new Set(['rol', 'ror']);

  const KEYWORD_OPS = new Set(['mod', 'yroot', 'and', 'or', 'xor', 'nand', 'nor', 'lsh', 'rsh', 'rol', 'ror']);

  const CONSTANTS = new Set(['pi', 'π', 'e', 'ans', 'rand']);

  function asFloat(v) {
    if (v.kind === 'float') return v.value;
    const num = Number(v.value);
    if (!Number.isFinite(num)) {
      throw new Error('整数超出浮点精度范围');
    }
    return num;
  }

  function asBigInt(v) {
    if (v.kind === 'int') return v.value;
    if (!Number.isFinite(v.value)) {
      throw new Error('数值无效，无法进行位运算');
    }
    return BigInt(Math.trunc(v.value));
  }

  function makeInt(big) {
    return { kind: 'int', value: BigInt(big) };
  }

  function makeFloat(num) {
    if (!Number.isFinite(num)) {
      throw new Error('计算结果溢出或无效');
    }
    return { kind: 'float', value: cleanFloat(num) };
  }

  function tokenizeUnified(rawExpr, options = {}) {
    const base = VALID_BASES.includes(options.base) ? options.base : 10;
    const expr = String(rawExpr || '')
      .replace(/×/g, '*')
      .replace(/÷/g, '/')
      .replace(/−/g, '-')
      .replace(/«/g, '<<')
      .replace(/»/g, '>>')
      .replace(/√/g, 'sqrt')
      .replace(/∛/g, 'cbrt')
      .replace(/，/g, ',')
      .replace(/（/g, '(')
      .replace(/）/g, ')')
      .trim();

    if (!expr) {
      throw new Error('请输入表达式');
    }

    const tokens = [];
    let i = 0;

    while (i < expr.length) {
      const ch = expr[i];

      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }

      // 显式进制前缀字面量：0x / 0b / 0o（任何模式下均有效）
      if (ch === '0' && i + 1 < expr.length && /[xXbBoO]/.test(expr[i + 1])) {
        const prefix = expr[i + 1].toLowerCase();
        const radix = prefix === 'x' ? 16 : prefix === 'b' ? 2 : 8;
        const digitRe = prefix === 'x' ? /[0-9a-fA-F_]/ : prefix === 'b' ? /[01_]/ : /[0-7_]/;
        i += 2;
        const start = i;
        while (i < expr.length && digitRe.test(expr[i])) i += 1;
        const rawDigits = expr.slice(start, i).replace(/_/g, '');
        if (!rawDigits) {
          throw new Error(`无效的 0${prefix} 数值`);
        }
        tokens.push({ type: 'int', value: parseBigIntRadix(rawDigits, radix), explicitBase: radix });
        continue;
      }

      // 移位运算符 << 和 >>，整除 //
      if ((ch === '<' && expr[i + 1] === '<') || (ch === '>' && expr[i + 1] === '>')) {
        tokens.push({ type: 'op', value: ch === '<' ? 'lsh' : 'rsh' });
        i += 2;
        continue;
      }
      if (ch === '/' && expr[i + 1] === '/') {
        tokens.push({ type: 'op', value: '//' });
        i += 2;
        continue;
      }

      // HEX 模式下优先尝试识别纯十六进制数字，但保留明确函数名与关键词（如 sin, and, xor, rol, ans）
      if (base === 16 && /[0-9a-fA-F]/.test(ch)) {
        let j = i;
        while (j < expr.length && /[a-zA-Z0-9_]/.test(expr[j])) j += 1;
        const word = expr.slice(i, j);
        const lower = word.toLowerCase();
        const isKnownKeyword =
          UNARY_FUNCTIONS.has(lower) ||
          BINARY_FUNCTIONS.has(lower) ||
          KEYWORD_OPS.has(lower) ||
          (lower !== 'e' && CONSTANTS.has(lower));

        if (!isKnownKeyword && /^[0-9a-fA-F_]+$/.test(word)) {
          tokens.push({ type: 'int', value: parseBigIntRadix(word, 16), explicitBase: 16 });
          i = j;
          continue;
        }
      }

      // 数字字面量（支持下划线分隔、小数与大写 E 科学计数法）
      if (/[0-9.]/.test(ch)) {
        const start = i;
        let dotCount = 0;
        while (i < expr.length && /[0-9._]/.test(expr[i])) {
          if (expr[i] === '.') dotCount += 1;
          i += 1;
        }
        let hasExp = false;
        if (
          base === 10 &&
          i < expr.length &&
          expr[i] === 'E' &&
          ((i + 1 < expr.length && /[0-9]/.test(expr[i + 1])) ||
            (i + 2 < expr.length &&
              (expr[i + 1] === '+' || expr[i + 1] === '-') &&
              /[0-9]/.test(expr[i + 2])))
        ) {
          hasExp = true;
          i += 1;
          if (expr[i] === '+' || expr[i] === '-') i += 1;
          while (i < expr.length && /[0-9]/.test(expr[i])) i += 1;
        }

        const rawNum = expr.slice(start, i).replace(/_/g, '');
        if (dotCount > 1 || rawNum === '.') {
          throw new Error('数字格式无效');
        }

        if (dotCount === 0 && !hasExp) {
          tokens.push({ type: 'int', value: parseBigIntRadix(rawNum, base) });
        } else {
          const fVal = Number(rawNum);
          if (!Number.isFinite(fVal)) throw new Error('数值溢出');
          tokens.push({ type: 'float', value: fVal });
        }
        continue;
      }

      if (ch === 'π') {
        tokens.push({ type: 'const', value: 'pi' });
        i += 1;
        continue;
      }

      // 标识符（函数 / 常量 / 关键词运算符）
      if (/[a-zA-Z]/.test(ch)) {
        const start = i;
        while (i < expr.length && /[a-zA-Z0-9]/.test(expr[i])) i += 1;
        const word = expr.slice(start, i).toLowerCase();

        // 若 rol/ror 后面紧跟 (，则作为双参数函数 rol(a, b)，否则作为中缀运算符 a rol b
        if (BINARY_FUNCTIONS.has(word)) {
          let look = i;
          while (look < expr.length && /\s/.test(expr[look])) look += 1;
          if (expr[look] === '(') {
            tokens.push({ type: 'bifunc', value: word });
          } else {
            tokens.push({ type: 'op', value: word });
          }
        } else if (word === 'not') {
          tokens.push({ type: 'op', value: '~' });
        } else if (KEYWORD_OPS.has(word)) {
          tokens.push({ type: 'op', value: word });
        } else if (UNARY_FUNCTIONS.has(word)) {
          tokens.push({ type: 'func', value: word });
        } else if (CONSTANTS.has(word)) {
          tokens.push({ type: 'const', value: word });
        } else {
          throw new Error(`无法识别的符号: ${expr.slice(start, i)}`);
        }
        continue;
      }

      // 单字符符号
      if (ch === '(') {
        tokens.push({ type: 'lparen', value: '(' });
        i += 1;
        continue;
      }
      if (ch === ')') {
        tokens.push({ type: 'rparen', value: ')' });
        i += 1;
        continue;
      }
      if (ch === ',') {
        tokens.push({ type: 'comma', value: ',' });
        i += 1;
        continue;
      }
      if (ch === '!' || ch === '%') {
        tokens.push({ type: 'postfix', value: ch });
        i += 1;
        continue;
      }
      if (ch === '&') {
        tokens.push({ type: 'op', value: 'and' });
        i += 1;
        continue;
      }
      if (ch === '|') {
        tokens.push({ type: 'op', value: 'or' });
        i += 1;
        continue;
      }
      if (ch === '~') {
        tokens.push({ type: 'op', value: '~' });
        i += 1;
        continue;
      }
      if ('+-*/^'.includes(ch)) {
        tokens.push({ type: 'op', value: ch });
        i += 1;
        continue;
      }

      throw new Error(`包含不支持的字符: ${ch}`);
    }

    // 自动补全隐式乘法（如 2π、2(3+4)、(1+2)(3+4)、2sin(30)）
    const expanded = [];
    for (let idx = 0; idx < tokens.length; idx += 1) {
      const curr = tokens[idx];
      if (idx > 0) {
        const prev = tokens[idx - 1];
        const prevEndsValue =
          prev.type === 'int' ||
          prev.type === 'float' ||
          prev.type === 'const' ||
          prev.type === 'rparen' ||
          prev.type === 'postfix';
        const currStartsValue =
          curr.type === 'int' ||
          curr.type === 'float' ||
          curr.type === 'const' ||
          curr.type === 'func' ||
          curr.type === 'bifunc' ||
          curr.type === 'lparen';
        if (prevEndsValue && currStartsValue) {
          expanded.push({ type: 'op', value: '*' });
        }
      }
      expanded.push(curr);
    }

    // 自动补全未闭合右括号
    let balance = 0;
    for (const tok of expanded) {
      if (tok.type === 'lparen') balance += 1;
      if (tok.type === 'rparen') balance -= 1;
      if (balance < 0) throw new Error('括号不匹配');
    }
    while (balance > 0) {
      expanded.push({ type: 'rparen', value: ')' });
      balance -= 1;
    }

    return expanded;
  }

  function evaluateUnified(rawExpr, options = {}) {
    const angleMode = options.angleMode || 'DEG';
    const base = VALID_BASES.includes(options.base) ? options.base : 10;
    const wordSize = WORD_SIZES[options.wordSize] ? options.wordSize : 'QWORD';
    const signed = options.signed !== false;
    const ans = options.ans || makeInt(0n);

    const tokens = tokenizeUnified(rawExpr, { base });
    let pos = 0;
    let usedBitwiseOrNonDec = base !== 10;

    for (const tok of tokens) {
      if (
        tok.explicitBase ||
        (tok.type === 'op' && ['and', 'or', 'xor', 'nand', 'nor', 'lsh', 'rsh', 'rol', 'ror', '~'].includes(tok.value)) ||
        tok.type === 'bifunc'
      ) {
        usedBitwiseOrNonDec = true;
      }
    }

    const normProg = (big) => normalizeProgrammerValue(big, wordSize, signed);
    const toU = (big) => toUnsignedBigInt(big, wordSize);

    const peek = () => tokens[pos] || null;
    const consume = () => tokens[pos++];

    // 运算符优先级（从低到高）：
    // 1. OR / NOR
    // 2. XOR
    // 3. AND / NAND
    // 4. Shift / Rotate (<<, >>, RoL, RoR)
    // 5. Add / Sub (+, -)
    // 6. Mul / Div / IntDiv / Mod (*, /, //, mod)
    // 7. Unary (+, -, ~)
    // 8. Power / yroot (^, yroot)
    // 9. Postfix (!, %)
    // 10. Primary

    function parseBitOr() {
      let left = parseBitXor();
      while (peek() && peek().type === 'op' && (peek().value === 'or' || peek().value === 'nor')) {
        const op = consume().value;
        const right = parseBitXor();
        const combined = toU(asBigInt(left)) | toU(asBigInt(right));
        left = makeInt(op === 'or' ? normProg(combined) : normProg(~combined));
      }
      return left;
    }

    function parseBitXor() {
      let left = parseBitAnd();
      while (peek() && peek().type === 'op' && peek().value === 'xor') {
        consume();
        const right = parseBitAnd();
        left = makeInt(normProg(toU(asBigInt(left)) ^ toU(asBigInt(right))));
      }
      return left;
    }

    function parseBitAnd() {
      let left = parseShift();
      while (peek() && peek().type === 'op' && (peek().value === 'and' || peek().value === 'nand')) {
        const op = consume().value;
        const right = parseShift();
        const combined = toU(asBigInt(left)) & toU(asBigInt(right));
        left = makeInt(op === 'and' ? normProg(combined) : normProg(~combined));
      }
      return left;
    }

    function parseShift() {
      let left = parseAddSub();
      while (
        peek() &&
        peek().type === 'op' &&
        (peek().value === 'lsh' ||
          peek().value === 'rsh' ||
          peek().value === 'rol' ||
          peek().value === 'ror')
      ) {
        const op = consume().value;
        const right = parseAddSub();
        const a = asBigInt(left);
        const b = asBigInt(right);
        if (op === 'lsh') left = makeInt(programmerShiftLeft(a, b, wordSize, signed));
        else if (op === 'rsh') left = makeInt(programmerShiftRight(a, b, wordSize, signed));
        else if (op === 'rol') left = makeInt(programmerRotateLeft(a, b, wordSize, signed));
        else left = makeInt(programmerRotateRight(a, b, wordSize, signed));
      }
      return left;
    }

    function parseAddSub() {
      let left = parseMulDiv();
      while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        const right = parseMulDiv();
        if (left.kind === 'int' && right.kind === 'int') {
          const raw = op === '+' ? left.value + right.value : left.value - right.value;
          left = makeInt(base !== 10 ? normProg(raw) : raw);
        } else {
          const a = asFloat(left);
          const b = asFloat(right);
          left = makeFloat(op === '+' ? a + b : a - b);
        }
      }
      return left;
    }

    function parseMulDiv() {
      let left = parseUnary();
      while (
        peek() &&
        peek().type === 'op' &&
        (peek().value === '*' ||
          peek().value === '/' ||
          peek().value === '//' ||
          peek().value === 'mod')
      ) {
        const op = consume().value;
        const right = parseUnary();

        if (op === '*') {
          if (left.kind === 'int' && right.kind === 'int') {
            const raw = left.value * right.value;
            left = makeInt(base !== 10 ? normProg(raw) : raw);
          } else {
            left = makeFloat(asFloat(left) * asFloat(right));
          }
        } else if (op === '//' || (op === '/' && base !== 10 && left.kind === 'int' && right.kind === 'int')) {
          const b = asBigInt(right);
          if (b === 0n) throw new Error('除数不能为零');
          const raw = asBigInt(left) / b;
          left = makeInt(base !== 10 ? normProg(raw) : raw);
        } else if (op === '/') {
          const b = asFloat(right);
          if (b === 0) throw new Error('除数不能为零');
          const res = asFloat(left) / b;
          left = makeFloat(res);
        } else {
          // mod
          if (left.kind === 'int' && right.kind === 'int') {
            if (right.value === 0n) throw new Error('取模除数不能为零');
            const raw = left.value % right.value;
            left = makeInt(base !== 10 ? normProg(raw) : raw);
          } else {
            const b = asFloat(right);
            if (b === 0) throw new Error('取模除数不能为零');
            left = makeFloat(asFloat(left) % b);
          }
        }
      }
      return left;
    }

    function parseUnary() {
      if (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-' || peek().value === '~')) {
        const op = consume().value;
        const val = parseUnary();
        if (op === '~') {
          return makeInt(programmerBitwiseNot(asBigInt(val), wordSize, signed));
        }
        if (op === '-') {
          if (val.kind === 'int') {
            return makeInt(base !== 10 ? normProg(-val.value) : -val.value);
          }
          return makeFloat(-val.value);
        }
        return val;
      }
      return parsePower();
    }

    function parsePower() {
      let baseVal = parsePostfix();
      if (peek() && peek().type === 'op' && (peek().value === '^' || peek().value === 'yroot')) {
        const op = consume().value;
        const expVal = parseUnary();
        if (op === '^') {
          // 精确非负小整数幂保留 BigInt（如 2^63 - 1）
          if (
            baseVal.kind === 'int' &&
            expVal.kind === 'int' &&
            expVal.value >= 0n &&
            expVal.value <= 256n
          ) {
            const res = baseVal.value ** expVal.value;
            baseVal = makeInt(base !== 10 ? normProg(res) : res);
          } else {
            baseVal = makeFloat(Math.pow(asFloat(baseVal), asFloat(expVal)));
          }
        } else {
          const b = asFloat(baseVal);
          const e = asFloat(expVal);
          if (e === 0) throw new Error('开方次数不能为零');
          if (b < 0) {
            if (Math.floor(e) === e && Math.abs(e) % 2 === 1) {
              baseVal = makeFloat(-Math.pow(-b, 1 / e));
            } else {
              throw new Error('负数无法开偶次或小数次方根');
            }
          } else {
            baseVal = makeFloat(Math.pow(b, 1 / e));
          }
        }
      }
      return baseVal;
    }

    function parsePostfix() {
      let val = parsePrimary();
      while (peek() && peek().type === 'postfix') {
        const op = consume().value;
        if (op === '!') {
          val = makeFloat(factorial(asFloat(val)));
        } else if (op === '%') {
          val = makeFloat(asFloat(val) / 100);
        }
      }
      return val;
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) throw new Error('表达式不完整');

      if (tok.type === 'int') {
        consume();
        return makeInt(tok.explicitBase || base !== 10 ? normProg(tok.value) : tok.value);
      }

      if (tok.type === 'float') {
        consume();
        return makeFloat(tok.value);
      }

      if (tok.type === 'const') {
        consume();
        if (tok.value === 'pi') return makeFloat(Math.PI);
        if (tok.value === 'e') return makeFloat(Math.E);
        if (tok.value === 'rand') return makeFloat(Math.random());
        if (tok.value === 'ans') return ans;
      }

      if (tok.type === 'bifunc') {
        const fn = consume().value;
        if (!peek() || peek().type !== 'lparen') throw new Error(`${fn} 需要括号参数`);
        consume();
        const arg1 = parseBitOr();
        if (!peek() || peek().type !== 'comma') throw new Error(`${fn} 需要两个参数，用逗号分隔`);
        consume();
        const arg2 = parseBitOr();
        if (!peek() || peek().type !== 'rparen') throw new Error('函数括号未闭合');
        consume();
        const a = asBigInt(arg1);
        const b = asBigInt(arg2);
        return makeInt(
          fn === 'rol'
            ? programmerRotateLeft(a, b, wordSize, signed)
            : programmerRotateRight(a, b, wordSize, signed)
        );
      }

      if (tok.type === 'func') {
        const fn = consume().value;
        let arg;
        if (peek() && peek().type === 'lparen') {
          consume();
          arg = parseBitOr();
          if (!peek() || peek().type !== 'rparen') throw new Error('函数括号未闭合');
          consume();
        } else {
          arg = parseUnary();
        }
        return makeFloat(applyScientificFunction(fn, asFloat(arg), angleMode));
      }

      if (tok.type === 'lparen') {
        consume();
        const val = parseBitOr();
        if (!peek() || peek().type !== 'rparen') throw new Error('括号未正确闭合');
        consume();
        return val;
      }

      throw new Error('表达式语法错误');
    }

    const result = parseBitOr();
    if (pos < tokens.length) {
      throw new Error('表达式存在多余符号');
    }

    return {
      result,
      usedBitwiseOrNonDec,
    };
  }

  function formatEvalOutput(evalResult, options = {}) {
    const base = VALID_BASES.includes(options.base) ? options.base : 10;
    const wordSize = WORD_SIZES[options.wordSize] ? options.wordSize : 'QWORD';
    const signed = options.signed !== false;
    const forceExp = Boolean(options.forceExp);
    const val = evalResult.result;

    // 计算可用于四进制转换与位编辑器的整数快照
    let intValue = null;
    if (val.kind === 'int') {
      intValue = normalizeProgrammerValue(val.value, wordSize, signed);
    } else if (Number.isFinite(val.value) && Math.abs(val.value) <= Number.MAX_SAFE_INTEGER) {
      intValue = normalizeProgrammerValue(BigInt(Math.trunc(val.value)), wordSize, signed);
    }

    // 当处于非十进制输入输出模式且存在有效整数值时，按当前进制展示
    if (base !== 10 && intValue !== null) {
      const display = formatProgrammerBase(intValue, base, wordSize, signed, true);
      const raw = formatProgrammerBase(intValue, base, wordSize, signed, false);
      return { display, raw, intValue, isInteger: val.kind === 'int' || Number.isInteger(val.value) };
    }

    // 十进制输出
    if (val.kind === 'int') {
      if (forceExp) {
        const fStr = formatScientificResult(Number(val.value), true);
        return { display: fStr, raw: fStr, intValue, isInteger: true };
      }
      const raw = val.value.toString(10);
      const display = formatDecimalWithCommas(raw);
      return { display, raw, intValue, isInteger: true };
    }

    const raw = formatScientificResult(val.value, forceExp);
    const display = forceExp ? raw : formatDecimalWithCommas(raw);
    return {
      display,
      raw,
      intValue,
      isInteger: Number.isInteger(val.value),
    };
  }

  /**
   * 逐行求值：左侧多行文本 -> 右侧按行对应的求值结果数组
   * 支持：空行留空、// 或 # 开头注释行跳过、Ans 引用上一有效行结果
   */
  function evaluateLines(multilineText, options = {}) {
    const lines = String(multilineText ?? '').split(/\r?\n/);
    const results = [];
    let lastValidVal = makeInt(0n);

    for (let idx = 0; idx < lines.length; idx += 1) {
      const rawLine = lines[idx];
      const trimmed = rawLine.trim();

      if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#')) {
        results.push({
          lineIndex: idx,
          kind: 'empty',
          expression: rawLine,
          display: '',
          raw: '',
          intValue: null,
          error: '',
        });
        continue;
      }

      try {
        const evaluated = evaluateUnified(trimmed, {
          ...options,
          ans: lastValidVal,
        });
        lastValidVal = evaluated.result;
        const formatted = formatEvalOutput(evaluated, options);
        results.push({
          lineIndex: idx,
          kind: 'ok',
          expression: trimmed,
          resultObj: evaluated.result,
          display: formatted.display,
          raw: formatted.raw,
          intValue: formatted.intValue,
          isInteger: formatted.isInteger,
          usedBitwiseOrNonDec: evaluated.usedBitwiseOrNonDec,
          error: '',
        });
      } catch (err) {
        results.push({
          lineIndex: idx,
          kind: 'error',
          expression: trimmed,
          display: err.message || '语法错误',
          raw: '',
          intValue: null,
          error: err.message || '语法错误',
        });
      }
    }

    return {
      lines: results,
      lastValidVal,
    };
  }

  // =========================================================================
  // 历史记录与分割比例本地存储
  // =========================================================================

  function loadHistory() {
    if (global && global.CommonFeatures && global.CommonFeatures.storage) {
      const list = global.CommonFeatures.storage.readJson(HISTORY_STORAGE_KEY, []);
      return Array.isArray(list) ? list : [];
    }
    return [];
  }

  function saveHistory(list) {
    const trimmed = Array.isArray(list) ? list.slice(0, MAX_HISTORY_ITEMS) : [];
    if (global && global.CommonFeatures && global.CommonFeatures.storage) {
      global.CommonFeatures.storage.writeJson(HISTORY_STORAGE_KEY, trimmed);
    }
    return trimmed;
  }

  function appendHistoryItem(list, item) {
    const current = Array.isArray(list) ? list : [];
    // 避免紧邻重复记录相同表达式与结果
    if (
      current.length > 0 &&
      current[0].expression === item.expression &&
      current[0].result === item.result
    ) {
      return current;
    }
    const next = [
      {
        id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        expression: String(item.expression || ''),
        result: String(item.result || ''),
        raw: String(item.raw || item.result || ''),
        tag: String(item.tag || '计算'),
        time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      },
      ...current,
    ].slice(0, MAX_HISTORY_ITEMS);
    return saveHistory(next);
  }

  function loadSplitRatio() {
    if (global && global.CommonFeatures && global.CommonFeatures.storage) {
      const val = global.CommonFeatures.storage.readJson(SPLIT_RATIO_STORAGE_KEY, DEFAULT_SPLIT_RATIO);
      if (typeof val === 'number' && val >= 0.28 && val <= 0.82) {
        return val;
      }
    }
    return DEFAULT_SPLIT_RATIO;
  }

  function saveSplitRatio(ratio) {
    if (global && global.CommonFeatures && global.CommonFeatures.storage) {
      global.CommonFeatures.storage.writeJson(SPLIT_RATIO_STORAGE_KEY, ratio);
    }
  }

  function loadIoHeight() {
    if (global && global.CommonFeatures && global.CommonFeatures.storage) {
      const val = global.CommonFeatures.storage.readJson(IO_HEIGHT_STORAGE_KEY, DEFAULT_IO_HEIGHT);
      if (typeof val === 'number' && Number.isFinite(val) && val >= 84 && val <= 900) {
        return val;
      }
    }
    return DEFAULT_IO_HEIGHT;
  }

  function saveIoHeight(height) {
    if (global && global.CommonFeatures && global.CommonFeatures.storage) {
      global.CommonFeatures.storage.writeJson(
        IO_HEIGHT_STORAGE_KEY,
        height === null ? null : Math.round(height)
      );
    }
  }

  const api = {
    WORD_SIZES,
    evaluateUnified,
    evaluateLines,
    formatEvalOutput,
    scientific: {
      cleanFloat,
      formatResult: formatScientificResult,
      formatWithCommas: formatDecimalWithCommas,
      factorial,
    },
    programmer: {
      getBitWidth,
      toUnsignedBigInt,
      toSignedBigInt,
      normalize: normalizeProgrammerValue,
      parseBigIntRadix,
      formatBase: formatProgrammerBase,
      formatAllBases,
      shiftLeft: programmerShiftLeft,
      shiftRight: programmerShiftRight,
      rotateLeft: programmerRotateLeft,
      rotateRight: programmerRotateRight,
      bitwiseNot: programmerBitwiseNot,
      getBit,
      toggleBit,
      setAllBits,
      getWordRangeText,
    },
    history: {
      load: loadHistory,
      save: saveHistory,
      append: appendHistoryItem,
    },
    prefs: {
      loadSplitRatio,
      saveSplitRatio,
      loadIoHeight,
      saveIoHeight,
      DEFAULT_SPLIT_RATIO,
      DEFAULT_IO_HEIGHT,
    },
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (global) {
    global.CalculatorFeature = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

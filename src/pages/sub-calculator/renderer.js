(function initCalculatorRenderer() {
  const Calc = window.CalculatorFeature;
  const Sci = Calc.scientific;
  const Prog = Calc.programmer;

  // =========================================================================
  // DOM 引用
  // =========================================================================
  const calcWorkspace = document.getElementById('calcWorkspace');
  const ioSplitContainer = document.getElementById('ioSplitContainer');
  const ioSplitter = document.getElementById('ioSplitter');
  const ioVSplitter = document.getElementById('ioVSplitter');
  const exprInput = document.getElementById('exprInput');
  const exprOutput = document.getElementById('exprOutput');
  const outputPlaceholder = document.getElementById('outputPlaceholder');

  const btnSignedToggle = document.getElementById('btnSignedToggle');
  const btnViewKeypad = document.getElementById('btnViewKeypad');
  const btnToggleBits = document.getElementById('btnToggleBits');
  const btnToggleHistory = document.getElementById('btnToggleHistory');
  const btnCopyActive = document.getElementById('btnCopyActive');
  const btnClearAll = document.getElementById('btnClearAll');
  const historyCountEl = document.getElementById('historyCount');

  // 四进制实时条
  const liveBaseBar = document.getElementById('liveBaseBar');
  const liveHexEl = document.getElementById('liveHex');
  const liveDecEl = document.getElementById('liveDec');
  const liveOctEl = document.getElementById('liveOct');
  const liveBinEl = document.getElementById('liveBin');
  const memoryBadgeEl = document.getElementById('memoryBadge');

  // 统一键盘
  const unifiedKeypad = document.getElementById('unifiedKeypad');
  const btnSecond = document.getElementById('btnSecond');
  const btnHyp = document.getElementById('btnHyp');
  const btnFE = document.getElementById('btnFE');

  // 历史抽屉 + 原地位翻转面板（图2风格）
  const drawerBackdrop = document.getElementById('drawerBackdrop');
  const historyDrawer = document.getElementById('historyDrawer');
  const drawerHistoryCount = document.getElementById('drawerHistoryCount');
  const historyListEl = document.getElementById('historyList');
  const emptyHistoryEl = document.getElementById('emptyHistory');
  const btnClearHistory = document.getElementById('btnClearHistory');
  const btnCloseHistory = document.getElementById('btnCloseHistory');

  const inlineBitPanel = document.getElementById('inlineBitPanel');
  const bitRangeLabel = document.getElementById('bitRangeLabel');
  const bitPopcount = document.getElementById('bitPopcount');
  const bitGrid = document.getElementById('bitGrid');
  const btnBitsZero = document.getElementById('btnBitsZero');
  const btnBitsOnes = document.getElementById('btnBitsOnes');
  const btnBitsInvert = document.getElementById('btnBitsInvert');
  const btnBitsShl1 = document.getElementById('btnBitsShl1');
  const btnBitsShr1 = document.getElementById('btnBitsShr1');

  // =========================================================================
  // 状态定义
  // =========================================================================
  const BASE_NAMES = { 16: 'HEX', 10: 'DEC', 8: 'OCT', 2: 'BIN' };

  const state = {
    angleMode: 'DEG',
    base: 10, // 10 | 16 | 8 | 2
    wordSize: 'QWORD', // QWORD | DWORD | WORD | BYTE
    signed: true,
    isSecond: false,
    isHyp: false,
    forceExp: false,
    memory: 0,
    hasMemory: false,
    activeLineIndex: 0,
    evalLines: [],
    activeIntValue: 0n,
    bottomView: 'keypad', // 'keypad' | 'bits'
    openDrawer: null, // null | 'history'
    splitRatio: Calc.prefs.loadSplitRatio(),
    ioHeight: Calc.prefs.loadIoHeight(),
  };

  let historyItems = Calc.history.load();
  let isSyncingScroll = false;

  // =========================================================================
  // 科学区动态槽位（随 2nd / hyp 切换）
  // =========================================================================
  function getSciSlotSpec(slot) {
    const sec = state.isSecond;
    const hyp = state.isHyp;

    switch (slot) {
      case 'trig-sin':
        if (hyp && sec) return { label: 'asinh', insert: 'asinh(' };
        if (hyp) return { label: 'sinh', insert: 'sinh(' };
        if (sec) return { label: 'asin', insert: 'asin(' };
        return { label: 'sin', insert: 'sin(' };
      case 'trig-cos':
        if (hyp && sec) return { label: 'acosh', insert: 'acosh(' };
        if (hyp) return { label: 'cosh', insert: 'cosh(' };
        if (sec) return { label: 'acos', insert: 'acos(' };
        return { label: 'cos', insert: 'cos(' };
      case 'trig-tan':
        if (hyp && sec) return { label: 'atanh', insert: 'atanh(' };
        if (hyp) return { label: 'tanh', insert: 'tanh(' };
        if (sec) return { label: 'atan', insert: 'atan(' };
        return { label: 'tan', insert: 'tan(' };
      case 'log-ln':
        return sec ? { label: 'eˣ', insert: 'exp(' } : { label: 'ln', insert: 'ln(' };
      case 'log-log':
        return sec ? { label: 'log₂', insert: 'log2(' } : { label: 'log', insert: 'log(' };
      case 'root-sq':
        return sec ? { label: '∛x', insert: 'cbrt(' } : { label: '√x', insert: 'sqrt(' };
      case 'pow-sq':
        return sec ? { label: 'x³', insert: '^3' } : { label: 'x²', insert: '^2' };
      case 'pow-xy':
        return sec ? { label: 'ʸ√x', insert: ' yroot ' } : { label: 'xʸ', insert: '^' };
      case 'pow-10x':
        return sec ? { label: '2ˣ', insert: '2^(' } : { label: '10ˣ', insert: '10^(' };
      case 'const-pi':
        return sec ? { label: 'Rand', insert: 'rand' } : { label: 'π', insert: 'π' };
      case 'const-e':
        return sec ? { label: 'EXP', insert: 'E' } : { label: 'e', insert: 'e' };
      case 'fn-inv':
        return sec ? { label: '|x|', insert: 'abs(' } : { label: '1/x', action: 'reciprocal' };
      case 'fn-fact':
        return sec ? { label: '⌊x⌋', insert: 'floor(' } : { label: 'n!', insert: '!' };
      default:
        return null;
    }
  }

  function updateSciSlots() {
    unifiedKeypad.querySelectorAll('[data-slot]').forEach((btn) => {
      const spec = getSciSlotSpec(btn.dataset.slot);
      if (spec) btn.textContent = spec.label;
    });
    btnSecond.classList.toggle('active', state.isSecond);
    btnHyp.classList.toggle('active', state.isHyp);
    btnFE.classList.toggle('active', state.forceExp);
  }

  // =========================================================================
  // 文本光标与行定位工具
  // =========================================================================
  function getLineInfoAtCursor() {
    const text = exprInput.value;
    const pos = exprInput.selectionStart ?? text.length;
    const before = text.slice(0, pos);
    const lineIndex = before.split('\n').length - 1;
    const lineStart = before.lastIndexOf('\n') + 1;
    const nextNewline = text.indexOf('\n', pos);
    const lineEnd = nextNewline === -1 ? text.length : nextNewline;
    const lineText = text.slice(lineStart, lineEnd);
    return { text, pos, lineIndex, lineStart, lineEnd, lineText };
  }

  function insertAtCursor(insertText) {
    const start = exprInput.selectionStart ?? exprInput.value.length;
    const end = exprInput.selectionEnd ?? exprInput.value.length;
    const value = exprInput.value;
    exprInput.value = value.slice(0, start) + insertText + value.slice(end);
    const nextPos = start + insertText.length;
    exprInput.focus();
    exprInput.setSelectionRange(nextPos, nextPos);
    recomputeAndRender();
  }

  function replaceCurrentLine(newLineText) {
    const info = getLineInfoAtCursor();
    exprInput.value =
      info.text.slice(0, info.lineStart) + newLineText + info.text.slice(info.lineEnd);
    const nextPos = info.lineStart + newLineText.length;
    exprInput.focus();
    exprInput.setSelectionRange(nextPos, nextPos);
    recomputeAndRender();
  }

  function insertSmartHexDigit(hexChar) {
    const digit = hexChar.toUpperCase();
    if (state.base === 16) {
      insertAtCursor(digit);
      return;
    }

    const start = exprInput.selectionStart ?? exprInput.value.length;
    const end = exprInput.selectionEnd ?? exprInput.value.length;
    const value = exprInput.value;
    const before = value.slice(0, start);
    const currentLineBefore = before.slice(before.lastIndexOf('\n') + 1);

    // 已经在 0x... 字面量中，直接追加十六进制位
    if (/0[xX][0-9a-fA-F_]*$/.test(currentLineBefore)) {
      insertAtCursor(digit);
      return;
    }

    // 光标前紧挨着独立数字（如 0 或 12），自动升级为 0x0F / 0x12F
    const bareDigits = currentLineBefore.match(/(^|[\s+\-×÷*/^(&|~])([0-9]+)$/);
    if (bareDigits && start === end) {
      const numPart = bareDigits[2];
      const replaceStart = start - numPart.length;
      const inserted = `0x${numPart}${digit}`;
      exprInput.value = value.slice(0, replaceStart) + inserted + value.slice(end);
      const nextPos = replaceStart + inserted.length;
      exprInput.focus();
      exprInput.setSelectionRange(nextPos, nextPos);
      recomputeAndRender();
      return;
    }

    insertAtCursor(`0x${digit}`);
  }

  function insertSmartOperator(opText) {
    const info = getLineInfoAtCursor();
    if (!info.lineText.trim() && hasPreviousValidLine(info.lineIndex)) {
      insertAtCursor(`Ans${opText}`);
      return;
    }
    insertAtCursor(opText);
  }

  function hasPreviousValidLine(lineIndex) {
    for (let i = lineIndex - 1; i >= 0; i -= 1) {
      if (state.evalLines[i] && state.evalLines[i].kind === 'ok') {
        return true;
      }
    }
    return false;
  }

  function getActiveResultLine() {
    const line = state.evalLines[state.activeLineIndex];
    if (line && line.kind === 'ok') return line;
    for (let i = Math.min(state.activeLineIndex, state.evalLines.length - 1); i >= 0; i -= 1) {
      if (state.evalLines[i] && state.evalLines[i].kind === 'ok') {
        return state.evalLines[i];
      }
    }
    for (let i = state.evalLines.length - 1; i >= 0; i -= 1) {
      if (state.evalLines[i] && state.evalLines[i].kind === 'ok') {
        return state.evalLines[i];
      }
    }
    return null;
  }

  // =========================================================================
  // 核心求值与全界面渲染
  // =========================================================================
  function recomputeAndRender() {
    const info = getLineInfoAtCursor();
    state.activeLineIndex = info.lineIndex;

    const evaluated = Calc.evaluateLines(exprInput.value, {
      angleMode: state.angleMode,
      base: state.base,
      wordSize: state.wordSize,
      signed: state.signed,
      forceExp: state.forceExp,
    });

    state.evalLines = evaluated.lines;

    const activeRes = getActiveResultLine();
    state.activeIntValue =
      activeRes && activeRes.intValue !== null
        ? Prog.normalize(activeRes.intValue, state.wordSize, state.signed)
        : 0n;

    renderTopbarState();
    renderOutputLines();
    renderLiveBaseBar();
    updateSciSlots();
    renderMemoryState();

    if (state.bottomView === 'bits') {
      renderBitEditor();
    }
  }

  function renderTopbarState() {
    document.querySelectorAll('[data-angle]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.angle === state.angleMode);
    });
    document.querySelectorAll('[data-base]').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.base) === state.base);
    });
    document.querySelectorAll('[data-word]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.word === state.wordSize);
    });
    btnSignedToggle.textContent = state.signed ? '有符号' : '无符号';
    btnSignedToggle.classList.toggle('active', state.signed);
  }

  function renderOutputLines() {
    const hasContent = exprInput.value.length > 0;
    outputPlaceholder.classList.toggle('hidden', hasContent);
    exprOutput.innerHTML = '';

    if (!hasContent) return;

    const frag = document.createDocumentFragment();
    state.evalLines.forEach((line) => {
      const row = document.createElement('div');
      const isActive = line.lineIndex === state.activeLineIndex;
      const isOk = line.kind === 'ok';
      const isErr = line.kind === 'error';

      row.className = `output-line${isActive ? ' active-line' : ''}${isOk ? ' has-value' : ''}${
        isErr ? ' is-error' : ''
      }`;
      row.dataset.lineIndex = String(line.lineIndex);

      const valSpan = document.createElement('span');
      valSpan.className = 'output-val';
      valSpan.textContent = line.display || '';
      row.appendChild(valSpan);

      if (isOk) {
        const hint = document.createElement('span');
        hint.className = 'output-copy-hint';
        hint.textContent = '复制';
        row.appendChild(hint);
        row.title = `点击复制第 ${line.lineIndex + 1} 行结果：${line.raw}`;
      } else if (isErr) {
        row.title = line.error;
      }

      frag.appendChild(row);
    });

    exprOutput.appendChild(frag);
    exprOutput.scrollTop = exprInput.scrollTop;
  }

  function renderLiveBaseBar() {
    const bases = Prog.formatAllBases(state.activeIntValue, state.wordSize, state.signed);
    liveHexEl.textContent = bases.HEX;
    liveDecEl.textContent = bases.DEC;
    liveOctEl.textContent = bases.OCT;
    liveBinEl.textContent = bases.BIN;

    const activeBaseName = BASE_NAMES[state.base];
    liveBaseBar.querySelectorAll('.base-pill').forEach((pill) => {
      pill.classList.toggle('active-base', pill.dataset.copyBase === activeBaseName);
    });
  }

  function renderMemoryState() {
    if (state.hasMemory) {
      memoryBadgeEl.textContent = `M=${Sci.formatResult(state.memory, state.forceExp)}`;
      memoryBadgeEl.classList.remove('hidden');
    } else {
      memoryBadgeEl.classList.add('hidden');
    }
    unifiedKeypad.querySelectorAll('[data-mem]').forEach((btn) => {
      const op = btn.dataset.mem;
      btn.disabled = (op === 'MC' || op === 'MR') && !state.hasMemory;
    });
  }

  // =========================================================================
  // 图2同款：64位 4×4 Nibble 交互式 Bit 翻转面板渲染与操作
  // =========================================================================
  function setBottomView(viewName) {
    state.bottomView = viewName === 'bits' ? 'bits' : 'keypad';
    const isBits = state.bottomView === 'bits';
    unifiedKeypad.classList.toggle('hidden', isBits);
    inlineBitPanel.classList.toggle('hidden', !isBits);
    btnViewKeypad.classList.toggle('active', !isBits);
    btnViewKeypad.setAttribute('aria-selected', String(!isBits));
    btnToggleBits.classList.toggle('active', isBits);
    btnToggleBits.setAttribute('aria-selected', String(isBits));
    if (isBits) {
      renderBitEditor();
    }
  }

  function renderBitEditor() {
    const activeBits = Prog.getBitWidth(state.wordSize);
    const unsigned = Prog.toUnsignedBigInt(state.activeIntValue, state.wordSize);

    let pop = 0;
    let tmp = unsigned;
    while (tmp > 0n) {
      pop += Number(tmp & 1n);
      tmp >>= 1n;
    }

    bitRangeLabel.textContent = `${activeBits} 位 (${state.wordSize}) · ${
      state.signed ? '有符号补码' : '无符号'
    }`;
    bitRangeLabel.title = `数值范围：${Prog.getWordRangeText(state.wordSize, state.signed)}`;
    bitPopcount.textContent = `置位: ${pop}/${activeBits}`;

    // 固定 64 位 16 组 4-bit Nibble（4 行 × 4 组：60..48 / 44..32 / 28..16 / 12..0），超出当前位宽的高位组置灰禁用
    bitGrid.innerHTML = '';
    const frag = document.createDocumentFragment();

    for (let groupIdx = 15; groupIdx >= 0; groupIdx -= 1) {
      const lowBit = groupIdx * 4;
      const isDisabled = lowBit >= activeBits;
      const nibbleVal = isDisabled ? 0 : Number((unsigned >> BigInt(lowBit)) & 0xfn);

      const groupEl = document.createElement('div');
      groupEl.className = `bit-nibble-group${isDisabled ? ' is-disabled' : ''}`;

      const bitsRow = document.createElement('div');
      bitsRow.className = 'bit-nibble-bits';

      for (let offset = 3; offset >= 0; offset -= 1) {
        const bitIndex = lowBit + offset;
        const bitVal = isDisabled ? 0 : Prog.getBit(unsigned, bitIndex, state.wordSize);

        const col = document.createElement('div');
        col.className = 'bit-col';

        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = `bit-cell${bitVal ? ' on' : ''}`;
        cell.textContent = String(bitVal);
        cell.dataset.bitIndex = String(bitIndex);
        if (isDisabled) {
          cell.disabled = true;
          cell.title = `Bit ${bitIndex}（当前 ${activeBits} 位模式下不可用）`;
        } else {
          cell.title = `Bit ${bitIndex} (2^${bitIndex}) — 点击翻转`;
        }

        const idxEl = document.createElement('span');
        idxEl.className = 'bit-cell-index';
        idxEl.textContent = String(bitIndex);

        col.appendChild(cell);
        col.appendChild(idxEl);
        bitsRow.appendChild(col);
      }

      const footer = document.createElement('div');
      footer.className = 'bit-nibble-footer';

      const hexSpan = document.createElement('span');
      hexSpan.className = 'bit-nibble-hex';

      const hexLabel = document.createElement('span');
      hexLabel.className = 'bit-nibble-hex-label';
      hexLabel.textContent = '数据：';

      const hexVal = document.createElement('span');
      hexVal.className = 'bit-nibble-hex-val';
      hexVal.textContent = isDisabled ? '—' : nibbleVal.toString(16).toUpperCase();

      hexSpan.appendChild(hexLabel);
      hexSpan.appendChild(hexVal);
      footer.appendChild(hexSpan);

      groupEl.appendChild(bitsRow);
      groupEl.appendChild(footer);
      frag.appendChild(groupEl);
    }

    bitGrid.appendChild(frag);
  }

  function applyIntValueToCurrentLine(nextBigInt) {
    const normalized = Prog.normalize(nextBigInt, state.wordSize, state.signed);
    let literal;
    if (state.base === 16) {
      literal = Prog.formatBase(normalized, 16, state.wordSize, state.signed, false);
    } else if (state.base === 8) {
      literal = Prog.formatBase(normalized, 8, state.wordSize, state.signed, false);
    } else if (state.base === 2) {
      literal = Prog.formatBase(normalized, 2, state.wordSize, state.signed, false);
    } else {
      literal = `0x${Prog.formatBase(normalized, 16, state.wordSize, state.signed, false)}`;
    }
    replaceCurrentLine(literal);
  }

  // =========================================================================
  // 历史记录（默认隐藏，按需抽屉展示）
  // =========================================================================
  function recordLineToHistory(line) {
    if (!line || line.kind !== 'ok') return;
    const tag = line.usedBitwiseOrNonDec
      ? `${BASE_NAMES[state.base]}·${state.wordSize}`
      : state.angleMode;
    historyItems = Calc.history.append(historyItems, {
      expression: line.expression,
      result: line.display,
      raw: line.raw,
      tag,
    });
    renderHistory();
  }

  function renderHistory() {
    const countStr = String(historyItems.length);
    historyCountEl.textContent = countStr;
    drawerHistoryCount.textContent = countStr;
    historyListEl.innerHTML = '';
    emptyHistoryEl.classList.toggle('hidden', historyItems.length > 0);

    historyItems.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'history-item';
      li.title = '点击将表达式插入输入区（按住 Shift 点击插入结果）';

      const top = document.createElement('div');
      top.className = 'history-top';

      const tag = document.createElement('span');
      tag.className = 'history-tag';
      tag.textContent = item.tag || '计算';

      const time = document.createElement('span');
      time.className = 'history-time';
      time.textContent = item.time || '';

      top.appendChild(tag);
      top.appendChild(time);

      const expr = document.createElement('div');
      expr.className = 'history-expr';
      expr.textContent = item.expression;

      const res = document.createElement('div');
      res.className = 'history-res';
      res.textContent = `= ${item.result}`;

      li.appendChild(top);
      li.appendChild(expr);
      li.appendChild(res);

      li.addEventListener('click', (ev) => {
        const toInsert = ev.shiftKey ? item.raw : item.expression;
        const info = getLineInfoAtCursor();
        if (info.lineText.trim()) {
          // 当前行非空则换行插入
          const endPos = info.lineEnd;
          exprInput.setSelectionRange(endPos, endPos);
          insertAtCursor(`\n${toInsert}`);
        } else {
          insertAtCursor(toInsert);
        }
        closeAllDrawers();
      });

      historyListEl.appendChild(li);
    });
  }

  // =========================================================================
  // 历史抽屉开关控制
  // =========================================================================
  function openDrawer(name) {
    if (state.openDrawer === name) {
      closeAllDrawers();
      return;
    }
    state.openDrawer = name;
    const isHist = name === 'history';

    drawerBackdrop.classList.remove('hidden');
    historyDrawer.classList.toggle('hidden', !isHist);
    btnToggleHistory.classList.toggle('active', isHist);

    if (isHist) renderHistory();
  }

  function closeAllDrawers() {
    state.openDrawer = null;
    drawerBackdrop.classList.add('hidden');
    historyDrawer.classList.add('hidden');
    btnToggleHistory.classList.remove('active');
  }

  // =========================================================================
  // 上下可拖拽调节输入/输出框高度
  // =========================================================================
  function applyIoHeight(heightPx, persist = false) {
    if (heightPx === null || heightPx === undefined) {
      state.ioHeight = null;
      ioSplitContainer.style.flex = '1 1 0';
      ioSplitContainer.style.height = '';
      if (persist) {
        Calc.prefs.saveIoHeight(null);
      }
      return;
    }
    const workspaceHeight = calcWorkspace ? calcWorkspace.clientHeight : 600;
    const maxAllowed = Math.max(180, Math.floor(workspaceHeight * 0.78));
    const clamped = Math.max(84, Math.min(maxAllowed, Math.round(heightPx)));
    state.ioHeight = clamped;
    ioSplitContainer.style.flex = `0 0 ${clamped}px`;
    ioSplitContainer.style.height = `${clamped}px`;
    if (persist) {
      Calc.prefs.saveIoHeight(clamped);
    }
  }

  function initVerticalSplitter() {
    applyIoHeight(state.ioHeight, false);

    let dragging = false;
    let startY = 0;
    let startHeight = 0;

    ioVSplitter.addEventListener('mousedown', (event) => {
      event.preventDefault();
      dragging = true;
      startY = event.clientY;
      startHeight = ioSplitContainer.getBoundingClientRect().height;
      ioVSplitter.classList.add('dragging');
      document.body.style.cursor = 'row-resize';
    });

    window.addEventListener('mousemove', (event) => {
      if (!dragging) return;
      const deltaY = event.clientY - startY;
      applyIoHeight(startHeight + deltaY, false);
    });

    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      ioVSplitter.classList.remove('dragging');
      document.body.style.cursor = '';
      Calc.prefs.saveIoHeight(state.ioHeight);
    });

    ioVSplitter.addEventListener('dblclick', () => {
      applyIoHeight(Calc.prefs.DEFAULT_IO_HEIGHT, true);
      window.CommonFeatures.toast.show('已恢复自动充满高度', 'info', 1400);
    });
  }

  // =========================================================================
  // 左右可拖拽分割条（默认比例：输入 65% / 输出 35%）
  // =========================================================================
  function applySplitRatio(ratio, persist = false) {
    const clamped = Math.max(0.28, Math.min(0.82, ratio));
    state.splitRatio = clamped;
    ioSplitContainer.style.setProperty('--input-ratio', `${(clamped * 100).toFixed(2)}%`);
    if (persist) {
      Calc.prefs.saveSplitRatio(clamped);
    }
  }

  function initSplitter() {
    applySplitRatio(state.splitRatio, false);

    let dragging = false;

    ioSplitter.addEventListener('mousedown', (event) => {
      event.preventDefault();
      dragging = true;
      ioSplitter.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
    });

    window.addEventListener('mousemove', (event) => {
      if (!dragging) return;
      const rect = ioSplitContainer.getBoundingClientRect();
      if (rect.width <= 0) return;
      const nextRatio = (event.clientX - rect.left) / rect.width;
      applySplitRatio(nextRatio, false);
    });

    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      ioSplitter.classList.remove('dragging');
      document.body.style.cursor = '';
      Calc.prefs.saveSplitRatio(state.splitRatio);
    });

    ioSplitter.addEventListener('dblclick', () => {
      applySplitRatio(Calc.prefs.DEFAULT_SPLIT_RATIO, true);
      window.CommonFeatures.toast.show('已恢复默认输入/输出宽度比例', 'info', 1400);
    });
  }

  // =========================================================================
  // 内存寄存器操作
  // =========================================================================
  function handleMemory(action) {
    if (action === 'MC') {
      state.memory = 0;
      state.hasMemory = false;
      window.CommonFeatures.toast.show('已清除内存寄存器', 'info', 1500);
    } else if (action === 'MR') {
      if (!state.hasMemory) return;
      insertAtCursor(Sci.formatResult(state.memory, false));
      return;
    } else {
      const activeLine = getActiveResultLine();
      let currentNum = 0;
      if (activeLine && activeLine.resultObj) {
        currentNum =
          activeLine.resultObj.kind === 'float'
            ? activeLine.resultObj.value
            : Number(activeLine.resultObj.value);
      }
      if (!Number.isFinite(currentNum)) {
        window.CommonFeatures.toast.show('当前数值超出内存浮点范围', 'warn', 1800);
        return;
      }
      if (action === 'MS') {
        state.memory = Sci.cleanFloat(currentNum);
        state.hasMemory = true;
        window.CommonFeatures.toast.show(`已存入内存：${Sci.formatResult(state.memory)}`, 'success', 1600);
      } else if (action === 'M+') {
        state.memory = Sci.cleanFloat(state.memory + currentNum);
        state.hasMemory = true;
      } else if (action === 'M-') {
        state.memory = Sci.cleanFloat(state.memory - currentNum);
        state.hasMemory = true;
      }
    }
    renderMemoryState();
  }

  // =========================================================================
  // 复制工具
  // =========================================================================
  async function copyText(text, label) {
    if (!text) return;
    if (window.commonFeatures && window.commonFeatures.clipboard) {
      await window.commonFeatures.clipboard.writeText(text);
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
    }
    window.CommonFeatures.toast.show(`已复制${label}：${text}`, 'success', 1600);
  }

  // =========================================================================
  // 事件绑定
  // =========================================================================
  exprInput.addEventListener('input', recomputeAndRender);
  exprInput.addEventListener('click', recomputeAndRender);
  exprInput.addEventListener('keyup', (event) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      recomputeAndRender();
    }
  });

  exprInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey) {
      const currentLine = state.evalLines[state.activeLineIndex];
      if (currentLine && currentLine.kind === 'ok') {
        recordLineToHistory(currentLine);
      }
    }
  });

  // 左右滚动同步
  exprInput.addEventListener('scroll', () => {
    if (isSyncingScroll) return;
    isSyncingScroll = true;
    exprOutput.scrollTop = exprInput.scrollTop;
    requestAnimationFrame(() => {
      isSyncingScroll = false;
    });
  });

  exprOutput.addEventListener('scroll', () => {
    if (isSyncingScroll) return;
    isSyncingScroll = true;
    exprInput.scrollTop = exprOutput.scrollTop;
    requestAnimationFrame(() => {
      isSyncingScroll = false;
    });
  });

  // 点击右侧任意结果行复制
  exprOutput.addEventListener('click', (event) => {
    const row = event.target.closest('.output-line.has-value');
    if (!row) return;
    const idx = Number(row.dataset.lineIndex);
    const line = state.evalLines[idx];
    if (line && line.kind === 'ok') {
      copyText(line.raw, `第 ${idx + 1} 行结果`);
    }
  });

  // 顶部控制栏
  document.querySelectorAll('[data-angle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.angleMode = btn.dataset.angle;
      recomputeAndRender();
    });
  });

  document.querySelectorAll('[data-base]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.base = Number(btn.dataset.base);
      recomputeAndRender();
    });
  });

  document.querySelectorAll('[data-word]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.wordSize = btn.dataset.word;
      recomputeAndRender();
    });
  });

  btnSignedToggle.addEventListener('click', () => {
    state.signed = !state.signed;
    recomputeAndRender();
  });

  btnViewKeypad.addEventListener('click', () => setBottomView('keypad'));
  btnToggleBits.addEventListener('click', () => setBottomView('bits'));
  btnToggleHistory.addEventListener('click', () => openDrawer('history'));
  btnCloseHistory.addEventListener('click', closeAllDrawers);
  drawerBackdrop.addEventListener('click', closeAllDrawers);

  btnCopyActive.addEventListener('click', () => {
    const activeLine = getActiveResultLine();
    if (!activeLine) {
      window.CommonFeatures.toast.show('当前无可复制的计算结果', 'warn', 1500);
      return;
    }
    copyText(activeLine.raw, '计算结果');
  });

  btnClearAll.addEventListener('click', () => {
    exprInput.value = '';
    exprInput.focus();
    recomputeAndRender();
  });

  btnClearHistory.addEventListener('click', () => {
    if (historyItems.length === 0) return;
    historyItems = Calc.history.save([]);
    renderHistory();
    window.CommonFeatures.toast.show('已清空计算历史', 'info', 1500);
  });

  // 四进制实时条点击复制
  liveBaseBar.addEventListener('click', (event) => {
    const pill = event.target.closest('.base-pill');
    if (!pill) return;
    const baseKey = pill.dataset.copyBase;
    const bases = Prog.formatAllBases(state.activeIntValue, state.wordSize, state.signed);
    copyText(bases.raw[baseKey], ` ${baseKey} 数值`);
  });

  // 科学区切换按钮
  btnSecond.addEventListener('click', () => {
    state.isSecond = !state.isSecond;
    updateSciSlots();
  });

  btnHyp.addEventListener('click', () => {
    state.isHyp = !state.isHyp;
    updateSciSlots();
  });

  btnFE.addEventListener('click', () => {
    state.forceExp = !state.forceExp;
    recomputeAndRender();
  });

  // 统一键盘点击（使用 mousedown preventDefault 避免输入框失焦丢失光标）
  unifiedKeypad.addEventListener('mousedown', (event) => {
    if (event.target.closest('button')) {
      event.preventDefault();
    }
  });

  unifiedKeypad.addEventListener('click', (event) => {
    const btn = event.target.closest('button');
    if (!btn || btn.disabled) return;

    if (btn.dataset.mem) {
      handleMemory(btn.dataset.mem);
      return;
    }

    if (btn.dataset.slot) {
      const spec = getSciSlotSpec(btn.dataset.slot);
      if (!spec) return;
      if (spec.action === 'reciprocal') {
        const info = getLineInfoAtCursor();
        const selected = info.text.slice(exprInput.selectionStart, exprInput.selectionEnd);
        if (selected) {
          insertAtCursor(`1/(${selected})`);
        } else if (info.lineText.trim()) {
          replaceCurrentLine(`1/(${info.lineText.trim()})`);
        } else {
          insertAtCursor('1/(');
        }
        return;
      }
      if (spec.insert) {
        insertAtCursor(spec.insert);
      }
      return;
    }

    const action = btn.dataset.action;
    const value = btn.dataset.value || '';

    if (action === 'insert') {
      insertAtCursor(value);
    } else if (action === 'hex') {
      insertSmartHexDigit(value);
    } else if (action === 'op') {
      insertSmartOperator(value);
    } else if (action === 'backspace') {
      const start = exprInput.selectionStart ?? exprInput.value.length;
      const end = exprInput.selectionEnd ?? exprInput.value.length;
      if (start !== end) {
        insertAtCursor('');
      } else if (start > 0) {
        exprInput.value = exprInput.value.slice(0, start - 1) + exprInput.value.slice(end);
        exprInput.focus();
        exprInput.setSelectionRange(start - 1, start - 1);
        recomputeAndRender();
      }
    } else if (action === 'clear-line') {
      replaceCurrentLine('');
    } else if (action === 'clear-all') {
      exprInput.value = '';
      exprInput.focus();
      recomputeAndRender();
    } else if (action === 'negate') {
      const info = getLineInfoAtCursor();
      const trimmed = info.lineText.trim();
      if (!trimmed) {
        insertAtCursor('-');
      } else if (trimmed.startsWith('-(') && trimmed.endsWith(')')) {
        replaceCurrentLine(trimmed.slice(2, -1));
      } else if (/^-[0-9a-zA-Z._]+$/.test(trimmed)) {
        replaceCurrentLine(trimmed.slice(1));
      } else {
        replaceCurrentLine(`-(${trimmed})`);
      }
    } else if (action === 'newline') {
      const currentLine = state.evalLines[state.activeLineIndex];
      if (currentLine && currentLine.kind === 'ok') {
        recordLineToHistory(currentLine);
      }
      const info = getLineInfoAtCursor();
      exprInput.setSelectionRange(info.lineEnd, info.lineEnd);
      insertAtCursor('\n');
    } else if (action === 'equals') {
      recomputeAndRender();
      const currentLine = state.evalLines[state.activeLineIndex];
      if (currentLine && currentLine.kind === 'ok') {
        recordLineToHistory(currentLine);
        const info = getLineInfoAtCursor();
        // 如果当前在最后一行且非空，自动换行方便继续输入下一个表达式
        if (info.lineEnd === info.text.length && info.lineText.trim()) {
          exprInput.setSelectionRange(info.lineEnd, info.lineEnd);
          insertAtCursor('\n');
        }
      } else if (currentLine && currentLine.kind === 'error') {
        window.CommonFeatures.toast.show(currentLine.error, 'warn', 1800);
      }
    }
  });

  // 位编辑器交互
  bitGrid.addEventListener('click', (event) => {
    const cell = event.target.closest('.bit-cell');
    if (!cell) return;
    const bitIndex = Number(cell.dataset.bitIndex);
    const nextVal = Prog.toggleBit(state.activeIntValue, bitIndex, state.wordSize, state.signed);
    applyIntValueToCurrentLine(nextVal);
  });

  btnBitsZero.addEventListener('click', () => {
    applyIntValueToCurrentLine(Prog.setAllBits(0, state.wordSize, state.signed));
  });

  btnBitsOnes.addEventListener('click', () => {
    applyIntValueToCurrentLine(Prog.setAllBits(1, state.wordSize, state.signed));
  });

  btnBitsInvert.addEventListener('click', () => {
    applyIntValueToCurrentLine(Prog.bitwiseNot(state.activeIntValue, state.wordSize, state.signed));
  });

  btnBitsShl1.addEventListener('click', () => {
    applyIntValueToCurrentLine(Prog.shiftLeft(state.activeIntValue, 1n, state.wordSize, state.signed));
  });

  btnBitsShr1.addEventListener('click', () => {
    applyIntValueToCurrentLine(Prog.shiftRight(state.activeIntValue, 1n, state.wordSize, state.signed));
  });

  // 全局 Esc 关闭抽屉
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.openDrawer) {
      event.preventDefault();
      closeAllDrawers();
    }
  });

  // =========================================================================
  // 初始化
  // =========================================================================
  async function init() {
    if (window.electronAPI && window.electronAPI.getState) {
      const appState = await window.electronAPI.getState();
      window.CommonFeatures.theme.applyTheme(appState.theme);
      window.CommonFeatures.theme.bindThemeSync();
    } else {
      window.CommonFeatures.theme.applyTheme('light');
    }

    initSplitter();
    initVerticalSplitter();
    setBottomView('keypad');
    renderHistory();
    recomputeAndRender();
    exprInput.focus();
  }

  init();
})();

(function initCompanyDataRenderer() {
  const CD = window.CompanyDataFeature;

  const DEFAULT_INPUT_PLACEHOLDER = '左侧输入：粘贴待处理的公司数据（支持多行，逐行独立处理）';
  const EMPTY_MODE_PLACEHOLDER = '当前下拉选择「空」：请在此输入数字表号（支持多行，每行一个表号）';

  // =========================================================================
  // DOM 引用
  // =========================================================================
  const cdWorkspace = document.getElementById('cdWorkspace');
  const ioSplitContainer = document.getElementById('ioSplitContainer');
  const ioSplitter = document.getElementById('ioSplitter');
  const ioVSplitter = document.getElementById('ioVSplitter');
  const ioOutputPane = document.getElementById('ioOutputPane');
  const dataInput = document.getElementById('dataInput');
  const dataOutput = document.getElementById('dataOutput');

  const btnGenerateMeterInfo = document.getElementById('btnGenerateMeterInfo');
  const meterModeSelect = document.getElementById('meterModeSelect');
  const btnRemoveSpaces = document.getElementById('btnRemoveSpaces');
  const btnSoftwareVersion = document.getElementById('btnSoftwareVersion');
  const btnParseClock = document.getElementById('btnParseClock');
  const btnClearAll = document.getElementById('btnClearAll');

  const obisClassInput = document.getElementById('obisClassInput');
  const obisCodeInput = document.getElementById('obisCodeInput');
  const obisAttrInput = document.getElementById('obisAttrInput');
  const obisInvokeIdInput = document.getElementById('obisInvokeIdInput');
  const btnBuildObis = document.getElementById('btnBuildObis');
  const obisOutput = document.getElementById('obisOutput');

  const swapHexInput = document.getElementById('swapHexInput');
  const swapCommaInput = document.getElementById('swapCommaInput');
  const swapDashInput = document.getElementById('swapDashInput');
  const swapRegexOutput = document.getElementById('swapRegexOutput');
  const btnEmitObisSwap = document.getElementById('btnEmitObisSwap');

  const obisInputs = [obisClassInput, obisCodeInput, obisAttrInput, obisInvokeIdInput];
  const swapEditableInputs = [
    { source: 'hex', el: swapHexInput },
    { source: 'comma', el: swapCommaInput },
    { source: 'dash', el: swapDashInput },
  ];
  const actionButtons = [btnRemoveSpaces, btnSoftwareVersion, btnParseClock];

  // =========================================================================
  // 状态定义
  // =========================================================================
  const state = {
    meterMode: CD.prefs.loadMeterMode(),
    lastActiveBtn: null,
    swapSource: 'hex',
    splitRatio: CD.prefs.loadSplitRatio(),
    ioHeight: CD.prefs.loadIoHeight(),
  };

  function setLastActiveButton(btn) {
    state.lastActiveBtn = btn || null;
    actionButtons.forEach((el) => {
      el.classList.toggle('is-last-op', el === state.lastActiveBtn);
    });
  }

  function clearOutputDisplay() {
    dataOutput.value = '';
    ioOutputPane.classList.remove('is-error');
  }

  function applyResult(res, sourceBtn, focusInputOnError = false) {
    if (!res.ok) {
      dataOutput.value = `错误：${res.error}`;
      ioOutputPane.classList.add('is-error');
      setLastActiveButton(null);
      window.CommonFeatures.toast.show(res.error, 'warn', 2200);
      if (focusInputOnError) {
        dataInput.focus();
      }
      return;
    }

    dataOutput.value = res.output;
    ioOutputPane.classList.remove('is-error');
    setLastActiveButton(sourceBtn);
  }

  function syncInputPlaceholder() {
    dataInput.placeholder =
      state.meterMode === 'empty' ? EMPTY_MODE_PLACEHOLDER : DEFAULT_INPUT_PLACEHOLDER;
  }

  // =========================================================================
  // 功能按钮处理
  // =========================================================================
  function handleGenerateMeterInfo() {
    const modeId = meterModeSelect.value;
    const res = CD.generateMeterBundle(modeId, dataInput.value);
    applyResult(res, null, modeId === 'empty');
  }

  function handleMeterModeChange() {
    state.meterMode = CD.prefs.saveMeterMode(meterModeSelect.value);
    syncInputPlaceholder();
    if (state.meterMode === 'empty') {
      dataInput.focus();
    }
  }

  function handleRemoveSpaces() {
    const res = CD.removeSpaces(dataInput.value);
    applyResult(res, btnRemoveSpaces, true);
  }

  function handleSoftwareVersion() {
    const res = CD.encodeSoftwareVersion(dataInput.value);
    applyResult(res, btnSoftwareVersion, true);
  }

  function handleParseClock() {
    const res = CD.parseClockData(dataInput.value);
    applyResult(res, btnParseClock, true);
  }

  function handleClearAll() {
    dataInput.value = '';
    clearOutputDisplay();
    setLastActiveButton(null);
    dataInput.focus();
  }

  function stripInputSpaces(inputEl) {
    const raw = inputEl.value;
    const cleaned = raw.replace(/[\s\u00A0\u3000]+/g, '');
    if (cleaned === raw) return;
    const selStart = inputEl.selectionStart;
    inputEl.value = cleaned;
    if (typeof selStart === 'number') {
      const nextPos = raw.slice(0, selStart).replace(/[\s\u00A0\u3000]+/g, '').length;
      inputEl.setSelectionRange(nextPos, nextPos);
    }
  }

  function readObisFormValues() {
    return {
      classId: obisClassInput.value,
      obis: obisCodeInput.value,
      attribute: obisAttrInput.value,
      invokeId: obisInvokeIdInput.value,
    };
  }

  function syncObisPreview() {
    const form = readObisFormValues();
    const hasAllFields =
      form.classId.trim() !== '' &&
      form.obis.trim() !== '' &&
      form.attribute.trim() !== '' &&
      form.invokeId.trim() !== '';

    if (!hasAllFields) {
      obisOutput.value = '';
      obisOutput.classList.remove('is-error');
      return;
    }

    const res = CD.buildObisDescriptor(form);
    if (!res.ok) {
      obisOutput.value = res.error;
      obisOutput.classList.add('is-error');
      return;
    }

    obisOutput.value = res.output;
    obisOutput.classList.remove('is-error');
  }

  function handleObisInputChange() {
    CD.prefs.saveObisForm(readObisFormValues());
    syncObisPreview();
  }

  function appendToMainOutput(text, separator = '\n') {
    const hasError = ioOutputPane.classList.contains('is-error');
    const existing = hasError ? '' : dataOutput.value.replace(/\r?\n$/, '');
    dataOutput.value = existing ? `${existing}${separator}${text}` : text;
    ioOutputPane.classList.remove('is-error');
    setLastActiveButton(null);
    dataOutput.scrollTop = dataOutput.scrollHeight;
  }

  function handleBuildObis() {
    const form = readObisFormValues();
    CD.prefs.saveObisForm(form);
    const res = CD.buildObisDescriptor(form);
    if (!res.ok) {
      obisOutput.value = `错误：${res.error}`;
      obisOutput.classList.add('is-error');
      window.CommonFeatures.toast.show(res.error, 'warn', 2200);
      return;
    }

    obisOutput.value = res.output;
    obisOutput.classList.remove('is-error');
    appendToMainOutput(res.output, '\n');
  }

  // =========================================================================
  // OBIS 互换（实时自动转换 + 生成按钮多行追加到主输出框）
  // =========================================================================
  function getSwapInputElement(source) {
    if (source === 'comma') return swapCommaInput;
    if (source === 'dash') return swapDashInput;
    return swapHexInput;
  }

  function clearSwapErrors() {
    swapHexInput.classList.remove('is-error');
    swapCommaInput.classList.remove('is-error');
    swapDashInput.classList.remove('is-error');
  }

  function runObisSwapForSource(source) {
    const inputEl = getSwapInputElement(source);
    const raw = inputEl.value;
    if (source === 'hex') {
      return CD.convertObisFromHex(raw);
    }
    return CD.convertObisFromDecimal(raw);
  }

  function syncObisSwapFrom(source, persist = true) {
    state.swapSource = source;
    const activeEl = getSwapInputElement(source);
    const raw = activeEl.value;

    if (persist) {
      CD.prefs.saveObisSwap({ source, value: raw });
    }

    clearSwapErrors();

    if (!raw.trim()) {
      swapHexInput.value = '';
      swapCommaInput.value = '';
      swapDashInput.value = '';
      swapRegexOutput.value = '';
      return null;
    }

    const res = runObisSwapForSource(source);
    if (!res.ok) {
      activeEl.classList.add('is-error');
      if (source !== 'hex') swapHexInput.value = '';
      if (source !== 'comma') swapCommaInput.value = '';
      if (source !== 'dash') swapDashInput.value = '';
      swapRegexOutput.value = '';
      return res;
    }

    if (source !== 'hex') swapHexInput.value = res.hex;
    if (source !== 'comma') swapCommaInput.value = res.commaDecimal;
    if (source !== 'dash') swapDashInput.value = res.dashDecimal;
    swapRegexOutput.value = res.regex;
    return res;
  }

  function handleEmitObisSwap() {
    const hasSwapInput =
      swapHexInput.value.trim() !== '' ||
      swapCommaInput.value.trim() !== '' ||
      swapDashInput.value.trim() !== '';

    if (hasSwapInput) {
      const res = syncObisSwapFrom(state.swapSource, true);
      if (!res || !res.ok) {
        const errMsg = res && res.error ? res.error : '请先输入有效的 OBIS 数据';
        window.CommonFeatures.toast.show(errMsg, 'warn', 2200);
        getSwapInputElement(state.swapSource).focus();
        return;
      }
      appendToMainOutput(res.output, '\n\n');
      return;
    }

    if (dataInput.value.trim() !== '') {
      const batchRes = CD.convertObisLines(dataInput.value);
      if (!batchRes.ok) {
        window.CommonFeatures.toast.show(batchRes.error, 'warn', 2200);
        dataInput.focus();
        return;
      }
      appendToMainOutput(batchRes.output, '\n\n');
      return;
    }

    window.CommonFeatures.toast.show('请先在「obis互换」中输入 16进制 或 10进制 OBIS 数据', 'warn', 1800);
    swapHexInput.focus();
  }

  // =========================================================================
  // 上下 & 左右可拖拽分割条
  // =========================================================================
  function applyIoHeight(heightPx, persist = false) {
    if (heightPx === null || heightPx === undefined) {
      state.ioHeight = null;
      ioSplitContainer.style.flex = '1 1 0';
      ioSplitContainer.style.height = '';
      if (persist) {
        CD.prefs.saveIoHeight(null);
      }
      return;
    }
    const workspaceHeight = cdWorkspace ? cdWorkspace.clientHeight : 600;
    const maxAllowed = Math.max(180, Math.floor(workspaceHeight * 0.78));
    const clamped = Math.max(110, Math.min(maxAllowed, Math.round(heightPx)));
    state.ioHeight = clamped;
    ioSplitContainer.style.flex = `0 0 ${clamped}px`;
    ioSplitContainer.style.height = `${clamped}px`;
    if (persist) {
      CD.prefs.saveIoHeight(clamped);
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
      CD.prefs.saveIoHeight(state.ioHeight);
    });

    ioVSplitter.addEventListener('dblclick', () => {
      applyIoHeight(CD.prefs.DEFAULT_IO_HEIGHT, true);
      window.CommonFeatures.toast.show('已恢复自动充满高度', 'info', 1400);
    });
  }

  function applySplitRatio(ratio, persist = false) {
    const clamped = Math.max(0.25, Math.min(0.75, ratio));
    state.splitRatio = clamped;
    ioSplitContainer.style.setProperty('--input-ratio', `${(clamped * 100).toFixed(2)}%`);
    if (persist) {
      CD.prefs.saveSplitRatio(clamped);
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
      CD.prefs.saveSplitRatio(state.splitRatio);
    });

    ioSplitter.addEventListener('dblclick', () => {
      applySplitRatio(CD.prefs.DEFAULT_SPLIT_RATIO, true);
      window.CommonFeatures.toast.show('已恢复默认输入/输出宽度比例', 'info', 1400);
    });
  }

  // =========================================================================
  // 事件绑定
  // =========================================================================
  btnGenerateMeterInfo.addEventListener('click', handleGenerateMeterInfo);
  meterModeSelect.addEventListener('change', handleMeterModeChange);
  btnRemoveSpaces.addEventListener('click', handleRemoveSpaces);
  btnSoftwareVersion.addEventListener('click', handleSoftwareVersion);
  btnParseClock.addEventListener('click', handleParseClock);
  btnClearAll.addEventListener('click', handleClearAll);
  btnBuildObis.addEventListener('click', handleBuildObis);
  btnEmitObisSwap.addEventListener('click', handleEmitObisSwap);

  obisInputs.forEach((inputEl) => {
    inputEl.addEventListener('input', () => {
      stripInputSpaces(inputEl);
      handleObisInputChange();
    });
    inputEl.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        handleBuildObis();
      }
    });
  });

  swapEditableInputs.forEach(({ source, el }) => {
    el.addEventListener('input', () => {
      stripInputSpaces(el);
      syncObisSwapFrom(source, true);
    });
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        handleEmitObisSwap();
      }
    });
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

    const savedObis = CD.prefs.loadObisForm();
    obisClassInput.value = savedObis.classId;
    obisCodeInput.value = savedObis.obis;
    obisAttrInput.value = savedObis.attribute;
    obisInvokeIdInput.value = savedObis.invokeId;
    obisInputs.forEach(stripInputSpaces);
    syncObisPreview();

    const savedSwap = CD.prefs.loadObisSwap();
    state.swapSource = savedSwap.source;
    const savedSwapEl = getSwapInputElement(savedSwap.source);
    savedSwapEl.value = savedSwap.value;
    stripInputSpaces(savedSwapEl);
    syncObisSwapFrom(savedSwap.source, false);

    meterModeSelect.value = state.meterMode;
    syncInputPlaceholder();
    initSplitter();
    initVerticalSplitter();
    dataInput.focus();
  }

  init();
})();

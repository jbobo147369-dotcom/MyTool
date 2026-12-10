(function initDataProcessorRenderer() {
  const DP = window.DataProcessorFeature;

  // =========================================================================
  // DOM 引用
  // =========================================================================
  const dpWorkspace = document.getElementById('dpWorkspace');
  const ioSplitContainer = document.getElementById('ioSplitContainer');
  const ioSplitter = document.getElementById('ioSplitter');
  const ioVSplitter = document.getElementById('ioVSplitter');
  const ioOutputPane = document.getElementById('ioOutputPane');
  const dataInput = document.getElementById('dataInput');
  const dataOutput = document.getElementById('dataOutput');

  const opsPanel = document.getElementById('opsPanel');
  const btnResultToInput = document.getElementById('btnResultToInput');
  const btnCopyResult = document.getElementById('btnCopyResult');
  const btnClearAll = document.getElementById('btnClearAll');

  // =========================================================================
  // 状态定义
  // =========================================================================
  const state = {
    lastOpId: null,
    lastOutput: '',
    hasValidOutput: false,
    hasError: false,
    splitRatio: DP.prefs.loadSplitRatio(),
    ioHeight: DP.prefs.loadIoHeight(),
  };

  function renderActiveOpState() {
    opsPanel.querySelectorAll('[data-op]').forEach((btn) => {
      btn.classList.toggle('is-last-op', btn.dataset.op === state.lastOpId && !state.hasError);
    });
  }

  function clearOutputDisplay() {
    state.lastOutput = '';
    state.hasValidOutput = false;
    state.hasError = false;
    dataOutput.value = '';
    ioOutputPane.classList.remove('is-error');
  }

  // =========================================================================
  // 执行数据处理操作（1~5）
  // =========================================================================
  function executeTransform(opId) {
    const rawInput = dataInput.value;
    if (!rawInput) {
      clearOutputDisplay();
      state.lastOpId = null;
      renderActiveOpState();
      window.CommonFeatures.toast.show('请先在左侧输入待处理数据', 'warn', 1500);
      dataInput.focus();
      return;
    }

    const res = DP.runOperation(opId, rawInput, { lineByLine: true });
    state.lastOpId = opId;

    if (!res.ok) {
      state.lastOutput = '';
      state.hasValidOutput = false;
      state.hasError = true;
      dataOutput.value = `错误：${res.error}`;
      ioOutputPane.classList.add('is-error');
      renderActiveOpState();
      window.CommonFeatures.toast.show(res.error, 'warn', 2200);
      return;
    }

    state.lastOutput = res.output;
    state.hasValidOutput = true;
    state.hasError = false;
    dataOutput.value = res.output;
    ioOutputPane.classList.remove('is-error');
    renderActiveOpState();
  }

  // 6. 结果作为输入
  function handleResultToInput() {
    if (!state.hasValidOutput || state.hasError || state.lastOutput.length === 0) {
      window.CommonFeatures.toast.show('当前无可回填的处理结果', 'warn', 1500);
      return;
    }

    dataInput.value = state.lastOutput;
    clearOutputDisplay();
    state.lastOpId = null;
    renderActiveOpState();
    dataInput.focus();
    dataInput.setSelectionRange(dataInput.value.length, dataInput.value.length);
    window.CommonFeatures.toast.show('已将结果填入输入框', 'info', 1400);
  }

  // 7. 复制结果
  async function handleCopyResult() {
    if (!state.hasValidOutput || state.hasError || state.lastOutput.length === 0) {
      window.CommonFeatures.toast.show('当前无可复制的处理结果', 'warn', 1500);
      return;
    }

    const text = state.lastOutput;
    if (window.commonFeatures && window.commonFeatures.clipboard) {
      await window.commonFeatures.clipboard.writeText(text);
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
    }

    const preview = text.length > 36 ? `${text.slice(0, 36)}…` : text;
    window.CommonFeatures.toast.show(`已复制结果（${text.length} 字符）：${preview}`, 'success', 1700);
  }

  // 8. 清空
  function handleClearAll() {
    dataInput.value = '';
    clearOutputDisplay();
    state.lastOpId = null;
    renderActiveOpState();
    dataInput.focus();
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
        DP.prefs.saveIoHeight(null);
      }
      return;
    }
    const workspaceHeight = dpWorkspace ? dpWorkspace.clientHeight : 600;
    const maxAllowed = Math.max(180, Math.floor(workspaceHeight * 0.82));
    const clamped = Math.max(110, Math.min(maxAllowed, Math.round(heightPx)));
    state.ioHeight = clamped;
    ioSplitContainer.style.flex = `0 0 ${clamped}px`;
    ioSplitContainer.style.height = `${clamped}px`;
    if (persist) {
      DP.prefs.saveIoHeight(clamped);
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
      DP.prefs.saveIoHeight(state.ioHeight);
    });

    ioVSplitter.addEventListener('dblclick', () => {
      applyIoHeight(DP.prefs.DEFAULT_IO_HEIGHT, true);
      window.CommonFeatures.toast.show('已恢复自动充满高度', 'info', 1400);
    });
  }

  function applySplitRatio(ratio, persist = false) {
    const clamped = Math.max(0.25, Math.min(0.75, ratio));
    state.splitRatio = clamped;
    ioSplitContainer.style.setProperty('--input-ratio', `${(clamped * 100).toFixed(2)}%`);
    if (persist) {
      DP.prefs.saveSplitRatio(clamped);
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
      DP.prefs.saveSplitRatio(state.splitRatio);
    });

    ioSplitter.addEventListener('dblclick', () => {
      applySplitRatio(DP.prefs.DEFAULT_SPLIT_RATIO, true);
      window.CommonFeatures.toast.show('已恢复默认输入/输出宽度比例', 'info', 1400);
    });
  }

  // =========================================================================
  // 事件绑定
  // =========================================================================
  opsPanel.addEventListener('click', (event) => {
    const opBtn = event.target.closest('[data-op]');
    if (!opBtn) return;
    executeTransform(opBtn.dataset.op);
  });

  btnResultToInput.addEventListener('click', handleResultToInput);
  btnCopyResult.addEventListener('click', handleCopyResult);
  btnClearAll.addEventListener('click', handleClearAll);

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
    renderActiveOpState();
    dataInput.focus();
  }

  init();
})();

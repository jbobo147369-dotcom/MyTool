(function initSerialRenderer() {
  const SF = window.SerialFeature;
  const serialManager = new SF.SerialManager();

  // =========================================================================
  // DOM 引用
  // =========================================================================
  const configSidebar = document.getElementById('configSidebar');
  const btnToggleConfig = document.getElementById('btnToggleConfig');
  const btnExpandConfigRail = document.getElementById('btnExpandConfigRail');
  const portStatusDot = document.getElementById('portStatusDot');
  const btnRefreshPorts = document.getElementById('btnRefreshPorts');
  const selectPort = document.getElementById('selectPort');
  const baudCombobox = document.getElementById('baudCombobox');
  const inputBaudRate = document.getElementById('inputBaudRate');
  const btnBaudDropdown = document.getElementById('btnBaudDropdown');
  const baudDropdownMenu = document.getElementById('baudDropdownMenu');
  const selectDataBits = document.getElementById('selectDataBits');
  const selectParity = document.getElementById('selectParity');
  const selectStopBits = document.getElementById('selectStopBits');
  const selectFlowControl = document.getElementById('selectFlowControl');
  const inputFrameGap = document.getElementById('inputFrameGap');
  const btnTogglePort = document.getElementById('btnTogglePort');

  const serialMain = document.getElementById('serialMain');
  const receiveSection = document.getElementById('receiveSection');
  const hSplitter = document.getElementById('hSplitter');

  const chkHexDisplay = document.getElementById('chkHexDisplay');
  const chkShowRx = document.getElementById('chkShowRx');
  const chkShowTx = document.getElementById('chkShowTx');
  const chkShowRxTx = document.getElementById('chkShowRxTx');
  const chkShowTime = document.getElementById('chkShowTime');
  const chkRxNewline = document.getElementById('chkRxNewline');
  const btnExportData = document.getElementById('btnExportData');
  const btnClearReceive = document.getElementById('btnClearReceive');
  const dataDisplay = document.getElementById('dataDisplay');

  const chkHexSend = document.getElementById('chkHexSend');
  const chkAppendCrlf = document.getElementById('chkAppendCrlf');
  const btnClearSend = document.getElementById('btnClearSend');

  const tabMultiline = document.getElementById('tabMultiline');
  const tabList = document.getElementById('tabList');
  const panelList = document.getElementById('panelList');
  const panelMultiline = document.getElementById('panelMultiline');

  const sendListBox = document.getElementById('sendListBox');
  const sendList = document.getElementById('sendList');
  const listItemInput = document.getElementById('listItemInput');
  const btnAddItem = document.getElementById('btnAddItem');
  const btnDeleteItem = document.getElementById('btnDeleteItem');
  const btnSendSelected = document.getElementById('btnSendSelected');
  const cycleIntervalList = document.getElementById('cycleIntervalList');
  const btnCycleSelected = document.getElementById('btnCycleSelected');

  const multilineSendInput = document.getElementById('multilineSendInput');
  const btnSendMultiline = document.getElementById('btnSendMultiline');
  const cycleIntervalMulti = document.getElementById('cycleIntervalMulti');
  const btnCycleMultiline = document.getElementById('btnCycleMultiline');

  const configSelects = [
    selectPort,
    inputBaudRate,
    btnBaudDropdown,
    selectDataBits,
    selectParity,
    selectStopBits,
    selectFlowControl,
  ];

  // =========================================================================
  // 状态定义
  // =========================================================================
  const prefs = SF.loadPrefs();
  const rxAggregator = new SF.RxFrameAggregator(({ bytes, timestamp }) => {
    appendDataLog('RX', bytes, timestamp);
  });

  const state = {
    ports: [],
    isPortOpen: false,
    isConnecting: false,
    selectedItemId: prefs.items[0]?.id || null,
    editingItemId: null,
    cycleTimerId: null,
    cycleMode: null, // 'list' | 'multiline' | null
  };

  function persistPrefs() {
    SF.savePrefs(prefs);
  }

  function showToast(message, type = 'info', duration = 2200) {
    if (window.CommonFeatures && window.CommonFeatures.toast) {
      window.CommonFeatures.toast.show(message, type, duration);
    }
  }

  // =========================================================================
  // 串口列表与配置同步
  // =========================================================================
  function renderPortOptions() {
    selectPort.innerHTML = '';

    if (state.ports.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '未检测到串口';
      selectPort.appendChild(opt);
      selectPort.title = '当前未检测到可用串口，插入设备后点击右上角刷新';
      return;
    }

    state.ports.forEach((p) => {
      const opt = document.createElement('option');
      opt.value = p.portName;
      opt.textContent = p.label || p.portName;
      opt.dataset.portId = p.portId || '';
      selectPort.appendChild(opt);
    });

    const preferredExists = state.ports.some((p) => p.portName === prefs.selectedPortName);
    const chosen = preferredExists ? prefs.selectedPortName : state.ports[0].portName;
    selectPort.value = chosen;
    prefs.selectedPortName = chosen;
    updatePortTooltip();
  }

  function updatePortTooltip() {
    const selected = state.ports.find((p) => p.portName === selectPort.value);
    selectPort.title = selected ? selected.label || selected.portName : '选择串口';
  }

  async function refreshPorts({ scanChromium = false, notify = false } = {}) {
    if (state.isPortOpen) return;
    btnRefreshPorts.classList.add('spinning');
    btnRefreshPorts.disabled = true;
    try {
      state.ports = await serialManager.listPorts({ scanChromium });
      renderPortOptions();
      if (notify) {
        if (state.ports.length > 0) {
          showToast(`已发现 ${state.ports.length} 个可用串口`, 'success', 1600);
        } else {
          showToast('未检测到可用串口设备', 'warn', 1800);
        }
      }
    } catch (_err) {
      if (notify) {
        showToast('刷新串口列表失败', 'warn', 1800);
      }
    } finally {
      btnRefreshPorts.classList.remove('spinning');
      btnRefreshPorts.disabled = state.isPortOpen;
    }
  }

  function syncFormFromPrefs() {
    inputBaudRate.value = String(prefs.baudRate);
    selectDataBits.value = String(prefs.dataBits);
    selectParity.value = String(prefs.parity);
    selectStopBits.value = String(prefs.stopBits);
    selectFlowControl.value = String(prefs.flowControl);
    inputFrameGap.value = String(prefs.frameGapMs);
    rxAggregator.setGapMs(prefs.frameGapMs);

    chkHexDisplay.checked = Boolean(prefs.hexDisplay);
    chkShowRx.checked = Boolean(prefs.showRx);
    chkShowTx.checked = Boolean(prefs.showTx);
    chkShowRxTx.checked = Boolean(prefs.showRxTx);
    chkShowTime.checked = Boolean(prefs.showTime);
    chkRxNewline.checked = Boolean(prefs.rxNewline);

    chkHexSend.checked = Boolean(prefs.hexSend);
    chkAppendCrlf.checked = Boolean(prefs.appendCrlf);

    multilineSendInput.value = prefs.multilineText || '';
    syncIntervalInputs(prefs.cycleInterval);
    applyTopRatio(prefs.topRatio, false);
    applyActiveTab(prefs.activeTab, false);
    applyConfigCollapsed(prefs.configCollapsed, false);
  }

  function applyConfigCollapsed(collapsed, persist = true) {
    const isCollapsed = Boolean(collapsed);
    prefs.configCollapsed = isCollapsed;
    configSidebar.classList.toggle('collapsed', isCollapsed);
    btnToggleConfig.setAttribute('aria-expanded', String(!isCollapsed));
    btnToggleConfig.title = isCollapsed ? '展开串口配置' : '收起串口配置';
    btnToggleConfig.setAttribute('aria-label', btnToggleConfig.title);
    if (isCollapsed) {
      closeBaudMenu();
    }
    if (persist) {
      persistPrefs();
    }
  }

  function syncIntervalInputs(value) {
    const clamped = SF.clampInterval(value);
    prefs.cycleInterval = clamped;
    cycleIntervalList.value = String(clamped);
    cycleIntervalMulti.value = String(clamped);
  }

  function closeBaudMenu() {
    baudCombobox.classList.remove('open');
    baudDropdownMenu.classList.add('hidden');
    inputBaudRate.setAttribute('aria-expanded', 'false');
  }

  function renderBaudMenu() {
    const current = Number(String(inputBaudRate.value || '').trim());
    baudDropdownMenu.innerHTML = '';
    SF.COMMON_BAUD_RATES.forEach((rate) => {
      const opt = document.createElement('button');
      opt.type = 'button';
      opt.className = `combobox-option${rate === current ? ' active' : ''}`;
      opt.textContent = String(rate);
      opt.dataset.baud = String(rate);
      opt.setAttribute('role', 'option');
      opt.setAttribute('aria-selected', String(rate === current));
      opt.addEventListener('mousedown', (event) => {
        event.preventDefault();
      });
      opt.addEventListener('click', () => {
        prefs.baudRate = rate;
        inputBaudRate.value = String(rate);
        persistPrefs();
        closeBaudMenu();
      });
      baudDropdownMenu.appendChild(opt);
    });
  }

  function openBaudMenu() {
    if (state.isPortOpen || state.isConnecting) return;
    renderBaudMenu();
    baudCombobox.classList.add('open');
    baudDropdownMenu.classList.remove('hidden');
    inputBaudRate.setAttribute('aria-expanded', 'true');
    const activeOpt = baudDropdownMenu.querySelector('.combobox-option.active');
    if (activeOpt) {
      activeOpt.scrollIntoView({ block: 'nearest' });
    }
  }

  function commitBaudInput({ notifyError = false } = {}) {
    const parsed = SF.parseBaudRate(inputBaudRate.value);
    if (!parsed.ok) {
      inputBaudRate.value = String(prefs.baudRate);
      if (notifyError) {
        showToast(parsed.error, 'warn', 1800);
      }
      return false;
    }
    prefs.baudRate = parsed.value;
    inputBaudRate.value = String(parsed.value);
    persistPrefs();
    return true;
  }

  // =========================================================================
  // 串口开关与收发状态 UI 更新
  // =========================================================================
  function updateConnectionUI() {
    const open = state.isPortOpen;
    if (open || state.isConnecting) {
      closeBaudMenu();
    }

    configSelects.forEach((sel) => {
      sel.disabled = open || state.isConnecting;
    });
    btnRefreshPorts.disabled = open || state.isConnecting;

    btnTogglePort.disabled = state.isConnecting;
    btnTogglePort.classList.toggle('is-open', open);
    if (state.isConnecting) {
      btnTogglePort.textContent = open ? '正在关闭...' : '正在打开...';
    } else {
      btnTogglePort.textContent = open ? '关闭串口' : '打开串口';
    }

    portStatusDot.classList.toggle('connected', open);
    portStatusDot.title = open
      ? `已打开：${serialManager.activePortInfo?.label || selectPort.value}`
      : '串口未打开';

    updateSendButtonsUI();
  }

  function updateSendButtonsUI() {
    const open = state.isPortOpen;
    const hasSelected = Boolean(getSelectedItem());
    const isListCycling = state.cycleMode === 'list';
    const isMultiCycling = state.cycleMode === 'multiline';

    btnSendSelected.classList.toggle('is-muted', !open || !hasSelected);
    btnCycleSelected.classList.toggle('is-muted', !isListCycling && (!open || !hasSelected));
    btnCycleSelected.classList.toggle('is-cycling', isListCycling);
    btnCycleSelected.textContent = isListCycling ? '停止循环发送' : '循环发送选中';

    btnSendMultiline.classList.toggle('is-muted', !open);
    btnCycleMultiline.classList.toggle('is-muted', !isMultiCycling && !open);
    btnCycleMultiline.classList.toggle('is-cycling', isMultiCycling);
    btnCycleMultiline.textContent = isMultiCycling ? '停止循环发送' : '循环发送';

    sendList.querySelectorAll('.row-send-btn').forEach((btn) => {
      btn.classList.toggle('is-muted', !open);
    });
  }

  function appendDataLog(direction, bytes, timestamp = null) {
    const formatted = SF.formatLogEntry(
      direction,
      bytes,
      {
        hexDisplay: chkHexDisplay.checked,
        showRx: chkShowRx.checked,
        showTx: chkShowTx.checked,
        showRxTx: chkShowRxTx.checked,
        showTime: chkShowTime.checked,
        rxNewline: chkRxNewline.checked,
      },
      dataDisplay.value,
      timestamp
    );

    if (!formatted) return;

    const nearBottom =
      dataDisplay.scrollHeight - dataDisplay.scrollTop - dataDisplay.clientHeight < 36;

    dataDisplay.value += formatted;
    if (nearBottom) {
      dataDisplay.scrollTop = dataDisplay.scrollHeight;
    }
  }

  async function toggleSerialPort() {
    if (state.isConnecting) return;

    if (state.isPortOpen) {
      stopCycleSend();
      rxAggregator.flush();
      state.isConnecting = true;
      updateConnectionUI();
      try {
        await serialManager.close();
        state.isPortOpen = false;
        showToast('串口已关闭', 'info', 1500);
      } finally {
        state.isConnecting = false;
        updateConnectionUI();
      }
      return;
    }

    const selectedName = selectPort.value;
    if (!selectedName) {
      showToast('未检测到可用串口，请插入设备后刷新', 'warn', 2000);
      return;
    }

    const parsedBaud = SF.parseBaudRate(inputBaudRate.value);
    if (!parsedBaud.ok) {
      showToast(parsedBaud.error, 'warn', 2000);
      inputBaudRate.focus();
      inputBaudRate.select();
      return;
    }
    prefs.baudRate = parsedBaud.value;
    inputBaudRate.value = String(parsedBaud.value);
    persistPrefs();

    const portMeta = state.ports.find((p) => p.portName === selectedName) || {
      portName: selectedName,
      portId: '',
      label: selectedName,
    };

    state.isConnecting = true;
    updateConnectionUI();
    try {
      await serialManager.open(
        {
          portName: portMeta.portName,
          portId: portMeta.portId,
          label: portMeta.label,
          baudRate: parsedBaud.value,
          dataBits: Number(selectDataBits.value),
          parity: selectParity.value,
          stopBits: Number(selectStopBits.value),
          flowControl: selectFlowControl.value,
        },
        {
          onData: (bytes) => {
            rxAggregator.push(bytes, Date.now());
          },
          onDisconnect: () => {
            stopCycleSend();
            rxAggregator.flush();
            state.isPortOpen = false;
            updateConnectionUI();
            showToast('串口连接已断开', 'warn', 2200);
            refreshPorts({ scanChromium: false });
          },
          onError: (err) => {
            showToast(`串口读取异常：${err?.message || err}`, 'warn', 2400);
          },
        }
      );

      state.isPortOpen = true;
      showToast(`已打开 ${portMeta.portName}（${parsedBaud.value} bps）`, 'success', 1800);
    } catch (err) {
      state.isPortOpen = false;
      const msg = err && err.message ? err.message : '打开串口失败';
      showToast(`打开串口失败：${msg}`, 'warn', 2600);
    } finally {
      state.isConnecting = false;
      updateConnectionUI();
    }
  }

  // =========================================================================
  // 数据发送与循环发送
  // =========================================================================
  async function sendTextPayload(rawText, { silentError = false } = {}) {
    if (!state.isPortOpen) {
      if (!silentError) {
        showToast('请先打开串口', 'warn', 1600);
      }
      return false;
    }

    const encoded = SF.encodePayload(rawText, {
      hexSend: chkHexSend.checked,
      appendCrlf: chkAppendCrlf.checked,
    });

    if (!encoded.ok) {
      if (!silentError) {
        showToast(encoded.error, 'warn', 2200);
      }
      return false;
    }

    try {
      rxAggregator.flush();
      await serialManager.write(encoded.bytes);
      appendDataLog('TX', encoded.bytes);
      return true;
    } catch (err) {
      if (!silentError) {
        showToast(`发送失败：${err?.message || err}`, 'warn', 2200);
      }
      return false;
    }
  }

  function stopCycleSend() {
    if (state.cycleTimerId !== null) {
      clearInterval(state.cycleTimerId);
      state.cycleTimerId = null;
    }
    state.cycleMode = null;
    updateSendButtonsUI();
  }

  async function toggleCycleSend(mode) {
    if (state.cycleMode === mode) {
      stopCycleSend();
      showToast('已停止循环发送', 'info', 1400);
      return;
    }

    // 切换循环模式前先停止旧定时器
    if (state.cycleMode !== null) {
      stopCycleSend();
    }

    if (!state.isPortOpen) {
      showToast('请先打开串口', 'warn', 1600);
      return;
    }

    const getCurrentPayload = () => {
      if (mode === 'list') {
        const item = getSelectedItem();
        return item ? item.text : null;
      }
      return multilineSendInput.value;
    };

    const initialPayload = getCurrentPayload();
    if (initialPayload === null) {
      showToast('请先选中要循环发送的条目', 'warn', 1800);
      return;
    }

    const check = SF.encodePayload(initialPayload, {
      hexSend: chkHexSend.checked,
      appendCrlf: chkAppendCrlf.checked,
    });
    if (!check.ok) {
      showToast(check.error, 'warn', 2200);
      return;
    }

    const intervalMs = SF.clampInterval(
      mode === 'list' ? cycleIntervalList.value : cycleIntervalMulti.value
    );
    syncIntervalInputs(intervalMs);
    persistPrefs();

    state.cycleMode = mode;
    updateSendButtonsUI();

    // 立即发送第一帧，随后按间隔循环
    const firstOk = await sendTextPayload(initialPayload);
    if (!firstOk) {
      stopCycleSend();
      return;
    }

    state.cycleTimerId = setInterval(async () => {
      if (!state.isPortOpen) {
        stopCycleSend();
        return;
      }
      const nextPayload = getCurrentPayload();
      if (nextPayload === null) {
        stopCycleSend();
        return;
      }
      const ok = await sendTextPayload(nextPayload, { silentError: true });
      if (!ok) {
        stopCycleSend();
        showToast('循环发送因数据格式或串口状态异常已停止', 'warn', 2200);
      }
    }, intervalMs);
  }

  // =========================================================================
  // 列表发送管理
  // =========================================================================
  function getSelectedItem() {
    if (!state.selectedItemId) return null;
    return prefs.items.find((item) => item.id === state.selectedItemId) || null;
  }

  function renderSendList() {
    sendList.innerHTML = '';

    if (prefs.items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'send-list-empty';
      empty.textContent = '暂无发送条目，请在右侧输入框输入数据后点击「新建条目」';
      sendList.appendChild(empty);
      updateSendButtonsUI();
      return;
    }

    prefs.items.forEach((item) => {
      const row = document.createElement('div');
      const isSelected = item.id === state.selectedItemId;
      row.className = `send-list-item${isSelected ? ' selected' : ''}`;
      row.dataset.id = item.id;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(isSelected));

      const sendBtn = document.createElement('button');
      sendBtn.type = 'button';
      sendBtn.className = `row-send-btn${state.isPortOpen ? '' : ' is-muted'}`;
      sendBtn.textContent = '发送';
      sendBtn.title = '发送当前条目';
      sendBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        state.selectedItemId = item.id;
        renderSendList();
        sendTextPayload(item.text);
      });

      row.appendChild(sendBtn);

      if (state.editingItemId === item.id) {
        const editInput = document.createElement('input');
        editInput.type = 'text';
        editInput.className = 'row-edit-input';
        editInput.value = item.text;
        editInput.spellcheck = false;

        const commitEdit = () => {
          const nextText = editInput.value.trim();
          if (nextText) {
            item.text = nextText;
            persistPrefs();
          }
          state.editingItemId = null;
          renderSendList();
        };

        editInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitEdit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            state.editingItemId = null;
            renderSendList();
          }
        });
        editInput.addEventListener('blur', commitEdit);
        editInput.addEventListener('click', (e) => e.stopPropagation());

        row.appendChild(editInput);
        requestAnimationFrame(() => {
          editInput.focus();
          editInput.select();
        });
      } else {
        const textSpan = document.createElement('span');
        textSpan.className = 'row-data-text';
        textSpan.textContent = item.text;
        textSpan.title = '双击可编辑此条目';
        textSpan.addEventListener('dblclick', (event) => {
          event.stopPropagation();
          state.selectedItemId = item.id;
          state.editingItemId = item.id;
          renderSendList();
        });
        row.appendChild(textSpan);
      }

      row.addEventListener('click', () => {
        if (state.selectedItemId !== item.id) {
          state.selectedItemId = item.id;
          renderSendList();
        }
      });

      sendList.appendChild(row);
    });

    updateSendButtonsUI();
  }

  function handleAddListItem() {
    const lines = String(listItemInput.value ?? '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    if (lines.length === 0) {
      showToast('请先输入发送数据', 'warn', 1500);
      listItemInput.focus();
      return;
    }

    let lastCreated = null;
    lines.forEach((line) => {
      const newItem = SF.createItem(line);
      prefs.items.push(newItem);
      lastCreated = newItem;
    });

    if (lastCreated) {
      state.selectedItemId = lastCreated.id;
    }
    listItemInput.value = '';
    persistPrefs();
    renderSendList();

    if (lines.length > 1) {
      showToast(`已新建 ${lines.length} 条发送数据`, 'success', 1600);
    }

    requestAnimationFrame(() => {
      sendListBox.scrollTop = sendListBox.scrollHeight;
    });
  }

  function handleDeleteSelectedItem() {
    if (!state.selectedItemId) {
      showToast('请先选中要删除的条目', 'warn', 1500);
      return;
    }

    const idx = prefs.items.findIndex((item) => item.id === state.selectedItemId);
    if (idx === -1) return;

    prefs.items.splice(idx, 1);
    if (prefs.items.length > 0) {
      const nextIdx = Math.min(idx, prefs.items.length - 1);
      state.selectedItemId = prefs.items[nextIdx].id;
    } else {
      state.selectedItemId = null;
      if (state.cycleMode === 'list') {
        stopCycleSend();
      }
    }

    persistPrefs();
    renderSendList();
  }

  // =========================================================================
  // 发送模式标签切换
  // =========================================================================
  function applyActiveTab(tabName, persist = true) {
    const nextTab = tabName === 'multiline' ? 'multiline' : 'list';
    prefs.activeTab = nextTab;

    const isList = nextTab === 'list';
    tabList.classList.toggle('active', isList);
    tabList.setAttribute('aria-selected', String(isList));
    panelList.classList.toggle('hidden', !isList);

    tabMultiline.classList.toggle('active', !isList);
    tabMultiline.setAttribute('aria-selected', String(!isList));
    panelMultiline.classList.toggle('hidden', isList);

    if (persist) {
      persistPrefs();
    }
  }

  // =========================================================================
  // 上下区域拖拽分割条
  // =========================================================================
  function applyTopRatio(ratio, persist = false) {
    const clamped = Math.max(0.22, Math.min(0.75, ratio));
    prefs.topRatio = clamped;
    receiveSection.style.flexBasis = `${(clamped * 100).toFixed(2)}%`;
    if (persist) {
      persistPrefs();
    }
  }

  function initHorizontalSplitter() {
    let dragging = false;

    hSplitter.addEventListener('mousedown', (event) => {
      event.preventDefault();
      dragging = true;
      hSplitter.classList.add('dragging');
      document.body.style.cursor = 'row-resize';
    });

    window.addEventListener('mousemove', (event) => {
      if (!dragging) return;
      const rect = serialMain.getBoundingClientRect();
      if (rect.height <= 0) return;
      const nextRatio = (event.clientY - rect.top) / rect.height;
      applyTopRatio(nextRatio, false);
    });

    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      hSplitter.classList.remove('dragging');
      document.body.style.cursor = '';
      persistPrefs();
    });

    hSplitter.addEventListener('dblclick', () => {
      applyTopRatio(SF.DEFAULT_TOP_RATIO, true);
      showToast('已恢复默认面板比例', 'info', 1300);
    });
  }

  // =========================================================================
  // 事件绑定
  // =========================================================================
  btnToggleConfig.addEventListener('click', () => {
    applyConfigCollapsed(!prefs.configCollapsed, true);
  });

  btnExpandConfigRail.addEventListener('click', () => {
    applyConfigCollapsed(false, true);
  });

  btnRefreshPorts.addEventListener('click', () => {
    refreshPorts({ scanChromium: true, notify: true });
  });

  selectPort.addEventListener('change', () => {
    prefs.selectedPortName = selectPort.value;
    updatePortTooltip();
    persistPrefs();
  });

  btnBaudDropdown.addEventListener('click', (event) => {
    event.stopPropagation();
    if (baudDropdownMenu.classList.contains('hidden')) {
      openBaudMenu();
    } else {
      closeBaudMenu();
    }
  });

  inputBaudRate.addEventListener('input', () => {
    const cleaned = inputBaudRate.value.replace(/[^\d]/g, '');
    if (cleaned !== inputBaudRate.value) {
      inputBaudRate.value = cleaned;
    }
    const parsed = SF.parseBaudRate(cleaned);
    if (parsed.ok) {
      prefs.baudRate = parsed.value;
      persistPrefs();
    }
  });

  inputBaudRate.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      openBaudMenu();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      commitBaudInput({ notifyError: true });
      closeBaudMenu();
      inputBaudRate.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      inputBaudRate.value = String(prefs.baudRate);
      closeBaudMenu();
    }
  });

  inputBaudRate.addEventListener('blur', () => {
    const raw = inputBaudRate.value.trim();
    commitBaudInput({ notifyError: raw.length > 0 });
    closeBaudMenu();
  });

  document.addEventListener('mousedown', (event) => {
    if (!baudCombobox.contains(event.target)) {
      closeBaudMenu();
    }
  });

  selectDataBits.addEventListener('change', () => {
    prefs.dataBits = Number(selectDataBits.value) || 8;
    persistPrefs();
  });

  selectParity.addEventListener('change', () => {
    prefs.parity = selectParity.value;
    persistPrefs();
  });

  selectStopBits.addEventListener('change', () => {
    prefs.stopBits = selectStopBits.value;
    persistPrefs();
  });

  selectFlowControl.addEventListener('change', () => {
    prefs.flowControl = selectFlowControl.value;
    persistPrefs();
  });

  inputFrameGap.addEventListener('change', () => {
    const gap = SF.clampFrameGap(inputFrameGap.value);
    prefs.frameGapMs = gap;
    inputFrameGap.value = String(gap);
    rxAggregator.setGapMs(gap);
    persistPrefs();
  });

  btnTogglePort.addEventListener('click', toggleSerialPort);

  // 数据显示复选框
  [
    [chkHexDisplay, 'hexDisplay'],
    [chkShowRx, 'showRx'],
    [chkShowTx, 'showTx'],
    [chkShowRxTx, 'showRxTx'],
    [chkShowTime, 'showTime'],
    [chkRxNewline, 'rxNewline'],
    [chkHexSend, 'hexSend'],
    [chkAppendCrlf, 'appendCrlf'],
  ].forEach(([el, key]) => {
    el.addEventListener('change', () => {
      prefs[key] = el.checked;
      persistPrefs();
    });
  });

  btnExportData.addEventListener('click', async () => {
    const content = dataDisplay.value;
    if (!content) {
      showToast('当前没有可导出的数据', 'warn', 1600);
      return;
    }
    const res = await SF.exportDataToFile(content);
    if (res && res.ok) {
      showToast(`数据已导出：${res.filePath}`, 'success', 2200);
    } else if (res && !res.canceled && res.error) {
      showToast(res.error, 'warn', 2000);
    }
  });

  btnClearReceive.addEventListener('click', () => {
    rxAggregator.clear();
    dataDisplay.value = '';
    dataDisplay.focus();
  });

  btnClearSend.addEventListener('click', () => {
    if (prefs.activeTab === 'multiline') {
      multilineSendInput.value = '';
      prefs.multilineText = '';
      persistPrefs();
      multilineSendInput.focus();
    } else {
      listItemInput.value = '';
      listItemInput.focus();
    }
  });

  // 发送模式标签切换
  tabMultiline.addEventListener('click', () => applyActiveTab('multiline', true));
  tabList.addEventListener('click', () => applyActiveTab('list', true));

  // 列表发送操作
  btnAddItem.addEventListener('click', handleAddListItem);
  listItemInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      handleAddListItem();
    }
  });

  btnDeleteItem.addEventListener('click', handleDeleteSelectedItem);

  btnSendSelected.addEventListener('click', () => {
    const item = getSelectedItem();
    if (!item) {
      showToast('请先选中要发送的条目', 'warn', 1600);
      return;
    }
    sendTextPayload(item.text);
  });

  btnCycleSelected.addEventListener('click', () => {
    toggleCycleSend('list');
  });

  // 多行发送操作
  multilineSendInput.addEventListener('input', () => {
    prefs.multilineText = multilineSendInput.value;
    persistPrefs();
  });

  btnSendMultiline.addEventListener('click', () => {
    sendTextPayload(multilineSendInput.value);
  });

  btnCycleMultiline.addEventListener('click', () => {
    toggleCycleSend('multiline');
  });

  // 循环间隔输入与增减箭头（列表/多行保持同步）
  function handleIntervalChange(nextVal) {
    syncIntervalInputs(nextVal);
    persistPrefs();
    // 若正在循环发送，按新间隔平滑重启定时器
    if (state.cycleMode) {
      const activeMode = state.cycleMode;
      stopCycleSend();
      toggleCycleSend(activeMode);
    }
  }

  cycleIntervalList.addEventListener('change', () => handleIntervalChange(cycleIntervalList.value));
  cycleIntervalMulti.addEventListener('change', () => handleIntervalChange(cycleIntervalMulti.value));

  document.querySelectorAll('.spin-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dir = btn.dataset.spin === 'up' ? 1 : -1;
      const step = prefs.cycleInterval < 100 ? 10 : 100;
      handleIntervalChange(prefs.cycleInterval + dir * step);
    });
  });

  // 热插拔监听
  if (navigator.serial && typeof navigator.serial.addEventListener === 'function') {
    navigator.serial.addEventListener('connect', () => {
      if (!state.isPortOpen) {
        refreshPorts({ scanChromium: false });
      }
    });
    navigator.serial.addEventListener('disconnect', () => {
      if (!state.isPortOpen) {
        refreshPorts({ scanChromium: false });
      }
    });
  }

  window.addEventListener('beforeunload', () => {
    stopCycleSend();
    rxAggregator.flush();
    serialManager.close();
  });

  // =========================================================================
  // 初始化
  // =========================================================================
  async function init() {
    window.CommonFeatures.theme.applyTheme('light');

    // 先同步完成首帧渲染与状态绑定，避免等待 IPC 导致闪动
    selectPort.innerHTML = '<option value="">正在扫描串口...</option>';
    syncFormFromPrefs();
    initHorizontalSplitter();
    renderSendList();
    updateConnectionUI();

    if (window.electronAPI && window.electronAPI.getState) {
      try {
        const appState = await window.electronAPI.getState();
        window.CommonFeatures.theme.applyTheme(appState.theme);
        window.CommonFeatures.theme.bindThemeSync();
      } catch (_err) {
        // ignore
      }
    }

    await refreshPorts({ scanChromium: false });
  }

  init();
})();

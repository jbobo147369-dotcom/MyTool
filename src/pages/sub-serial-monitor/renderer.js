(function initSerialMonitorRenderer() {
  const MF = window.SerialMonitorFeature;
  const monitor = new MF.UnifiedSerialMonitor();

  // =========================================================================
  // DOM 引用
  // =========================================================================
  const configSidebar = document.getElementById('configSidebar');
  const btnToggleConfig = document.getElementById('btnToggleConfig');
  const btnExpandConfigRail = document.getElementById('btnExpandConfigRail');
  const monitorStatusDot = document.getElementById('monitorStatusDot');

  const selectPort = document.getElementById('selectPort');
  const btnRefreshPorts = document.getElementById('btnRefreshPorts');
  const portMetaBox = document.getElementById('portMetaBox');
  const inputFrameGap = document.getElementById('inputFrameGap');
  const btnToggleMonitor = document.getElementById('btnToggleMonitor');

  const monitorStatusBadge = document.getElementById('monitorStatusBadge');
  const chkHexDisplay = document.getElementById('chkHexDisplay');
  const chkShowRx = document.getElementById('chkShowRx');
  const chkShowTx = document.getElementById('chkShowTx');
  const chkShowRxTx = document.getElementById('chkShowRxTx');
  const chkShowTime = document.getElementById('chkShowTime');
  const chkRxNewline = document.getElementById('chkRxNewline');
  const chkAutoScroll = document.getElementById('chkAutoScroll');
  const btnPauseDisplay = document.getElementById('btnPauseDisplay');
  const btnExportData = document.getElementById('btnExportData');
  const btnClearMonitor = document.getElementById('btnClearMonitor');

  const tabStreamView = document.getElementById('tabStreamView');
  const tabFrameView = document.getElementById('tabFrameView');
  const inputFilter = document.getElementById('inputFilter');
  const btnClearFilter = document.getElementById('btnClearFilter');
  const filterCountBadge = document.getElementById('filterCountBadge');

  const panelStreamView = document.getElementById('panelStreamView');
  const dataDisplay = document.getElementById('dataDisplay');

  const panelFrameView = document.getElementById('panelFrameView');
  const frameTableBox = document.getElementById('frameTableBox');
  const frameTableBody = document.getElementById('frameTableBody');
  const frameEmptyTip = document.getElementById('frameEmptyTip');

  const frameInspector = document.getElementById('frameInspector');
  const inspectorTitle = document.getElementById('inspectorTitle');
  const inspectorHex = document.getElementById('inspectorHex');
  const inspectorAscii = document.getElementById('inspectorAscii');
  const btnCopyFrameHex = document.getElementById('btnCopyFrameHex');
  const btnCopyFrameAscii = document.getElementById('btnCopyFrameAscii');
  const btnCloseInspector = document.getElementById('btnCloseInspector');

  const statRx = document.getElementById('statRx');
  const statRxFrames = document.getElementById('statRxFrames');
  const statTx = document.getElementById('statTx');
  const statTxFrames = document.getElementById('statTxFrames');
  const statRate = document.getElementById('statRate');
  const statDuration = document.getElementById('statDuration');
  const btnResetStats = document.getElementById('btnResetStats');

  // =========================================================================
  // 状态定义
  // =========================================================================
  const prefs = MF.loadPrefs();

  const state = {
    ports: [],
    activeSessions: [],
    selectedPortDetail: null,
    isMonitoring: false,
    isConnecting: false,
    activeEngine: null, // 'app-mirror' | 'usb-etw' | 'app-standby' | null
    isPaused: false,
    pausedNewCount: 0,
    filterKeyword: '',
    nextFrameSeq: 1,
    frames: [],
    selectedFrameSeq: null,
    pendingAppendFrames: [],
    renderScheduled: false,
    stats: {
      rxBytes: 0,
      rxFrames: 0,
      txBytes: 0,
      txFrames: 0,
      bytesInLastSecond: 0,
      startedAt: null,
    },
    statsTimerId: null,
  };

  function persistPrefs() {
    MF.savePrefs(prefs);
  }

  function showToast(message, type = 'info', duration = 2400) {
    if (window.CommonFeatures && window.CommonFeatures.toast) {
      window.CommonFeatures.toast.show(message, type, duration);
    }
  }

  function getDisplayOptions() {
    return {
      hexDisplay: chkHexDisplay.checked,
      showRx: chkShowRx.checked,
      showTx: chkShowTx.checked,
      showRxTx: chkShowRxTx.checked,
      showTime: chkShowTime.checked,
      rxNewline: chkRxNewline.checked,
    };
  }

  // =========================================================================
  // 侧边栏与端口信息同步
  // =========================================================================
  function applyConfigCollapsed(collapsed, persist = true) {
    const isCollapsed = Boolean(collapsed);
    prefs.configCollapsed = isCollapsed;
    configSidebar.classList.toggle('collapsed', isCollapsed);
    btnToggleConfig.setAttribute('aria-expanded', String(!isCollapsed));
    btnToggleConfig.title = isCollapsed ? '展开监控配置' : '收起监控配置';
    btnToggleConfig.setAttribute('aria-label', btnToggleConfig.title);
    if (persist) {
      persistPrefs();
    }
  }

  function renderPortOptions() {
    const prev = selectPort.value || prefs.selectedPortName;
    selectPort.innerHTML = '';

    if (state.ports.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '未检测到串口';
      selectPort.appendChild(opt);
      selectPort.title = '当前未检测到可用串口，插入设备后点击右上角刷新';
      updatePortMetaBox(null);
      return;
    }

    state.ports.forEach((p) => {
      const opt = document.createElement('option');
      opt.value = p.portName;
      opt.textContent = p.inAppActive ? `${p.label} [本软件通讯中]` : p.label;
      selectPort.appendChild(opt);
    });

    const exists = state.ports.some((p) => p.portName === prev);
    const chosen = exists ? prev : state.ports[0].portName;
    selectPort.value = chosen;
    prefs.selectedPortName = chosen;
    const meta = state.ports.find((p) => p.portName === chosen);
    selectPort.title = meta ? meta.label : chosen;

    inspectSelectedPort();
  }

  let inspectToken = 0;

  async function inspectSelectedPort() {
    const portName = selectPort.value;
    if (!portName) {
      state.selectedPortDetail = null;
      updatePortMetaBox(null);
      return;
    }

    const token = ++inspectToken;
    const inApp = state.activeSessions.find(
      (s) => s.portName.toUpperCase() === portName.toUpperCase()
    );
    if (inApp) {
      updatePortMetaBox({ portName, inAppSession: inApp, usbInfo: null });
    }

    const detail = await monitor.inspectPort(portName);
    if (token !== inspectToken) return;
    state.selectedPortDetail = detail;
    updatePortMetaBox(detail);
  }

  function updatePortMetaBox(detail) {
    if (!detail || !selectPort.value) {
      portMetaBox.classList.remove('active');
      portMetaBox.textContent = '未检测到可用串口';
      return;
    }

    if (detail.inAppSession) {
      portMetaBox.classList.add('active');
      portMetaBox.textContent = `本软件「串口通讯」已打开 · ${MF.formatSessionParams(detail.inAppSession)}（零冲突直接镜像）`;
      return;
    }

    const usb = detail.usbInfo;
    if (usb && usb.isUsb) {
      portMetaBox.classList.add('active');
      const vidPid = usb.vid && usb.pid ? `VID:${usb.vid} PID:${usb.pid}` : 'USB 串口设备';
      portMetaBox.textContent = `${vidPid} · 支持无干扰系统级监听（被占用通讯中也可直接监控）`;
      return;
    }

    portMetaBox.classList.remove('active');
    portMetaBox.textContent = '非 USB 串口：可无冲突监控本软件「串口通讯」中的收发数据';
  }

  async function refreshPorts({ scanChromium = false, notify = false } = {}) {
    if (state.isMonitoring) return;
    btnRefreshPorts.classList.add('spinning');
    btnRefreshPorts.disabled = true;
    try {
      state.ports = await monitor.listPorts({ scanChromium });
      renderPortOptions();
      if (notify) {
        if (state.ports.length > 0) {
          showToast(`已发现 ${state.ports.length} 个串口`, 'success', 1600);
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
      btnRefreshPorts.disabled = state.isMonitoring;
    }
  }

  // =========================================================================
  // 监控状态与按钮 UI 同步
  // =========================================================================
  function getActiveStatusSummary() {
    if (!state.isMonitoring) {
      return { text: '未监控', badgeClass: '', dotClass: '' };
    }
    if (state.isPaused) {
      return { text: '显示已暂停（后台持续捕获中）', badgeClass: 'paused', dotClass: 'connected' };
    }

    const portName = selectPort.value;
    if (state.activeEngine === 'usb-etw') {
      return {
        text: `无干扰监控中 · ${portName}`,
        badgeClass: 'active',
        dotClass: 'connected',
      };
    }

    const hasInApp = state.activeSessions.some(
      (s) => s.portName.toUpperCase() === String(portName).toUpperCase()
    );
    if (hasInApp) {
      return {
        text: `无干扰监控中 · ${portName}`,
        badgeClass: 'active',
        dotClass: 'connected',
      };
    }

    return {
      text: `待命中 · 等待 ${portName} 通讯`,
      badgeClass: 'waiting',
      dotClass: 'waiting',
    };
  }

  function updateMonitorStatusUI() {
    const active = state.isMonitoring;
    selectPort.disabled = active || state.isConnecting;
    btnRefreshPorts.disabled = active || state.isConnecting;

    btnToggleMonitor.disabled = state.isConnecting;
    btnToggleMonitor.classList.toggle('is-open', active);
    if (state.isConnecting) {
      btnToggleMonitor.textContent = active ? '正在停止...' : '正在启动...';
    } else {
      btnToggleMonitor.textContent = active ? '停止监控' : '开始监控';
    }

    const summary = getActiveStatusSummary();
    monitorStatusDot.className = `port-status-dot${summary.dotClass ? ` ${summary.dotClass}` : ''}`;
    monitorStatusDot.title = summary.text;

    monitorStatusBadge.className = `status-badge${summary.badgeClass ? ` ${summary.badgeClass}` : ''}`;
    monitorStatusBadge.textContent = summary.text;

    btnPauseDisplay.classList.toggle('is-paused', state.isPaused);
    if (state.isPaused) {
      btnPauseDisplay.textContent =
        state.pausedNewCount > 0 ? `继续显示 (+${state.pausedNewCount})` : '继续显示';
    } else {
      btnPauseDisplay.textContent = '暂停显示';
    }
  }

  // =========================================================================
  // 统计信息更新
  // =========================================================================
  function renderStats(currentRate = 0) {
    statRx.textContent = MF.formatByteSize(state.stats.rxBytes);
    statRxFrames.textContent = String(state.stats.rxFrames);
    statTx.textContent = MF.formatByteSize(state.stats.txBytes);
    statTxFrames.textContent = String(state.stats.txFrames);
    statRate.textContent = `${MF.formatByteSize(currentRate)}/s`;
    if (state.stats.startedAt && state.isMonitoring) {
      const elapsedSec = Math.floor((Date.now() - state.stats.startedAt) / 1000);
      statDuration.textContent = MF.formatClockDuration(elapsedSec);
    } else if (!state.stats.startedAt) {
      statDuration.textContent = '00:00:00';
    }
  }

  function startStatsTimer() {
    stopStatsTimer();
    state.stats.startedAt = Date.now();
    state.stats.bytesInLastSecond = 0;
    renderStats(0);
    state.statsTimerId = setInterval(() => {
      const rate = state.stats.bytesInLastSecond;
      state.stats.bytesInLastSecond = 0;
      renderStats(rate);
    }, 1000);
  }

  function stopStatsTimer() {
    if (state.statsTimerId !== null) {
      clearInterval(state.statsTimerId);
      state.statsTimerId = null;
    }
    state.stats.bytesInLastSecond = 0;
    renderStats(0);
  }

  function resetStats() {
    state.stats.rxBytes = 0;
    state.stats.rxFrames = 0;
    state.stats.txBytes = 0;
    state.stats.txFrames = 0;
    state.stats.bytesInLastSecond = 0;
    state.stats.startedAt = state.isMonitoring ? Date.now() : null;
    renderStats(0);
  }

  // =========================================================================
  // 数据捕获、缓冲、视图渲染与详情检查
  // =========================================================================
  function createFrameRecord(raw) {
    const bytes = raw.bytes instanceof Uint8Array ? raw.bytes : new Uint8Array(raw.bytes || []);
    const hex = MF.bytesToHex(bytes);
    const text = MF.bytesToText(bytes);
    const ascii = MF.bytesToPrintableAscii(bytes);
    const timestamp = raw.timestamp || Date.now();

    return {
      seq: state.nextFrameSeq++,
      timestamp,
      timeText: MF.formatTimestamp(timestamp),
      direction: raw.direction === 'TX' ? 'TX' : 'RX',
      portName: raw.portName || '',
      length: bytes.length,
      bytes,
      hex,
      hexCompact: hex.replace(/\s+/g, '').toLowerCase(),
      text,
      ascii,
    };
  }

  function handleIncomingFrame(raw) {
    const frame = createFrameRecord(raw);

    if (frame.direction === 'TX') {
      state.stats.txBytes += frame.length;
      state.stats.txFrames += 1;
    } else {
      state.stats.rxBytes += frame.length;
      state.stats.rxFrames += 1;
    }
    state.stats.bytesInLastSecond += frame.length;

    state.frames.push(frame);
    let trimmed = false;
    if (state.frames.length > MF.MAX_FRAMES) {
      state.frames.splice(0, state.frames.length - MF.MAX_FRAMES);
      trimmed = true;
    }

    if (state.isPaused) {
      state.pausedNewCount += 1;
      updateMonitorStatusUI();
      renderStats(state.stats.bytesInLastSecond);
      return;
    }

    if (trimmed) {
      state.pendingAppendFrames = [];
      scheduleRender({ fullRebuild: true });
    } else {
      state.pendingAppendFrames.push(frame);
      scheduleRender({ fullRebuild: false });
    }
  }

  let needsFullRebuild = false;

  function scheduleRender({ fullRebuild = false } = {}) {
    if (fullRebuild) {
      needsFullRebuild = true;
    }
    if (state.renderScheduled) return;
    state.renderScheduled = true;

    requestAnimationFrame(() => {
      state.renderScheduled = false;
      const doRebuild = needsFullRebuild;
      needsFullRebuild = false;

      if (doRebuild) {
        state.pendingAppendFrames = [];
        rebuildActiveView();
      } else if (state.pendingAppendFrames.length > 0) {
        const batch = state.pendingAppendFrames;
        state.pendingAppendFrames = [];
        appendBatchToActiveView(batch);
      }

      renderStats(state.stats.bytesInLastSecond);
      updateFilterBadge();
    });
  }

  function createFrameRowElement(frame, hexDisplay) {
    const tr = document.createElement('tr');
    tr.dataset.seq = String(frame.seq);
    if (frame.seq === state.selectedFrameSeq) {
      tr.classList.add('selected');
    }

    const tdIdx = document.createElement('td');
    tdIdx.className = 'col-idx';
    tdIdx.textContent = String(frame.seq);

    const tdTime = document.createElement('td');
    tdTime.className = 'col-time';
    tdTime.textContent = frame.timeText;

    const tdDir = document.createElement('td');
    tdDir.className = 'col-dir';
    const pill = document.createElement('span');
    pill.className = `dir-pill ${frame.direction === 'TX' ? 'tx' : 'rx'}`;
    pill.textContent = frame.direction;
    tdDir.appendChild(pill);

    const tdPort = document.createElement('td');
    tdPort.className = 'col-port';
    tdPort.textContent = frame.portName || '-';
    tdPort.title = frame.portName || '';

    const tdLen = document.createElement('td');
    tdLen.className = 'col-len';
    tdLen.textContent = `${frame.length} B`;

    const tdData = document.createElement('td');
    tdData.className = 'col-data';
    const content = hexDisplay ? frame.hex : frame.text.replace(/\r/g, '\\r').replace(/\n/g, '\\n');
    tdData.textContent = content;
    tdData.title = content;

    tr.appendChild(tdIdx);
    tr.appendChild(tdTime);
    tr.appendChild(tdDir);
    tr.appendChild(tdPort);
    tr.appendChild(tdLen);
    tr.appendChild(tdData);

    tr.addEventListener('click', () => {
      selectFrameForInspector(frame.seq);
    });

    return tr;
  }

  function appendBatchToActiveView(batch) {
    const opts = getDisplayOptions();
    const kw = state.filterKeyword;

    if (prefs.viewMode === 'stream') {
      let chunkText = '';
      for (let i = 0; i < batch.length; i += 1) {
        const frame = batch[i];
        if (!MF.frameMatchesFilter(frame, kw, opts)) continue;
        chunkText += MF.formatFrameForStream(frame, opts);
      }
      if (!chunkText) return;

      const nearBottom =
        dataDisplay.scrollHeight - dataDisplay.scrollTop - dataDisplay.clientHeight < 42;
      dataDisplay.value += chunkText;
      if (chkAutoScroll.checked && nearBottom) {
        dataDisplay.scrollTop = dataDisplay.scrollHeight;
      }
    } else {
      const nearBottom =
        frameTableBox.scrollHeight - frameTableBox.scrollTop - frameTableBox.clientHeight < 42;
      const frag = document.createDocumentFragment();
      let added = 0;
      for (let i = 0; i < batch.length; i += 1) {
        const frame = batch[i];
        if (!MF.frameMatchesFilter(frame, kw, opts)) continue;
        frag.appendChild(createFrameRowElement(frame, opts.hexDisplay));
        added += 1;
      }
      if (added > 0) {
        frameEmptyTip.classList.add('hidden');
        frameTableBody.appendChild(frag);
        if (chkAutoScroll.checked && nearBottom) {
          frameTableBox.scrollTop = frameTableBox.scrollHeight;
        }
      }
    }
  }

  function getFilteredFrames() {
    const opts = getDisplayOptions();
    const kw = state.filterKeyword;
    return state.frames.filter((f) => MF.frameMatchesFilter(f, kw, opts));
  }

  function rebuildActiveView() {
    const opts = getDisplayOptions();
    const matched = getFilteredFrames();

    if (prefs.viewMode === 'stream') {
      const parts = new Array(matched.length);
      for (let i = 0; i < matched.length; i += 1) {
        parts[i] = MF.formatFrameForStream(matched[i], opts);
      }
      dataDisplay.value = parts.join('');
      if (chkAutoScroll.checked) {
        dataDisplay.scrollTop = dataDisplay.scrollHeight;
      }
    } else {
      frameTableBody.innerHTML = '';
      if (matched.length === 0) {
        frameEmptyTip.classList.remove('hidden');
        frameEmptyTip.textContent =
          state.frames.length > 0
            ? '当前过滤条件下没有匹配的帧'
            : '开始监控后，捕获到的每一帧数据将按时间顺序展示在这里（点击任意行可查看 HEX / ASCII 对照详情）';
      } else {
        frameEmptyTip.classList.add('hidden');
        const frag = document.createDocumentFragment();
        for (let i = 0; i < matched.length; i += 1) {
          frag.appendChild(createFrameRowElement(matched[i], opts.hexDisplay));
        }
        frameTableBody.appendChild(frag);
        if (chkAutoScroll.checked) {
          frameTableBox.scrollTop = frameTableBox.scrollHeight;
        }
      }
    }

    updateFilterBadge(matched.length);
  }

  function updateFilterBadge(precomputedMatched) {
    const hasFilter =
      state.filterKeyword.trim().length > 0 || !chkShowRx.checked || !chkShowTx.checked;
    btnClearFilter.classList.toggle('hidden', state.filterKeyword.length === 0);

    if (!hasFilter) {
      filterCountBadge.classList.add('hidden');
      return;
    }

    const count =
      typeof precomputedMatched === 'number' ? precomputedMatched : getFilteredFrames().length;
    filterCountBadge.textContent = `${count} / ${state.frames.length} 帧`;
    filterCountBadge.classList.remove('hidden');
  }

  function selectFrameForInspector(seq) {
    state.selectedFrameSeq = seq;
    frameTableBody.querySelectorAll('tr.selected').forEach((row) => {
      row.classList.remove('selected');
    });
    const row = frameTableBody.querySelector(`tr[data-seq="${seq}"]`);
    if (row) {
      row.classList.add('selected');
    }

    const frame = state.frames.find((f) => f.seq === seq);
    if (!frame) {
      frameInspector.classList.add('hidden');
      return;
    }

    inspectorTitle.textContent = `#${frame.seq} · ${frame.timeText} · [${frame.direction}] ${frame.portName ? `(${frame.portName}) ` : ''}· ${frame.length} 字节`;
    inspectorHex.textContent = frame.hex;
    inspectorAscii.textContent = frame.ascii;
    frameInspector.classList.remove('hidden');
  }

  function applyViewMode(viewMode, persist = true) {
    const next = viewMode === 'frame' ? 'frame' : 'stream';
    prefs.viewMode = next;

    const isStream = next === 'stream';
    tabStreamView.classList.toggle('active', isStream);
    tabStreamView.setAttribute('aria-selected', String(isStream));
    panelStreamView.classList.toggle('hidden', !isStream);

    tabFrameView.classList.toggle('active', !isStream);
    tabFrameView.setAttribute('aria-selected', String(!isStream));
    panelFrameView.classList.toggle('hidden', isStream);

    rebuildActiveView();
    if (persist) {
      persistPrefs();
    }
  }

  // =========================================================================
  // 开始 / 停止监控
  // =========================================================================
  async function toggleMonitor() {
    if (state.isConnecting) return;

    if (state.isMonitoring) {
      state.isConnecting = true;
      updateMonitorStatusUI();
      try {
        await monitor.stop();
        state.isMonitoring = false;
        state.activeEngine = null;
        state.isPaused = false;
        state.pausedNewCount = 0;
        stopStatsTimer();
        showToast('已停止串口监控', 'info', 1500);
      } finally {
        state.isConnecting = false;
        updateMonitorStatusUI();
      }
      return;
    }

    const portName = selectPort.value;
    if (!portName) {
      showToast('未检测到可用串口，请插入设备后刷新', 'warn', 2000);
      return;
    }

    const gapMs = MF.clampFrameGap(inputFrameGap.value);
    prefs.frameGapMs = gapMs;
    prefs.selectedPortName = portName;
    inputFrameGap.value = String(gapMs);
    persistPrefs();

    state.isConnecting = true;
    updateMonitorStatusUI();

    try {
      const res = await monitor.start(
        portName,
        { frameGapMs: gapMs },
        {
          onFrame: (frame) => {
            handleIncomingFrame(frame);
          },
          onMatched: (info) => {
            if (info && info.vid && info.pid) {
              portMetaBox.classList.add('active');
              portMetaBox.textContent = `已锁定 ${portName} (VID:${info.vid} PID:${info.pid}) · 正在实时无干扰捕获 RX/TX`;
            }
          },
          onUnexpectedStop: (msg) => {
            state.isMonitoring = false;
            state.activeEngine = null;
            state.isPaused = false;
            state.pausedNewCount = 0;
            stopStatsTimer();
            updateMonitorStatusUI();
            showToast(msg || '监控已停止', 'warn', 2600);
          },
          onError: (msg) => {
            showToast(msg || '串口监控异常', 'warn', 2600);
          },
        }
      );

      state.isMonitoring = true;
      state.activeEngine = res.engine || 'app-mirror';
      state.isPaused = false;
      state.pausedNewCount = 0;
      startStatsTimer();

      if (res.warning) {
        showToast(res.warning, 'warn', 3600);
      } else if (res.engine === 'usb-etw') {
        showToast(`已启动 ${portName} 无干扰系统级监控`, 'success', 2000);
      } else {
        showToast(`已启动 ${portName} 无干扰实时监控`, 'success', 1800);
      }
    } catch (err) {
      state.isMonitoring = false;
      state.activeEngine = null;
      showToast(err?.message || '启动监控失败', 'warn', 3400);
    } finally {
      state.isConnecting = false;
      updateMonitorStatusUI();
    }
  }

  // =========================================================================
  // 表单同步与事件绑定
  // =========================================================================
  function syncFormFromPrefs() {
    inputFrameGap.value = String(prefs.frameGapMs);
    chkHexDisplay.checked = Boolean(prefs.hexDisplay);
    chkShowRx.checked = Boolean(prefs.showRx);
    chkShowTx.checked = Boolean(prefs.showTx);
    chkShowRxTx.checked = Boolean(prefs.showRxTx);
    chkShowTime.checked = Boolean(prefs.showTime);
    chkRxNewline.checked = Boolean(prefs.rxNewline);
    chkAutoScroll.checked = Boolean(prefs.autoScroll);

    applyConfigCollapsed(prefs.configCollapsed, false);
    applyViewMode(prefs.viewMode, false);
  }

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
    const meta = state.ports.find((p) => p.portName === selectPort.value);
    selectPort.title = meta ? meta.label : selectPort.value;
    persistPrefs();
    inspectSelectedPort();
  });

  inputFrameGap.addEventListener('change', () => {
    const gap = MF.clampFrameGap(inputFrameGap.value);
    prefs.frameGapMs = gap;
    inputFrameGap.value = String(gap);
    monitor.setFrameGapMs(gap);
    persistPrefs();
  });

  btnToggleMonitor.addEventListener('click', toggleMonitor);

  [
    [chkHexDisplay, 'hexDisplay', true],
    [chkShowRx, 'showRx', true],
    [chkShowTx, 'showTx', true],
    [chkShowRxTx, 'showRxTx', true],
    [chkShowTime, 'showTime', true],
    [chkRxNewline, 'rxNewline', true],
    [chkAutoScroll, 'autoScroll', false],
  ].forEach(([el, key, shouldRebuild]) => {
    el.addEventListener('change', () => {
      prefs[key] = el.checked;
      persistPrefs();
      if (shouldRebuild) {
        rebuildActiveView();
      }
    });
  });

  btnPauseDisplay.addEventListener('click', () => {
    if (!state.isMonitoring && !state.isPaused) {
      showToast('当前尚未开始监控', 'info', 1400);
      return;
    }
    state.isPaused = !state.isPaused;
    if (!state.isPaused) {
      state.pausedNewCount = 0;
      rebuildActiveView();
    }
    updateMonitorStatusUI();
  });

  btnExportData.addEventListener('click', async () => {
    const matched = getFilteredFrames();
    if (matched.length === 0) {
      showToast('当前没有可导出的监控数据', 'warn', 1600);
      return;
    }

    const opts = getDisplayOptions();
    let content = '';
    if (prefs.viewMode === 'stream') {
      content = matched.map((f) => MF.formatFrameForStream(f, opts)).join('');
    } else {
      const header = '序号\t时间\t方向\t通道\t长度(B)\tHEX\tASCII';
      const rows = matched.map(
        (f) =>
          `${f.seq}\t${f.timeText}\t${f.direction}\t${f.portName || '-'}\t${f.length}\t${f.hex}\t${f.ascii}`
      );
      content = `${header}\n${rows.join('\n')}\n`;
    }

    const res = await MF.exportDataToFile(content, 'txt');
    if (res && res.ok) {
      showToast(`监控数据已导出：${res.filePath}`, 'success', 2200);
    } else if (res && !res.canceled && res.error) {
      showToast(res.error, 'warn', 2000);
    }
  });

  btnClearMonitor.addEventListener('click', () => {
    state.frames = [];
    state.pendingAppendFrames = [];
    state.nextFrameSeq = 1;
    state.selectedFrameSeq = null;
    state.pausedNewCount = 0;
    frameInspector.classList.add('hidden');
    rebuildActiveView();
    updateMonitorStatusUI();
  });

  tabStreamView.addEventListener('click', () => applyViewMode('stream', true));
  tabFrameView.addEventListener('click', () => applyViewMode('frame', true));

  inputFilter.addEventListener('input', () => {
    state.filterKeyword = inputFilter.value;
    rebuildActiveView();
  });

  btnClearFilter.addEventListener('click', () => {
    inputFilter.value = '';
    state.filterKeyword = '';
    rebuildActiveView();
    inputFilter.focus();
  });

  btnCopyFrameHex.addEventListener('click', async () => {
    const frame = state.frames.find((f) => f.seq === state.selectedFrameSeq);
    if (!frame) return;
    if (window.commonFeatures && window.commonFeatures.clipboard) {
      await window.commonFeatures.clipboard.writeText(frame.hex);
      showToast('已复制帧 HEX 数据', 'success', 1400);
    }
  });

  btnCopyFrameAscii.addEventListener('click', async () => {
    const frame = state.frames.find((f) => f.seq === state.selectedFrameSeq);
    if (!frame) return;
    if (window.commonFeatures && window.commonFeatures.clipboard) {
      await window.commonFeatures.clipboard.writeText(frame.text);
      showToast('已复制帧文本数据', 'success', 1400);
    }
  });

  btnCloseInspector.addEventListener('click', () => {
    state.selectedFrameSeq = null;
    frameInspector.classList.add('hidden');
    frameTableBody.querySelectorAll('tr.selected').forEach((row) => {
      row.classList.remove('selected');
    });
  });

  btnResetStats.addEventListener('click', () => {
    resetStats();
    showToast('统计计数已重置', 'info', 1300);
  });

  if (navigator.serial && typeof navigator.serial.addEventListener === 'function') {
    navigator.serial.addEventListener('connect', () => {
      if (!state.isMonitoring) {
        refreshPorts({ scanChromium: false });
      }
    });
    navigator.serial.addEventListener('disconnect', () => {
      if (!state.isMonitoring) {
        refreshPorts({ scanChromium: false });
      }
    });
  }

  window.addEventListener('beforeunload', () => {
    stopStatsTimer();
    monitor.dispose();
  });

  // =========================================================================
  // 初始化
  // =========================================================================
  async function init() {
    window.CommonFeatures.theme.applyTheme('light');

    selectPort.innerHTML = '<option value="">正在扫描串口...</option>';
    syncFormFromPrefs();
    renderStats(0);
    updateMonitorStatusUI();

    if (window.electronAPI && window.electronAPI.getState) {
      try {
        const appState = await window.electronAPI.getState();
        window.CommonFeatures.theme.applyTheme(appState.theme);
        window.CommonFeatures.theme.bindThemeSync();
      } catch (_err) {
        // ignore
      }
    }

    state.activeSessions = await monitor.subscribeHub({
      onSessionsChanged: (sessions) => {
        state.activeSessions = sessions;
        if (!state.isMonitoring) {
          refreshPorts({ scanChromium: false });
        } else {
          updateMonitorStatusUI();
        }
      },
    });

    await refreshPorts({ scanChromium: false });
  }

  init();
})();

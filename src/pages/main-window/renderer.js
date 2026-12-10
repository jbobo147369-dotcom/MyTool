const titlebar = document.getElementById('titlebar');
const titlebarPath = document.getElementById('titlebarPath');
const sidebar = document.getElementById('sidebar');
const tabsContainer = document.getElementById('subpageTabs');
const btnToggleAllGroups = document.getElementById('btnToggleAllGroups');
const btnToggleSidebar = document.getElementById('btnToggleSidebar');
const btnNavBack = document.getElementById('btnNavBack');
const btnNavForward = document.getElementById('btnNavForward');
const btnReload = document.getElementById('btnReload');
const btnDetach = document.getElementById('btnDetach');
const btnAlwaysOnTop = document.getElementById('btnAlwaysOnTop');
const btnWinMin = document.getElementById('btnWinMin');
const btnWinMax = document.getElementById('btnWinMax');
const btnWinClose = document.getElementById('btnWinClose');
const btnCheckUpdate = document.getElementById('btnCheckUpdate');
const appVersionText = document.getElementById('appVersionText');
const updateActionText = document.getElementById('updateActionText');
const updateStatusDot = document.getElementById('updateStatusDot');
const iconMaximize = btnWinMax.querySelector('.icon-maximize');
const iconRestore = btnWinMax.querySelector('.icon-restore');

let isSidebarVisible = true;
let currentUpdaterState = null;
let currentState = {
  menuGroups: [],
  subpages: [],
  activeSubpageId: null,
  theme: 'light',
};

// 各子界面特有矢量图标库（统一沿用白底 + 深蓝描边 #0A3A6E + 淡蓝点缀 #9BD7F7/#E0F2FE 风格）
const SUBPAGE_ICONS = {
  // 计算器：屏幕 + 按键矩阵
  calculator: `
    <svg class="nav-icon-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="4" y="2.5" width="16" height="19" rx="3" fill="#E0F2FE" stroke="#0A3A6E" stroke-width="1.8" />
      <rect x="7" y="5.5" width="10" height="4.2" rx="1" fill="#9BD7F7" stroke="#0A3A6E" stroke-width="1.4" />
      <circle cx="8" cy="13.2" r="1.15" fill="#0A3A6E" />
      <circle cx="12" cy="13.2" r="1.15" fill="#0A3A6E" />
      <circle cx="16" cy="13.2" r="1.15" fill="#0A3A6E" />
      <circle cx="8" cy="17.2" r="1.15" fill="#0A3A6E" />
      <circle cx="12" cy="17.2" r="1.15" fill="#0A3A6E" />
      <rect x="14.8" y="16" width="2.5" height="2.5" rx="0.7" fill="#0A3A6E" />
    </svg>
  `,
  // 数据处理：代码/编码转换 < / >
  code: `
    <svg class="nav-icon-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.8" y="4" width="18.4" height="16" rx="3" fill="#E0F2FE" stroke="#0A3A6E" stroke-width="1.8" />
      <path d="M8.6 9.2L5.8 12l2.8 2.8" stroke="#0A3A6E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M15.4 9.2L18.2 12l-2.8 2.8" stroke="#0A3A6E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
      <line x1="13.2" y1="8.4" x2="10.8" y2="15.6" stroke="#0284C7" stroke-width="1.8" stroke-linecap="round" />
    </svg>
  `,
  // 公司数据处理：数据表/文件 + 处理流节点
  'company-data': `
    <svg class="nav-icon-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="3.5" width="18" height="17" rx="2.8" fill="#E0F2FE" stroke="#0A3A6E" stroke-width="1.75" />
      <rect x="3" y="3.5" width="18" height="5" rx="2.2" fill="#9BD7F7" stroke="#0A3A6E" stroke-width="1.6" />
      <line x1="9.5" y1="8.5" x2="9.5" y2="20.5" stroke="#0A3A6E" stroke-width="1.4" />
      <line x1="3" y1="14.5" x2="21" y2="14.5" stroke="#0A3A6E" stroke-width="1.4" />
      <circle cx="15.2" cy="11.5" r="1.15" fill="#0284C7" />
      <circle cx="15.2" cy="17.5" r="1.15" fill="#0284C7" />
    </svg>
  `,
  // 公司文件处理：文件文档 + 升级校验箭头
  'company-file': `
    <svg class="nav-icon-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M6 3h8.2L19 7.8V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" fill="#E0F2FE" stroke="#0A3A6E" stroke-width="1.75" stroke-linejoin="round" />
      <path d="M14 3v5h5" fill="#9BD7F7" stroke="#0A3A6E" stroke-width="1.6" stroke-linejoin="round" />
      <path d="M11.5 17v-5.5M9 13.8 11.5 11.2 14 13.8" stroke="#0284C7" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  `,
  // 工具概览：四宫格
  grid: `
    <svg class="nav-icon-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.6" fill="#9BD7F7" stroke="#0A3A6E" stroke-width="1.7" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.6" fill="#E0F2FE" stroke="#0A3A6E" stroke-width="1.7" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.6" fill="#E0F2FE" stroke="#0A3A6E" stroke-width="1.7" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.6" fill="#9BD7F7" stroke="#0A3A6E" stroke-width="1.7" />
    </svg>
  `,
  // 串口通讯：DB9 串口接口与引脚
  serial: `
    <svg class="nav-icon-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4.2 6.5h15.6a1.8 1.8 0 0 1 1.76 2.18l-1.35 6.4a2.2 2.2 0 0 1-2.15 1.72H5.94a2.2 2.2 0 0 1-2.15-1.72l-1.35-6.4A1.8 1.8 0 0 1 4.2 6.5Z" fill="#E0F2FE" stroke="#0A3A6E" stroke-width="1.7" stroke-linejoin="round" />
      <circle cx="7.4" cy="10.2" r="1.05" fill="#0A3A6E" />
      <circle cx="10.45" cy="10.2" r="1.05" fill="#0A3A6E" />
      <circle cx="13.55" cy="10.2" r="1.05" fill="#0A3A6E" />
      <circle cx="16.6" cy="10.2" r="1.05" fill="#0A3A6E" />
      <circle cx="8.9" cy="13.6" r="1.05" fill="#0284C7" />
      <circle cx="12" cy="13.6" r="1.05" fill="#0284C7" />
      <circle cx="15.1" cy="13.6" r="1.05" fill="#0284C7" />
    </svg>
  `,
  // 串口监控：监控屏幕 + 实时信号波形
  'serial-monitor': `
    <svg class="nav-icon-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.8" y="4" width="18.4" height="13.5" rx="2.6" fill="#E0F2FE" stroke="#0A3A6E" stroke-width="1.75" />
      <path d="M5.6 11.2h2.4l1.5-3.4 2.3 6.2 1.7-3.6 1.2 1.4h3.7" stroke="#0284C7" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M9.5 20h5M12 17.5V20" stroke="#0A3A6E" stroke-width="1.75" stroke-linecap="round" />
    </svg>
  `,
  // 终端/命令行
  terminal: `
    <svg class="nav-icon-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="3" fill="#E0F2FE" stroke="#0A3A6E" stroke-width="1.8" />
      <path d="M7.5 9.5L10.5 12l-3 2.5" stroke="#0A3A6E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
      <line x1="12.5" y1="14.5" x2="16.5" y2="14.5" stroke="#0284C7" stroke-width="1.8" stroke-linecap="round" />
    </svg>
  `,
  // 默认兜底：工具箱
  default: `
    <svg class="nav-icon-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="8.5" y="4.5" width="7" height="3.2" rx="1.1" fill="#FFFFFF" stroke="#0A3A6E" stroke-width="1.6" />
      <rect x="3.5" y="7.5" width="17" height="12.5" rx="2.4" fill="#9BD7F7" stroke="#0A3A6E" stroke-width="1.8" />
      <line x1="3.5" y1="12.5" x2="20.5" y2="12.5" stroke="#0A3A6E" stroke-width="1.5" />
      <circle cx="12" cy="12.8" r="1.9" fill="#FFFFFF" stroke="#0A3A6E" stroke-width="1.5" />
    </svg>
  `,
};

function createSubpageIconElement(page) {
  const wrap = document.createElement('span');
  wrap.className = 'nav-item-icon';
  const key = page.icon && SUBPAGE_ICONS[page.icon] ? page.icon : 'default';
  wrap.innerHTML = SUBPAGE_ICONS[key];
  return wrap;
}

// 一级菜单展开状态记录
const expandedGroups = new Map();
let lastActiveSubpageId = null;

// 子界面浏览历史栈（支持顶栏后退 / 前进）
const navHistory = [];
let navHistoryIndex = -1;
let isNavigatingHistory = false;

function reportInsets() {
  const topHeight = Math.ceil(titlebar.getBoundingClientRect().height);
  const leftWidth = isSidebarVisible ? Math.ceil(sidebar.getBoundingClientRect().width) : 0;
  window.electronAPI.updateLayoutInsets({
    left: leftWidth,
    top: topHeight,
    bottom: 0,
  });
}

function setSidebarVisible(visible) {
  isSidebarVisible = Boolean(visible);
  sidebar.classList.toggle('hidden', !isSidebarVisible);
  btnToggleSidebar.classList.toggle('active', isSidebarVisible);
  btnToggleSidebar.setAttribute('aria-expanded', String(isSidebarVisible));
  btnToggleSidebar.title = isSidebarVisible
    ? '隐藏左侧菜单栏 (Ctrl+B)'
    : '显示左侧菜单栏 (Ctrl+B)';
  reportInsets();
}

function updateNavHistoryButtons() {
  btnNavBack.disabled = navHistoryIndex <= 0;
  btnNavForward.disabled = navHistoryIndex < 0 || navHistoryIndex >= navHistory.length - 1;
}

function recordNavigation(subpageId) {
  if (!subpageId) return;
  if (isNavigatingHistory) {
    isNavigatingHistory = false;
    updateNavHistoryButtons();
    return;
  }
  if (navHistory[navHistoryIndex] === subpageId) {
    updateNavHistoryButtons();
    return;
  }
  navHistory.splice(navHistoryIndex + 1);
  navHistory.push(subpageId);
  navHistoryIndex = navHistory.length - 1;
  updateNavHistoryButtons();
}

function syncMaximizeButton(isMaximized) {
  iconMaximize.classList.toggle('hidden', isMaximized);
  iconRestore.classList.toggle('hidden', !isMaximized);
  btnWinMax.title = isMaximized ? '还原窗口' : '最大化';
}

function syncAlwaysOnTopButton(isAlwaysOnTop) {
  const pinned = Boolean(isAlwaysOnTop);
  btnAlwaysOnTop.classList.toggle('is-pinned', pinned);
  btnAlwaysOnTop.setAttribute('aria-pressed', String(pinned));
  btnAlwaysOnTop.title = pinned ? '取消窗口置顶' : '窗口置顶';
  btnAlwaysOnTop.setAttribute('aria-label', btnAlwaysOnTop.title);
}

function renderUpdaterFooter(updaterState) {
  if (!updaterState) return;
  currentUpdaterState = updaterState;

  const status = updaterState.status || 'idle';
  const currentVer = updaterState.currentVersion || '1.0.0';
  const nextVer = updaterState.updateInfo?.version ? `v${updaterState.updateInfo.version}` : '';
  const pct = Math.round(updaterState.progress?.percent || 0);

  appVersionText.textContent = `v${currentVer}`;

  btnCheckUpdate.classList.remove('is-checking', 'has-update', 'is-ready', 'is-error');
  updateStatusDot.classList.add('hidden');

  if (status === 'checking') {
    btnCheckUpdate.classList.add('is-checking');
    updateActionText.textContent = '检查中...';
    btnCheckUpdate.title = '正在连接 GitHub Releases 检查更新';
  } else if (status === 'downloading') {
    btnCheckUpdate.classList.add('has-update');
    updateStatusDot.classList.remove('hidden');
    updateActionText.textContent = `下载 ${pct}%`;
    btnCheckUpdate.title = `正在后台下载 ${nextVer || '新版本'}（${pct}%），点击查看详情`;
  } else if (status === 'downloaded') {
    btnCheckUpdate.classList.add('is-ready');
    updateStatusDot.classList.remove('hidden');
    updateActionText.textContent = '重启更新';
    btnCheckUpdate.title = `新版本 ${nextVer} 已下载完成，点击确认重启并覆盖安装`;
  } else if (status === 'available') {
    btnCheckUpdate.classList.add('has-update');
    updateStatusDot.classList.remove('hidden');
    updateActionText.textContent = nextVer ? `有更新 ${nextVer}` : '发现新版本';
    btnCheckUpdate.title = `发现新版本 ${nextVer}，点击查看更新日志`;
  } else if (status === 'error') {
    btnCheckUpdate.classList.add('is-error');
    updateStatusDot.classList.remove('hidden');
    updateActionText.textContent = '检查失败';
    btnCheckUpdate.title = updaterState.error || '更新检查失败，点击重试或查看设置';
  } else if (status === 'unconfigured') {
    updateActionText.textContent = '配置更新';
    btnCheckUpdate.title = '尚未配置 GitHub 仓库，点击打开更新设置';
  } else {
    updateActionText.textContent = '检查更新';
    btnCheckUpdate.title = `当前版本 v${currentVer}，点击检查更新`;
  }
}

function syncExpandedDefaults(state) {
  const groups = state.menuGroups || [];
  groups.forEach((group) => {
    if (!expandedGroups.has(group.id)) {
      expandedGroups.set(group.id, group.defaultExpanded !== false);
    }
  });

  if (state.activeSubpageId && state.activeSubpageId !== lastActiveSubpageId) {
    lastActiveSubpageId = state.activeSubpageId;
    recordNavigation(state.activeSubpageId);
    const ownerGroup = groups.find((g) =>
      g.children.some((c) => c.id === state.activeSubpageId)
    );
    if (ownerGroup) {
      expandedGroups.set(ownerGroup.id, true);
    }
  }
}

function updateGroupToggleButtons(groups) {
  if (!groups || groups.length === 0) {
    btnToggleAllGroups.disabled = true;
    return;
  }
  btnToggleAllGroups.disabled = false;
  const allCollapsed = groups.every((g) => expandedGroups.get(g.id) === false);
  btnToggleAllGroups.classList.toggle('is-collapsed', allCollapsed);
  btnToggleAllGroups.setAttribute('aria-expanded', String(!allCollapsed));
  btnToggleAllGroups.title = allCollapsed ? '全部展开' : '全部收起';
}

function toggleAllGroups() {
  const groups = currentState.menuGroups || [];
  if (groups.length === 0) return;
  const allCollapsed = groups.every((g) => expandedGroups.get(g.id) === false);
  groups.forEach((group) => {
    expandedGroups.set(group.id, allCollapsed);
  });
  renderSidebarNav(currentState);
}

function renderSidebarNav(state) {
  syncExpandedDefaults(state);
  tabsContainer.innerHTML = '';

  const groups = state.menuGroups || [];
  updateGroupToggleButtons(groups);
  groups.forEach((group) => {
    const isExpanded = expandedGroups.get(group.id) !== false;
    const hasActiveChild = group.children.some((c) => c.id === state.activeSubpageId);

    const groupEl = document.createElement('div');
    groupEl.className = `menu-group${isExpanded ? '' : ' collapsed'}`;
    groupEl.dataset.groupId = group.id;

    const headerBtn = document.createElement('button');
    headerBtn.type = 'button';
    headerBtn.className = `menu-group-header${!isExpanded && hasActiveChild ? ' has-active-collapsed' : ''}`;
    headerBtn.setAttribute('aria-expanded', String(isExpanded));

    const left = document.createElement('span');
    left.className = 'menu-group-left';

    const chevron = document.createElement('span');
    chevron.className = 'group-chevron';
    chevron.textContent = '▾';

    const gTitle = document.createElement('span');
    gTitle.className = 'group-title';
    gTitle.textContent = group.title;

    left.appendChild(chevron);
    left.appendChild(gTitle);

    const right = document.createElement('span');
    right.className = 'group-right';

    if (!isExpanded && hasActiveChild) {
      const activeDot = document.createElement('span');
      activeDot.className = 'group-active-dot';
      activeDot.title = '当前激活页面在此分组中';
      right.appendChild(activeDot);
    }

    const count = document.createElement('span');
    count.className = 'group-count';
    count.textContent = String(group.children.length);
    right.appendChild(count);

    headerBtn.appendChild(left);
    headerBtn.appendChild(right);

    headerBtn.addEventListener('click', () => {
      expandedGroups.set(group.id, !isExpanded);
      renderSidebarNav(currentState);
    });

    const submenuList = document.createElement('div');
    submenuList.className = 'submenu-list';

    if (group.children.length === 0) {
      const emptyTip = document.createElement('div');
      emptyTip.className = 'submenu-empty';
      emptyTip.textContent = '暂无子界面';
      submenuList.appendChild(emptyTip);
    }

    group.children.forEach((page) => {
      const isActive = page.id === state.activeSubpageId;
      const item = document.createElement('div');
      item.className = `nav-item${isActive ? ' active' : ''}`;
      item.setAttribute('role', 'tab');
      item.setAttribute('aria-selected', String(isActive));

      const main = document.createElement('div');
      main.className = 'nav-item-main';

      const icon = createSubpageIconElement(page);

      const textWrap = document.createElement('div');
      textWrap.className = 'nav-item-text';

      const title = document.createElement('span');
      title.className = 'nav-item-title';
      title.textContent = page.title;

      textWrap.appendChild(title);
      main.appendChild(icon);
      main.appendChild(textWrap);

      item.appendChild(main);
      if (page.isStandaloneOpen) {
        const actions = document.createElement('div');
        actions.className = 'nav-item-actions';

        const dot = document.createElement('span');
        dot.className = 'standalone-dot';
        dot.title = '独立窗口已打开';
        actions.appendChild(dot);

        item.appendChild(actions);
      }

      item.addEventListener('click', () => {
        if (page.id !== currentState.activeSubpageId) {
          window.electronAPI.switchSubpage(page.id);
        }
      });

      submenuList.appendChild(item);
    });

    groupEl.appendChild(headerBtn);
    groupEl.appendChild(submenuList);
    tabsContainer.appendChild(groupEl);
  });

  const activePage = state.subpages.find((p) => p.id === state.activeSubpageId);
  if (activePage) {
    titlebarPath.textContent = activePage.groupTitle
      ? `${activePage.groupTitle} / ${activePage.title}`
      : activePage.title;
  }
}

function applyState(state) {
  currentState = state;
  window.CommonFeatures.theme.applyTheme();
  renderSidebarNav(state);
  requestAnimationFrame(reportInsets);
}

btnToggleAllGroups.addEventListener('click', () => {
  toggleAllGroups();
});

btnToggleSidebar.addEventListener('click', () => {
  setSidebarVisible(!isSidebarVisible);
});

btnNavBack.addEventListener('click', () => {
  if (navHistoryIndex > 0) {
    navHistoryIndex -= 1;
    isNavigatingHistory = true;
    window.electronAPI.switchSubpage(navHistory[navHistoryIndex]);
    updateNavHistoryButtons();
  }
});

btnNavForward.addEventListener('click', () => {
  if (navHistoryIndex < navHistory.length - 1) {
    navHistoryIndex += 1;
    isNavigatingHistory = true;
    window.electronAPI.switchSubpage(navHistory[navHistoryIndex]);
    updateNavHistoryButtons();
  }
});

btnReload.addEventListener('click', () => {
  window.electronAPI.reloadSubpage(currentState.activeSubpageId);
});

btnDetach.addEventListener('click', () => {
  if (currentState.activeSubpageId) {
    window.electronAPI.openSubpageWindow(currentState.activeSubpageId);
  }
});

btnAlwaysOnTop.addEventListener('click', async () => {
  const isPinned = await window.electronAPI.windowControl.toggleAlwaysOnTop();
  syncAlwaysOnTopButton(isPinned);
});

btnWinMin.addEventListener('click', () => {
  window.electronAPI.windowControl.minimize();
});

btnWinMax.addEventListener('click', async () => {
  const isMax = await window.electronAPI.windowControl.toggleMaximize();
  syncMaximizeButton(isMax);
});

btnWinClose.addEventListener('click', () => {
  window.electronAPI.windowControl.close();
});

btnCheckUpdate.addEventListener('click', () => {
  const status = currentUpdaterState?.status || 'idle';
  const configured = Boolean(currentUpdaterState?.repo?.configured);
  const shouldAutoCheck =
    configured && (status === 'idle' || status === 'not-available' || status === 'error');
  window.commonFeatures.updater.openWindow({ checkNow: shouldAutoCheck });
});

async function bootstrap() {
  const [state, isMaximized, isAlwaysOnTop, updaterState] = await Promise.all([
    window.electronAPI.getState(),
    window.electronAPI.windowControl.isMaximized(),
    window.electronAPI.windowControl.isAlwaysOnTop(),
    window.commonFeatures.updater.getState(),
  ]);

  syncMaximizeButton(isMaximized);
  syncAlwaysOnTopButton(isAlwaysOnTop);
  renderUpdaterFooter(updaterState);
  applyState(state);

  window.electronAPI.onStateChanged((nextState) => {
    applyState(nextState);
  });

  window.commonFeatures.updater.onStateChanged((nextUpdaterState) => {
    renderUpdaterFooter(nextUpdaterState);
  });

  window.electronAPI.onToggleSidebar(() => {
    setSidebarVisible(!isSidebarVisible);
  });

  window.electronAPI.windowControl.onMaximizedChanged((isMax) => {
    syncMaximizeButton(isMax);
  });

  window.electronAPI.windowControl.onAlwaysOnTopChanged((isPinned) => {
    syncAlwaysOnTopButton(isPinned);
  });

  const observer = new ResizeObserver(() => reportInsets());
  observer.observe(titlebar);
  observer.observe(sidebar);
}

bootstrap();

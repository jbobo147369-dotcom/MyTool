const path = require('path');
const { app, BrowserWindow, WebContentsView, Tray, Menu, nativeImage, ipcMain, screen } = require('electron');
const {
  MENU_GROUPS,
  SUBPAGES,
  getMainPagePath,
  getUpdateDialogPath,
  getSubpageById,
  getSubpageHtmlPath,
  registerSubpageMainFeatures,
} = require('./subpages');
const { registerCommonMainFeatures } = require('../features/main');
const { createStateStore } = require('./state-store');

const ASSETS_DIR = path.join(__dirname, '..', 'assets');
const APP_ICON_PATH = path.join(ASSETS_DIR, process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const APP_PNG_ICON_PATH = path.join(ASSETS_DIR, 'icon.png');

let mainWindow = null;
let updateWindow = null;
let appTray = null;
let appStateStore = null;
let updaterService = null;
let activeSubpageId = SUBPAGES[0]?.id || null;
const APP_THEME = 'light'; // 固定主题：以白色为主，淡蓝色作为点缀

// 主界面一体化顶栏与左侧菜单栏尺寸（由主界面实时测量上报）
let layoutInsets = {
  left: 192,
  top: 34,
  bottom: 0,
};

const embeddedViews = new Map();
const standaloneWindows = new Map();

function getPreloadPath() {
  return path.join(__dirname, 'preload.js');
}

function getStateStore() {
  if (!appStateStore) {
    appStateStore = createStateStore(path.join(app.getPath('userData'), 'app-state.json'));
  }
  return appStateStore;
}

function restoreLastSubpageId() {
  const savedId = getStateStore().get('lastSubpageId');
  if (typeof savedId === 'string' && getSubpageById(savedId)) {
    return savedId;
  }
  return SUBPAGES[0]?.id || null;
}

function persistActiveSubpageId(subpageId) {
  if (typeof subpageId === 'string' && getSubpageById(subpageId)) {
    getStateStore().set('lastSubpageId', subpageId);
  }
}

function getThemeBackground() {
  return '#ffffff';
}

function getWindowIcon() {
  const img = nativeImage.createFromPath(APP_ICON_PATH);
  return img.isEmpty() ? nativeImage.createFromPath(APP_PNG_ICON_PATH) : img;
}

/**
 * 根据当前屏幕可用工作区（逻辑像素 DIP）自适应计算默认窗口与最小尺寸，
 * 避免高 DPI 缩放屏幕上初始窗口被系统钳制到整个工作区，导致最大化后点击“还原”仍与全屏一样大。
 */
function computeResponsiveWindowMetrics(preferredWidth, preferredHeight, preferredMinWidth, preferredMinHeight, ratio = 0.82) {
  const display = screen.getPrimaryDisplay();
  const workArea = display?.workArea || { x: 0, y: 0, width: 1280, height: 720 };

  const minWidth = Math.max(480, Math.min(preferredMinWidth, Math.floor(workArea.width * 0.62)));
  const minHeight = Math.max(360, Math.min(preferredMinHeight, Math.floor(workArea.height * 0.62)));

  const maxNormalWidth = Math.max(minWidth, Math.round(workArea.width * ratio));
  const maxNormalHeight = Math.max(minHeight, Math.round(workArea.height * ratio));

  const width = Math.max(minWidth, Math.min(preferredWidth, maxNormalWidth));
  const height = Math.max(minHeight, Math.min(preferredHeight, maxNormalHeight));

  return { width, height, minWidth, minHeight, workArea };
}

function ensureRestoredWindowNotFullWorkArea(win) {
  if (!win || win.isDestroyed() || win.isMaximized()) return;
  const bounds = win.getBounds();
  const display = screen.getDisplayMatching(bounds);
  const workArea = display?.workArea;
  if (!workArea) return;

  const fillsWidth = bounds.width >= workArea.width - 16;
  const fillsHeight = bounds.height >= workArea.height - 16;
  if (!fillsWidth || !fillsHeight) return;

  const targetWidth = Math.max(
    win.getMinimumSize()[0] || 640,
    Math.min(1160, Math.round(workArea.width * 0.82))
  );
  const targetHeight = Math.max(
    win.getMinimumSize()[1] || 440,
    Math.min(740, Math.round(workArea.height * 0.82))
  );
  const x = Math.round(workArea.x + (workArea.width - targetWidth) / 2);
  const y = Math.round(workArea.y + (workArea.height - targetHeight) / 2);
  win.setBounds({ x, y, width: targetWidth, height: targetHeight });
}

function resolveSenderContext(senderId) {
  const isMain = mainWindow && !mainWindow.isDestroyed() && senderId === mainWindow.webContents.id;
  let mode = isMain ? 'main' : 'embedded';
  for (const win of standaloneWindows.values()) {
    if (!win.isDestroyed() && win.webContents.id === senderId) {
      mode = 'standalone';
      break;
    }
  }
  return { mode, theme: APP_THEME };
}

function mapSubpageState(p) {
  return {
    id: p.id,
    title: p.title,
    subtitle: p.subtitle,
    icon: p.icon,
    folder: p.folder,
    groupId: p.groupId,
    groupTitle: p.groupTitle,
    isStandaloneOpen: standaloneWindows.has(p.id),
    isLoadedInMain: embeddedViews.has(p.id),
  };
}

function getAppStateSnapshot() {
  return {
    menuGroups: MENU_GROUPS.map((group) => ({
      id: group.id,
      title: group.title,
      defaultExpanded: group.defaultExpanded !== false,
      children: group.children.map((child) =>
        mapSubpageState({
          ...child,
          groupId: group.id,
          groupTitle: group.title,
        })
      ),
    })),
    subpages: SUBPAGES.map(mapSubpageState),
    activeSubpageId,
    theme: APP_THEME,
  };
}

function getAllWebContents() {
  const targets = [];
  if (mainWindow && !mainWindow.isDestroyed()) {
    targets.push(mainWindow.webContents);
  }
  if (updateWindow && !updateWindow.isDestroyed()) {
    targets.push(updateWindow.webContents);
  }
  for (const view of embeddedViews.values()) {
    if (view.webContents && !view.webContents.isDestroyed()) {
      targets.push(view.webContents);
    }
  }
  for (const win of standaloneWindows.values()) {
    if (!win.isDestroyed()) {
      targets.push(win.webContents);
    }
  }
  return targets;
}

function notifyStateChanged() {
  const snapshot = getAppStateSnapshot();
  for (const wc of getAllWebContents()) {
    wc.send('app:state-changed', snapshot);
  }
}

function updateActiveViewBounds() {
  if (!mainWindow || mainWindow.isDestroyed() || !activeSubpageId) {
    return;
  }
  const activeView = embeddedViews.get(activeSubpageId);
  if (!activeView) {
    return;
  }

  const [contentWidth, contentHeight] = mainWindow.getContentSize();
  const left = Math.max(0, Math.round(layoutInsets.left));
  const top = Math.max(0, Math.round(layoutInsets.top));
  const bottom = Math.max(0, Math.round(layoutInsets.bottom));

  activeView.setBounds({
    x: left,
    y: top,
    width: Math.max(0, contentWidth - left),
    height: Math.max(0, contentHeight - top - bottom),
  });
}

function bindSidebarShortcut(webContents) {
  webContents.on('before-input-event', (event, input) => {
    if (
      input.type === 'keyDown' &&
      (input.control || input.meta) &&
      !input.alt &&
      !input.shift &&
      input.key.toLowerCase() === 'b'
    ) {
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('layout:toggle-sidebar');
      }
    }
  });
}

function ensureEmbeddedView(subpageId) {
  if (embeddedViews.has(subpageId)) {
    return embeddedViews.get(subpageId);
  }

  const subpage = getSubpageById(subpageId);
  if (!subpage) {
    throw new Error(`未找到子界面配置: ${subpageId}`);
  }

  const view = new WebContentsView({
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  view.setBackgroundColor(getThemeBackground());
  bindSidebarShortcut(view.webContents);
  view.webContents.loadFile(getSubpageHtmlPath(subpage), {
    query: {
      mode: 'embedded',
      pageId: subpage.id,
      theme: APP_THEME,
    },
  });

  embeddedViews.set(subpageId, view);
  return view;
}

function mountSubpage(subpageId) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  const subpage = getSubpageById(subpageId);
  if (!subpage) {
    return;
  }

  if (activeSubpageId && embeddedViews.has(activeSubpageId)) {
    const previousView = embeddedViews.get(activeSubpageId);
    try {
      mainWindow.contentView.removeChildView(previousView);
    } catch (_err) {
      // ignore
    }
  }

  const nextView = ensureEmbeddedView(subpageId);
  activeSubpageId = subpageId;
  persistActiveSubpageId(subpageId);
  mainWindow.contentView.addChildView(nextView);
  updateActiveViewBounds();
  notifyStateChanged();
}

function openSubpageInStandaloneWindow(subpageId) {
  const subpage = getSubpageById(subpageId);
  if (!subpage) {
    return { ok: false, error: '未找到对应子界面' };
  }

  if (standaloneWindows.has(subpageId)) {
    const existingWin = standaloneWindows.get(subpageId);
    if (!existingWin.isDestroyed()) {
      if (existingWin.isMinimized()) existingWin.restore();
      existingWin.focus();
      return { ok: true, reused: true };
    }
    standaloneWindows.delete(subpageId);
  }

  const winMetrics = computeResponsiveWindowMetrics(
    subpage.windowSize?.width || 900,
    subpage.windowSize?.height || 620,
    600,
    400,
    0.8
  );

  const win = new BrowserWindow({
    width: winMetrics.width,
    height: winMetrics.height,
    minWidth: winMetrics.minWidth,
    minHeight: winMetrics.minHeight,
    center: true,
    title: `${subpage.title} - MyTool`,
    icon: getWindowIcon(),
    backgroundColor: getThemeBackground(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.loadFile(getSubpageHtmlPath(subpage), {
    query: {
      mode: 'standalone',
      pageId: subpage.id,
      theme: APP_THEME,
    },
  });

  standaloneWindows.set(subpageId, win);

  win.on('closed', () => {
    standaloneWindows.delete(subpageId);
    notifyStateChanged();
  });

  notifyStateChanged();
  return { ok: true, reused: false };
}

function openUpdateDialogWindow(options = {}) {
  const checkNow = Boolean(options?.checkNow);

  if (updateWindow && !updateWindow.isDestroyed()) {
    if (updateWindow.isMinimized()) updateWindow.restore();
    updateWindow.show();
    updateWindow.focus();
    if (checkNow && updaterService) {
      updaterService.checkForUpdates({ silent: false });
    }
    return updateWindow;
  }

  const hasParent = Boolean(mainWindow && !mainWindow.isDestroyed());
  updateWindow = new BrowserWindow({
    width: 492,
    height: 590,
    resizable: false,
    minimizable: false,
    maximizable: false,
    center: true,
    parent: hasParent ? mainWindow : undefined,
    title: '检查更新 - MyTool',
    icon: getWindowIcon(),
    backgroundColor: getThemeBackground(),
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  updateWindow.loadFile(getUpdateDialogPath(), {
    query: {
      mode: 'dialog',
      theme: APP_THEME,
    },
  });

  updateWindow.webContents.once('did-finish-load', () => {
    if (checkNow && updaterService) {
      updaterService.checkForUpdates({ silent: false });
    }
  });

  updateWindow.on('closed', () => {
    updateWindow = null;
  });

  return updateWindow;
}

function getTrayUpdateMenuItem() {
  const snapshot = updaterService ? updaterService.getSnapshot() : null;
  const status = snapshot?.status || 'idle';
  const nextVer = snapshot?.updateInfo?.version ? `v${snapshot.updateInfo.version}` : '';

  let label = '检查更新...';
  let checkNow = true;

  if (status === 'checking') {
    label = '正在检查更新...';
    checkNow = false;
  } else if (status === 'downloading') {
    const pct = Math.round(snapshot?.progress?.percent || 0);
    label = `正在下载更新 (${pct}%)...`;
    checkNow = false;
  } else if (status === 'downloaded') {
    label = nextVer ? `重启并安装更新 (${nextVer})` : '重启并安装更新';
    checkNow = false;
  } else if (status === 'available' && nextVer) {
    label = `发现新版本 (${nextVer})...`;
    checkNow = false;
  }

  return {
    label,
    click: () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
      }
      openUpdateDialogWindow({ checkNow });
    },
  };
}

function buildTrayContextMenu() {
  return Menu.buildFromTemplate([
    {
      label: '显示主界面',
      click: () => {
        if (!mainWindow || mainWindow.isDestroyed()) {
          createMainWindow();
          return;
        }
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      },
    },
    { type: 'separator' },
    ...MENU_GROUPS.map((group) => ({
      label: group.title,
      submenu:
        group.children.length > 0
          ? group.children.map((page) => ({
              label: page.title,
              click: () => {
                if (mainWindow && !mainWindow.isDestroyed()) {
                  if (mainWindow.isMinimized()) mainWindow.restore();
                  mainWindow.show();
                  mainWindow.focus();
                  mountSubpage(page.id);
                }
              },
            }))
          : [{ label: '暂无子界面', enabled: false }],
    })),
    { type: 'separator' },
    getTrayUpdateMenuItem(),
    {
      label: '退出 MyTool',
      click: () => app.quit(),
    },
  ]);
}

function refreshTrayMenu() {
  if (!appTray) return;
  appTray.setContextMenu(buildTrayContextMenu());
  const snapshot = updaterService ? updaterService.getSnapshot() : null;
  if (snapshot?.status === 'downloaded' && snapshot?.updateInfo?.version) {
    appTray.setToolTip(`MyTool - 新版本 v${snapshot.updateInfo.version} 已就绪`);
  } else {
    appTray.setToolTip(`MyTool v${app.getVersion()}`);
  }
}

function createAppTray() {
  if (appTray) return;
  const trayIcon = getWindowIcon().resize({ width: 16, height: 16 });
  appTray = new Tray(trayIcon);
  refreshTrayMenu();
  appTray.on('click', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

function createMainWindow() {
  const mainMetrics = computeResponsiveWindowMetrics(1160, 740, 680, 460, 0.82);

  mainWindow = new BrowserWindow({
    width: mainMetrics.width,
    height: mainMetrics.height,
    minWidth: mainMetrics.minWidth,
    minHeight: mainMetrics.minHeight,
    center: true,
    title: 'MyTool',
    icon: getWindowIcon(),
    backgroundColor: getThemeBackground(),
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  bindSidebarShortcut(mainWindow.webContents);
  mainWindow.loadFile(getMainPagePath());

  const notifyMaximizeState = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized-changed', mainWindow.isMaximized());
    }
    updateActiveViewBounds();
  };

  mainWindow.on('resize', updateActiveViewBounds);
  mainWindow.on('maximize', notifyMaximizeState);
  mainWindow.on('unmaximize', () => {
    ensureRestoredWindowNotFullWorkArea(mainWindow);
    notifyMaximizeState();
  });
  mainWindow.on('always-on-top-changed', (_event, isAlwaysOnTop) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:always-on-top-changed', Boolean(isAlwaysOnTop));
    }
  });

  mainWindow.webContents.once('did-finish-load', () => {
    if (activeSubpageId) {
      mountSubpage(activeSubpageId);
    }
    if (updaterService) {
      updaterService.scheduleStartupCheck(4000);
    }
  });

  mainWindow.on('closed', () => {
    for (const view of embeddedViews.values()) {
      try {
        view.webContents.close();
      } catch (_err) {
        // ignore
      }
    }
    embeddedViews.clear();
    mainWindow = null;
  });
}

function registerIpcHandlers() {
  const commonServices = registerCommonMainFeatures(ipcMain, resolveSenderContext, {
    updater: {
      stateStore: getStateStore(),
      getAllWebContents,
      onOpenWindow: (options) => openUpdateDialogWindow(options),
      onStateUpdated: () => refreshTrayMenu(),
      onUpdateDownloaded: () => {
        refreshTrayMenu();
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized()) {
          openUpdateDialogWindow({ checkNow: false });
        }
      },
    },
  });
  updaterService = commonServices.updaterService;
  registerSubpageMainFeatures(ipcMain);

  ipcMain.handle('app:get-state', () => getAppStateSnapshot());

  ipcMain.handle('subpage:switch', (_event, subpageId) => {
    mountSubpage(subpageId);
    return getAppStateSnapshot();
  });

  ipcMain.handle('subpage:open-window', (_event, subpageId) => {
    return openSubpageInStandaloneWindow(subpageId);
  });

  ipcMain.handle('subpage:reload', (_event, subpageId) => {
    const targetId = subpageId || activeSubpageId;
    const view = embeddedViews.get(targetId);
    if (view && !view.webContents.isDestroyed()) {
      view.webContents.reload();
      return { ok: true };
    }
    return { ok: false };
  });

  ipcMain.handle('layout:update-insets', (_event, insets) => {
    if (insets && typeof insets.left === 'number') {
      layoutInsets.left = insets.left;
    }
    if (insets && typeof insets.top === 'number') {
      layoutInsets.top = insets.top;
    }
    if (insets && typeof insets.bottom === 'number') {
      layoutInsets.bottom = insets.bottom;
    }
    updateActiveViewBounds();
    return { ok: true };
  });

  ipcMain.handle('window:minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) win.minimize();
  });

  ipcMain.handle('window:toggle-maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return false;
    if (win.isMaximized()) {
      win.unmaximize();
      ensureRestoredWindowNotFullWorkArea(win);
      return false;
    }
    win.maximize();
    return true;
  });

  ipcMain.handle('window:close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) win.close();
  });

  ipcMain.handle('window:is-maximized', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return Boolean(win && !win.isDestroyed() && win.isMaximized());
  });

  ipcMain.handle('window:toggle-always-on-top', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return false;
    const next = !win.isAlwaysOnTop();
    win.setAlwaysOnTop(next);
    return win.isAlwaysOnTop();
  });

  ipcMain.handle('window:is-always-on-top', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return Boolean(win && !win.isDestroyed() && win.isAlwaysOnTop());
  });

  ipcMain.handle('app:broadcast', (_event, payload) => {
    const message = {
      from: payload?.from || '未知界面',
      text: payload?.text || '',
      timestamp: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
    };
    for (const wc of getAllWebContents()) {
      wc.send('app:broadcast-received', message);
    }
    return { ok: true, message };
  });
}

if (process.platform === 'win32') {
  app.setAppUserModelId('com.mytool.desktop');
}

app.whenReady().then(() => {
  activeSubpageId = restoreLastSubpageId();
  registerIpcHandlers();
  createMainWindow();
  createAppTray();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('before-quit', () => {
  persistActiveSubpageId(activeSubpageId);
  if (updaterService) {
    updaterService.dispose();
  }
  if (updateWindow && !updateWindow.isDestroyed()) {
    updateWindow.destroy();
    updateWindow = null;
  }
  if (appTray) {
    appTray.destroy();
    appTray = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

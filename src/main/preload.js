const { contextBridge, ipcRenderer, webUtils } = require('electron');

// 应用框架与窗口/子界面调度 API
contextBridge.exposeInMainWorld('electronAPI', {
  getState: () => ipcRenderer.invoke('app:get-state'),
  switchSubpage: (subpageId) => ipcRenderer.invoke('subpage:switch', subpageId),
  openSubpageWindow: (subpageId) => ipcRenderer.invoke('subpage:open-window', subpageId),
  reloadSubpage: (subpageId) => ipcRenderer.invoke('subpage:reload', subpageId),
  updateLayoutInsets: (insets) => ipcRenderer.invoke('layout:update-insets', insets),
  getAppInfo: () => ipcRenderer.invoke('feature:system:info'),
  broadcastMessage: (payload) => ipcRenderer.invoke('app:broadcast', payload),

  // 调用指定子界面文件夹自带的特有主进程功能（格式：subpage:<id>:<action>）
  invokeSubpageFeature: (subpageId, action, payload) =>
    ipcRenderer.invoke(`subpage:${subpageId}:${action}`, payload),

  // 订阅指定子界面的主进程推送事件（格式：subpage:<id>:event:<eventName>）
  onSubpageEvent: (subpageId, eventName, callback) => {
    const channel = `subpage:${subpageId}:event:${eventName}`;
    const listener = (_event, data) => callback(data);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },

  onStateChanged: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('app:state-changed', listener);
    return () => ipcRenderer.removeListener('app:state-changed', listener);
  },

  onBroadcastMessage: (callback) => {
    const listener = (_event, message) => callback(message);
    ipcRenderer.on('app:broadcast-received', listener);
    return () => ipcRenderer.removeListener('app:broadcast-received', listener);
  },

  onToggleSidebar: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('layout:toggle-sidebar', listener);
    return () => ipcRenderer.removeListener('layout:toggle-sidebar', listener);
  },

  windowControl: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    onMaximizedChanged: (callback) => {
      const listener = (_event, isMax) => callback(isMax);
      ipcRenderer.on('window:maximized-changed', listener);
      return () => ipcRenderer.removeListener('window:maximized-changed', listener);
    },
    toggleAlwaysOnTop: () => ipcRenderer.invoke('window:toggle-always-on-top'),
    isAlwaysOnTop: () => ipcRenderer.invoke('window:is-always-on-top'),
    onAlwaysOnTopChanged: (callback) => {
      const listener = (_event, isAlwaysOnTop) => callback(isAlwaysOnTop);
      ipcRenderer.on('window:always-on-top-changed', listener);
      return () => ipcRenderer.removeListener('window:always-on-top-changed', listener);
    },
  },
});

// 通用主进程功能 API（来源于 src/features/main/）
contextBridge.exposeInMainWorld('commonFeatures', {
  clipboard: {
    writeText: (text) => ipcRenderer.invoke('feature:clipboard:write', text),
    readText: () => ipcRenderer.invoke('feature:clipboard:read'),
  },
  file: {
    saveText: (options) => ipcRenderer.invoke('feature:file:save-text', options),
    openText: (options) => ipcRenderer.invoke('feature:file:open-text', options),
    getPathForFile: (file) => {
      if (!file) return '';
      try {
        if (webUtils && typeof webUtils.getPathForFile === 'function') {
          return webUtils.getPathForFile(file) || '';
        }
      } catch (_err) {
        // fallback below
      }
      return typeof file.path === 'string' ? file.path : '';
    },
  },
  system: {
    getInfo: () => ipcRenderer.invoke('feature:system:info'),
  },
  updater: {
    getState: () => ipcRenderer.invoke('feature:updater:get-state'),
    checkForUpdates: (options) => ipcRenderer.invoke('feature:updater:check', options),
    downloadUpdate: () => ipcRenderer.invoke('feature:updater:download'),
    quitAndInstall: () => ipcRenderer.invoke('feature:updater:install'),
    updateSettings: (payload) => ipcRenderer.invoke('feature:updater:update-settings', payload),
    openReleasesPage: (url) => ipcRenderer.invoke('feature:updater:open-releases', url),
    openWindow: (options) => ipcRenderer.invoke('feature:updater:open-window', options),
    onStateChanged: (callback) => {
      const listener = (_event, state) => callback(state);
      ipcRenderer.on('feature:updater:state-changed', listener);
      return () => ipcRenderer.removeListener('feature:updater:state-changed', listener);
    },
  },
});

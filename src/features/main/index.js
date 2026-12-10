const { registerClipboardFeature } = require('./clipboard');
const { registerFileFeature } = require('./file-service');
const { registerSystemInfoFeature } = require('./system-info');
const { createUpdaterService } = require('./updater');

/**
 * 统一注册所有主进程通用功能（位于 src/features/main/）
 */
function registerCommonMainFeatures(ipcMain, resolveContext, options = {}) {
  registerClipboardFeature(ipcMain);
  registerFileFeature(ipcMain);
  registerSystemInfoFeature(ipcMain, resolveContext);

  const updaterService = createUpdaterService(options.updater || {});
  updaterService.registerIpc(ipcMain);

  return {
    updaterService,
  };
}

module.exports = {
  registerCommonMainFeatures,
};

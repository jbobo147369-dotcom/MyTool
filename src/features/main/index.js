const { registerClipboardFeature } = require('./clipboard');
const { registerFileFeature } = require('./file-service');
const { registerSystemInfoFeature } = require('./system-info');

/**
 * 统一注册所有主进程通用功能（位于 src/features/main/）
 */
function registerCommonMainFeatures(ipcMain, resolveContext) {
  registerClipboardFeature(ipcMain);
  registerFileFeature(ipcMain);
  registerSystemInfoFeature(ipcMain, resolveContext);
}

module.exports = {
  registerCommonMainFeatures,
};

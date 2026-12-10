const os = require('os');
const { app } = require('electron');

function getSystemInfoSnapshot(mode = 'embedded', theme = 'dark') {
  return {
    appName: app.getName(),
    appVersion: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    hostname: os.hostname(),
    electronVersion: process.versions.electron,
    chromeVersion: process.versions.chrome,
    nodeVersion: process.versions.node,
    mode,
    theme,
  };
}

function registerSystemInfoFeature(ipcMain, resolveContext) {
  ipcMain.handle('feature:system:info', (event) => {
    const ctx = resolveContext ? resolveContext(event.sender.id) : {};
    return getSystemInfoSnapshot(ctx.mode, ctx.theme);
  });
}

module.exports = {
  getSystemInfoSnapshot,
  registerSystemInfoFeature,
};

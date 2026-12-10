const { app } = require('electron');

async function startAutomaticUpdates() {
  if (!app.isPackaged || process.platform !== 'win32') return;

  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;

    const result = await autoUpdater.checkForUpdates();
    await result?.downloadPromise;
  } catch (error) {
    console.warn('MyTool 自动更新失败:', error);
  }
}

module.exports = { startAutomaticUpdates };

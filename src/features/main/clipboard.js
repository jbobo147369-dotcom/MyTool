const { clipboard } = require('electron');

function registerClipboardFeature(ipcMain) {
  ipcMain.handle('feature:clipboard:write', (_event, text) => {
    clipboard.writeText(String(text ?? ''));
    return { ok: true };
  });

  ipcMain.handle('feature:clipboard:read', () => {
    return { ok: true, text: clipboard.readText() };
  });
}

module.exports = {
  registerClipboardFeature,
};

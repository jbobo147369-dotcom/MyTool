const fs = require('fs/promises');
const { dialog } = require('electron');

function registerFileFeature(ipcMain) {
  ipcMain.handle('feature:file:save-text', async (_event, options = {}) => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: options.title || '保存文本文件',
      defaultPath: options.defaultPath || 'export.txt',
      filters: options.filters || [
        { name: 'Markdown / 文本文件', extensions: ['md', 'txt'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });

    if (canceled || !filePath) {
      return { ok: false, canceled: true };
    }

    await fs.writeFile(filePath, String(options.content ?? ''), 'utf8');
    return { ok: true, filePath };
  });

  ipcMain.handle('feature:file:open-text', async (_event, options = {}) => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: options.title || '选择文本文件',
      properties: ['openFile'],
      filters: options.filters || [
        { name: 'Markdown / 文本文件', extensions: ['md', 'txt', 'json'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });

    if (canceled || !filePaths || filePaths.length === 0) {
      return { ok: false, canceled: true };
    }

    const filePath = filePaths[0];
    const content = await fs.readFile(filePath, 'utf8');
    return { ok: true, filePath, content };
  });
}

module.exports = {
  registerFileFeature,
};

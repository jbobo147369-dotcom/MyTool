const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { dialog, shell, BrowserWindow } = require('electron');
const {
  normalizePathInput,
  buildUpgradeFileSpec,
} = require('./company-file-feature');

function calculateFileMd5(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('md5');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', (err) => reject(err));
    stream.on('end', () => resolve(hash.digest('hex').toUpperCase()));
  });
}

function isSameFilePath(pathA, pathB) {
  const resolvedA = path.resolve(pathA);
  const resolvedB = path.resolve(pathB);
  if (process.platform === 'win32') {
    return resolvedA.toLowerCase() === resolvedB.toLowerCase();
  }
  return resolvedA === resolvedB;
}

/**
 * 注册公司文件处理子界面特有主进程功能（由 src/main/subpages.js 自动加载）
 * 通道前缀：subpage:company-file:<action>
 */
function register(ipcMain, subpage) {
  const prefix = `subpage:${subpage.id}`;

  // 1. 选择待处理文件
  ipcMain.handle(`${prefix}:pick-file`, async (event, options = {}) => {
    const parentWin = BrowserWindow.fromWebContents(event.sender) || undefined;
    const defaultPath = normalizePathInput(options.defaultPath);
    const dialogOpts = {
      title: '选择升级源文件',
      properties: ['openFile'],
      filters: [
        { name: '升级包文件 (*.bin, *.hex)', extensions: ['bin', 'hex'] },
        { name: '所有文件 (*.*)', extensions: ['*'] },
      ],
    };

    if (defaultPath) {
      try {
        const stat = await fsp.stat(defaultPath);
        dialogOpts.defaultPath = stat.isDirectory() ? defaultPath : path.dirname(defaultPath);
      } catch (_err) {
        // ignore invalid default path
      }
    }

    const result = parentWin
      ? await dialog.showOpenDialog(parentWin, dialogOpts)
      : await dialog.showOpenDialog(dialogOpts);

    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return { ok: false, canceled: true };
    }

    return {
      ok: true,
      filePath: result.filePaths[0],
    };
  });

  // 2. 计算文件 MD5 并按需生成带 MD5 校验的升级包文件
  ipcMain.handle(`${prefix}:process-file`, async (_event, payload = {}) => {
    const rawPath = normalizePathInput(payload.filePath);
    if (!rawPath) {
      return { ok: false, error: '请先选择或拖入待处理文件' };
    }

    const resolvedSrc = path.resolve(rawPath);
    let stat;
    try {
      stat = await fsp.stat(resolvedSrc);
    } catch (_err) {
      return { ok: false, error: `未找到指定文件：${rawPath}` };
    }

    if (!stat.isFile()) {
      return { ok: false, error: '当前路径不是有效文件（不支持直接处理文件夹），请选择具体文件' };
    }

    let md5;
    try {
      md5 = await calculateFileMd5(resolvedSrc);
    } catch (err) {
      return {
        ok: false,
        error: `读取文件计算 MD5 失败：${err && err.message ? err.message : String(err)}`,
      };
    }

    const createPackage = Boolean(payload.createPackage);
    if (!createPackage) {
      return {
        ok: true,
        filePath: resolvedSrc,
        fileSize: stat.size,
        md5,
        created: false,
      };
    }

    const spec = buildUpgradeFileSpec({
      upgradeData: payload.upgradeData,
      upgradeTypeCode: payload.upgradeTypeCode,
      fileExt: payload.fileExt,
      md5,
    });

    if (!spec.ok) {
      return {
        ok: false,
        partialMd5: md5,
        fileSize: stat.size,
        error: spec.error,
      };
    }

    const targetDir = path.dirname(resolvedSrc);
    const targetPath = path.join(targetDir, spec.fileName);

    try {
      const samePath = isSameFilePath(resolvedSrc, targetPath);
      if (!samePath) {
        await fsp.copyFile(resolvedSrc, targetPath);
      }

      return {
        ok: true,
        filePath: resolvedSrc,
        fileSize: stat.size,
        md5,
        created: true,
        alreadyMatched: samePath,
        outputDir: targetDir,
        outputFileName: spec.fileName,
        outputPath: targetPath,
        breakdownText: spec.breakdownText,
      };
    } catch (err) {
      return {
        ok: false,
        partialMd5: md5,
        fileSize: stat.size,
        error: `生成升级包文件失败：${err && err.message ? err.message : String(err)}`,
      };
    }
  });

  // 3. 在系统文件管理器中定位生成的文件
  ipcMain.handle(`${prefix}:show-in-folder`, async (_event, targetPath) => {
    const cleaned = normalizePathInput(targetPath);
    if (!cleaned) {
      return { ok: false, error: '目标文件路径为空' };
    }

    const resolved = path.resolve(cleaned);
    try {
      await fsp.access(resolved);
    } catch (_err) {
      return { ok: false, error: '文件不存在或已被移动' };
    }

    shell.showItemInFolder(resolved);
    return { ok: true };
  });
}

module.exports = {
  register,
  calculateFileMd5,
};

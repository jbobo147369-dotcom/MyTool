const fs = require('fs');
const path = require('path');

/**
 * 轻量级主进程 JSON 状态持久化存储（基于 Electron userData 目录）
 * 用于记忆上次打开的子界面等应用级状态，具备损坏容错与原子写入能力。
 */
function createStateStore(filePath) {
  let cache = null;

  function load() {
    if (cache !== null) {
      return cache;
    }
    try {
      if (!fs.existsSync(filePath)) {
        cache = {};
        return cache;
      }
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      cache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_err) {
      cache = {};
    }
    return cache;
  }

  function save() {
    const data = load();
    try {
      const dir = path.dirname(filePath);
      fs.mkdirSync(dir, { recursive: true });
      const content = JSON.stringify(data, null, 2);
      const tmpPath = `${filePath}.tmp`;
      try {
        fs.writeFileSync(tmpPath, content, 'utf8');
        fs.renameSync(tmpPath, filePath);
      } catch (_renameErr) {
        // Windows 偶发文件占用导致 rename 失败时，回退为直接覆盖写入
        fs.writeFileSync(filePath, content, 'utf8');
        try {
          if (fs.existsSync(tmpPath)) {
            fs.unlinkSync(tmpPath);
          }
        } catch (_cleanupErr) {
          // ignore
        }
      }
      return true;
    } catch (_err) {
      return false;
    }
  }

  function get(key, fallbackValue = undefined) {
    const data = load();
    return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : fallbackValue;
  }

  function set(key, value) {
    const data = load();
    if (data[key] === value && fs.existsSync(filePath)) {
      return true;
    }
    data[key] = value;
    return save();
  }

  return {
    filePath,
    load,
    save,
    get,
    set,
  };
}

module.exports = {
  createStateStore,
};

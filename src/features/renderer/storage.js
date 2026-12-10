/**
 * 通用功能：本地存储安全读写封装
 */
(function initStorageFeature(global) {
  const ns = (global.CommonFeatures = global.CommonFeatures || {});

  function readJson(key, fallbackValue) {
    try {
      const raw = global.localStorage.getItem(key);
      if (!raw) return fallbackValue;
      return JSON.parse(raw);
    } catch (_err) {
      return fallbackValue;
    }
  }

  function writeJson(key, value) {
    try {
      global.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (_err) {
      return false;
    }
  }

  function remove(key) {
    try {
      global.localStorage.removeItem(key);
      return true;
    } catch (_err) {
      return false;
    }
  }

  ns.storage = {
    readJson,
    writeJson,
    remove,
  };
})(window);

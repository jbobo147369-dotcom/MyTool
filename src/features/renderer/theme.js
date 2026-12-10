/**
 * 通用功能：应用固定主题（白色为主，淡蓝色点缀）
 */
(function initThemeFeature(global) {
  const ns = (global.CommonFeatures = global.CommonFeatures || {});

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', 'light');
    return 'light';
  }

  function bindThemeSync(onStateUpdated) {
    if (!global.electronAPI || !global.electronAPI.onStateChanged) {
      return () => {};
    }
    return global.electronAPI.onStateChanged((nextState) => {
      applyTheme();
      if (typeof onStateUpdated === 'function') {
        onStateUpdated('light', nextState);
      }
    });
  }

  ns.theme = {
    applyTheme,
    bindThemeSync,
  };
})(window);

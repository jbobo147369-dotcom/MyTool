/**
 * 通用功能：轻量级全局提示（Toast）
 */
(function initToastFeature(global) {
  const ns = (global.CommonFeatures = global.CommonFeatures || {});

  function ensureContainer() {
    let container = document.getElementById('commonToastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'commonToastContainer';
      container.className = 'common-toast-container';
      document.body.appendChild(container);
    }
    return container;
  }

  function show(message, type = 'info', duration = 2600) {
    const container = ensureContainer();
    const toast = document.createElement('div');
    toast.className = `common-toast ${type}`;
    toast.textContent = String(message ?? '');
    container.appendChild(toast);

    requestAnimationFrame(() => {
      toast.classList.add('visible');
    });

    setTimeout(() => {
      toast.classList.remove('visible');
      setTimeout(() => toast.remove(), 220);
    }, duration);
  }

  ns.toast = {
    show,
  };
})(window);

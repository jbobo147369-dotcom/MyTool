/**
 * 通用功能：时间、字节数与文本统计格式化
 */
(function initFormatFeature(global) {
  const ns = (global.CommonFeatures = global.CommonFeatures || {});

  function nowTimeString() {
    return new Date().toLocaleTimeString('zh-CN', { hour12: false });
  }

  function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let size = value / 1024;
    let index = 0;
    while (size >= 1024 && index < units.length - 1) {
      size /= 1024;
      index += 1;
    }
    return `${size.toFixed(1)} ${units[index]}`;
  }

  function formatDuration(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hrs > 0) return `${hrs}小时 ${mins}分 ${secs}秒`;
    if (mins > 0) return `${mins}分 ${secs}秒`;
    return `${secs}秒`;
  }

  function countTextStats(text) {
    const content = String(text ?? '');
    const chars = content.length;
    const lines = content ? content.split(/\r?\n/).length : 0;
    return { chars, lines };
  }

  ns.format = {
    nowTimeString,
    formatBytes,
    formatDuration,
    countTextStats,
  };
})(window);

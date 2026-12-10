const btnCloseTitle = document.getElementById('btnCloseTitle');
const currentVersionChip = document.getElementById('currentVersionChip');
const modeChip = document.getElementById('modeChip');
const lastCheckedText = document.getElementById('lastCheckedText');

const statusCard = document.getElementById('statusCard');
const statusIconWrap = document.getElementById('statusIconWrap');
const statusTitle = document.getElementById('statusTitle');
const statusDesc = document.getElementById('statusDesc');
const devModeTip = document.getElementById('devModeTip');

const progressPanel = document.getElementById('progressPanel');
const progressPercentText = document.getElementById('progressPercentText');
const progressSpeedText = document.getElementById('progressSpeedText');
const progressFill = document.getElementById('progressFill');
const progressBytesText = document.getElementById('progressBytesText');

const notesPanel = document.getElementById('notesPanel');
const notesLabel = document.getElementById('notesLabel');
const notesDate = document.getElementById('notesDate');
const notesBody = document.getElementById('notesBody');

const errorDetailBox = document.getElementById('errorDetailBox');
const statusInlineActions = document.getElementById('statusInlineActions');
const btnSkipVersion = document.getElementById('btnSkipVersion');

const repoInput = document.getElementById('repoInput');
const btnSaveRepo = document.getElementById('btnSaveRepo');
const repoHint = document.getElementById('repoHint');
const chkAutoCheck = document.getElementById('chkAutoCheck');
const chkAutoDownload = document.getElementById('chkAutoDownload');
const chkPrerelease = document.getElementById('chkPrerelease');

const btnOpenReleases = document.getElementById('btnOpenReleases');
const btnSecondaryAction = document.getElementById('btnSecondaryAction');
const btnPrimaryAction = document.getElementById('btnPrimaryAction');

let currentSnapshot = null;
let repoInputDirty = false;

const STATUS_ICONS = {
  idle: `
    <svg class="status-svg" viewBox="0 0 20 20" fill="none">
      <path d="M15.8 10a5.8 5.8 0 1 1-1.6-4" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" />
      <path d="M14.6 3.2v3.1h-3.1" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  `,
  checking: `
    <svg class="status-svg spin" viewBox="0 0 20 20" fill="none">
      <circle cx="10" cy="10" r="6.5" stroke="#BAE6FD" stroke-width="2" />
      <path d="M10 3.5A6.5 6.5 0 0 1 16.5 10" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    </svg>
  `,
  available: `
    <svg class="status-svg" viewBox="0 0 20 20" fill="none">
      <path d="M10 3.5v9.2M6.4 9.5 10 13.1l3.6-3.6" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M4.2 15.5h11.6" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
    </svg>
  `,
  downloading: `
    <svg class="status-svg" viewBox="0 0 20 20" fill="none">
      <path d="M10 3.5v9.2M6.4 9.5 10 13.1l3.6-3.6" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M4.2 15.5h11.6" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
    </svg>
  `,
  downloaded: `
    <svg class="status-svg" viewBox="0 0 20 20" fill="none">
      <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.65" />
      <path d="M6.8 10.2 9.1 12.5 13.4 7.8" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  `,
  'not-available': `
    <svg class="status-svg" viewBox="0 0 20 20" fill="none">
      <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.65" />
      <path d="M6.8 10.2 9.1 12.5 13.4 7.8" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  `,
  unconfigured: `
    <svg class="status-svg" viewBox="0 0 20 20" fill="none">
      <path d="M10 3.6 17 15.8H3L10 3.6Z" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round" />
      <line x1="10" y1="8.2" x2="10" y2="11.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
      <circle cx="10" cy="13.8" r="0.85" fill="currentColor" />
    </svg>
  `,
  error: `
    <svg class="status-svg" viewBox="0 0 20 20" fill="none">
      <circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.65" />
      <line x1="10" y1="6.5" x2="10" y2="10.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
      <circle cx="10" cy="13.4" r="0.9" fill="currentColor" />
    </svg>
  `,
};

function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(num) / Math.log(1024)));
  const val = num / Math.pow(1024, idx);
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function formatDateTime(isoString) {
  if (!isoString) return '尚未检查';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '尚未检查';
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function formatShortDate(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

function setRepoHint(text, state = '') {
  repoHint.textContent = text;
  repoHint.className = `field-hint${state ? ` is-${state}` : ''}`;
}

function renderSnapshot(snapshot) {
  if (!snapshot) return;
  currentSnapshot = snapshot;

  const status = snapshot.status || 'idle';
  const currentVer = snapshot.currentVersion || '1.0.0';
  const updateInfo = snapshot.updateInfo;
  const progress = snapshot.progress;
  const repo = snapshot.repo || {};
  const settings = snapshot.settings || {};

  currentVersionChip.textContent = `v${currentVer}`;
  modeChip.textContent = snapshot.isPackaged ? '正式版' : '开发模式';
  modeChip.classList.toggle('is-dev', !snapshot.isPackaged);
  lastCheckedText.textContent = `上次检查：${formatDateTime(settings.lastCheckedAt)}`;
  devModeTip.classList.toggle('hidden', Boolean(snapshot.isPackaged));

  statusCard.dataset.status = status;
  statusIconWrap.innerHTML = STATUS_ICONS[status] || STATUS_ICONS.idle;

  // 同步设置控件
  if (!repoInputDirty) {
    repoInput.value = repo.fullName || '';
  }
  chkAutoCheck.checked = Boolean(settings.autoCheckOnStartup);
  chkAutoDownload.checked = Boolean(settings.autoDownload);
  chkPrerelease.checked = Boolean(settings.includePrerelease);
  btnOpenReleases.disabled = !repo.configured;

  // 默认隐藏动态区块
  progressPanel.classList.add('hidden');
  notesPanel.classList.add('hidden');
  errorDetailBox.classList.add('hidden');
  statusInlineActions.classList.add('hidden');

  btnPrimaryAction.disabled = false;
  btnSecondaryAction.textContent = '关闭';

  if (status === 'unconfigured') {
    statusTitle.textContent = '尚未配置 GitHub 仓库';
    statusDesc.textContent =
      '请在下方填写发布更新的 GitHub 仓库（owner/repo），或在 package.json 的 build.publish 中配置后即可检查更新。';
    btnPrimaryAction.textContent = '检查更新';
    btnPrimaryAction.disabled = true;
  } else if (status === 'idle') {
    statusTitle.textContent = '准备就绪';
    statusDesc.textContent = `更新源：GitHub Releases（${repo.fullName}）。点击下方按钮立即检查新版本。`;
    btnPrimaryAction.textContent = '检查更新';
  } else if (status === 'checking') {
    statusTitle.textContent = '正在检查更新...';
    statusDesc.textContent = `正在连接 GitHub Releases（${repo.fullName}）获取最新版本信息。`;
    btnPrimaryAction.textContent = '检查中...';
    btnPrimaryAction.disabled = true;
  } else if (status === 'not-available') {
    statusTitle.textContent = '当前已是最新版本';
    statusDesc.textContent = `MyTool v${currentVer} 已是 GitHub Releases（${repo.fullName}）上的最新版本。`;
    btnPrimaryAction.textContent = '重新检查';
  } else if (status === 'available') {
    const nextVer = updateInfo?.version ? `v${updateInfo.version}` : '新版本';
    statusTitle.textContent = `发现新版本 ${nextVer}`;
    statusDesc.textContent = snapshot.isPackaged
      ? '可立即在后台下载更新包，下载完成后经您确认重启即可自动覆盖安装。'
      : '检测到 GitHub Releases 发布了新版本，可点击下方按钮前往发布页查看或下载安装包。';
    btnPrimaryAction.textContent = snapshot.isPackaged ? '立即下载更新' : '前往下载页面';

    if (updateInfo?.version) {
      statusInlineActions.classList.remove('hidden');
      const alreadySkipped = settings.skippedVersion === updateInfo.version;
      btnSkipVersion.textContent = alreadySkipped ? '已忽略此版本（取消忽略）' : '忽略此版本';
    }
  } else if (status === 'downloading') {
    const nextVer = updateInfo?.version ? `v${updateInfo.version}` : '新版本';
    const pct = Math.round(progress?.percent || 0);
    statusTitle.textContent = `正在后台下载 ${nextVer}...`;
    statusDesc.textContent = '您可以先关闭此窗口继续使用工具，下载完成后会自动提醒您确认重启安装。';
    progressPanel.classList.remove('hidden');
    progressPercentText.textContent = `${pct}%`;
    progressFill.style.width = `${pct}%`;
    progressSpeedText.textContent =
      progress && progress.bytesPerSecond > 0
        ? `${formatBytes(progress.bytesPerSecond)}/s`
        : '正在连接下载节点...';
    progressBytesText.textContent =
      progress && progress.total > 0
        ? `${formatBytes(progress.transferred)} / ${formatBytes(progress.total)}`
        : '正在计算文件大小...';

    btnPrimaryAction.textContent = `下载中 ${pct}%`;
    btnPrimaryAction.disabled = true;
    btnSecondaryAction.textContent = '隐藏窗口';
  } else if (status === 'downloaded') {
    const nextVer = updateInfo?.version ? `v${updateInfo.version}` : '新版本';
    statusTitle.textContent = `新版本 ${nextVer} 已下载就绪`;
    statusDesc.textContent = '点击“立即重启并安装”将自动退出 MyTool 并覆盖安装新版本；选择“稍后重启”则会在下次退出应用时自动安装。';
    progressPanel.classList.remove('hidden');
    progressPercentText.textContent = '100%';
    progressFill.style.width = '100%';
    progressSpeedText.textContent = '校验完成，等待安装';
    progressBytesText.textContent =
      progress && progress.total > 0 ? `${formatBytes(progress.total)} / ${formatBytes(progress.total)}` : '已完成';

    btnPrimaryAction.textContent = '立即重启并安装';
    btnSecondaryAction.textContent = '稍后重启';
  } else if (status === 'error') {
    statusTitle.textContent = '更新检查未完成';
    statusDesc.textContent = snapshot.error || '发生未知错误，请稍后重试。';
    if (snapshot.errorDetail) {
      errorDetailBox.textContent = snapshot.errorDetail;
      errorDetailBox.classList.remove('hidden');
    }
    btnPrimaryAction.textContent = '重试检查';
  }

  // 更新日志展示
  if (
    (status === 'available' || status === 'downloading' || status === 'downloaded') &&
    updateInfo
  ) {
    notesPanel.classList.remove('hidden');
    notesLabel.textContent = updateInfo.releaseName
      ? `更新日志 · ${updateInfo.releaseName}`
      : `更新日志 · v${updateInfo.version || ''}`;
    notesDate.textContent = formatShortDate(updateInfo.releaseDate);
    notesBody.textContent = updateInfo.releaseNotes || '本次发布未填写详细更新日志。';
  }
}

async function handleSaveRepo() {
  const value = repoInput.value.trim();
  btnSaveRepo.disabled = true;
  try {
    const result = await window.commonFeatures.updater.updateSettings({ repoInput: value });
    if (!result.ok) {
      setRepoHint(result.error || '仓库格式不正确', 'error');
      return;
    }
    repoInputDirty = false;
    setRepoHint(
      result.snapshot?.repo?.configured
        ? `已保存更新源：${result.snapshot.repo.fullName}`
        : '已清除自定义仓库配置',
      'success'
    );
    renderSnapshot(result.snapshot);
  } finally {
    btnSaveRepo.disabled = false;
  }
}

async function handlePrimaryAction() {
  if (!currentSnapshot) return;
  const status = currentSnapshot.status;

  if (status === 'downloaded') {
    btnPrimaryAction.disabled = true;
    btnPrimaryAction.textContent = '正在重启安装...';
    const res = await window.commonFeatures.updater.quitAndInstall();
    if (!res.ok) {
      btnPrimaryAction.disabled = false;
      btnPrimaryAction.textContent = '立即重启并安装';
      setRepoHint(res.error || '启动安装失败', 'error');
    }
    return;
  }

  if (status === 'available') {
    if (currentSnapshot.isPackaged) {
      await window.commonFeatures.updater.downloadUpdate();
    } else {
      await window.commonFeatures.updater.openReleasesPage(currentSnapshot.updateInfo?.releaseUrl);
    }
    return;
  }

  await window.commonFeatures.updater.checkForUpdates({ silent: false, force: true });
}

btnCloseTitle.addEventListener('click', () => {
  window.electronAPI.windowControl.close();
});

btnSecondaryAction.addEventListener('click', () => {
  window.electronAPI.windowControl.close();
});

btnPrimaryAction.addEventListener('click', handlePrimaryAction);

btnOpenReleases.addEventListener('click', () => {
  window.commonFeatures.updater.openReleasesPage(currentSnapshot?.updateInfo?.releaseUrl);
});

btnSkipVersion.addEventListener('click', async () => {
  const ver = currentSnapshot?.updateInfo?.version || '';
  if (!ver) return;
  const isAlreadySkipped = currentSnapshot?.settings?.skippedVersion === ver;
  const result = await window.commonFeatures.updater.updateSettings({
    skippedVersion: isAlreadySkipped ? '' : ver,
  });
  if (result.ok) {
    renderSnapshot(result.snapshot);
  }
});

repoInput.addEventListener('input', () => {
  repoInputDirty = true;
  setRepoHint('输入完成后点击“保存”生效');
});

repoInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    handleSaveRepo();
  }
});

btnSaveRepo.addEventListener('click', handleSaveRepo);

chkAutoCheck.addEventListener('change', async () => {
  const result = await window.commonFeatures.updater.updateSettings({
    autoCheckOnStartup: chkAutoCheck.checked,
  });
  if (result.ok) renderSnapshot(result.snapshot);
});

chkAutoDownload.addEventListener('change', async () => {
  const result = await window.commonFeatures.updater.updateSettings({
    autoDownload: chkAutoDownload.checked,
  });
  if (result.ok) renderSnapshot(result.snapshot);
});

chkPrerelease.addEventListener('change', async () => {
  const result = await window.commonFeatures.updater.updateSettings({
    includePrerelease: chkPrerelease.checked,
  });
  if (result.ok) renderSnapshot(result.snapshot);
});

async function bootstrap() {
  window.CommonFeatures.theme.applyTheme();
  const initialState = await window.commonFeatures.updater.getState();
  renderSnapshot(initialState);

  window.commonFeatures.updater.onStateChanged((nextState) => {
    renderSnapshot(nextState);
  });
}

bootstrap();

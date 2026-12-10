const fs = require('fs');
const path = require('path');
const https = require('https');
const { app, shell } = require('electron');

const PLACEHOLDER_OWNERS = new Set([
  '',
  'your_github_owner',
  'your-github-owner',
  'your-username',
  'username',
  'owner',
]);

const DEFAULT_SETTINGS = {
  githubOwner: '',
  githubRepo: '',
  autoCheckOnStartup: true,
  autoDownload: true,
  includePrerelease: false,
  skippedVersion: '',
  lastCheckedAt: null,
};

const GITHUB_SEGMENT_RE = /^[A-Za-z0-9_.-]+$/;
const PRIVATE_REPO_AUTH_CODE = 'ERR_MYTOOL_GITHUB_TOKEN_REQUIRED';

function readPackagePublishConfig() {
  try {
    const pkgPath = path.join(app.getAppPath(), 'package.json');
    if (!fs.existsSync(pkgPath)) {
      return { owner: '', repo: '' };
    }
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const publish = pkg?.build?.publish;
    const entries = Array.isArray(publish) ? publish : publish ? [publish] : [];
    const githubEntry = entries.find(
      (item) => item && typeof item === 'object' && item.provider === 'github'
    );
    if (!githubEntry) {
      return { owner: '', repo: '' };
    }
    return {
      owner: typeof githubEntry.owner === 'string' ? githubEntry.owner.trim() : '',
      repo: typeof githubEntry.repo === 'string' ? githubEntry.repo.trim() : '',
      private: githubEntry.private === true,
    };
  } catch (_err) {
    return { owner: '', repo: '' };
  }
}

function isPlaceholderOwner(owner) {
  return PLACEHOLDER_OWNERS.has(String(owner || '').trim().toLowerCase());
}

function parseRepoInput(raw) {
  if (raw && typeof raw === 'object') {
    const owner = String(raw.owner || '').trim();
    const repo = String(raw.repo || '').trim();
    if (!owner && !repo) {
      return { ok: true, owner: '', repo: '' };
    }
    if (!GITHUB_SEGMENT_RE.test(owner) || !GITHUB_SEGMENT_RE.test(repo)) {
      return { ok: false, error: 'GitHub 仓库格式无效，请输入 owner/repo（例如 octocat/MyTool）' };
    }
    return { ok: true, owner, repo };
  }

  const text = String(raw || '').trim();
  if (!text) {
    return { ok: true, owner: '', repo: '' };
  }

  let normalized = text
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');

  const parts = normalized.split('/').filter(Boolean);
  if (parts.length < 2) {
    return { ok: false, error: 'GitHub 仓库格式无效，请输入 owner/repo（例如 octocat/MyTool）' };
  }

  const [owner, repo] = parts;
  if (!GITHUB_SEGMENT_RE.test(owner) || !GITHUB_SEGMENT_RE.test(repo)) {
    return { ok: false, error: 'GitHub 仓库名仅支持字母、数字、点、横线和下划线' };
  }

  return { ok: true, owner, repo };
}

function parseSemver(version) {
  const cleaned = String(version || '')
    .trim()
    .replace(/^v/i, '');
  const [mainPart, prePart = ''] = cleaned.split('-', 2);
  const nums = mainPart.split('.').map((n) => {
    const parsed = Number.parseInt(n, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  });
  while (nums.length < 3) nums.push(0);
  const preIds = prePart
    ? prePart
        .split('.')
        .filter(Boolean)
        .map((id) => (/^\d+$/.test(id) ? Number.parseInt(id, 10) : id))
    : [];
  return { nums: nums.slice(0, 3), preIds };
}

function compareVersions(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);

  for (let i = 0; i < 3; i += 1) {
    if (pa.nums[i] > pb.nums[i]) return 1;
    if (pa.nums[i] < pb.nums[i]) return -1;
  }

  const aHasPre = pa.preIds.length > 0;
  const bHasPre = pb.preIds.length > 0;
  if (!aHasPre && !bHasPre) return 0;
  if (!aHasPre && bHasPre) return 1;
  if (aHasPre && !bHasPre) return -1;

  const len = Math.max(pa.preIds.length, pb.preIds.length);
  for (let i = 0; i < len; i += 1) {
    if (i >= pa.preIds.length) return -1;
    if (i >= pb.preIds.length) return 1;
    const va = pa.preIds[i];
    const vb = pb.preIds[i];
    if (va === vb) continue;
    const aNum = typeof va === 'number';
    const bNum = typeof vb === 'number';
    if (aNum && bNum) return va > vb ? 1 : -1;
    if (aNum && !bNum) return -1;
    if (!aNum && bNum) return 1;
    return String(va).localeCompare(String(vb)) > 0 ? 1 : -1;
  }
  return 0;
}

function decodeHtmlEntities(text) {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function normalizeReleaseNotes(rawNotes) {
  if (!rawNotes) return '';

  let combined = '';
  if (Array.isArray(rawNotes)) {
    combined = rawNotes
      .map((entry) => {
        if (!entry) return '';
        const head = entry.version ? `v${String(entry.version).replace(/^v/i, '')}\n` : '';
        return `${head}${entry.note || ''}`;
      })
      .filter(Boolean)
      .join('\n\n');
  } else {
    combined = String(rawNotes);
  }

  // 如果包含 HTML 标签（electron-updater 针对 GitHub Releases 常返回 HTML），转为清晰纯文本
  if (/<[a-z][\s\S]*>/i.test(combined)) {
    combined = combined
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|tr)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<\/li>/gi, '\n')
      .replace(/<[^>]+>/g, '');
    combined = decodeHtmlEntities(combined);
  }

  return combined
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatFriendlyError(err) {
  const detail = err && err.message ? String(err.message) : String(err || '未知错误');
  const lower = detail.toLowerCase();
  if (err?.code === PRIVATE_REPO_AUTH_CODE) {
    return { message: detail, detail: null };
  }
  if (err?.statusCode === 401 || /\b(?:http|status code:)\s*401\b|bad credentials/i.test(detail)) {
    return { message: 'GitHub 授权已失效，请检查 Windows 用户环境变量 GH_TOKEN。', detail: null };
  }

  if (lower.includes('404') || lower.includes('not found') || lower.includes('no published versions')) {
    if (lower.includes('latest.yml')) {
      return {
        message: 'GitHub Release 缺少 latest.yml 元数据文件，请使用 electron-builder 打包并上传完整发布产物。',
        detail,
      };
    }
    return {
      message: '找不到 GitHub 发布版本。请确认仓库已有正式发布；私有仓库还需确认令牌有读取权限。',
      detail,
    };
  }
  if (lower.includes('403') || lower.includes('rate limit')) {
    return {
      message: 'GitHub 接口请求频率受限，请稍后再试。',
      detail,
    };
  }
  if (
    lower.includes('enotfound') ||
    lower.includes('etimedout') ||
    lower.includes('econnreset') ||
    lower.includes('econnrefused') ||
    lower.includes('err_internet_disconnected') ||
    lower.includes('err_connection') ||
    lower.includes('timeout')
  ) {
    return {
      message: '无法连接到 GitHub 服务器，请检查网络连接或代理设置。',
      detail,
    };
  }
  if (lower.includes('sha512') || lower.includes('checksum') || lower.includes('signature')) {
    return {
      message: '更新包完整性校验失败，请重新检查并下载。',
      detail,
    };
  }
  return {
    message: '检查或下载更新失败，请稍后重试。',
    detail,
  };
}

function requestGitHubJson(url, userAgent, token, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': userAgent,
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        timeout: timeoutMs,
      },
      (res) => {
        // 兼容 301/302 重定向（例如仓库改名）
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          /^https:\/\/api\.github\.com\//i.test(res.headers.location)
        ) {
          res.resume();
          requestGitHubJson(res.headers.location, userAgent, token, timeoutMs).then(resolve, reject);
          return;
        }

        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            let apiMsg = '';
            try {
              const parsed = JSON.parse(body);
              apiMsg = parsed?.message ? ` (${parsed.message})` : '';
            } catch (_e) {
              // ignore
            }
            reject(new Error(`HTTP ${res.statusCode || 0}${apiMsg}`));
            return;
          }
          try {
            resolve(JSON.parse(body));
          } catch (parseErr) {
            reject(new Error(`解析 GitHub 响应失败: ${parseErr.message}`));
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('ETIMEDOUT: 连接 GitHub 超时'));
    });
    req.on('error', (err) => reject(err));
  });
}

function createUpdaterService({
  stateStore,
  getAllWebContents,
  onOpenWindow,
  onStateUpdated,
  onUpdateDownloaded,
}) {
  const pkgPublish = readPackagePublishConfig();
  let autoUpdater = null;
  let autoUpdaterBound = false;
  let startupTimer = null;
  let isSilentCheck = false;
  let isQuittingForInstall = false;

  const runtimeState = {
    status: 'idle',
    updateInfo: null,
    progress: null,
    error: null,
    errorDetail: null,
  };

  function getSettings() {
    const saved = stateStore ? stateStore.get('updaterSettings', {}) : {};
    return {
      ...DEFAULT_SETTINGS,
      ...(saved && typeof saved === 'object' ? saved : {}),
    };
  }

  function saveSettings(partial) {
    const next = {
      ...getSettings(),
      ...partial,
    };
    if (stateStore) {
      stateStore.set('updaterSettings', next);
    }
    return next;
  }

  function getEffectiveRepo(settings = getSettings()) {
    const hasCustom = Boolean(settings.githubOwner && settings.githubRepo);
    const owner = hasCustom ? settings.githubOwner : pkgPublish.owner;
    const repo = hasCustom ? settings.githubRepo : pkgPublish.repo;
    const configured = Boolean(owner && repo && !isPlaceholderOwner(owner));
    const fullName = configured ? `${owner}/${repo}` : '';
    const releasesUrl = configured ? `https://github.com/${owner}/${repo}/releases` : '';
    return {
      owner: configured ? owner : '',
      repo: configured ? repo : '',
      rawOwner: owner || '',
      rawRepo: repo || '',
      fullName,
      configured,
      releasesUrl,
      isOverridden: hasCustom,
      private: configured && pkgPublish.private &&
        owner.toLowerCase() === pkgPublish.owner.toLowerCase() &&
        repo.toLowerCase() === pkgPublish.repo.toLowerCase(),
    };
  }

  function getSnapshot() {
    const settings = getSettings();
    const repo = getEffectiveRepo(settings);
    const effectiveStatus =
      !repo.configured && runtimeState.status === 'idle' ? 'unconfigured' : runtimeState.status;

    return {
      status: effectiveStatus,
      currentVersion: app.getVersion(),
      isPackaged: app.isPackaged,
      source: app.isPackaged ? 'electron-updater' : 'github-api',
      repo,
      settings: {
        autoCheckOnStartup: Boolean(settings.autoCheckOnStartup),
        autoDownload: Boolean(settings.autoDownload),
        includePrerelease: Boolean(settings.includePrerelease),
        skippedVersion: settings.skippedVersion || '',
        lastCheckedAt: settings.lastCheckedAt || null,
      },
      updateInfo: runtimeState.updateInfo ? { ...runtimeState.updateInfo } : null,
      progress: runtimeState.progress ? { ...runtimeState.progress } : null,
      error: runtimeState.error,
      errorDetail: runtimeState.errorDetail,
      isSilentCheck,
    };
  }

  function emitState() {
    const snapshot = getSnapshot();
    if (typeof getAllWebContents === 'function') {
      for (const wc of getAllWebContents()) {
        if (wc && !wc.isDestroyed()) {
          wc.send('feature:updater:state-changed', snapshot);
        }
      }
    }
    if (typeof onStateUpdated === 'function') {
      onStateUpdated(snapshot);
    }
    return snapshot;
  }

  function ensureAutoUpdater() {
    if (!autoUpdater) {
      ({ autoUpdater } = require('electron-updater'));
      autoUpdater.logger = null;
    }

    if (!autoUpdaterBound) {
      autoUpdaterBound = true;

      autoUpdater.on('checking-for-update', () => {
        runtimeState.status = 'checking';
        runtimeState.error = null;
        runtimeState.errorDetail = null;
        runtimeState.progress = null;
        emitState();
      });

      autoUpdater.on('update-available', (info) => {
        const settings = getSettings();
        const repo = getEffectiveRepo(settings);
        const version = String(info?.version || '').replace(/^v/i, '');
        const tagUrl = repo.releasesUrl && version ? `${repo.releasesUrl}/tag/v${version}` : repo.releasesUrl;

        runtimeState.updateInfo = {
          version,
          releaseName: info?.releaseName || (version ? `v${version}` : ''),
          releaseDate: info?.releaseDate || '',
          releaseNotes: normalizeReleaseNotes(info?.releaseNotes),
          releaseUrl: tagUrl,
        };
        runtimeState.progress = null;
        runtimeState.error = null;
        runtimeState.errorDetail = null;

        saveSettings({ lastCheckedAt: new Date().toISOString() });

        // 静默检查且用户已跳过此版本时，不自动下载
        const isSkipped = Boolean(isSilentCheck && version && settings.skippedVersion === version);
        runtimeState.status = 'available';
        emitState();

        if (settings.autoDownload && !isSkipped) {
          startPackagedDownload();
        }
      });

      autoUpdater.on('update-not-available', (info) => {
        const version = String(info?.version || app.getVersion()).replace(/^v/i, '');
        runtimeState.status = 'not-available';
        runtimeState.updateInfo = {
          version,
          releaseName: info?.releaseName || `v${version}`,
          releaseDate: info?.releaseDate || '',
          releaseNotes: '',
          releaseUrl: getEffectiveRepo().releasesUrl,
        };
        runtimeState.progress = null;
        runtimeState.error = null;
        runtimeState.errorDetail = null;
        saveSettings({ lastCheckedAt: new Date().toISOString() });
        emitState();
      });

      autoUpdater.on('download-progress', (progressObj) => {
        runtimeState.status = 'downloading';
        runtimeState.progress = {
          percent: Number.isFinite(progressObj?.percent) ? Math.min(100, Math.max(0, progressObj.percent)) : 0,
          bytesPerSecond: Number.isFinite(progressObj?.bytesPerSecond) ? progressObj.bytesPerSecond : 0,
          transferred: Number.isFinite(progressObj?.transferred) ? progressObj.transferred : 0,
          total: Number.isFinite(progressObj?.total) ? progressObj.total : 0,
        };
        emitState();
      });

      autoUpdater.on('update-downloaded', (info) => {
        const settings = getSettings();
        const repo = getEffectiveRepo(settings);
        const version = String(info?.version || runtimeState.updateInfo?.version || '').replace(/^v/i, '');
        runtimeState.status = 'downloaded';
        runtimeState.updateInfo = {
          version,
          releaseName: info?.releaseName || runtimeState.updateInfo?.releaseName || (version ? `v${version}` : ''),
          releaseDate: info?.releaseDate || runtimeState.updateInfo?.releaseDate || '',
          releaseNotes:
            normalizeReleaseNotes(info?.releaseNotes) || runtimeState.updateInfo?.releaseNotes || '',
          releaseUrl:
            runtimeState.updateInfo?.releaseUrl ||
            (repo.releasesUrl && version ? `${repo.releasesUrl}/tag/v${version}` : repo.releasesUrl),
        };
        runtimeState.progress = {
          percent: 100,
          bytesPerSecond: 0,
          transferred: runtimeState.progress?.total || 0,
          total: runtimeState.progress?.total || 0,
        };
        runtimeState.error = null;
        runtimeState.errorDetail = null;
        const snapshot = emitState();

        const isSkipped = Boolean(version && settings.skippedVersion === version);
        if (typeof onUpdateDownloaded === 'function' && (!isSilentCheck || !isSkipped)) {
          onUpdateDownloaded(snapshot);
        }
      });

      autoUpdater.on('error', (err) => {
        const formatted = formatFriendlyError(err);
        runtimeState.status = 'error';
        runtimeState.progress = null;
        runtimeState.error = formatted.message;
        runtimeState.errorDetail = formatted.detail;
        emitState();
      });
    }

    const settings = getSettings();
    const repo = getEffectiveRepo(settings);
    // 手动触发 downloadUpdate 以精确支持“忽略此版本”和统一状态流转
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowPrerelease = Boolean(settings.includePrerelease);

    if (repo.configured) {
      autoUpdater.setFeedURL({
        provider: 'github',
        owner: repo.owner,
        repo: repo.repo,
        private: repo.private,
        releaseType: settings.includePrerelease ? 'prerelease' : 'release',
      });
    }

    return autoUpdater;
  }

  async function startPackagedDownload() {
    if (!app.isPackaged) {
      return {
        ok: false,
        error: '当前为开发运行模式，后台自动下载与覆盖安装仅在打包后的安装包版本中生效。',
        snapshot: getSnapshot(),
      };
    }
    if (runtimeState.status === 'downloading' || runtimeState.status === 'downloaded') {
      return { ok: true, snapshot: getSnapshot() };
    }
    try {
      const updater = ensureAutoUpdater();
      runtimeState.status = 'downloading';
      runtimeState.error = null;
      runtimeState.errorDetail = null;
      runtimeState.progress = { percent: 0, bytesPerSecond: 0, transferred: 0, total: 0 };
      emitState();
      await updater.downloadUpdate();
      return { ok: true, snapshot: getSnapshot() };
    } catch (err) {
      const formatted = formatFriendlyError(err);
      runtimeState.status = 'error';
      runtimeState.progress = null;
      runtimeState.error = formatted.message;
      runtimeState.errorDetail = formatted.detail;
      return { ok: false, error: formatted.message, snapshot: emitState() };
    }
  }

  async function checkViaGitHubApi(repo, settings, token) {
    runtimeState.status = 'checking';
    runtimeState.error = null;
    runtimeState.errorDetail = null;
    runtimeState.progress = null;
    emitState();

    const userAgent = `MyTool/${app.getVersion()}`;
    try {
      let release = null;
      if (settings.includePrerelease) {
        const list = await requestGitHubJson(
          `https://api.github.com/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/releases?per_page=10`,
          userAgent,
          token
        );
        if (Array.isArray(list)) {
          release = list.find((item) => item && !item.draft) || null;
        }
        if (!release) {
          throw new Error('404: No published versions');
        }
      } else {
        release = await requestGitHubJson(
          `https://api.github.com/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/releases/latest`,
          userAgent,
          token
        );
      }

      const remoteVersion = String(release?.tag_name || release?.name || '')
        .trim()
        .replace(/^v/i, '');
      const currentVersion = app.getVersion();
      saveSettings({ lastCheckedAt: new Date().toISOString() });

      if (remoteVersion && compareVersions(remoteVersion, currentVersion) > 0) {
        runtimeState.status = 'available';
        runtimeState.updateInfo = {
          version: remoteVersion,
          releaseName: release?.name || `v${remoteVersion}`,
          releaseDate: release?.published_at || release?.created_at || '',
          releaseNotes: normalizeReleaseNotes(release?.body || ''),
          releaseUrl: release?.html_url || repo.releasesUrl,
        };
      } else {
        runtimeState.status = 'not-available';
        runtimeState.updateInfo = {
          version: remoteVersion || currentVersion,
          releaseName: release?.name || `v${remoteVersion || currentVersion}`,
          releaseDate: release?.published_at || '',
          releaseNotes: '',
          releaseUrl: release?.html_url || repo.releasesUrl,
        };
      }
      runtimeState.error = null;
      runtimeState.errorDetail = null;
      return { ok: true, snapshot: emitState() };
    } catch (err) {
      const formatted = formatFriendlyError(err);
      runtimeState.status = 'error';
      runtimeState.error = formatted.message;
      runtimeState.errorDetail = formatted.detail;
      return { ok: false, error: formatted.message, snapshot: emitState() };
    }
  }

  async function checkForUpdates(options = {}) {
    const silent = Boolean(options?.silent);
    const settings = getSettings();
    const repo = getEffectiveRepo(settings);

    if (runtimeState.status === 'checking' || runtimeState.status === 'downloading') {
      return { ok: true, busy: true, snapshot: getSnapshot() };
    }

    if (runtimeState.status === 'downloaded' && !options?.force) {
      return { ok: true, snapshot: getSnapshot() };
    }

    if (!repo.configured) {
      runtimeState.status = 'unconfigured';
      runtimeState.error = null;
      runtimeState.errorDetail = null;
      return {
        ok: false,
        error: '尚未配置 GitHub 仓库地址（owner/repo）。',
        snapshot: emitState(),
      };
    }

    isSilentCheck = silent;

    try {
      const token = repo.private ? process.env.GH_TOKEN || process.env.GITHUB_TOKEN : '';
      if (repo.private && !token) {
        const error = new Error('此更新源为私有仓库。请设置具有仓库只读权限的 Windows 用户环境变量 GH_TOKEN，然后重启 MyTool。');
        error.code = PRIVATE_REPO_AUTH_CODE;
        throw error;
      }
      if (!app.isPackaged) {
        return checkViaGitHubApi(repo, settings, token);
      }
      const updater = ensureAutoUpdater();
      await updater.checkForUpdates();
      return { ok: true, snapshot: getSnapshot() };
    } catch (err) {
      const formatted = formatFriendlyError(err);
      runtimeState.status = 'error';
      runtimeState.progress = null;
      runtimeState.error = formatted.message;
      runtimeState.errorDetail = formatted.detail;
      return { ok: false, error: formatted.message, snapshot: emitState() };
    }
  }

  function quitAndInstall() {
    if (!app.isPackaged) {
      return {
        ok: false,
        error: '当前为开发运行模式，无法执行自动覆盖安装。请打包安装后体验自动更新。',
      };
    }
    if (runtimeState.status !== 'downloaded') {
      return {
        ok: false,
        error: '更新包尚未下载完成，请先下载更新。',
      };
    }
    if (isQuittingForInstall) {
      return { ok: true };
    }
    isQuittingForInstall = true;
    const updater = ensureAutoUpdater();
    // 延后一个事件循环，确保 IPC 返回给渲染进程后再执行重启安装
    setImmediate(() => {
      updater.quitAndInstall(false, true);
    });
    return { ok: true };
  }

  function updateSettings(payload = {}) {
    const nextPatch = {};
    let repoChanged = false;

    if (Object.prototype.hasOwnProperty.call(payload, 'repoInput')) {
      const parsed = parseRepoInput(payload.repoInput);
      if (!parsed.ok) {
        return { ok: false, error: parsed.error, snapshot: getSnapshot() };
      }
      const prev = getSettings();
      repoChanged = prev.githubOwner !== parsed.owner || prev.githubRepo !== parsed.repo;
      nextPatch.githubOwner = parsed.owner;
      nextPatch.githubRepo = parsed.repo;
    }

    if (typeof payload.autoCheckOnStartup === 'boolean') {
      nextPatch.autoCheckOnStartup = payload.autoCheckOnStartup;
    }
    if (typeof payload.autoDownload === 'boolean') {
      nextPatch.autoDownload = payload.autoDownload;
    }
    if (typeof payload.includePrerelease === 'boolean') {
      nextPatch.includePrerelease = payload.includePrerelease;
    }
    if (typeof payload.skippedVersion === 'string') {
      nextPatch.skippedVersion = payload.skippedVersion.trim().replace(/^v/i, '');
    }

    saveSettings(nextPatch);

    if (repoChanged && runtimeState.status !== 'downloading') {
      const repo = getEffectiveRepo();
      runtimeState.status = repo.configured ? 'idle' : 'unconfigured';
      runtimeState.updateInfo = null;
      runtimeState.progress = null;
      runtimeState.error = null;
      runtimeState.errorDetail = null;
    }

    return { ok: true, snapshot: emitState() };
  }

  async function openReleasesPage(customUrl) {
    const repo = getEffectiveRepo();
    const targetUrl =
      typeof customUrl === 'string' && /^https:\/\/github\.com\//i.test(customUrl)
        ? customUrl
        : runtimeState.updateInfo?.releaseUrl || repo.releasesUrl;

    if (!targetUrl || !/^https:\/\/github\.com\//i.test(targetUrl)) {
      return { ok: false, error: '尚未配置有效的 GitHub 仓库地址' };
    }
    await shell.openExternal(targetUrl);
    return { ok: true, url: targetUrl };
  }

  function scheduleStartupCheck(delayMs = 4000) {
    if (startupTimer) {
      clearTimeout(startupTimer);
      startupTimer = null;
    }
    const settings = getSettings();
    const repo = getEffectiveRepo(settings);
    if (!settings.autoCheckOnStartup || !repo.configured) {
      return;
    }
    startupTimer = setTimeout(() => {
      startupTimer = null;
      checkForUpdates({ silent: true });
    }, delayMs);
  }

  function registerIpc(ipcMain) {
    ipcMain.handle('feature:updater:get-state', () => getSnapshot());

    ipcMain.handle('feature:updater:check', (_event, options) => checkForUpdates(options));

    ipcMain.handle('feature:updater:download', () => startPackagedDownload());

    ipcMain.handle('feature:updater:install', () => quitAndInstall());

    ipcMain.handle('feature:updater:update-settings', (_event, payload) => updateSettings(payload));

    ipcMain.handle('feature:updater:open-releases', (_event, url) => openReleasesPage(url));

    ipcMain.handle('feature:updater:open-window', (_event, options) => {
      if (typeof onOpenWindow === 'function') {
        onOpenWindow(options || {});
        return { ok: true };
      }
      return { ok: false, error: '更新窗口尚未初始化' };
    });
  }

  function dispose() {
    if (startupTimer) {
      clearTimeout(startupTimer);
      startupTimer = null;
    }
  }

  return {
    getSnapshot,
    checkForUpdates,
    downloadUpdate: startPackagedDownload,
    quitAndInstall,
    updateSettings,
    openReleasesPage,
    scheduleStartupCheck,
    registerIpc,
    dispose,
  };
}

module.exports = {
  createUpdaterService,
  compareVersions,
  parseRepoInput,
  normalizeReleaseNotes,
};

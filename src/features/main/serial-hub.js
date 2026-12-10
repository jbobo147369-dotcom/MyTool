const { execFile } = require('child_process');
const fs = require('fs');
const { session } = require('electron');

let sessionHooksRegistered = false;
let lastChromiumPorts = [];

// key: webContents.id -> Array<{ mode, portId, portName, createdAt }>
const pendingSelections = new Map();

// key: senderId (webContents.id) -> { sessionId, senderId, portName, label, baudRate, dataBits, parity, stopBits, flowControl, openedAt, sourceLabel }
const activeSessions = new Map();

// key: webContents.id -> WebContents（已订阅实时监控事件的窗口/视图）
const monitorSubscribers = new Map();

// 防止同一 webContents 重复绑定销毁监听
const watchedSenders = new Set();

function cleanDisplayName(portName, rawDisplayName) {
  const port = String(portName || '').trim();
  let desc = String(rawDisplayName || '').trim();
  if (!desc) return '';

  if (port) {
    const escaped = port.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    desc = desc.replace(new RegExp(`\\s*\\(${escaped}\\)\\s*$`, 'i'), '').trim();
    if (desc.toLowerCase() === port.toLowerCase()) {
      return '';
    }
  }
  return desc;
}

function formatPortLabel(portName, displayName) {
  const port = String(portName || '').trim();
  const desc = cleanDisplayName(port, displayName);
  if (port && desc) {
    return `${port} — ${desc}`;
  }
  return port || desc || '未知串口';
}

function comparePortNames(a, b) {
  const nameA = String(a.portName || '');
  const nameB = String(b.portName || '');
  const matchA = /^COM(\d+)$/i.exec(nameA);
  const matchB = /^COM(\d+)$/i.exec(nameB);
  if (matchA && matchB) {
    return Number(matchA[1]) - Number(matchB[1]);
  }
  return nameA.localeCompare(nameB, undefined, { numeric: true, sensitivity: 'base' });
}

function normalizeChromiumPorts(portList) {
  return (portList || [])
    .map((p) => {
      const portName = p.portName || '';
      const displayName = cleanDisplayName(portName, p.displayName || '');
      return {
        portId: p.portId || '',
        portName,
        displayName,
        vendorId: p.vendorId || '',
        productId: p.productId || '',
        label: formatPortLabel(portName, displayName),
      };
    })
    .sort(comparePortNames);
}

function queryWindowsRegistrySerialPorts() {
  return new Promise((resolve) => {
    execFile(
      'reg.exe',
      ['query', 'HKLM\\HARDWARE\\DEVICEMAP\\SERIALCOMM'],
      { timeout: 2500, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) {
          resolve([]);
          return;
        }
        const ports = [];
        const lines = stdout.split(/\r?\n/);
        for (const line of lines) {
          const match = /REG_SZ\s+(COM\d+)\b/i.exec(line);
          if (match) {
            const com = match[1].toUpperCase();
            if (!ports.includes(com)) {
              ports.push(com);
            }
          }
        }
        resolve(ports);
      }
    );
  });
}

function queryWindowsPnpFriendlyNames() {
  return new Promise((resolve) => {
    const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$pnp = Get-CimInstance -ClassName Win32_PnPEntity -Filter "Name LIKE '%(COM%'"
$result = @()
foreach ($dev in $pnp) {
  if ($dev.Name -match '\\((COM\\d+)\\)') {
    $result += [PSCustomObject]@{
      portName = $matches[1].toUpper()
      displayName = [string]$dev.Name
    }
  }
}
if ($result.Count -eq 0) {
  Write-Output '[]'
} elseif ($result.Count -eq 1) {
  Write-Output ('[' + ($result[0] | ConvertTo-Json -Compress) + ']')
} else {
  Write-Output ($result | ConvertTo-Json -Compress)
}
`.trim();

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: 5000, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) {
          resolve([]);
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          resolve(Array.isArray(parsed) ? parsed : parsed ? [parsed] : []);
        } catch (_parseErr) {
          resolve([]);
        }
      }
    );
  });
}

async function listWindowsSerialPorts() {
  const regPorts = await queryWindowsRegistrySerialPorts();
  const portMap = new Map();
  for (const com of regPorts) {
    portMap.set(com, '');
  }

  if (regPorts.length > 0) {
    const pnpList = await queryWindowsPnpFriendlyNames();
    for (const item of pnpList) {
      if (item && item.portName) {
        portMap.set(String(item.portName).toUpperCase(), String(item.displayName || ''));
      }
    }
  }

  return Array.from(portMap.entries())
    .map(([portName, rawDisplay]) => {
      const displayName = cleanDisplayName(portName, rawDisplay);
      const cached = lastChromiumPorts.find(
        (p) => p.portName.toUpperCase() === portName.toUpperCase()
      );
      return {
        portId: cached?.portId || '',
        portName,
        displayName,
        label: formatPortLabel(portName, displayName),
      };
    })
    .sort(comparePortNames);
}

function listPosixSerialPorts() {
  try {
    const entries = fs.readdirSync('/dev');
    const pattern =
      process.platform === 'darwin'
        ? /^cu\.(usb|SLAB|wch|Bluetooth|serial)/i
        : /^(ttyUSB|ttyACM|ttyS\d+|rfcomm)/;
    return entries
      .filter((name) => pattern.test(name))
      .map((name) => {
        const portName = `/dev/${name}`;
        return {
          portId: '',
          portName,
          displayName: '',
          label: portName,
        };
      })
      .sort(comparePortNames);
  } catch (_err) {
    return [];
  }
}

function ensureSessionSerialHooks() {
  if (sessionHooksRegistered) return;
  sessionHooksRegistered = true;

  const ses = session.defaultSession;
  if (!ses) return;

  ses.setPermissionCheckHandler((_webContents, permission) => {
    if (permission === 'serial') {
      return true;
    }
    return false;
  });

  ses.setDevicePermissionHandler((details) => {
    if (details.deviceType === 'serial') {
      return true;
    }
    return false;
  });

  ses.on('select-serial-port', (event, portList, webContents, callback) => {
    event.preventDefault();

    const normalized = normalizeChromiumPorts(portList);
    lastChromiumPorts = normalized;

    const senderId = webContents?.id;
    const queue = pendingSelections.get(senderId);
    const req = Array.isArray(queue) && queue.length > 0 ? queue.shift() : null;
    if (Array.isArray(queue) && queue.length === 0) {
      pendingSelections.delete(senderId);
    }

    if (!req || req.mode === 'scan') {
      callback('');
      return;
    }

    if (req.mode === 'open') {
      let matched = null;
      if (req.portId) {
        matched = portList.find((p) => p.portId === req.portId);
      }
      if (!matched && req.portName) {
        const targetName = String(req.portName).trim().toLowerCase();
        matched = portList.find(
          (p) => String(p.portName || '').trim().toLowerCase() === targetName
        );
      }
      if (matched && matched.portId) {
        callback(matched.portId);
        return;
      }
    }

    callback('');
  });
}

function enqueueSelection(senderId, payload = {}) {
  const queue = pendingSelections.get(senderId) || [];
  // 清理超过 15 秒的陈旧请求，避免队列堆积
  const now = Date.now();
  const fresh = queue.filter((item) => now - item.createdAt < 15000);
  fresh.push({
    mode: payload.mode === 'open' ? 'open' : 'scan',
    portId: payload.portId || '',
    portName: payload.portName || '',
    createdAt: now,
  });
  pendingSelections.set(senderId, fresh);
}

async function listSerialPorts() {
  const osPorts =
    process.platform === 'win32'
      ? await listWindowsSerialPorts()
      : listPosixSerialPorts();

  const mergedMap = new Map();
  for (const p of osPorts) {
    mergedMap.set(p.portName.toUpperCase(), p);
  }
  for (const cp of lastChromiumPorts) {
    const key = cp.portName.toUpperCase();
    if (!mergedMap.has(key)) {
      mergedMap.set(key, cp);
    } else {
      const existing = mergedMap.get(key);
      if (!existing.portId && cp.portId) existing.portId = cp.portId;
      if (!existing.displayName && cp.displayName) {
        existing.displayName = cp.displayName;
        existing.label = formatPortLabel(existing.portName, existing.displayName);
      }
    }
  }

  const activeByPort = new Map();
  for (const sess of activeSessions.values()) {
    if (sess.portName) {
      const key = sess.portName.toUpperCase();
      activeByPort.set(key, sess);
      if (!mergedMap.has(key)) {
        mergedMap.set(key, {
          portId: '',
          portName: sess.portName,
          displayName: '',
          label: sess.label || sess.portName,
        });
      }
    }
  }

  return Array.from(mergedMap.values())
    .map((p) => {
      const activeSess = activeByPort.get(p.portName.toUpperCase()) || null;
      return {
        ...p,
        inAppActive: Boolean(activeSess),
        activeSessionId: activeSess ? activeSess.sessionId : null,
      };
    })
    .sort(comparePortNames);
}

function getLastChromiumPorts() {
  return lastChromiumPorts;
}

// ============================================================================
// 本应用通讯会话镜像与实时数据总线（串口通讯 -> 串口监控）
// ============================================================================
function broadcastToMonitors(eventName, payload) {
  const channel = `subpage:serial-monitor:event:${eventName}`;
  for (const [id, wc] of monitorSubscribers.entries()) {
    if (!wc || wc.isDestroyed()) {
      monitorSubscribers.delete(id);
      continue;
    }
    try {
      wc.send(channel, payload);
    } catch (_err) {
      monitorSubscribers.delete(id);
    }
  }
}

function getActiveSessionsSnapshot() {
  return Array.from(activeSessions.values()).map((s) => ({ ...s }));
}

function watchSenderLifecycle(webContents) {
  if (!webContents || webContents.isDestroyed()) return;
  const senderId = webContents.id;
  if (watchedSenders.has(senderId)) return;
  watchedSenders.add(senderId);

  const cleanup = () => {
    watchedSenders.delete(senderId);
    pendingSelections.delete(senderId);
    monitorSubscribers.delete(senderId);
    if (activeSessions.has(senderId)) {
      activeSessions.delete(senderId);
      broadcastToMonitors('sessions-changed', getActiveSessionsSnapshot());
    }
  };

  webContents.once('destroyed', cleanup);
  webContents.on('render-process-gone', cleanup);
}

function registerSession(webContents, info = {}) {
  if (!webContents || webContents.isDestroyed()) return null;
  watchSenderLifecycle(webContents);

  const senderId = webContents.id;
  const sessionObj = {
    sessionId: `sess-${senderId}`,
    senderId,
    portName: String(info.portName || '').trim(),
    label: String(info.label || info.portName || '').trim(),
    baudRate: Number(info.baudRate) || 9600,
    dataBits: Number(info.dataBits) || 8,
    parity: String(info.parity || 'none'),
    stopBits: String(info.stopBits || '1'),
    flowControl: String(info.flowControl || 'none'),
    sourceLabel: String(info.sourceLabel || '串口通讯'),
    openedAt: Date.now(),
  };

  activeSessions.set(senderId, sessionObj);
  broadcastToMonitors('sessions-changed', getActiveSessionsSnapshot());
  return sessionObj;
}

function unregisterSession(senderId) {
  if (!activeSessions.has(senderId)) return;
  activeSessions.delete(senderId);
  broadcastToMonitors('sessions-changed', getActiveSessionsSnapshot());
}

function publishTraffic(senderId, payload = {}) {
  const sess = activeSessions.get(senderId);
  if (!sess) return;

  const rawBytes = payload.bytes;
  if (!rawBytes || rawBytes.length === 0) return;

  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
  const direction = payload.direction === 'TX' ? 'TX' : 'RX';

  broadcastToMonitors('traffic', {
    sessionId: sess.sessionId,
    portName: sess.portName,
    direction,
    bytes,
    timestamp: typeof payload.timestamp === 'number' ? payload.timestamp : Date.now(),
  });
}

function subscribeMonitor(webContents) {
  if (!webContents || webContents.isDestroyed()) return;
  watchSenderLifecycle(webContents);
  monitorSubscribers.set(webContents.id, webContents);
}

function unsubscribeMonitor(senderId) {
  monitorSubscribers.delete(senderId);
}

module.exports = {
  ensureSessionSerialHooks,
  enqueueSelection,
  listSerialPorts,
  getLastChromiumPorts,
  registerSession,
  unregisterSession,
  publishTraffic,
  subscribeMonitor,
  unsubscribeMonitor,
  getActiveSessionsSnapshot,
};

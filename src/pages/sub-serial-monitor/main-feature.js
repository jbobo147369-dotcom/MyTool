const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { app } = require('electron');
const serialHub = require('../../features/main/serial-hub');

const SNIFFER_CS_PATH = path.join(__dirname, 'usb-etw-sniffer.cs');
const CSC_PATH = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';

// key: senderId -> { pipeServer, socket, child, portName, stopped }
const activeEtwMonitors = new Map();
let cachedIsAdmin = null;
let cachedHelperExe = null;
let quitHookRegistered = false;

function checkIsAdminWindows() {
  if (cachedIsAdmin !== null) return Promise.resolve(cachedIsAdmin);
  return new Promise((resolve) => {
    execFile('net.exe', ['session'], { timeout: 2500, windowsHide: true }, (err) => {
      cachedIsAdmin = !err;
      resolve(cachedIsAdmin);
    });
  });
}

function compileSnifferExe() {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') {
      reject(new Error('系统级 USB 串口监控仅支持 Windows 平台'));
      return;
    }
    if (!fs.existsSync(SNIFFER_CS_PATH)) {
      reject(new Error('未找到 USB ETW 监控组件源码'));
      return;
    }
    if (!fs.existsSync(CSC_PATH)) {
      reject(new Error('系统缺少 .NET Framework 4.x 编译环境 (csc.exe)'));
      return;
    }

    const source = fs.readFileSync(SNIFFER_CS_PATH);
    const hash = crypto.createHash('sha1').update(source).digest('hex').slice(0, 12);
    const helpersDir = path.join(app.getPath('userData'), 'helpers');
    fs.mkdirSync(helpersDir, { recursive: true });
    const outExe = path.join(helpersDir, `usb-etw-sniffer-${hash}.exe`);

    if (cachedHelperExe === outExe && fs.existsSync(outExe)) {
      resolve(outExe);
      return;
    }
    if (fs.existsSync(outExe)) {
      cachedHelperExe = outExe;
      resolve(outExe);
      return;
    }

    execFile(
      CSC_PATH,
      ['/nologo', '/target:exe', '/platform:x64', '/optimize+', `/out:${outExe}`, SNIFFER_CS_PATH],
      { timeout: 15000, windowsHide: true },
      (err, stdout, stderr) => {
        if (err || !fs.existsSync(outExe)) {
          const detail = String(stderr || stdout || err?.message || '').trim();
          reject(new Error(`初始化 USB 监控组件失败：${detail}`));
          return;
        }
        cachedHelperExe = outExe;
        resolve(outExe);
      }
    );
  });
}

function resolveWindowsComUsbInfo(portName) {
  return new Promise((resolve) => {
    const cleanPort = String(portName || '').trim().toUpperCase();
    if (!/^COM\d+$/.test(cleanPort)) {
      resolve({ isUsb: false, portName: cleanPort });
      return;
    }

    const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$port = '${cleanPort}'
$pnp = Get-CimInstance -ClassName Win32_PnPEntity -Filter "Name LIKE '%($port)%'" | Where-Object { $_.Name -match "\\($port\\)" } | Select-Object -First 1
if (-not $pnp) {
  Write-Output (@{ isUsb = $false; portName = $port } | ConvertTo-Json -Compress)
  exit 0
}
$devId = [string]$pnp.DeviceID
$name = [string]$pnp.Name
$cur = $devId
$usbInst = ''
$pdoName = ''
$iface = -1
$vid = ''
$pidHex = ''

for ($i = 0; $i -lt 6; $i++) {
  if (-not $cur) { break }
  if ($iface -lt 0 -and $cur -match '&MI_([0-9A-Fa-f]{2})') {
    $iface = [Convert]::ToInt32($matches[1], 16)
  }
  if (-not $vid -and $cur -match 'VID_([0-9A-Fa-f]{4})') {
    $vid = $matches[1].ToUpper()
  }
  if (-not $pidHex -and $cur -match 'PID_([0-9A-Fa-f]{4})') {
    $pidHex = $matches[1].ToUpper()
  }
  if ($cur -match '^USB\\\\VID_[0-9A-Fa-f]{4}&PID_[0-9A-Fa-f]{4}\\\\' -and $cur -notmatch '&MI_') {
    $usbInst = $cur
    $pdoProp = Get-PnpDeviceProperty -InstanceId $cur -KeyName 'DEVPKEY_Device_PDOName'
    if ($pdoProp -and $pdoProp.Data) { $pdoName = [string]$pdoProp.Data }
    break
  }
  $parentProp = Get-PnpDeviceProperty -InstanceId $cur -KeyName 'DEVPKEY_Device_Parent'
  if (-not $parentProp -or -not $parentProp.Data) { break }
  $cur = [string]$parentProp.Data
}

$isUsb = ($usbInst.Length -gt 0) -or ($vid.Length -gt 0 -and $devId -match '^(USB|FTDIBUS)\\\\')
Write-Output (@{
  isUsb = $isUsb
  portName = $port
  deviceName = $name
  deviceId = $devId
  usbInstanceId = $usbInst
  pdoName = $pdoName
  vid = $vid
  pid = $pidHex
  interfaceNumber = $iface
} | ConvertTo-Json -Compress)
`.trim();

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: 6000, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) {
          resolve({ isUsb: false, portName: cleanPort });
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          resolve(parsed || { isUsb: false, portName: cleanPort });
        } catch (_e) {
          resolve({ isUsb: false, portName: cleanPort });
        }
      }
    );
  });
}

function sendMonitorEvent(webContents, eventName, payload) {
  if (!webContents || webContents.isDestroyed()) return;
  try {
    webContents.send(`subpage:serial-monitor:event:${eventName}`, payload);
  } catch (_err) {
    // ignore
  }
}

function stopEtwMonitor(senderId) {
  const entry = activeEtwMonitors.get(senderId);
  if (!entry) return;
  entry.stopped = true;
  activeEtwMonitors.delete(senderId);

  if (entry.socket && !entry.socket.destroyed) {
    try {
      entry.socket.write('STOP\n');
    } catch (_e) {
      // ignore
    }
    try {
      entry.socket.end();
      entry.socket.destroy();
    } catch (_e) {
      // ignore
    }
  }
  if (entry.pipeServer) {
    try {
      entry.pipeServer.close();
    } catch (_e) {
      // ignore
    }
  }
  if (entry.child && !entry.child.killed) {
    try {
      entry.child.kill();
    } catch (_e) {
      // ignore
    }
  }
}

function stopAllEtwMonitors() {
  for (const senderId of Array.from(activeEtwMonitors.keys())) {
    stopEtwMonitor(senderId);
  }
}

function launchElevatedHelper(exePath, args) {
  return new Promise((resolve, reject) => {
    const escapedExe = exePath.replace(/'/g, "''");
    const escapedArgs = args.map((a) => `'${String(a).replace(/'/g, "''")}'`).join(', ');
    const psCmd = `try { Start-Process -FilePath '${escapedExe}' -ArgumentList @(${escapedArgs}) -Verb RunAs -WindowStyle Hidden; exit 0 } catch { Write-Error $_.Exception.Message; exit 1 }`;

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psCmd],
      { timeout: 60000, windowsHide: true },
      (err, _stdout, stderr) => {
        if (err) {
          const msg = String(stderr || err.message || '');
          if (msg.includes('canceled') || msg.includes('取消')) {
            reject(new Error('USER_CANCELED_UAC'));
          } else {
            reject(new Error(`请求管理员授权启动监控失败：${msg.trim() || err.message}`));
          }
          return;
        }
        resolve();
      }
    );
  });
}

async function startEtwMonitor(webContents, portName, usbInfo) {
  const senderId = webContents.id;
  stopEtwMonitor(senderId);

  const exePath = await compileSnifferExe();
  const pipeName = `MyToolSerialMon_${process.pid}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const pipePath = `\\\\.\\pipe\\${pipeName}`;

  const args = ['--pipe', pipeName];
  if (usbInfo.usbInstanceId) args.push('--instance', usbInfo.usbInstanceId);
  if (usbInfo.pdoName) args.push('--pdo', usbInfo.pdoName);
  if (usbInfo.vid) args.push('--vid', usbInfo.vid);
  if (usbInfo.pid) args.push('--pid', usbInfo.pid);
  if (typeof usbInfo.interfaceNumber === 'number' && usbInfo.interfaceNumber >= 0) {
    args.push('--iface', String(usbInfo.interfaceNumber));
  }

  const entry = {
    pipeServer: null,
    socket: null,
    child: null,
    portName,
    stopped: false,
  };
  activeEtwMonitors.set(senderId, entry);

  webContents.once('destroyed', () => stopEtwMonitor(senderId));

  return new Promise(async (resolve, reject) => {
    let settled = false;
    let readyTimer = null;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      if (readyTimer) clearTimeout(readyTimer);
      stopEtwMonitor(senderId);
      reject(err);
    };

    const succeed = (info) => {
      if (settled) return;
      settled = true;
      if (readyTimer) clearTimeout(readyTimer);
      resolve(info);
    };

    const server = net.createServer((socket) => {
      if (entry.stopped) {
        socket.destroy();
        return;
      }
      entry.socket = socket;
      let lineBuf = '';

      socket.on('data', (chunk) => {
        if (entry.stopped) return;
        lineBuf += chunk.toString('utf8');
        let idx;
        while ((idx = lineBuf.indexOf('\n')) !== -1) {
          const line = lineBuf.slice(0, idx).trim();
          lineBuf = lineBuf.slice(idx + 1);
          if (!line) continue;

          let msg;
          try {
            msg = JSON.parse(line);
          } catch (_e) {
            continue;
          }

          if (msg.type === 'ready') {
            succeed({
              ok: true,
              engine: 'usb-etw',
              portName,
              usbInfo,
            });
          } else if (msg.type === 'matched') {
            sendMonitorEvent(webContents, 'etw-matched', {
              portName,
              vid: msg.vid || usbInfo.vid,
              pid: msg.pid || usbInfo.pid,
              desc: msg.desc || usbInfo.deviceName,
            });
          } else if (msg.type === 'data' && msg.b64) {
            const bytes = Uint8Array.from(Buffer.from(msg.b64, 'base64'));
            if (bytes.length > 0) {
              sendMonitorEvent(webContents, 'etw-traffic', {
                portName,
                direction: msg.dir === 'TX' ? 'TX' : 'RX',
                bytes,
                timestamp: typeof msg.ts === 'number' ? msg.ts : Date.now(),
              });
            }
          } else if (msg.type === 'error') {
            const errMsg = msg.message || '系统 USB 监控出现异常';
            if (!settled) {
              fail(new Error(errMsg));
            } else {
              sendMonitorEvent(webContents, 'etw-error', { portName, message: errMsg });
              stopEtwMonitor(senderId);
            }
          }
        }
      });

      socket.on('close', () => {
        if (!settled) {
          fail(new Error('USB 监控引擎意外退出'));
        } else if (!entry.stopped) {
          entry.stopped = true;
          activeEtwMonitors.delete(senderId);
          sendMonitorEvent(webContents, 'etw-stopped', { portName });
        }
      });

      socket.on('error', () => {
        // handled in close
      });
    });

    entry.pipeServer = server;

    server.on('error', (err) => {
      fail(new Error(`创建本地监控通信管道失败：${err.message}`));
    });

    server.listen(pipePath, async () => {
      readyTimer = setTimeout(() => {
        fail(new Error('等待系统 USB 监控引擎响应超时'));
      }, 20000);

      try {
        const isAdmin = await checkIsAdminWindows();
        if (isAdmin) {
          const child = spawn(exePath, args, { windowsHide: true, stdio: 'ignore' });
          entry.child = child;
          child.on('error', (err) => fail(new Error(`启动 USB 监控进程失败：${err.message}`)));
          child.on('exit', (code) => {
            if (!settled) {
              fail(new Error(`USB 监控进程异常退出（退出码 ${code}）`));
            }
          });
        } else {
          await launchElevatedHelper(exePath, args);
        }
      } catch (err) {
        if (err && err.message === 'USER_CANCELED_UAC') {
          fail(new Error('已取消管理员授权；监控外部占用中的 USB 串口需要同意一次系统权限弹窗'));
        } else {
          fail(err);
        }
      }
    });
  });
}

/**
 * 注册串口监控子界面特有主进程功能（由 src/main/subpages.js 自动加载）
 * 通道前缀：subpage:serial-monitor:<action>
 */
function register(ipcMain, subpage) {
  const prefix = `subpage:${subpage.id}`;
  serialHub.ensureSessionSerialHooks();

  if (!quitHookRegistered) {
    quitHookRegistered = true;
    app.on('before-quit', stopAllEtwMonitors);
  }

  ipcMain.handle(`${prefix}:list-ports`, async () => {
    const ports = await serialHub.listSerialPorts();
    return { ok: true, ports };
  });

  ipcMain.handle(`${prefix}:prepare-select`, (event, payload = {}) => {
    serialHub.enqueueSelection(event.sender.id, payload);
    return { ok: true };
  });

  ipcMain.handle(`${prefix}:get-active-sessions`, () => {
    return { ok: true, sessions: serialHub.getActiveSessionsSnapshot() };
  });

  ipcMain.handle(`${prefix}:subscribe`, (event) => {
    serialHub.subscribeMonitor(event.sender);
    return { ok: true, sessions: serialHub.getActiveSessionsSnapshot() };
  });

  ipcMain.handle(`${prefix}:unsubscribe`, (event) => {
    stopEtwMonitor(event.sender.id);
    serialHub.unsubscribeMonitor(event.sender.id);
    return { ok: true };
  });

  ipcMain.handle(`${prefix}:inspect-port`, async (_event, payload = {}) => {
    const portName = String(payload.portName || '').trim().toUpperCase();
    const sessions = serialHub.getActiveSessionsSnapshot();
    const inAppSession =
      sessions.find((s) => s.portName.toUpperCase() === portName) || null;
    const usbInfo =
      process.platform === 'win32'
        ? await resolveWindowsComUsbInfo(portName)
        : { isUsb: false, portName };
    return { ok: true, portName, inAppSession, usbInfo };
  });

  // 统一无干扰启动监控：自动优先匹配本应用会话或系统级 USB ETW 被动抓包
  ipcMain.handle(`${prefix}:start-monitor`, async (event, payload = {}) => {
    const portName = String(payload.portName || '').trim().toUpperCase();
    if (!portName) {
      return { ok: false, error: '请先选择要监控的串口' };
    }

    const sessions = serialHub.getActiveSessionsSnapshot();
    const inAppSession =
      sessions.find((s) => s.portName.toUpperCase() === portName) || null;

    // 1. 若该串口当前正在本软件「串口通讯」中运行，直接零冲突镜像，无需系统提权
    if (inAppSession) {
      stopEtwMonitor(event.sender.id);
      return {
        ok: true,
        engine: 'app-mirror',
        portName,
        inAppSession,
      };
    }

    // 2. 否则使用 Windows 内置 USB ETW 被动抓包（不打开 COM 口，完全不干扰外部占用的串口）
    if (process.platform === 'win32') {
      const usbInfo = await resolveWindowsComUsbInfo(portName);
      if (usbInfo.isUsb) {
        try {
          const result = await startEtwMonitor(event.sender, portName, usbInfo);
          return result;
        } catch (err) {
          return { ok: false, error: err?.message || '启动串口监控失败' };
        }
      }

      // 非 USB 串口（如主板原生 COM1 / 虚拟串口）：以本应用监听待命并提示说明
      stopEtwMonitor(event.sender.id);
      return {
        ok: true,
        engine: 'app-standby',
        portName,
        usbInfo,
        warning: `${portName} 非 USB 串口设备：当前可无冲突监控本软件「串口通讯」中的收发数据（系统内置 USB ETW 仅支持 USB 转串口设备）`,
      };
    }

    return {
      ok: true,
      engine: 'app-standby',
      portName,
    };
  });

  ipcMain.handle(`${prefix}:stop-monitor`, (event) => {
    stopEtwMonitor(event.sender.id);
    return { ok: true };
  });
}

module.exports = {
  register,
};

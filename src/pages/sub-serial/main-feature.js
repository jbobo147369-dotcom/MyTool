const serialHub = require('../../features/main/serial-hub');

/**
 * 注册串口通讯子界面特有主进程功能（由 src/main/subpages.js 自动加载）
 * 通道前缀：subpage:serial:<action>
 */
function register(ipcMain, subpage) {
  const prefix = `subpage:${subpage.id}`;
  serialHub.ensureSessionSerialHooks();

  ipcMain.handle(`${prefix}:list-ports`, async () => {
    const ports = await serialHub.listSerialPorts();
    return { ok: true, ports };
  });

  ipcMain.handle(`${prefix}:prepare-select`, (event, payload = {}) => {
    serialHub.enqueueSelection(event.sender.id, payload);
    return { ok: true };
  });

  ipcMain.handle(`${prefix}:get-last-ports`, () => {
    return { ok: true, ports: serialHub.getLastChromiumPorts() };
  });

  // 上报串口打开/关闭与实时收发数据，供「串口监控」零冲突镜像监控
  ipcMain.handle(`${prefix}:session-opened`, (event, info = {}) => {
    const session = serialHub.registerSession(event.sender, info);
    return { ok: true, session };
  });

  ipcMain.handle(`${prefix}:session-closed`, (event) => {
    serialHub.unregisterSession(event.sender.id);
    return { ok: true };
  });

  ipcMain.handle(`${prefix}:traffic`, (event, payload = {}) => {
    serialHub.publishTraffic(event.sender.id, payload);
    return { ok: true };
  });
}

module.exports = {
  register,
};

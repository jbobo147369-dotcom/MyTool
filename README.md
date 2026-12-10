# MyTool — Electron 主界面、多子界面与通用功能模块化框架

基于 Electron (`WebContentsView` + `BrowserWindow`) 构建的分层桌面应用模板：
- **通用功能**统一存放在 `src/features/` 文件夹（区分主进程通用功能与渲染层通用功能）。
- **主界面与每个子界面**各自独立一个文件夹，且**每个子界面特有的功能文件直接存放在该子界面文件夹中**。

## 目录结构

```text
6_MyTool/
├── package.json
└── src/
    ├── assets/                      # 应用图标资源（白底居中对称重绘）
    │   ├── icon.svg                 # 高清矢量源图
    │   ├── icon.png                 # 512x512 高清 PNG（菜单栏与窗口使用）
    │   └── icon.ico                 # 多尺寸 Windows ICO（任务栏/托盘/打包 EXE 与任务管理器）
    ├── features/                    # 通用功能文件夹（所有界面均可复用）
    │   ├── main/                    # 主进程通用功能（通过 window.commonFeatures 调用）
    │   │   ├── index.js             # 统一注册主进程通用功能 IPC
    │   │   ├── clipboard.js         # 剪贴板读写
    │   │   ├── file-service.js      # 系统打开/保存文本文件对话框与读写
    │   │   ├── system-info.js       # 应用与运行环境信息采集
    │   │   └── updater.js           # GitHub Releases 自动检查更新与后台下载安装（electron-updater）
    │   └── renderer/                # 渲染层通用功能（挂载在 window.CommonFeatures）
    │       ├── common.css           # 通用组件样式（如 Toast）
    │       ├── theme.js             # 全局深浅色主题同步
    │       ├── toast.js             # 轻量气泡提示弹窗
    │       ├── storage.js           # 本地 JSON 存储安全封装
    │       └── format.js            # 时间、字节数、文本统计格式化
    ├── main/                        # Electron 主进程调度核心
    │   ├── index.js                 # 窗口管理、WebContentsView 挂载与 IPC 调度
    │   ├── preload.js               # 安全预加载桥接（electronAPI + commonFeatures）
    │   ├── state-store.js           # 主进程状态持久化（记住上次打开的页面）
    │   └── subpages.js              # 子界面注册表 & 自动加载各子界面 main-feature.js
    └── pages/
        ├── main-window/             # 主界面（独立文件夹）
        │   ├── index.html
        │   ├── styles.css
        │   └── renderer.js
        ├── update-dialog/           # 检查更新弹窗界面（独立文件夹）
        │   ├── index.html
        │   ├── styles.css
        │   └── renderer.js
        ├── sub-calculator/          # 子界面：计算器（独立文件夹）
        ├── sub-data-processor/      # 子界面：数据处理（独立文件夹）
        ├── sub-serial/              # 子界面：串口通讯（独立文件夹）
        ├── sub-serial-monitor/      # 子界面：串口监控（独立文件夹）
        └── sub-company-data/        # 子界面：公司数据处理（独立文件夹）
            ├── index.html
            ├── styles.css
            ├── renderer.js
            └── company-data-feature.js # ← 该子界面特有功能（公司专用数据处理规则扩展入口）
```

## 快速启动

```powershell
npm install
npm start
```

## 检查更新与发布（GitHub Releases）

项目默认使用私有仓库 [jbobo147369-dotcom/MyTool](https://github.com/jbobo147369-dotcom/MyTool) 作为更新源。Windows 安装版首次启动即可使用该地址。

1. 在有仓库访问权限的电脑上登录 GitHub，从 [Releases](https://github.com/jbobo147369-dotcom/MyTool/releases/latest) 下载对应的 Windows 安装包。
2. 在 GitHub 生成仅限 `MyTool`、具有 `Contents: Read-only` 权限的细粒度访问令牌。在 Windows「编辑帐户的环境变量」中添加用户变量 `GH_TOKEN`，值设为该令牌，然后彻底退出并重新启动 MyTool。发布用令牌应与客户端只读令牌分开管理。
3. 在应用左下角点击版本号，打开「检查更新」。安装版支持启动时检查、后台下载和确认后重启安装。开发版可查询版本和更新说明。

发布新版本时，先提升 `package.json` 和 `package-lock.json` 中的版本号，再运行 `npm ci` 和 `npm run build:win`。将 `dist` 中同一次构建生成的 `.exe`、`.exe.blockmap` 和 `latest.yml` 上传到与版本对应的正式 GitHub Release，例如 `v1.0.1`。使用有发布权限的令牌时，也可通过 `npm run publish:win` 完成打包和上传。令牌通过环境提供。

## 如何扩展

### 1. 新增通用功能
- **主进程通用功能**：在 `src/features/main/` 下新建功能模块并在 `src/features/main/index.js` 注册，再通过 `src/main/preload.js` 的 `window.commonFeatures` 暴露。
- **界面层通用功能**：在 `src/features/renderer/` 下新建脚本挂载到 `window.CommonFeatures`，任意界面通过 `<script src="../../features/renderer/xxx.js"></script>` 引入即可复用。

### 2. 新增子界面及其特有功能
1. 在 `src/pages/` 下新建独立文件夹，例如 `src/pages/sub-custom/`：
   - 界面文件：`index.html`、`styles.css`、`renderer.js`
   - 该界面特有前端功能：`custom-feature.js`（直接放本文件夹）
   - 若需要特有主进程功能：在同文件夹下新增 `main-feature.js` 并导出 `register(ipcMain, subpage)`，主进程启动时会自动发现并注册，前端通过 `window.electronAPI.invokeSubpageFeature('custom', 'action', payload)` 调用。
2. 在 `src/main/subpages.js` 的 `SUBPAGES` 数组中新增一项配置即可自动接入导航栏和独立窗口。

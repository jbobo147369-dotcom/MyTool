const fs = require('fs');
const path = require('path');

/**
 * 菜单与子界面注册表（支持一级菜单 + 二级菜单）
 * 结构说明：
 *   - 一级菜单（group）：分组标题，可在左侧菜单栏点击展开 / 折叠
 *   - 二级菜单（children）：实际挂载的子界面，对应 src/pages/ 下的独立文件夹
 *
 * 扩展方式：
 *   - 新增二级子界面：在对应一级菜单的 children 数组中追加一项，并在 src/pages/ 新建独立文件夹
 *   - 新增一级菜单：在 MENU_GROUPS 中追加一个新的分组对象即可
 */
const MENU_GROUPS = [
  {
    id: 'group-overview',
    title: '通用工具',
    defaultExpanded: true,
    children: [
      {
        id: 'calculator',
        title: '计算器',
        subtitle: '科学计算器与程序员进制位运算',
        icon: 'calculator',
        folder: 'sub-calculator',
        entry: 'index.html',
        windowSize: { width: 980, height: 680 },
      },
      {
        id: 'data-processor',
        title: '数据处理',
        subtitle: '删除空格、HEX/ASCII 互转与大小写转换',
        icon: 'code',
        folder: 'sub-data-processor',
        entry: 'index.html',
        windowSize: { width: 980, height: 680 },
      },
      {
        id: 'serial',
        title: '串口通讯',
        subtitle: '串口配置、数据收发监控、多行与列表循环发送',
        icon: 'serial',
        folder: 'sub-serial',
        entry: 'index.html',
        windowSize: { width: 1080, height: 680 },
      },
      {
        id: 'serial-monitor',
        title: '串口监控',
        subtitle: '监控通讯中串口数据、旁路只读监听与桥接代理抓包',
        icon: 'serial-monitor',
        folder: 'sub-serial-monitor',
        entry: 'index.html',
        windowSize: { width: 1080, height: 680 },
      },
    ],
  },
  {
    id: 'group-company',
    title: '公司工具',
    defaultExpanded: true,
    children: [
      {
        id: 'company-data',
        title: '公司数据处理',
        subtitle: '公司专用数据解析与处理工作台',
        icon: 'company-data',
        folder: 'sub-company-data',
        entry: 'index.html',
        windowSize: { width: 980, height: 680 },
      },
      {
        id: 'company-file',
        title: '公司文件处理',
        subtitle: '文件 MD5 计算与升级包生成',
        icon: 'company-file',
        folder: 'sub-company-file',
        entry: 'index.html',
        windowSize: { width: 980, height: 680 },
      },
    ],
  },
];

// 自动派生扁平化的所有二级子界面清单（保留 groupId / groupTitle 归属信息）
const SUBPAGES = MENU_GROUPS.flatMap((group) =>
  group.children.map((child) => ({
    ...child,
    groupId: group.id,
    groupTitle: group.title,
  }))
);

const PAGES_ROOT = path.join(__dirname, '..', 'pages');

function getMainPagePath() {
  return path.join(PAGES_ROOT, 'main-window', 'index.html');
}

function getUpdateDialogPath() {
  return path.join(PAGES_ROOT, 'update-dialog', 'index.html');
}

function getSubpageById(id) {
  return SUBPAGES.find((page) => page.id === id) || null;
}

function getSubpageHtmlPath(subpage) {
  return path.join(PAGES_ROOT, subpage.folder, subpage.entry || 'index.html');
}

/**
 * 自动加载并注册各个子界面文件夹内的特有主进程功能模块（main-feature.js）
 */
function registerSubpageMainFeatures(ipcMain) {
  for (const subpage of SUBPAGES) {
    const fileName = subpage.mainFeatureFile || 'main-feature.js';
    const featurePath = path.join(PAGES_ROOT, subpage.folder, fileName);
    if (!fs.existsSync(featurePath)) {
      continue;
    }

    const featureModule = require(featurePath);
    if (typeof featureModule.register === 'function') {
      featureModule.register(ipcMain, subpage);
    }
  }
}

module.exports = {
  MENU_GROUPS,
  SUBPAGES,
  PAGES_ROOT,
  getMainPagePath,
  getUpdateDialogPath,
  getSubpageById,
  getSubpageHtmlPath,
  registerSubpageMainFeatures,
};

(function initCompanyFileRenderer() {
  const SUBPAGE_ID = 'company-file';
  const CF = window.CompanyFileFeature;

  // =========================================================================
  // DOM 引用
  // =========================================================================
  const fileDropPane = document.getElementById('fileDropPane');
  const filePathInput = document.getElementById('filePathInput');
  const md5OutputPane = document.getElementById('md5OutputPane');
  const md5Output = document.getElementById('md5Output');
  const btnCopyMd5 = document.getElementById('btnCopyMd5');
  const fileMetaHint = document.getElementById('fileMetaHint');

  const btnPickFile = document.getElementById('btnPickFile');
  const btnCalculate = document.getElementById('btnCalculate');
  const btnClear = document.getElementById('btnClear');

  const upgradeDataInput = document.getElementById('upgradeDataInput');
  const upgradeTypeSelect = document.getElementById('upgradeTypeSelect');
  const fileExtSelect = document.getElementById('fileExtSelect');
  const createPackageCheckbox = document.getElementById('createPackageCheckbox');

  const resultFileBar = document.getElementById('resultFileBar');
  const outputFileNameInput = document.getElementById('outputFileNameInput');
  const btnCopyOutputName = document.getElementById('btnCopyOutputName');
  const btnOpenOutputFolder = document.getElementById('btnOpenOutputFolder');
  const breakdownPreview = document.getElementById('breakdownPreview');

  // =========================================================================
  // 状态定义
  // =========================================================================
  const state = {
    isBusy: false,
    currentMd5: '',
    lastOutputPath: '',
    lastOutputFileName: '',
    dragDepth: 0,
  };

  function setStatusHint(message, mode = 'default') {
    fileMetaHint.textContent = message;
    fileMetaHint.classList.toggle('is-success', mode === 'success');
    fileMetaHint.classList.toggle('is-error', mode === 'error');
  }

  function setBusy(busy) {
    state.isBusy = Boolean(busy);
    btnPickFile.disabled = state.isBusy;
    btnCalculate.disabled = state.isBusy;
    btnClear.disabled = state.isBusy;
    btnCalculate.textContent = state.isBusy ? '计算中...' : '计算';
  }

  function resetResultOutput() {
    state.lastOutputPath = '';
    state.lastOutputFileName = '';
    outputFileNameInput.value = '';
    resultFileBar.classList.remove('is-created');
    btnCopyOutputName.disabled = true;
    btnOpenOutputFolder.disabled = true;
  }

  function setMd5Display(md5Text, isError = false) {
    md5OutputPane.classList.toggle('is-error', isError);
    md5Output.value = md5Text || '';
    const hasValidMd5 = !isError && /^[0-9A-F]{32}$/.test(md5Text || '');
    state.currentMd5 = hasValidMd5 ? md5Text : '';
    btnCopyMd5.classList.toggle('hidden', !hasValidMd5);
  }

  function syncBreakdownPreview() {
    const preview = CF.buildPreviewBreakdown({
      upgradeData: upgradeDataInput.value,
      upgradeTypeCode: upgradeTypeSelect.value,
      fileExt: fileExtSelect.value,
      md5: state.currentMd5,
    });
    breakdownPreview.textContent = preview.breakdownText;
  }

  function applySelectedFilePath(filePath, sourceLabel = '已选择文件') {
    const cleaned = CF.normalizePathInput(filePath);
    if (!cleaned) return;
    filePathInput.value = cleaned;
    setMd5Display('', false);
    resetResultOutput();
    upgradeDataInput.classList.remove('is-error');
    syncBreakdownPreview();
    setStatusHint(`${sourceLabel}，点击“计算”执行处理`, 'default');
  }

  // =========================================================================
  // 核心交互：选择文件 / 计算与生成升级包 / 清空
  // =========================================================================
  async function handlePickFile() {
    if (state.isBusy) return;
    try {
      const res = await window.electronAPI.invokeSubpageFeature(SUBPAGE_ID, 'pick-file', {
        defaultPath: filePathInput.value,
      });
      if (!res || res.canceled) return;
      if (res.ok && res.filePath) {
        applySelectedFilePath(res.filePath, '已选择文件');
      }
    } catch (err) {
      const msg = err && err.message ? err.message : '打开文件选择框失败';
      window.CommonFeatures.toast.show(msg, 'warn', 2400);
    }
  }

  async function handleCalculate() {
    if (state.isBusy) return;

    const filePath = CF.normalizePathInput(filePathInput.value);
    if (!filePath) {
      setStatusHint('请先选择或拖入待处理文件', 'error');
      window.CommonFeatures.toast.show('请先选择或拖入待处理文件', 'warn', 2200);
      filePathInput.focus();
      return;
    }

    upgradeDataInput.classList.remove('is-error');
    setBusy(true);
    setStatusHint('正在计算文件 MD5...', 'default');

    try {
      const res = await window.electronAPI.invokeSubpageFeature(SUBPAGE_ID, 'process-file', {
        filePath,
        upgradeData: upgradeDataInput.value,
        upgradeTypeCode: upgradeTypeSelect.value,
        fileExt: fileExtSelect.value,
        createPackage: createPackageCheckbox.checked,
      });

      if (!res || !res.ok) {
        const errMsg = res && res.error ? res.error : '文件处理失败';
        if (res && res.partialMd5) {
          setMd5Display(res.partialMd5, false);
          upgradeDataInput.classList.add('is-error');
          upgradeDataInput.focus();
        } else {
          setMd5Display(`错误：${errMsg}`, true);
        }
        resetResultOutput();
        syncBreakdownPreview();
        setStatusHint(errMsg, 'error');
        window.CommonFeatures.toast.show(errMsg, 'warn', 2600);
        return;
      }

      setMd5Display(res.md5, false);
      const sizeLabel = CF.formatFileSize(res.fileSize);

      if (res.created) {
        state.lastOutputPath = res.outputPath;
        state.lastOutputFileName = res.outputFileName;
        outputFileNameInput.value = res.outputFileName;
        resultFileBar.classList.add('is-created');
        btnCopyOutputName.disabled = false;
        btnOpenOutputFolder.disabled = false;
        breakdownPreview.textContent = res.breakdownText;

        const msg = res.alreadyMatched
          ? `MD5 计算完成（${sizeLabel}），目标升级文件名与原文件一致`
          : `已生成升级包文件（${sizeLabel}）`;
        setStatusHint(msg, 'success');
        window.CommonFeatures.toast.show(
          res.alreadyMatched ? '文件名已符合升级包规范' : '已生成带 MD5 校验的升级包文件',
          'success',
          2400
        );
      } else {
        resetResultOutput();
        syncBreakdownPreview();
        setStatusHint(`MD5 计算完成（${sizeLabel}，未新建升级包）`, 'success');
        window.CommonFeatures.toast.show('文件 MD5 计算完成', 'success', 1800);
      }
    } catch (err) {
      const msg = err && err.message ? err.message : '计算过程发生异常';
      setMd5Display(`错误：${msg}`, true);
      resetResultOutput();
      syncBreakdownPreview();
      setStatusHint(msg, 'error');
      window.CommonFeatures.toast.show(msg, 'warn', 2600);
    } finally {
      setBusy(false);
    }
  }

  function handleClear() {
    if (state.isBusy) return;
    filePathInput.value = '';
    setMd5Display('', false);
    resetResultOutput();
    upgradeDataInput.classList.remove('is-error');
    syncBreakdownPreview();
    setStatusHint('支持直接拖入文件到“文件路径”输入框', 'default');
    filePathInput.focus();
  }

  async function handleCopyText(text, successMsg) {
    if (!text) return;
    try {
      if (window.commonFeatures && window.commonFeatures.clipboard) {
        await window.commonFeatures.clipboard.writeText(text);
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
      }
      window.CommonFeatures.toast.show(successMsg, 'success', 1600);
    } catch (_err) {
      window.CommonFeatures.toast.show('复制失败，请手动选中复制', 'warn', 2000);
    }
  }

  async function handleOpenOutputFolder() {
    if (!state.lastOutputPath) return;
    try {
      const res = await window.electronAPI.invokeSubpageFeature(
        SUBPAGE_ID,
        'show-in-folder',
        state.lastOutputPath
      );
      if (!res || !res.ok) {
        window.CommonFeatures.toast.show(
          (res && res.error) || '无法打开文件所在目录',
          'warn',
          2200
        );
      }
    } catch (err) {
      window.CommonFeatures.toast.show(
        err && err.message ? err.message : '打开目录失败',
        'warn',
        2200
      );
    }
  }

  // =========================================================================
  // 文件拖入支持（支持拖入文件路径输入框及全局防误跳转）
  // =========================================================================
  function resolveDroppedFilePath(dataTransfer) {
    if (!dataTransfer || !dataTransfer.files || dataTransfer.files.length === 0) {
      return '';
    }
    const file = dataTransfer.files[0];
    if (
      window.commonFeatures &&
      window.commonFeatures.file &&
      typeof window.commonFeatures.file.getPathForFile === 'function'
    ) {
      const resolved = window.commonFeatures.file.getPathForFile(file);
      if (resolved) return resolved;
    }
    return typeof file.path === 'string' ? file.path : '';
  }

  function hasDraggedFiles(event) {
    const types = event.dataTransfer && event.dataTransfer.types;
    if (!types) return false;
    return Array.from(types).includes('Files');
  }

  function handleDroppedFiles(event) {
    event.preventDefault();
    event.stopPropagation();
    state.dragDepth = 0;
    fileDropPane.classList.remove('is-dragover');

    const droppedPath = resolveDroppedFilePath(event.dataTransfer);
    if (!droppedPath) {
      window.CommonFeatures.toast.show('未获取到拖入文件的本地路径', 'warn', 2000);
      return;
    }

    const fileName = droppedPath.split(/[\\/]/).pop() || droppedPath;
    applySelectedFilePath(droppedPath, `已拖入文件：${fileName}`);
    window.CommonFeatures.toast.show(`已导入文件：${fileName}`, 'success', 1800);
  }

  function bindDragAndDrop() {
    // 全局阻止浏览器默认打开拖入文件
    window.addEventListener('dragover', (event) => {
      if (hasDraggedFiles(event)) {
        event.preventDefault();
      }
    });

    window.addEventListener('drop', (event) => {
      if (hasDraggedFiles(event)) {
        handleDroppedFiles(event);
      }
    });

    fileDropPane.addEventListener('dragenter', (event) => {
      if (!hasDraggedFiles(event)) return;
      event.preventDefault();
      state.dragDepth += 1;
      fileDropPane.classList.add('is-dragover');
    });

    fileDropPane.addEventListener('dragover', (event) => {
      if (!hasDraggedFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      fileDropPane.classList.add('is-dragover');
    });

    fileDropPane.addEventListener('dragleave', (event) => {
      if (!hasDraggedFiles(event)) return;
      state.dragDepth = Math.max(0, state.dragDepth - 1);
      if (state.dragDepth === 0) {
        fileDropPane.classList.remove('is-dragover');
      }
    });

    fileDropPane.addEventListener('drop', (event) => {
      if (!hasDraggedFiles(event)) return;
      handleDroppedFiles(event);
    });
  }

  // =========================================================================
  // 事件绑定
  // =========================================================================
  btnPickFile.addEventListener('click', handlePickFile);
  btnCalculate.addEventListener('click', handleCalculate);
  btnClear.addEventListener('click', handleClear);

  btnCopyMd5.addEventListener('click', () => {
    handleCopyText(state.currentMd5, '已复制 MD5 到剪贴板');
  });

  btnCopyOutputName.addEventListener('click', () => {
    handleCopyText(state.lastOutputFileName, '已复制升级包文件名到剪贴板');
  });

  btnOpenOutputFolder.addEventListener('click', handleOpenOutputFolder);

  filePathInput.addEventListener('input', () => {
    if (state.currentMd5 || state.lastOutputPath) {
      setMd5Display('', false);
      resetResultOutput();
      syncBreakdownPreview();
    }
  });

  upgradeDataInput.addEventListener('input', () => {
    upgradeDataInput.classList.remove('is-error');
    CF.prefs.saveUpgradeData(upgradeDataInput.value);
    syncBreakdownPreview();
  });

  upgradeDataInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleCalculate();
    }
  });

  upgradeTypeSelect.addEventListener('change', () => {
    CF.prefs.saveUpgradeType(upgradeTypeSelect.value);
    syncBreakdownPreview();
  });

  fileExtSelect.addEventListener('change', () => {
    CF.prefs.saveFileExt(fileExtSelect.value);
    syncBreakdownPreview();
  });

  createPackageCheckbox.addEventListener('change', () => {
    CF.prefs.saveCreatePackage(createPackageCheckbox.checked);
  });

  // =========================================================================
  // 初始化
  // =========================================================================
  async function init() {
    if (window.electronAPI && window.electronAPI.getState) {
      const appState = await window.electronAPI.getState();
      window.CommonFeatures.theme.applyTheme(appState.theme);
      window.CommonFeatures.theme.bindThemeSync();
    } else {
      window.CommonFeatures.theme.applyTheme('light');
    }

    upgradeDataInput.value = CF.prefs.loadUpgradeData();
    upgradeTypeSelect.value = CF.prefs.loadUpgradeType();
    fileExtSelect.value = CF.prefs.loadFileExt();
    createPackageCheckbox.checked = CF.prefs.loadCreatePackage();

    bindDragAndDrop();
    syncBreakdownPreview();
  }

  init();
})();

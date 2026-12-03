const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFile, exec } = require('node:child_process');
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  globalShortcut,
  clipboard,
  ipcMain,
  nativeImage,
  screen,
} = require('electron');

const PORT = Number(process.env.PROMPTDOCK_PORT || 3721);
const LOCAL_BASE_URL = `http://127.0.0.1:${PORT}`;
const DEV_UI_URL = process.env.PROMPTDOCK_DEV_URL || '';

let mainWindow = null;
let tray = null;
let serverInstance = null;
let stopLocalModelFn = null;
let isQuitting = false;
let isWindowPinned = false;
let configuredShortcut = 'Alt+Space';
let activeShortcut = 'Alt+Space';

function createTrayIcon() {
  const size = 16;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const dx = x - 7.5;
      const dy = y - 7.5;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= 7.2) {
        const isSpark =
          (Math.abs(dx) < 1.2 && Math.abs(dy) < 4.5) ||
          (Math.abs(dy) < 1.2 && Math.abs(dx) < 4.5);
        if (isSpark) {
          raw[idx] = 255;
          raw[idx + 1] = 255;
          raw[idx + 2] = 255;
          raw[idx + 3] = 255;
        } else {
          raw[idx] = 99;
          raw[idx + 1] = 102;
          raw[idx + 2] = 241;
          raw[idx + 3] = 255;
        }
      } else {
        raw[idx + 3] = 0;
      }
    }
  }

  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function pngChunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const idat = zlib.deflateSync(raw);
  const pngBuffer = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);

  return nativeImage.createFromBuffer(pngBuffer);
}

function getUiBaseUrl() {
  return DEV_UI_URL || LOCAL_BASE_URL;
}

async function isServerAlive() {
  try {
    const resp = await fetch(`${LOCAL_BASE_URL}/api/health`);
    return resp.ok;
  } catch {
    return false;
  }
}

function resolveAppAssetPath(relPath) {
  const candidate = path.resolve(__dirname, '..', relPath);
  const unpacked = candidate.replace('app.asar', 'app.asar.unpacked');
  if (fs.existsSync(unpacked)) {
    return unpacked;
  }
  return candidate;
}

async function ensureLocalServer() {
  if (await isServerAlive()) return;
  if (app.isPackaged) {
    process.env.PROMPTDOCK_PACKAGED = '1';
  }
  const serverBundlePath = resolveAppAssetPath('dist-server/server.cjs');
  const distDir = resolveAppAssetPath('dist');
  const dataDir = app.isPackaged
    ? path.join(app.getPath('userData'), 'data')
    : path.resolve(__dirname, '../data');
  const projectRoot = app.isPackaged
    ? process.resourcesPath
    : path.resolve(__dirname, '..');

  const { startServer } = require(serverBundlePath);
  const started = await startServer({
    port: PORT,
    distDir,
    dataDir,
    projectRoot,
    getShortcutStatus: () => ({ configured: configuredShortcut, active: activeShortcut }),
    onSettingsUpdated: (settings) => {
      if (settings.globalShortcut && settings.globalShortcut !== configuredShortcut) {
        registerSummonShortcut(settings.globalShortcut);
      }
      if (typeof settings.windowPinned === 'boolean' && settings.windowPinned !== isWindowPinned) {
        applyWindowPinState(settings.windowPinned);
      }
    },
  });
  serverInstance = started.server;
  stopLocalModelFn = started.stopLocalModel;
}

function createMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow;
  }
  mainWindow = new BrowserWindow({
    width: 960,
    height: 640,
    minWidth: 720,
    minHeight: 480,
    title: 'PromptDock - 语境自动补全提示词工具',
    backgroundColor: '#09090b',
    icon: createTrayIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadURL(getUiBaseUrl());

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  return mainWindow;
}

function applyWindowPinState(pinned) {
  isWindowPinned = Boolean(pinned);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(isWindowPinned, 'floating');
  }
  updateTrayMenu();
}

function showAndSummonWindow() {
  const win = createMainWindow();
  if (win.isVisible() && win.isFocused() && !isWindowPinned) {
    win.hide();
    return;
  }

  const cursorPoint = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursorPoint);
  const { x, y, width, height } = display.workArea;
  const bounds = win.getBounds();
  win.setPosition(
    Math.round(x + (width - bounds.width) / 2),
    Math.round(y + Math.max(40, (height - bounds.height) * 0.35))
  );

  if (win.isMinimized()) win.restore();
  win.show();
  if (isWindowPinned) {
    win.setAlwaysOnTop(true, 'floating');
  }
  win.focus();
  const clipboardText = clipboard.readText() || '';
  win.webContents.send('window:summoned', { clipboardText });
}

function registerSummonShortcut(preferred) {
  globalShortcut.unregisterAll();
  configuredShortcut = preferred || 'Alt+Space';

  const candidates = [configuredShortcut, 'CommandOrControl+Shift+Space', 'Alt+Shift+Space'];
  for (const candidate of candidates) {
    try {
      if (globalShortcut.register(candidate, showAndSummonWindow)) {
        activeShortcut = candidate;
        updateTrayMenu();
        return {
          ok: candidate === configuredShortcut,
          activeShortcut,
          message:
            candidate === configuredShortcut
              ? undefined
              : `快捷键 ${configuredShortcut} 已被占用，已自动切换为 ${candidate}`,
        };
      }
    } catch {
      // try next fallback
    }
  }
  activeShortcut = '未注册（请从托盘打开）';
  updateTrayMenu();
  return {
    ok: false,
    activeShortcut,
    message: `快捷键 ${configuredShortcut} 注册失败，请在设置中更换组合键`,
  };
}

function updateTrayMenu() {
  if (!tray) return;
  const contextMenu = Menu.buildFromTemplate([
    { label: `呼出 / 隐藏 (${activeShortcut})`, click: () => showAndSummonWindow() },
    {
      label: '窗口置顶常驻',
      type: 'checkbox',
      checked: isWindowPinned,
      click: (item) => {
        applyWindowPinState(item.checked);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('window:pin-changed', { pinned: isWindowPinned });
        }
      },
    },
    {
      label: '在浏览器中打开 Web 版',
      click: () => {
        if (process.platform === 'win32') exec(`start "" "${LOCAL_BASE_URL}"`);
      },
    },
    { type: 'separator' },
    {
      label: '彻底退出 PromptDock',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setToolTip(`PromptDock (${activeShortcut})`);
  tray.setContextMenu(contextMenu);
}

function triggerActiveWindowPaste() {
  if (process.platform !== 'win32') return;
  execFile(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-WindowStyle',
      'Hidden',
      '-Command',
      "(New-Object -ComObject WScript.Shell).SendKeys('^v')",
    ],
    { windowsHide: true },
    () => {}
  );
}

function setupIpc() {
  ipcMain.handle('desktop:get-clipboard', () => clipboard.readText() || '');

  ipcMain.handle('desktop:hide-window', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.hide();
    }
  });

  ipcMain.handle('desktop:get-pinned', () => ({ pinned: isWindowPinned }));

  ipcMain.handle('desktop:set-pinned', (_event, pinned) => {
    applyWindowPinState(Boolean(pinned));
    return { ok: true, pinned: isWindowPinned };
  });

  ipcMain.handle('desktop:copy-and-hide', (_event, text) => {
    clipboard.writeText(String(text ?? ''));
    if (!isWindowPinned && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.hide();
    }
    return { ok: true };
  });

  ipcMain.handle('desktop:paste-to-active', async (_event, text) => {
    clipboard.writeText(String(text ?? ''));
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.hide();
    }
    let autoPasteEnabled = true;
    try {
      const resp = await fetch(`${LOCAL_BASE_URL}/api/settings`);
      if (resp.ok) {
        const data = await resp.json();
        autoPasteEnabled = data?.settings?.autoPaste !== false;
      }
    } catch {
      // default true
    }

    if (autoPasteEnabled) {
      setTimeout(() => {
        triggerActiveWindowPaste();
      }, 130);
    }

    if (isWindowPinned) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.showInactive();
          mainWindow.setAlwaysOnTop(true, 'floating');
        }
      }, 300);
    }
    return { ok: true, pasted: autoPasteEnabled, pinned: isWindowPinned };
  });

  ipcMain.handle('desktop:update-shortcut', (_event, shortcut) => {
    return registerSummonShortcut(shortcut);
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = createMainWindow();
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  app.whenReady().then(async () => {
    await ensureLocalServer();
    setupIpc();

    tray = new Tray(createTrayIcon());
    tray.on('double-click', () => showAndSummonWindow());

    let preferredShortcut = 'Alt+Space';
    let initialPinned = false;
    try {
      const resp = await fetch(`${LOCAL_BASE_URL}/api/settings`);
      if (resp.ok) {
        const data = await resp.json();
        if (data?.settings?.globalShortcut) {
          preferredShortcut = data.settings.globalShortcut;
        }
        if (typeof data?.settings?.windowPinned === 'boolean') {
          initialPinned = data.settings.windowPinned;
        }
      }
    } catch {
      // ignore
    }

    registerSummonShortcut(preferredShortcut);
    const win = createMainWindow();
    applyWindowPinState(initialPinned);
    win.show();
    win.focus();
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    if (stopLocalModelFn) {
      void stopLocalModelFn();
    } else {
      fetch(`${LOCAL_BASE_URL}/api/local-model/stop`, { method: 'POST' }).catch(() => {});
    }
    if (serverInstance) {
      serverInstance.close();
    }
  });

  app.on('window-all-closed', (e) => {
    if (!isQuitting) {
      e.preventDefault();
    }
  });
}

'use strict';

const {
  app, BrowserWindow, ipcMain, session, shell, dialog, Menu, clipboard,
} = require('electron');
const path = require('path');
const fs = require('fs');

const APP_NAME = 'Аметист';
const DATA_PARTITION = 'persist:amethyst';
const SETTINGS_FILE = 'amethyst-state.json';
const WINDOW_FILE = 'window-state.json';

let mainWindow = null;
let dataSession = null;

const downloads = new Map(); // id -> { item, savePath, done }
let downloadSeq = 1;

function userFile(name) {
  return path.join(app.getPath('userData'), name);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('[amethyst] write failed', file, err);
  }
}

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

/* ------------------------------------------------------------------ */
/*  Окно                                                              */
/* ------------------------------------------------------------------ */

function loadWindowState() {
  const saved = readJson(userFile(WINDOW_FILE), null);
  if (saved && Number.isFinite(saved.width) && Number.isFinite(saved.height)) {
    return saved;
  }
  return { width: 1440, height: 900, maximized: false };
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  const maximized = win.isMaximized();
  const bounds = maximized ? win.getNormalBounds() : win.getBounds();
  writeJson(userFile(WINDOW_FILE), {
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    maximized,
  });
}

function createWindow() {
  const ws = loadWindowState();

  mainWindow = new BrowserWindow({
    width: ws.width,
    height: ws.height,
    x: Number.isFinite(ws.x) ? ws.x : undefined,
    y: Number.isFinite(ws.y) ? ws.y : undefined,
    minWidth: 920,
    minHeight: 580,
    frame: false,
    backgroundColor: '#0b0614',
    title: APP_NAME,
    icon: path.join(__dirname, 'src', 'assets', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  if (ws.maximized) mainWindow.maximize();

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.webContents.send('win:state', {
      maximized: mainWindow.isMaximized(),
      fullscreen: mainWindow.isFullScreen(),
    });
  });

  mainWindow.on('maximize', () => send('win:state', { maximized: true, fullscreen: mainWindow.isFullScreen() }));
  mainWindow.on('unmaximize', () => send('win:state', { maximized: false, fullscreen: mainWindow.isFullScreen() }));
  mainWindow.on('enter-full-screen', () => send('win:state', { maximized: mainWindow.isMaximized(), fullscreen: true }));
  mainWindow.on('leave-full-screen', () => send('win:state', { maximized: mainWindow.isMaximized(), fullscreen: false }));

  let boundsTimer = null;
  const scheduleBoundsSave = () => {
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => saveWindowState(mainWindow), 400);
  };
  mainWindow.on('resize', scheduleBoundsSave);
  mainWindow.on('move', scheduleBoundsSave);
  mainWindow.on('close', () => saveWindowState(mainWindow));
  mainWindow.on('closed', () => { mainWindow = null; });

  // Внешние ссылки (target=_blank, window.open) из webview — открываем новой вкладкой
  mainWindow.webContents.on('did-attach-webview', (_event, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      send('webview:open-url', { url });
      return { action: 'deny' };
    });

    contents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      const combo = shortcutToForward(input);
      if (!combo) return;
      event.preventDefault();
      send('shortcut', combo);
    });
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));
}

/**
 * Комбинации клавиш, которые из webview пересылаются в интерфейс браузера.
 */
function shortcutToForward(input) {
  const key = String(input.key || '').toLowerCase();
  const ctrl = !!(input.control || input.meta);
  const shift = !!input.shift;
  const alt = !!input.alt;

  const base = { key, code: input.code, control: !!input.control, meta: !!input.meta, shift, alt };

  if (ctrl && !alt) {
    if (['t', 'w', 'l', 'f', 'r', 'd', 'b', 'h', 'j', ',', 'tab', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '=', '+', '-', '_', 'i', 'o', 'p'].includes(key)) {
      return base;
    }
  }
  if (alt && !ctrl && (key === 'arrowleft' || key === 'arrowright')) return base;
  if (!ctrl && !alt && (key === 'f5' || key === 'f11' || key === 'f12')) return base;
  return null;
}

/* ------------------------------------------------------------------ */
/*  Сессия webview: UA, язык, загрузки                                */
/* ------------------------------------------------------------------ */

function setupDataSession() {
  dataSession = session.fromPartition(DATA_PARTITION);

  try {
    const ua = dataSession
      .getUserAgent()
      .replace(/\s?Electron\/[\d.]+/g, '')
      .replace(/\s?amethyst-browser\/[\d.]+/gi, '')
      .replace(/\s?Аметист\/[\d.]+/gi, '');
    dataSession.setUserAgent(ua, 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7');
  } catch (err) {
    console.warn('[amethyst] user agent setup failed', err);
  }

  try {
    const langs = dataSession.availableSpellCheckerLanguages || [];
    const pick = ['ru-RU', 'ru', 'en-US', 'en'].filter((l) => langs.includes(l));
    if (pick.length) dataSession.setSpellCheckerLanguages(pick);
  } catch (err) {
    /* орфография не критична */
  }

  dataSession.on('will-download', (_event, item) => {
    const id = `dl-${downloadSeq++}`;
    const dir = app.getPath('downloads');
    const original = item.getFilename() || 'download';
    let savePath = path.join(dir, original);

    // Не перезаписываем существующие файлы
    try {
      const ext = path.extname(original);
      const base = path.basename(original, ext);
      let n = 1;
      while (fs.existsSync(savePath)) {
        savePath = path.join(dir, `${base} (${n})${ext}`);
        n += 1;
      }
    } catch (err) { /* ignore */ }

    item.setSavePath(savePath);
    const record = { item, savePath, done: false };
    downloads.set(id, record);

    send('download:event', {
      type: 'started',
      id,
      filename: path.basename(savePath),
      url: item.getURL(),
      totalBytes: item.getTotalBytes(),
      savePath,
    });

    item.on('updated', (_e, state) => {
      send('download:event', {
        type: 'updated',
        id,
        state,
        receivedBytes: item.getReceivedBytes(),
        totalBytes: item.getTotalBytes(),
        paused: item.isPaused(),
        canResume: item.canResume(),
        savePath,
      });
    });

    item.once('done', (_e, state) => {
      record.done = true;
      record.state = state;
      send('download:event', {
        type: 'done',
        id,
        state,
        receivedBytes: item.getReceivedBytes(),
        totalBytes: item.getTotalBytes(),
        savePath,
      });
    });
  });
}

/* ------------------------------------------------------------------ */
/*  IPC                                                               */
/* ------------------------------------------------------------------ */

function registerIpc() {
  // --- окно ---
  ipcMain.on('win:minimize', () => mainWindow && mainWindow.minimize());
  ipcMain.on('win:toggle-maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('win:close', () => mainWindow && mainWindow.close());
  ipcMain.on('win:toggle-fullscreen', () => {
    if (!mainWindow) return;
    mainWindow.setFullScreen(!mainWindow.isFullScreen());
  });
  ipcMain.handle('win:is-maximized', () => !!(mainWindow && mainWindow.isMaximized()));

  // --- состояние ---
  ipcMain.handle('state:load', () => readJson(userFile(SETTINGS_FILE), null));
  ipcMain.on('state:save', (_e, json) => {
    try {
      if (typeof json === 'string' && json.length < 80 * 1024 * 1024) {
        fs.mkdirSync(app.getPath('userData'), { recursive: true });
        fs.writeFileSync(userFile(SETTINGS_FILE), json, 'utf8');
      }
    } catch (err) {
      console.error('[amethyst] state save failed', err);
    }
  });
  ipcMain.on('state:save-sync', (event, json) => {
    try {
      if (typeof json === 'string' && json.length < 80 * 1024 * 1024) {
        fs.mkdirSync(app.getPath('userData'), { recursive: true });
        fs.writeFileSync(userFile(SETTINGS_FILE), json, 'utf8');
      }
    } catch (err) {
      console.error('[amethyst] state save failed', err);
    }
    event.returnValue = true;
  });

  // --- приложение ---
  ipcMain.handle('app:info', () => ({
    appVersion: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    v8: process.versions.v8,
    platform: process.platform,
    arch: process.arch,
    userData: app.getPath('userData'),
    downloads: app.getPath('downloads'),
  }));

  ipcMain.on('open-external', (_e, url) => {
    try {
      const u = new URL(String(url));
      if (['http:', 'https:', 'mailto:', 'tel:'].includes(u.protocol)) shell.openExternal(u.toString());
    } catch { /* некорректный адрес */ }
  });

  ipcMain.on('clipboard:write', (_e, text) => {
    try { clipboard.writeText(String(text ?? '')); } catch { /* ignore */ }
  });
  ipcMain.handle('clipboard:read', () => {
    try { return clipboard.readText(); } catch { return ''; }
  });

  // --- загрузки ---
  ipcMain.on('download:action', (_e, { id, action }) => {
    const rec = downloads.get(id);
    if (!rec) return;
    const { item, savePath } = rec;
    try {
      if (action === 'cancel' && !rec.done) item.cancel();
      else if (action === 'pause' && !rec.done) item.pause();
      else if (action === 'resume' && !rec.done && item.canResume()) item.resume();
      else if (action === 'open') shell.openPath(savePath);
      else if (action === 'show') shell.showItemInFolder(savePath);
    } catch (err) {
      console.warn('[amethyst] download action failed', err);
    }
  });

  // --- изображение для фона новой вкладки ---
  ipcMain.handle('dialog:pick-image', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Выберите фоновое изображение',
      properties: ['openFile'],
      filters: [{ name: 'Изображения', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'] }],
    });
    if (res.canceled || !res.filePaths.length) return null;
    const file = res.filePaths[0];
    try {
      const stat = fs.statSync(file);
      if (stat.size > 12 * 1024 * 1024) {
        return { error: 'Файл слишком большой (максимум 12 МБ)' };
      }
      const ext = path.extname(file).slice(1).toLowerCase();
      const mime = ext === 'jpg' ? 'jpeg' : ext;
      const b64 = fs.readFileSync(file).toString('base64');
      return { dataUrl: `data:image/${mime};base64,${b64}`, name: path.basename(file) };
    } catch (err) {
      return { error: 'Не удалось прочитать файл' };
    }
  });

  // --- экспорт / импорт настроек ---
  ipcMain.handle('settings:export', async (_e, json) => {
    if (!mainWindow) return { ok: false };
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Экспорт настроек Аметиста',
      defaultPath: path.join(app.getPath('documents'), 'amethyst-settings.json'),
      filters: [{ name: 'Настройки Аметист', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return { ok: false };
    try {
      fs.writeFileSync(res.filePath, json, 'utf8');
      return { ok: true, path: res.filePath };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });

  ipcMain.handle('settings:import', async () => {
    if (!mainWindow) return { ok: false };
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Импорт настроек Аметиста',
      properties: ['openFile'],
      filters: [{ name: 'Настройки Аметист', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths.length) return { ok: false };
    try {
      const text = fs.readFileSync(res.filePaths[0], 'utf8');
      return { ok: true, data: JSON.parse(text), path: res.filePaths[0] };
    } catch (err) {
      return { ok: false, error: 'Файл не является корректным JSON с настройками' };
    }
  });

  // --- данные ---
  ipcMain.handle('data:clear-cache', async () => {
    try {
      if (dataSession) await dataSession.clearCache();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });

  ipcMain.handle('data:clear-storage', async () => {
    try {
      if (dataSession) {
        await dataSession.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage'] });
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });
}

/* ------------------------------------------------------------------ */
/*  Жизненный цикл                                                    */
/* ------------------------------------------------------------------ */

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    app.setName(APP_NAME);
    setupDataSession();
    registerIpc();
    createWindow();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}

process.on('uncaughtException', (err) => {
  console.error('[amethyst] uncaught exception', err);
});

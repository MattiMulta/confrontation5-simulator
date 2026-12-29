const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP_ROOT = path.resolve(__dirname, '..');
const DEFAULT_MODELS_DIR = path.join(APP_ROOT, 'Modelli');
const ICON_PATH = path.join(__dirname, 'icon.png');

let mainWindow = null;
let serverHandle = null;

function configPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8')) || {};
  } catch {
    return {};
  }
}

function saveConfig(patch) {
  const next = { ...loadConfig(), ...patch };
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function initialModelsRoot() {
  const cfg = loadConfig();
  if (cfg.modelsRoot && fs.existsSync(cfg.modelsRoot)) return cfg.modelsRoot;
  if (fs.existsSync(DEFAULT_MODELS_DIR)) return DEFAULT_MODELS_DIR;
  return null;
}

async function chooseModelsFolder() {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Seleziona cartella Modelli STL',
    properties: ['openDirectory'],
    defaultPath: serverHandle ? serverHandle.getModelsRoot() : app.getPath('home'),
  });
  if (res.canceled || !res.filePaths?.[0]) return null;
  const chosen = res.filePaths[0];
  saveConfig({ modelsRoot: chosen });
  if (serverHandle) serverHandle.setModelsRoot(chosen);
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reload();
  return chosen;
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{
      label: app.name,
      submenu: [
        { role: 'about', label: 'Informazioni su Confrontation 5' },
        { type: 'separator' },
        { role: 'hide', label: 'Nascondi' },
        { role: 'hideOthers', label: 'Nascondi altre' },
        { role: 'unhide', label: 'Mostra tutto' },
        { type: 'separator' },
        { role: 'quit', label: 'Esci' },
      ],
    }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Scegli cartella Modelli STL…', accelerator: 'CmdOrCtrl+O', click: () => chooseModelsFolder() },
        {
          label: 'Mostra cartella Modelli attuale',
          click: () => {
            const dir = serverHandle?.getModelsRoot();
            if (dir && fs.existsSync(dir)) shell.openPath(dir);
            else dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'Modelli STL',
              message: 'Nessuna cartella Modelli STL locale trovata.',
              detail: 'L’app sta usando i modelli 3D procedurali. Usa «Scegli cartella Modelli STL…» per collegare i tuoi file STL.',
            });
          },
        },
        {
          label: 'Apri nel browser',
          click: () => { if (serverHandle?.url) shell.openExternal(serverHandle.url); },
        },
        { type: 'separator' },
        isMac ? { role: 'close', label: 'Chiudi finestra' } : { role: 'quit', label: 'Esci' },
      ],
    },
    {
      label: 'Modifica',
      submenu: [
        { role: 'undo', label: 'Annulla' },
        { role: 'redo', label: 'Ripeti' },
        { type: 'separator' },
        { role: 'cut', label: 'Taglia' },
        { role: 'copy', label: 'Copia' },
        { role: 'paste', label: 'Incolla' },
        { role: 'selectAll', label: 'Seleziona tutto' },
      ],
    },
    {
      label: 'Visualizza',
      submenu: [
        { role: 'reload', label: 'Ricarica' },
        { role: 'forceReload', label: 'Ricarica forzatamente' },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Zoom predefinito' },
        { role: 'zoomIn', label: 'Aumenta zoom' },
        { role: 'zoomOut', label: 'Riduci zoom' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Schermo intero' },
        { type: 'separator' },
        { role: 'toggleDevTools', label: 'Strumenti sviluppatore' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createMainWindow() {
  const { startServer } = await import(pathToFileURL(path.join(APP_ROOT, 'server.mjs')).href);
  serverHandle = await startServer({
    port: 0,
    host: '127.0.0.1',
    root: APP_ROOT,
    modelsRoot: initialModelsRoot() || DEFAULT_MODELS_DIR,
  });

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'Confrontation 5',
    backgroundColor: '#0c0d11',
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Apri link esterni nel browser di sistema
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(serverHandle.url)) return { action: 'allow' };
    shell.openExternal(url);
    return { action: 'deny' };
  });

  buildMenu();
  await mainWindow.loadURL(serverHandle.url);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const GITHUB_REPO = 'MattiMulta/confrontation5-simulator';

function parseVer(v) {
  return String(v || '').replace(/^v/i, '').trim().split('.').map((n) => parseInt(n, 10) || 0);
}
function isNewer(a, b) {
  const A = parseVer(a), B = parseVer(b);
  for (let i = 0; i < Math.max(A.length, B.length); i++) {
    const da = A[i] || 0, db = B[i] || 0;
    if (da > db) return true;
    if (da < db) return false;
  }
  return false;
}
function pickUpdateAsset(assets) {
  const list = Array.isArray(assets) ? assets : [];
  const arch = process.arch;
  if (process.platform === 'darwin') {
    return list.find((a) => a.name.endsWith('.dmg') && a.name.includes(arch))
      || list.find((a) => a.name.endsWith('.dmg'))
      || list.find((a) => a.name.endsWith('.zip') && a.name.includes(arch))
      || null;
  }
  if (process.platform === 'win32') {
    return list.find((a) => /Setup/i.test(a.name) && a.name.endsWith('.exe'))
      || list.find((a) => a.name.endsWith('.exe'))
      || null;
  }
  if (process.platform === 'linux') {
    return list.find((a) => a.name.endsWith('.AppImage'))
      || list.find((a) => a.name.endsWith('.deb'))
      || null;
  }
  return null;
}
async function checkForUpdates() {
  const current = app.getVersion();
  const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
    headers: { 'User-Agent': 'confrontation5-simulator', 'Accept': 'application/vnd.github+json' },
  });
  if (!res.ok) throw new Error(`Controllo aggiornamenti fallito (HTTP ${res.status})`);
  const rel = await res.json();
  const latest = String(rel.tag_name || rel.name || '').trim();
  const updateAvailable = isNewer(latest, current);
  const assets = Array.isArray(rel.assets) ? rel.assets.map((a) => ({ name: a.name, url: a.browser_download_url, size: a.size || 0 })) : [];
  return {
    current,
    latest,
    updateAvailable,
    url: rel.html_url || `https://github.com/${GITHUB_REPO}/releases/latest`,
    asset: pickUpdateAsset(assets),
  };
}

ipcMain.handle('c5:get-models-folder', () => serverHandle?.getModelsRoot() || null);
ipcMain.handle('c5:select-models-folder', () => chooseModelsFolder());
ipcMain.handle('c5:quit-app', () => {
  app.quit();
});
ipcMain.handle('c5:check-for-updates', async () => {
  try {
    return { ok: true, ...await checkForUpdates() };
  } catch (err) {
    return { ok: false, error: err?.message || String(err), current: app.getVersion() };
  }
});
ipcMain.handle('c5:open-external', async (_evt, url) => {
  const safe = String(url || '');
  if (/^https:\/\/github\.com\//.test(safe) || /^https:\/\/objects\.githubusercontent\.com\//.test(safe)) {
    await shell.openExternal(safe);
    return { ok: true };
  }
  return { ok: false, error: 'URL non consentito' };
});

app.whenReady().then(async () => {
  if (process.argv.includes('--check-update')) {
    try {
      const r = await checkForUpdates();
      if (!r.updateAvailable) {
        console.log(`Nessun aggiornamento disponibile (versione ${r.current}).`);
      } else {
        console.log(`Aggiornamento disponibile: ${r.current} -> ${r.latest}`);
        console.log(r.asset?.url || r.url);
      }
      app.exit(0);
    } catch (err) {
      console.error(`Errore controllo aggiornamenti: ${err?.message || err}`);
      app.exit(1);
    }
    return;
  }

  if (process.platform === 'darwin' && fs.existsSync(ICON_PATH) && app.dock) {
    app.dock.setIcon(ICON_PATH);
  }
  await createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', async () => {
  if (serverHandle) {
    const srv = serverHandle;
    serverHandle = null;
    await srv.close();
  }
});

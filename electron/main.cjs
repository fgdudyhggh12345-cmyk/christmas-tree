const {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  Tray,
  dialog,
  nativeImage,
  screen,
  shell,
} = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

let mainWindow = null;
let tray = null;
let notifProcess = null;
let alwaysOnTop = true;
let clickThroughLocked = false;
let reapplyTopTimer = null;
let notifAccessStatus = 'unknown';
let watcherRestartTimer = null;
let isQuitting = false;

const stateFile = path.join(app.getPath('userData'), 'window-state.json');

function getDefaultBottomRightBounds(width = 420, height = 492) {
  try {
    const { workArea } = screen.getPrimaryDisplay();
    return {
      width,
      height,
      x: Math.round(workArea.x + workArea.width - width - 20),
      y: Math.round(workArea.y + workArea.height - height - 16),
    };
  } catch {
    return { width, height, x: undefined, y: undefined };
  }
}

function loadWindowState() {
  const fallback = getDefaultBottomRightBounds();
  try {
    if (fs.existsSync(stateFile)) {
      const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      const width = typeof parsed.width === 'number' ? parsed.width : fallback.width;
      const height = typeof parsed.height === 'number' ? parsed.height : fallback.height;
      const x = typeof parsed.x === 'number' ? parsed.x : fallback.x;
      const y = typeof parsed.y === 'number' ? parsed.y : fallback.y;
      return { width, height, x, y };
    }
  } catch {}
  return fallback;
}

function saveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const bounds = mainWindow.getBounds();
    fs.writeFileSync(stateFile, JSON.stringify(bounds));
  } catch {}
}

// 16x16 embedded festive pine + star tray icon (zero external asset dependency)
function createTrayIcon() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 16 16">
    <rect x="7" y="1" width="2" height="2" fill="#FACC15"/>
    <rect x="6" y="3" width="4" height="3" fill="#16A34A"/>
    <rect x="4" y="6" width="8" height="3" fill="#15803D"/>
    <rect x="2" y="9" width="12" height="3" fill="#166534"/>
    <rect x="7" y="12" width="2" height="2" fill="#78350F"/>
    <rect x="5" y="7" width="1" height="1" fill="#EF4444"/>
    <rect x="10" y="10" width="1" height="1" fill="#3B82F6"/>
  </svg>`;
  return nativeImage.createFromDataURL(
    `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
  );
}

function applyAlwaysOnTop(enabled) {
  alwaysOnTop = Boolean(enabled);
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (alwaysOnTop) {
    // 'screen-saver' level keeps overlay above fullscreen browser videos & borderless games
    mainWindow.setAlwaysOnTop(true, 'screen-saver', 1);
    mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    mainWindow.moveTop();
  } else {
    mainWindow.setAlwaysOnTop(false);
    mainWindow.setVisibleOnAllWorkspaces(false);
  }
}

function applyClickThrough(locked) {
  clickThroughLocked = Boolean(locked);
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (clickThroughLocked) {
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
  } else {
    mainWindow.setIgnoreMouseEvents(false);
  }
  mainWindow.webContents.send('click-through-changed', clickThroughLocked);
}

function createWindow() {
  const saved = loadWindowState();

  mainWindow = new BrowserWindow({
    width: saved.width || 420,
    height: saved.height || 492,
    x: saved.x,
    y: saved.y,
    minWidth: 240,
    minHeight: 290,
    transparent: true,
    frame: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    resizable: true,
    skipTaskbar: true,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  applyAlwaysOnTop(true);

  if (process.env.VOXELTREE_DEV_URL) {
    mainWindow.loadURL(process.env.VOXELTREE_DEV_URL);
  } else {
    const indexPath = app.isPackaged
      ? path.join(__dirname, 'dist', 'index.html')
      : path.join(__dirname, '..', 'dist', 'index.html');
    mainWindow.loadFile(indexPath);
  }

  mainWindow.webContents.on('did-finish-load', () => {
    if (mainWindow && !mainWindow.isDestroyed() && notifAccessStatus !== 'unknown') {
      mainWindow.webContents.send('win-notification-status', notifAccessStatus);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // Keep topmost over fullscreen browser videos / taskbar activations on Windows
  reapplyTopTimer = setInterval(() => {
    if (alwaysOnTop && mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
      mainWindow.setAlwaysOnTop(true, 'screen-saver', 1);
    }
  }, 2500);

  mainWindow.on('moved', saveWindowState);
  mainWindow.on('resized', saveWindowState);
  mainWindow.on('closed', () => {
    if (reapplyTopTimer) clearInterval(reapplyTopTimer);
    mainWindow = null;
  });
}

function setupTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('VoxelTree — Desktop Overlay (Ctrl+Shift+X for Click-Through)');
  const rebuildMenu = () => {
    const loginSettings = app.getLoginItemSettings();
    const menu = Menu.buildFromTemplate([
      {
        label: mainWindow && mainWindow.isVisible() ? 'Hide Tree' : 'Show Tree',
        click: () => {
          if (!mainWindow) return;
          if (mainWindow.isVisible()) mainWindow.hide();
          else mainWindow.show();
          rebuildMenu();
        },
      },
      {
        label: 'Always on Top (Over Videos & Games)',
        type: 'checkbox',
        checked: alwaysOnTop,
        click: (item) => {
          applyAlwaysOnTop(item.checked);
          rebuildMenu();
        },
      },
      {
        label: 'Game Click-Through Lock (Ctrl+Shift+X)',
        type: 'checkbox',
        checked: clickThroughLocked,
        click: (item) => {
          applyClickThrough(item.checked);
          rebuildMenu();
        },
      },
      {
        label: 'Snap Above System Tray (Bottom-Right)',
        click: () => {
          if (!mainWindow || mainWindow.isDestroyed()) return;
          const [w, h] = mainWindow.getSize();
          const target = getDefaultBottomRightBounds(w, h);
          if (typeof target.x === 'number' && typeof target.y === 'number') {
            mainWindow.setPosition(target.x, target.y);
            saveWindowState();
          }
          mainWindow.show();
        },
      },
      {
        label: 'Launch on Windows Startup',
        type: 'checkbox',
        checked: loginSettings.openAtLogin,
        click: (item) => {
          app.setLoginItemSettings({ openAtLogin: item.checked });
          rebuildMenu();
        },
      },
      {
        label: 'Windows Notification Settings...',
        click: () => {
          shell.openExternal('ms-settings:privacy-notifications');
        },
      },
      { type: 'separator' },
      { label: 'Quit VoxelTree', click: () => app.quit() },
    ]);
    tray.setContextMenu(menu);
  };
  rebuildMenu();
  tray.on('click', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) mainWindow.hide();
    else mainWindow.show();
    rebuildMenu();
  });
}

function logNotificationWatcher(message) {
  try {
    const logPath = path.join(app.getPath('userData'), 'notification-watcher.log');
    fs.appendFileSync(logPath, new Date().toISOString() + ' ' + message + '\n', 'utf8');
  } catch {}
}

function setNotificationStatus(status) {
  notifAccessStatus = String(status || 'unknown');
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('win-notification-status', notifAccessStatus);
  }
}

function handleNotificationWatcherLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return;

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    logNotificationWatcher('Ignored a non-JSON watcher output line.');
    return;
  }

  if (parsed && parsed.type === 'status' && parsed.access) {
    setNotificationStatus(parsed.access);
    logNotificationWatcher('Status: ' + parsed.access);
    return;
  }

  if (parsed && parsed.type === 'notification' && parsed.id) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('win-notification', {
        id: String(parsed.id),
        appName: parsed.appName || 'Windows',
        title: parsed.title || 'Notification',
        body: parsed.body || '',
        timestamp: Number(parsed.timestamp) || Date.now(),
      });
      logNotificationWatcher('Forwarded a Windows notification to the tree.');
    }
  }
}

function scheduleNotificationWatcherRestart() {
  if (isQuitting || watcherRestartTimer) return;
  setNotificationStatus('Restarting');
  watcherRestartTimer = setTimeout(() => {
    watcherRestartTimer = null;
    startWindowsNotificationWatcher();
  }, 5000);
}

function startWindowsNotificationWatcher() {
  if (process.platform !== 'win32' || isQuitting) return;
  if (notifProcess && !notifProcess.killed) return;

  const psScript = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', 'win-notifications.ps1')
    : path.join(__dirname, 'win-notifications.ps1');

  setNotificationStatus('Starting');
  logNotificationWatcher('Starting watcher. Packaged=' + app.isPackaged + '; script=' + psScript);

  if (!fs.existsSync(psScript)) {
    setNotificationStatus('ScriptNotFound');
    logNotificationWatcher('Notification script was not found. Check the packaged app contents.');
    return;
  }

  try {
    const child = spawn(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', psScript],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    notifProcess = child;

    let buffer = '';
    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) handleNotificationWatcherLine(line);
      // Avoid unbounded memory growth if an unexpected child process writes no newlines.
      if (buffer.length > 1024 * 1024) {
        buffer = '';
        logNotificationWatcher('Discarded an oversized incomplete output line.');
      }
    });

    child.stderr.on('data', (chunk) => {
      const detail = chunk.toString().trim().slice(0, 2000);
      if (detail) logNotificationWatcher('PowerShell stderr: ' + detail);
    });

    child.on('error', (error) => {
      logNotificationWatcher('Could not start PowerShell: ' + error.message);
      if (notifProcess === child) notifProcess = null;
      setNotificationStatus('SpawnError: ' + error.message);
      scheduleNotificationWatcherRestart();
    });

    child.on('close', (code, signal) => {
      if (buffer.trim()) handleNotificationWatcherLine(buffer);
      if (notifProcess === child) notifProcess = null;
      logNotificationWatcher('PowerShell exited. code=' + code + '; signal=' + (signal || 'none'));
      if (!isQuitting) {
        setNotificationStatus('Stopped: ' + (code === null ? signal || 'unknown' : 'exit ' + code));
        scheduleNotificationWatcherRestart();
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logNotificationWatcher('Watcher launch failed: ' + message);
    setNotificationStatus('SpawnError: ' + message);
    scheduleNotificationWatcherRestart();
  }
}

ipcMain.on('move-window-by', (_ev, { dx, dy }) => {
  if (!mainWindow) return;
  const [x, y] = mainWindow.getPosition();
  mainWindow.setPosition(Math.round(x + dx), Math.round(y + dy));
});

ipcMain.on('resize-window-to', (_ev, { width, height }) => {
  if (!mainWindow) return;
  mainWindow.setSize(Math.round(width), Math.round(height));
});

ipcMain.on('set-always-on-top', (_ev, enabled) => {
  applyAlwaysOnTop(enabled);
});

ipcMain.on('set-click-through', (_ev, locked) => {
  applyClickThrough(locked);
});

ipcMain.on('set-mouse-pass-through', (_ev, ignore) => {
  if (!mainWindow || mainWindow.isDestroyed() || clickThroughLocked) return;
  mainWindow.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
});

ipcMain.on('set-auto-launch', (_ev, enabled) => {
  app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
});

ipcMain.on('minimize-to-tray', () => {
  mainWindow?.hide();
});

ipcMain.on('restore-from-tray', () => {
  mainWindow?.show();
});

ipcMain.on('open-notification-settings', () => {
  shell.openExternal('ms-settings:privacy-notifications');
});

ipcMain.handle('save-file', async (_ev, { name, dataBase64 }) => {
  if (!mainWindow) return false;
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    defaultPath: path.join(app.getPath('downloads'), name),
  });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, Buffer.from(dataBase64, 'base64'));
  shell.showItemInFolder(filePath);
  return true;
});

app.whenReady().then(() => {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.voxeltree.desktop');
  }
  createWindow();
  setupTray();
  startWindowsNotificationWatcher();

  // Global shortcut works even inside games or fullscreen video players
  globalShortcut.register('CommandOrControl+Shift+X', () => {
    applyClickThrough(!clickThroughLocked);
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('before-quit', () => {
  isQuitting = true;
  if (watcherRestartTimer) {
    clearTimeout(watcherRestartTimer);
    watcherRestartTimer = null;
  }
  saveWindowState();
  if (reapplyTopTimer) clearInterval(reapplyTopTimer);
  if (notifProcess) {
    try {
      notifProcess.kill();
    } catch {}
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

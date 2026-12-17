const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  moveWindowBy: (dx, dy) => ipcRenderer.send('move-window-by', { dx, dy }),
  resizeWindowTo: (width, height) => ipcRenderer.send('resize-window-to', { width, height }),
  setAlwaysOnTop: (enabled) => ipcRenderer.send('set-always-on-top', enabled),
  setClickThrough: (locked) => ipcRenderer.send('set-click-through', locked),
  setMousePassThrough: (ignore) => ipcRenderer.send('set-mouse-pass-through', ignore),
  setAutoLaunch: (enabled) => ipcRenderer.send('set-auto-launch', enabled),
  minimizeToTray: () => ipcRenderer.send('minimize-to-tray'),
  restoreFromTray: () => ipcRenderer.send('restore-from-tray'),
  openNotificationSettings: () => ipcRenderer.send('open-notification-settings'),
  saveFile: (name, dataBase64) => ipcRenderer.invoke('save-file', { name, dataBase64 }),
  onClickThroughChanged: (cb) => {
    const handler = (_event, locked) => cb(locked);
    ipcRenderer.on('click-through-changed', handler);
    return () => ipcRenderer.removeListener('click-through-changed', handler);
  },
  onWindowsNotification: (cb) => {
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on('win-notification', handler);
    return () => ipcRenderer.removeListener('win-notification', handler);
  },
  onNotificationAccessStatus: (cb) => {
    const handler = (_event, status) => cb(status);
    ipcRenderer.on('win-notification-status', handler);
    return () => ipcRenderer.removeListener('win-notification-status', handler);
  },
});

export interface ElectronAPI {
  isElectron: boolean;
  moveWindowBy: (dx: number, dy: number) => void;
  resizeWindowTo: (width: number, height: number) => void;
  setAlwaysOnTop: (enabled: boolean) => void;
  setClickThrough?: (locked: boolean) => void;
  setMousePassThrough?: (ignore: boolean) => void;
  setAutoLaunch: (enabled: boolean) => void;
  minimizeToTray: () => void;
  restoreFromTray: () => void;
  openNotificationSettings?: () => void;
  saveFile: (name: string, dataBase64: string) => Promise<boolean>;
  onClickThroughChanged?: (cb: (locked: boolean) => void) => () => void;
  onWindowsNotification: (
    cb: (notif: { id: string; appName: string; title: string; body: string; timestamp: number }) => void,
  ) => () => void;
  onNotificationAccessStatus?: (cb: (status: string) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export function getElectronAPI(): ElectronAPI | null {
  if (typeof window === 'undefined') return null;
  return window.electronAPI ?? null;
}

export function triggerBrowserFileDownload(
  name: string,
  dataBase64: string,
  mimeType: string = 'application/octet-stream',
) {
  const link = document.createElement('a');
  link.href = `data:${mimeType};base64,${dataBase64}`;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

import type {
  LocalNotification,
  PairingConfig,
  QueuedOutgoingGift,
  SharedGift,
  TurnServerSettings,
  WidgetSettings,
} from '../types/voxelTree';

const KEYS = {
  pairing: 'voxeltree.pairing.v1',
  notifications: 'voxeltree.notifications.v1',
  incomingGifts: 'voxeltree.incomingGifts.v1',
  outgoingQueue: 'voxeltree.outgoingQueue.v1',
  settings: 'voxeltree.settings.v1',
  turnServers: 'voxeltree.turnServers.v1',
} as const;

const IDB_NAME = 'voxeltree-db';
const IDB_STORE = 'kv';
let outgoingQueueWrite = Promise.resolve();
let incomingGiftsWrite = Promise.resolve();

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSetRequired<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  if (!db) throw new Error('IndexedDB is unavailable; cannot safely persist received files.');

  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed.'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB write was aborted.'));
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function lsGet<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function lsSet<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors on large files (IndexedDB handles full payloads)
  }
}

export function loadPairingConfig(): PairingConfig | null {
  return lsGet<PairingConfig | null>(KEYS.pairing, null);
}

export function loadTurnServerSettings(): TurnServerSettings | null {
  const saved = lsGet<TurnServerSettings | null>(KEYS.turnServers, null);
  if (!saved || !Array.isArray(saved.urls)) return null;

  const urls = saved.urls
    .filter((url): url is string => typeof url === 'string')
    .map((url) => url.trim())
    .filter((url) => /^turns?:/i.test(url));

  if (!urls.length || typeof saved.username !== 'string' ||
      typeof saved.credential !== 'string' || !saved.username.trim() ||
      !saved.credential.trim()) {
    return null;
  }

  return { urls, username: saved.username.trim(), credential: saved.credential };
}

export function saveTurnServerSettings(settings: TurnServerSettings | null): void {
  if (!settings) {
    try {
      localStorage.removeItem(KEYS.turnServers);
    } catch {}
    return;
  }
  lsSet(KEYS.turnServers, settings);
}

export function savePairingConfig(config: PairingConfig | null): void {
  if (!config) {
    try {
      localStorage.removeItem(KEYS.pairing);
    } catch {}
    return;
  }
  lsSet(KEYS.pairing, config);
}

export function loadNotifications(): LocalNotification[] {
  return lsGet<LocalNotification[]>(KEYS.notifications, []);
}

export function saveNotifications(items: LocalNotification[]): void {
  lsSet(KEYS.notifications, items);
}

export function getDefaultWidgetSettings(): WidgetSettings {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  const size = vw < 640 ? 300 : 420;
  return {
    x: Math.max(16, Math.round((vw - size) / 2)),
    y: Math.max(16, Math.round((vh - size) / 2) - 24),
    size,
    collapsed: false,
    alwaysOnTop: true,
    muted: false,
    autoRotate: true,
    autoLaunch: true,
    previewBackdrop: 'dark',
  };
}

export function loadWidgetSettings(): WidgetSettings {
  const defaults = getDefaultWidgetSettings();
  const saved = lsGet<Partial<WidgetSettings>>(KEYS.settings, {});
  return { ...defaults, ...saved };
}

export function saveWidgetSettings(settings: WidgetSettings): void {
  lsSet(KEYS.settings, settings);
}

export async function loadIncomingGifts(): Promise<SharedGift[]> {
  const fromIdb = await idbGet<SharedGift[]>(KEYS.incomingGifts);
  if (fromIdb && Array.isArray(fromIdb)) return fromIdb;
  return lsGet<SharedGift[]>(KEYS.incomingGifts, []);
}

export function saveIncomingGifts(gifts: SharedGift[]): Promise<void> {
  const localSnapshot = gifts.map((gift) => ({
    ...gift,
    // Keep localStorage lightweight if binary data is large.
    dataBase64: gift.dataBase64 && gift.dataBase64.length > 100000 ? undefined : gift.dataBase64,
  }));

  incomingGiftsWrite = incomingGiftsWrite.catch(() => undefined).then(async () => {
    // The sender receives its final ACK only after this IndexedDB write succeeds.
    await idbSetRequired(KEYS.incomingGifts, gifts);
    lsSet(KEYS.incomingGifts, localSnapshot);
  });
  return incomingGiftsWrite;
}

export async function loadOutgoingQueue(): Promise<QueuedOutgoingGift[]> {
  const fromIdb = await idbGet<QueuedOutgoingGift[]>(KEYS.outgoingQueue);
  if (fromIdb && Array.isArray(fromIdb)) return fromIdb;
  return lsGet<QueuedOutgoingGift[]>(KEYS.outgoingQueue, []);
}

export function saveOutgoingQueue(queue: QueuedOutgoingGift[]): Promise<void> {
  const localSnapshot = queue.map((item) => ({
    ...item,
    gift: {
      ...item.gift,
      dataBase64:
        item.gift.dataBase64 && item.gift.dataBase64.length > 100000
          ? undefined
          : item.gift.dataBase64,
    },
  }));

  outgoingQueueWrite = outgoingQueueWrite.then(async () => {
    await idbSet(KEYS.outgoingQueue, queue);
    lsSet(KEYS.outgoingQueue, localSnapshot);
  });
  return outgoingQueueWrite;
}

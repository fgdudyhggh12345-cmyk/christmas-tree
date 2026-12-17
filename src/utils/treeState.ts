import type {
  LocalNotification,
  QueuedOutgoingGift,
  SharedGift,
} from '../types/voxelTree';

export const ORNAMENT_COLORS = [
  '#E11D48', // festive red
  '#2563EB', // cobalt blue
  '#F59E0B', // warm gold
  '#DB2777', // berry magenta
  '#FEF08A', // glowing lantern cream
  '#10B981', // emerald jewel
] as const;

export const GIFT_PALETTES = [
  { box: '#D92638', ribbon: '#FACC15', label: 'Crimson & Gold' },
  { box: '#2563EB', ribbon: '#F8FAFC', label: 'Cobalt & Snow' },
  { box: '#7C3AED', ribbon: '#E9D5FF', label: 'Plum & Lavender' },
  { box: '#EAB308', ribbon: '#FEF9C3', label: 'Amber & Cream' },
  { box: '#059669', ribbon: '#FDE047', label: 'Pine & Gold' },
] as const;

export const MAX_ORNAMENT_SLOTS = 24;
export const MAX_GIFT_SLOTS = 12;

export function pickNextAvailableSlot(
  usedSlots: number[],
  maxSlots: number,
  seedOffset: number = 0,
): number {
  const used = new Set(usedSlots);
  for (let i = 0; i < maxSlots; i++) {
    const candidate = (i + seedOffset) % maxSlots;
    if (!used.has(candidate)) return candidate;
  }
  return seedOffset % maxSlots;
}

export function addNotificationOrnament(
  existing: LocalNotification[],
  input: {
    id: string;
    appName: string;
    title: string;
    body: string;
    timestamp?: number;
  },
): LocalNotification[] {
  if (existing.some((n) => n.id === input.id)) {
    return existing;
  }
  const slotIndex = pickNextAvailableSlot(
    existing.map((n) => n.slotIndex),
    MAX_ORNAMENT_SLOTS,
    existing.length,
  );
  const colorHex = ORNAMENT_COLORS[existing.length % ORNAMENT_COLORS.length];
  const next: LocalNotification = {
    id: input.id,
    appName: input.appName || 'Windows',
    title: input.title || 'New Notification',
    body: input.body || '',
    timestamp: input.timestamp ?? Date.now(),
    colorHex,
    slotIndex,
  };
  return [next, ...existing];
}

export function dismissNotificationOrnament(
  existing: LocalNotification[],
  id: string,
): LocalNotification[] {
  return existing.filter((n) => n.id !== id);
}

export function createOutgoingGift(
  input: {
    id: string;
    kind: 'link' | 'file';
    name: string;
    url?: string;
    mimeType?: string;
    size?: number;
    dataBase64?: string;
    createdAt?: number;
  },
  existingCount: number = 0,
): SharedGift {
  return {
    id: input.id,
    kind: input.kind,
    name: input.name,
    url: input.url,
    mimeType: input.mimeType,
    size: input.size,
    dataBase64: input.dataBase64,
    createdAt: input.createdAt ?? Date.now(),
    colorIndex: existingCount % GIFT_PALETTES.length,
    slotIndex: existingCount % MAX_GIFT_SLOTS,
  };
}

export function receiveIncomingGift(
  pile: SharedGift[],
  incoming: Omit<SharedGift, 'slotIndex'>,
): SharedGift[] {
  if (pile.some((g) => g.id === incoming.id)) {
    return pile;
  }
  const slotIndex = pickNextAvailableSlot(
    pile.map((g) => g.slotIndex),
    MAX_GIFT_SLOTS,
    pile.length,
  );
  const placed: SharedGift = {
    ...incoming,
    slotIndex,
  };
  return [...pile, placed];
}

export function unwrapGiftFromPile(
  pile: SharedGift[],
  giftId: string,
): { unwrapped: SharedGift | null; nextPile: SharedGift[] } {
  const target = pile.find((g) => g.id === giftId) ?? null;
  if (!target) return { unwrapped: null, nextPile: pile };
  return {
    unwrapped: target,
    nextPile: pile.filter((g) => g.id !== giftId),
  };
}

export function enqueueGiftForDelivery(
  queue: QueuedOutgoingGift[],
  gift: SharedGift,
): QueuedOutgoingGift[] {
  if (queue.some((q) => q.id === gift.id)) return queue;
  return [
    ...queue,
    {
      id: gift.id,
      gift,
      status: 'queued',
      attempts: 0,
      createdAt: gift.createdAt,
    },
  ];
}

export function markGiftSending(
  queue: QueuedOutgoingGift[],
  giftId: string,
  now: number = Date.now(),
): QueuedOutgoingGift[] {
  return queue.map((q) =>
    q.id === giftId
      ? { ...q, status: 'sending', attempts: q.attempts + 1, lastAttemptAt: now, error: undefined }
      : q,
  );
}

export function markGiftDelivered(
  queue: QueuedOutgoingGift[],
  giftId: string,
): QueuedOutgoingGift[] {
  return queue.map((q) =>
    q.id === giftId ? { ...q, status: 'delivered', error: undefined } : q,
  );
}

export function markGiftQueuedRetry(
  queue: QueuedOutgoingGift[],
  giftId: string,
  error?: string,
): QueuedOutgoingGift[] {
  return queue.map((q) =>
    q.id === giftId ? { ...q, status: 'queued', error } : q,
  );
}

export function requeueInterruptedGifts(queue: QueuedOutgoingGift[]): QueuedOutgoingGift[] {
  return queue.map((item) => item.status === 'sending'
    ? { ...item, status: 'queued', error: 'Transfer interrupted. It will retry when connected.' }
    : item);
}

export function removePendingOutgoingGift(queue: QueuedOutgoingGift[], giftId: string): QueuedOutgoingGift[] {
  return queue.filter((item) => item.id !== giftId || item.status === 'delivered');
}

export function clearPendingOutgoingGifts(queue: QueuedOutgoingGift[]): QueuedOutgoingGift[] {
  return queue.filter((item) => item.status === 'delivered');
}

export function getPendingQueueCount(queue: QueuedOutgoingGift[]): number {
  return queue.filter((q) => q.status === 'queued' || q.status === 'sending').length;
}

export function isValidShareableUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(
      /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`,
    );
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.hostname.includes('.')
    );
  } catch {
    return false;
  }
}

export function normalizeShareableUrl(raw: string): string {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function clampWidgetScaleSize(size: number): number {
  return Math.max(220, Math.min(620, Math.round(size)));
}

export function clampWidgetPosition(
  x: number,
  y: number,
  size: number,
  viewportWidth: number,
  viewportHeight: number,
): { x: number; y: number } {
  const margin = 12;
  const maxX = Math.max(margin, viewportWidth - size - margin);
  const maxY = Math.max(margin, viewportHeight - size - margin);
  return {
    x: Math.max(margin, Math.min(maxX, Math.round(x))),
    y: Math.max(margin, Math.min(maxY, Math.round(y))),
  };
}

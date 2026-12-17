import type { PairingConfig, PairingRole } from '../types/voxelTree';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(randomFn: () => number = Math.random): string {
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    const idx = Math.floor(randomFn() * CODE_CHARS.length);
    suffix += CODE_CHARS[Math.min(idx, CODE_CHARS.length - 1)];
  }
  return `XMAS-${suffix}`;
}

export function normalizeRoomCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!cleaned) return '';
  if (!cleaned.includes('-') && /^[A-Z0-9]{4}$/.test(cleaned)) {
    return `XMAS-${cleaned}`;
  }
  return cleaned;
}

export function isValidRoomCode(code: string): boolean {
  const normalized = normalizeRoomCode(code);
  return /^[A-Z0-9]{2,8}-[A-Z0-9]{3,8}$/.test(normalized);
}

export function derivePeerIds(
  roomCode: string,
  role: PairingRole,
): { selfId: string; remoteId: string } {
  const normalized = normalizeRoomCode(roomCode).replace(/[^A-Z0-9]/g, '').toLowerCase();
  const hostId = `vxtree-v1-${normalized}-host`;
  const guestId = `vxtree-v1-${normalized}-guest`;
  return role === 'host'
    ? { selfId: hostId, remoteId: guestId }
    : { selfId: guestId, remoteId: hostId };
}

export function createPairingConfig(
  roomCode: string,
  role: PairingRole,
  now: number = Date.now(),
): PairingConfig {
  const normalized = normalizeRoomCode(roomCode);
  if (!isValidRoomCode(normalized)) {
    throw new Error(`Invalid room code: ${roomCode}`);
  }
  const { selfId, remoteId } = derivePeerIds(normalized, role);
  return {
    roomCode: normalized,
    role,
    selfId,
    remoteId,
    createdAt: now,
  };
}

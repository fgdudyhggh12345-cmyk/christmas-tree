export type PairingRole = 'host' | 'guest';

export interface TurnServerSettings {
  urls: string[];
  username: string;
  credential: string;
}

export interface PairingConfig {
  roomCode: string;
  role: PairingRole;
  selfId: string;
  remoteId: string;
  createdAt: number;
}

export type ConnectionStatus =
  | 'unpaired'
  | 'connecting'
  | 'online'
  | 'friend-offline'
  | 'error';

export interface LocalNotification {
  id: string;
  appName: string;
  title: string;
  body: string;
  timestamp: number;
  colorHex: string;
  slotIndex: number;
}

export interface SharedGift {
  id: string;
  kind: 'link' | 'file';
  name: string;
  url?: string;
  mimeType?: string;
  size?: number;
  dataBase64?: string;
  createdAt: number;
  colorIndex: number;
  slotIndex: number;
}

export interface QueuedOutgoingGift {
  id: string;
  gift: SharedGift;
  status: 'queued' | 'sending' | 'delivered' | 'failed';
  attempts: number;
  createdAt: number;
  lastAttemptAt?: number;
  error?: string;
}

export type PreviewBackdrop = 'dark' | 'light' | 'transparent';

export interface WidgetSettings {
  x: number;
  y: number;
  size: number;
  collapsed: boolean;
  alwaysOnTop: boolean;
  muted: boolean;
  autoRotate: boolean;
  autoLaunch: boolean;
  previewBackdrop: PreviewBackdrop;
}

export type P2PWireMessage =
  | { type: 'hello'; roomCode: string; timestamp: number }
  | { type: 'gift-meta'; giftId: string; kind: 'link' | 'file'; name: string; url?: string; mimeType?: string; size?: number; totalChunks: number; colorIndex: number; createdAt: number }
  | { type: 'gift-chunk'; giftId: string; index: number; data: string }
  | { type: 'gift-chunk-ack'; giftId: string; index: number }
  | { type: 'gift-end'; giftId: string }
  | { type: 'gift-cancel'; giftId: string }
  | { type: 'gift-ack'; giftId: string };

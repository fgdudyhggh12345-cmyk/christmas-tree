import Peer, { type DataConnection } from 'peerjs';
import type {
  ConnectionStatus,
  P2PWireMessage,
  PairingConfig,
  SharedGift,
  TurnServerSettings,
} from '../types/voxelTree';

const CHUNK_SIZE = 16384; // 16 KB safe WebRTC DataChannel chunk size
const CHUNK_WINDOW_SIZE = 8;
const MAX_TOTAL_CHUNKS = 1400;
const CHUNK_ACK_TIMEOUT_MS = 9000;
const GIFT_ACK_TIMEOUT_MS = 7000;
const MAX_COMPLETED_GIFTS = 500;

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export interface P2PHandlers {
  onStatusChange: (status: ConnectionStatus, detail?: string) => void;
  onGiftReceived: (gift: Omit<SharedGift, 'slotIndex'>) => void | Promise<void>;
  onGiftAck: (giftId: string) => void;
}

interface IncomingAssembly {
  meta: Extract<P2PWireMessage, { type: 'gift-meta' }>;
  chunks: Array<string | undefined>;
  receivedCount: number;
}

export class P2PService {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private bc: BroadcastChannel | null = null;
  private bcPeerOnline: boolean = false;
  private config: PairingConfig | null = null;
  private turnServerSettings: TurnServerSettings | null = null;
  private handlers: P2PHandlers;
  private reconnectTimer: number | null = null;
  private incomingAssemblies = new Map<string, IncomingAssembly>();
  private pendingChunkAcks = new Map<string, Set<number>>();
  private completedGiftAcks = new Set<string>();
  private completedIncoming = new Map<string, number>();
  private processingIncoming = new Map<string, Promise<void>>();
  private cancelledGiftIds = new Set<string>();
  private destroyed = false;

  constructor(handlers: P2PHandlers) {
    this.handlers = handlers;
  }

  public updateHandlers(handlers: P2PHandlers) {
    this.handlers = handlers;
  }

  public setTurnServerSettings(settings: TurnServerSettings | null) {
    this.turnServerSettings = settings;
    // ICE servers are captured when PeerJS creates the RTCPeerConnection.
    // Re-create the peer so updated TURN credentials take effect immediately.
    if (this.config) this.connect(this.config);
  }

  public connect(config: PairingConfig | null) {
    this.disconnect();
    this.config = config;
    if (!config) {
      this.handlers.onStatusChange('unpaired');
      return;
    }

    this.handlers.onStatusChange('connecting', `Linking ${config.roomCode}...`);
    this.setupBroadcastBridge(config);
    this.setupPeer(config);
  }

  private setupBroadcastBridge(config: PairingConfig) {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      const channelName = `vxtree-local-${config.roomCode}`;
      this.bc = new BroadcastChannel(channelName);
      this.bc.onmessage = (ev: MessageEvent<{ from: string; msg: P2PWireMessage }>) => {
        if (!ev.data || ev.data.from !== config.remoteId) return;
        if (!this.bcPeerOnline) {
          this.bcPeerOnline = true;
          this.handlers.onStatusChange('online', 'Connected (Local P2P)');
          this.postBroadcast({ type: 'hello', roomCode: config.roomCode, timestamp: Date.now() });
        }
        void this.handleWireMessage(ev.data.msg, 'broadcast');
      };
      this.postBroadcast({ type: 'hello', roomCode: config.roomCode, timestamp: Date.now() });
    } catch {
      this.bc = null;
    }
  }

  private postBroadcast(msg: P2PWireMessage): boolean {
    if (!this.bc || !this.config) return false;
    try {
      this.bc.postMessage({ from: this.config.selfId, msg });
      return true;
    } catch {
      return false;
    }
  }

  private setupPeer(config: PairingConfig) {
    try {
      this.peer = new Peer(config.selfId, {
        host: '0.peerjs.com',
        port: 443,
        path: '/',
        secure: true,
        config: {
          iceServers: [
            ...ICE_SERVERS,
            ...(this.turnServerSettings
              ? [{
                  urls: this.turnServerSettings.urls,
                  username: this.turnServerSettings.username,
                  credential: this.turnServerSettings.credential,
                }]
              : []),
          ],
          iceCandidatePoolSize: 4,
        },
      });

      this.peer.on('open', () => {
        if (this.destroyed) return;
        if (!this.isConnected()) {
          this.handlers.onStatusChange('friend-offline', 'Waiting for friend');
        }
        this.dialRemote();
        this.startReconnectLoop();
      });

      this.peer.on('connection', (incomingConn) => {
        if (this.destroyed) return;
        // Only accept the exact peer ID derived from this pairing code and role.
        if (incomingConn.peer !== config.remoteId) {
          incomingConn.close();
          return;
        }
        this.attachConnection(incomingConn);
      });

      this.peer.on('error', (err) => {
        if (this.destroyed) return;
        const type = (err as { type?: string })?.type || '';
        if (type === 'peer-unavailable') {
          if (!this.isConnected()) {
            this.handlers.onStatusChange('friend-offline', 'Friend is offline');
          }
          return;
        }
        if (type === 'unavailable-id') {
          this.handlers.onStatusChange(
            'error',
            'Room slot already active elsewhere',
          );
          return;
        }
        if (!this.isConnected()) {
          this.handlers.onStatusChange('friend-offline', 'Reconnecting...');
        }
      });

      this.peer.on('disconnected', () => {
        if (this.destroyed || !this.peer) return;
        window.setTimeout(() => {
          if (!this.destroyed && this.peer && !this.peer.destroyed && this.peer.disconnected) {
            try {
              this.peer.reconnect();
            } catch {}
          }
        }, 3000);
      });
    } catch {
      if (!this.bcPeerOnline) {
        this.handlers.onStatusChange('friend-offline', 'Offline mode (queued)');
      }
    }
  }

  private dialRemote() {
    // Host initiates; guest only accepts. Avoid simultaneous duplicate channels.
    if (!this.config || this.config.role !== 'host') return;
    if (!this.peer || this.peer.destroyed || this.peer.disconnected) {
      return;
    }
    if (this.isWebRtcUsable(this.conn)) return;
    if (this.conn) {
      try { this.conn.close(); } catch {}
      this.conn = null;
    }
    try {
      const outgoing = this.peer.connect(this.config.remoteId, {
        reliable: true,
        serialization: 'json',
      });
      this.attachConnection(outgoing);
    } catch {
      // Wait for next retry
    }
  }

  private isWebRtcUsable(connection: DataConnection | null): boolean {
    if (!connection?.open) return false;
    const state = connection.peerConnection?.connectionState;
    return state !== 'disconnected' && state !== 'failed' && state !== 'closed';
  }

  private attachConnection(connection: DataConnection) {
    if (this.conn && this.conn !== connection) {
      if (this.isWebRtcUsable(this.conn)) {
        connection.close();
        return;
      }
      try { this.conn.close(); } catch {}
      this.conn = null;
    }
    this.conn = connection;

    let peerConnection: RTCPeerConnection | null = null;
    let disconnectTimer: number | null = null;
    const clearDisconnectTimer = () => {
      if (disconnectTimer !== null) {
        window.clearTimeout(disconnectTimer);
        disconnectTimer = null;
      }
    };
    let handleIceStateChange: () => void = () => {};
    const stopWatchingIce = () => {
      clearDisconnectTimer();
      peerConnection?.removeEventListener('connectionstatechange', handleIceStateChange);
      peerConnection = null;
    };
    handleIceStateChange = () => {
      if (!peerConnection) return;
      const state = peerConnection.connectionState;
      if (state === 'connected') {
        clearDisconnectTimer();
        return;
      }
      if (state === 'failed' || state === 'closed') {
        clearDisconnectTimer();
        connection.close();
        return;
      }
      if (state === 'disconnected' && disconnectTimer === null) {
        // Brief Wi-Fi/mobile handoffs often recover by themselves. Give ICE
        // time to heal, then close the stale channel so the host can redial.
        disconnectTimer = window.setTimeout(() => {
          disconnectTimer = null;
          if (this.conn === connection &&
              peerConnection?.connectionState === 'disconnected') {
            connection.close();
          }
        }, 12000);
      }
    };

    connection.on('open', () => {
      if (this.destroyed || !this.config) return;
      peerConnection = connection.peerConnection || null;
      peerConnection?.addEventListener('connectionstatechange', handleIceStateChange);
      handleIceStateChange();
      this.handlers.onStatusChange('online', 'Connected P2P');
      connection.send({
        type: 'hello',
        roomCode: this.config.roomCode,
        timestamp: Date.now(),
      } satisfies P2PWireMessage);
    });

    connection.on('data', (raw) => {
      if (this.destroyed || !raw || typeof raw !== 'object') return;
      void this.handleWireMessage(raw as P2PWireMessage, 'webrtc');
    });

    connection.on('close', () => {
      stopWatchingIce();
      if (this.conn === connection) {
        this.conn = null;
      }
      if (!this.destroyed && !this.bcPeerOnline && this.config) {
        this.handlers.onStatusChange('friend-offline', 'Connection interrupted. Reconnecting...');
      }
    });

    connection.on('error', () => {
      stopWatchingIce();
      if (this.conn === connection) {
        this.conn = null;
      }
      if (!this.destroyed && !this.bcPeerOnline && this.config) {
        this.handlers.onStatusChange('friend-offline', 'Waiting for friend');
      }
    });
  }

  private startReconnectLoop() {
    if (this.reconnectTimer !== null) {
      window.clearInterval(this.reconnectTimer);
    }
    this.reconnectTimer = window.setInterval(() => {
      if (this.destroyed || !this.config) return;
      if (!this.isWebRtcUsable(this.conn)) {
        this.dialRemote();
      }
    }, 9000);
  }

  private sendWire(msg: P2PWireMessage, prefer?: 'webrtc' | 'broadcast'): boolean {
    if (prefer !== 'broadcast' && this.isWebRtcUsable(this.conn)) {
      try {
        this.conn.send(msg);
        return true;
      } catch {
        if (prefer === 'webrtc') return false;
      }
    }
    if (prefer !== 'webrtc' && this.bcPeerOnline && this.bc) {
      return this.postBroadcast(msg);
    }
    return false;
  }

  private async handleWireMessage(msg: P2PWireMessage, via: 'webrtc' | 'broadcast'): Promise<void> {
    if (msg.type === 'hello') {
      this.handlers.onStatusChange('online', via === 'webrtc' ? 'Connected P2P' : 'Connected (Local P2P)');
      return;
    }
    if (msg.type === 'gift-ack') {
      if (this.pendingChunkAcks.has(msg.giftId)) {
        this.completedGiftAcks.add(msg.giftId);
        this.handlers.onGiftAck(msg.giftId);
      }
      return;
    }
    if (msg.type === 'gift-chunk-ack') {
      this.pendingChunkAcks.get(msg.giftId)?.add(msg.index);
      return;
    }
    if (msg.type === 'gift-cancel') {
      this.incomingAssemblies.delete(msg.giftId);
      return;
    }
    if (msg.type === 'gift-meta') {
      if (!Number.isInteger(msg.totalChunks) || msg.totalChunks < 0 || msg.totalChunks > MAX_TOTAL_CHUNKS) return;
      if (!this.completedIncoming.has(msg.giftId)) {
        this.incomingAssemblies.set(msg.giftId, { meta: msg, chunks: new Array(msg.totalChunks), receivedCount: 0 });
      }
      return;
    }
    if (msg.type === 'gift-chunk') {
      if (this.completedIncoming.has(msg.giftId)) {
        this.sendWire({ type: 'gift-chunk-ack', giftId: msg.giftId, index: msg.index }, via);
        return;
      }
      const assembly = this.incomingAssemblies.get(msg.giftId);
      if (!assembly || !Number.isInteger(msg.index) || msg.index < 0 ||
          msg.index >= assembly.meta.totalChunks || typeof msg.data !== 'string' || msg.data.length > CHUNK_SIZE) return;
      if (assembly.chunks[msg.index] === undefined) assembly.receivedCount++;
      assembly.chunks[msg.index] = msg.data;
      // ACK duplicates too, allowing safe resend when an ACK itself is lost.
      this.sendWire({ type: 'gift-chunk-ack', giftId: msg.giftId, index: msg.index }, via);
      return;
    }
    if (msg.type === 'gift-end') {
      if (this.completedIncoming.has(msg.giftId)) {
        this.sendWire({ type: 'gift-ack', giftId: msg.giftId }, via);
        return;
      }

      // Multiple transports or sender retries may deliver gift-end more than once.
      // Await one shared persistence operation and ACK only after it succeeds.
      const currentProcessing = this.processingIncoming.get(msg.giftId);
      if (currentProcessing) {
        try {
          await currentProcessing;
          this.sendWire({ type: 'gift-ack', giftId: msg.giftId }, via);
        } catch {
          // No ACK: the sender will retry after its timeout.
        }
        return;
      }

      const assembly = this.incomingAssemblies.get(msg.giftId);
      if (!assembly || assembly.receivedCount !== assembly.meta.totalChunks ||
          assembly.chunks.some((chunk) => typeof chunk !== 'string')) return;

      const { meta, chunks } = assembly;
      const gift: Omit<SharedGift, 'slotIndex'> = {
        id: meta.giftId, kind: meta.kind, name: meta.name, url: meta.url,
        mimeType: meta.mimeType, size: meta.size,
        dataBase64: chunks.join('') || undefined,
        createdAt: meta.createdAt, colorIndex: meta.colorIndex,
      };

      const persistAndPublish = Promise.resolve().then(() => this.handlers.onGiftReceived(gift));
      this.processingIncoming.set(msg.giftId, persistAndPublish);
      try {
        await persistAndPublish;
        // Acknowledge only after the receiving app commits the complete gift.
        this.completedIncoming.set(msg.giftId, Date.now());
        while (this.completedIncoming.size > MAX_COMPLETED_GIFTS) {
          const oldestId = this.completedIncoming.keys().next().value;
          if (oldestId === undefined) break;
          this.completedIncoming.delete(oldestId);
        }
        this.incomingAssemblies.delete(msg.giftId);
        this.sendWire({ type: 'gift-ack', giftId: meta.giftId }, via);
      } catch {
        // Keep assembled chunks so a retry can attempt persistence again.
      } finally {
        this.processingIncoming.delete(msg.giftId);
      }
    }
  }

  public isConnected(): boolean {
    return this.isWebRtcUsable(this.conn) || this.bcPeerOnline;
  }

  private async waitForChunkAcks(giftId: string, indexes: number[], timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (this.destroyed || this.cancelledGiftIds.has(giftId) || !this.isConnected()) return false;
      const acked = this.pendingChunkAcks.get(giftId);
      if (indexes.every((index) => acked?.has(index))) return true;
      await new Promise((resolve) => window.setTimeout(resolve, 50));
    }
    const acked = this.pendingChunkAcks.get(giftId);
    return indexes.every((index) => acked?.has(index));
  }

  private async waitForGiftAck(giftId: string, timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (this.completedGiftAcks.has(giftId)) return true;
      if (this.destroyed || this.cancelledGiftIds.has(giftId) || !this.isConnected()) return false;
      await new Promise((resolve) => window.setTimeout(resolve, 100));
    }
    return this.completedGiftAcks.has(giftId);
  }

  public async sendGift(gift: SharedGift): Promise<boolean> {
    if (!this.isConnected()) return false;
    const payload = gift.dataBase64 || '';
    const totalChunks = payload ? Math.ceil(payload.length / CHUNK_SIZE) : 0;
    if (totalChunks > MAX_TOTAL_CHUNKS) return false;
    this.cancelledGiftIds.delete(gift.id);
    this.completedGiftAcks.delete(gift.id);
    this.pendingChunkAcks.set(gift.id, new Set<number>());

    try {
      if (!this.sendWire({
        type: 'gift-meta', giftId: gift.id, kind: gift.kind, name: gift.name,
        url: gift.url, mimeType: gift.mimeType, size: gift.size, totalChunks,
        colorIndex: gift.colorIndex, createdAt: gift.createdAt,
      })) return false;

      // Send bounded windows and wait until the receiving device confirms each chunk.
      for (let start = 0; start < totalChunks; start += CHUNK_WINDOW_SIZE) {
        const indexes = Array.from({ length: Math.min(CHUNK_WINDOW_SIZE, totalChunks - start) },
          (_, offset) => start + offset);
        let acknowledged = false;
        for (let attempt = 0; attempt < 3 && !acknowledged; attempt++) {
          const acked = this.pendingChunkAcks.get(gift.id);
          for (const index of indexes) {
            if (acked?.has(index)) continue;
            if (this.destroyed || this.cancelledGiftIds.has(gift.id) || !this.isConnected()) return false;
            const data = payload.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE);
            if (!this.sendWire({ type: 'gift-chunk', giftId: gift.id, index, data })) return false;
          }
          acknowledged = await this.waitForChunkAcks(gift.id, indexes, CHUNK_ACK_TIMEOUT_MS);
        }
        if (!acknowledged) return false;
        await new Promise((resolve) => window.setTimeout(resolve, 8));
      }

      // Report success only after the receiving computer assembles the whole file.
      for (let attempt = 0; attempt < 3; attempt++) {
        if (this.destroyed || this.cancelledGiftIds.has(gift.id) || !this.isConnected()) return false;
        if (!this.sendWire({ type: 'gift-end', giftId: gift.id })) return false;
        if (await this.waitForGiftAck(gift.id, GIFT_ACK_TIMEOUT_MS)) return true;
      }
      return false;
    } finally {
      this.pendingChunkAcks.delete(gift.id);
      this.completedGiftAcks.delete(gift.id);
      this.cancelledGiftIds.delete(gift.id);
    }
  }

  public cancelGift(giftId: string) {
    if (this.pendingChunkAcks.has(giftId)) this.cancelledGiftIds.add(giftId);
    this.sendWire({ type: 'gift-cancel', giftId });
    this.incomingAssemblies.delete(giftId);
  }

  public disconnect() {
    if (this.reconnectTimer !== null) {
      window.clearInterval(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.incomingAssemblies.clear();
    this.pendingChunkAcks.clear();
    this.completedGiftAcks.clear();
    if (this.conn) {
      try {
        this.conn.close();
      } catch {}
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {}
      this.peer = null;
    }
    if (this.bc) {
      try {
        this.bc.close();
      } catch {}
      this.bc = null;
    }
    this.bcPeerOnline = false;
  }

  public destroy() {
    this.destroyed = true;
    this.disconnect();
  }
}

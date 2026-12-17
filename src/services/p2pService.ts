import Peer, { type DataConnection } from 'peerjs';
import type {
  ConnectionStatus,
  P2PWireMessage,
  PairingConfig,
  SharedGift,
} from '../types/voxelTree';

const CHUNK_SIZE = 16384; // 16 KB safe WebRTC DataChannel chunk size

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export interface P2PHandlers {
  onStatusChange: (status: ConnectionStatus, detail?: string) => void;
  onGiftReceived: (gift: Omit<SharedGift, 'slotIndex'>) => void;
  onGiftAck: (giftId: string) => void;
}

interface IncomingAssembly {
  meta: Extract<P2PWireMessage, { type: 'gift-meta' }>;
  chunks: string[];
  receivedCount: number;
}

export class P2PService {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private bc: BroadcastChannel | null = null;
  private bcPeerOnline: boolean = false;
  private config: PairingConfig | null = null;
  private handlers: P2PHandlers;
  private reconnectTimer: number | null = null;
  private incomingAssemblies = new Map<string, IncomingAssembly>();
  private destroyed = false;

  constructor(handlers: P2PHandlers) {
    this.handlers = handlers;
  }

  public updateHandlers(handlers: P2PHandlers) {
    this.handlers = handlers;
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
        if (!ev.data || ev.data.from === config.selfId) return;
        if (!this.bcPeerOnline) {
          this.bcPeerOnline = true;
          this.handlers.onStatusChange('online', 'Connected (Local P2P)');
          this.postBroadcast({ type: 'hello', roomCode: config.roomCode, timestamp: Date.now() });
        }
        this.handleWireMessage(ev.data.msg, 'broadcast');
      };
      this.postBroadcast({ type: 'hello', roomCode: config.roomCode, timestamp: Date.now() });
    } catch {
      this.bc = null;
    }
  }

  private postBroadcast(msg: P2PWireMessage) {
    if (!this.bc || !this.config) return;
    try {
      this.bc.postMessage({ from: this.config.selfId, msg });
    } catch {
      // Ignore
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
          iceServers: ICE_SERVERS,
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
        if (incomingConn.peer !== config.remoteId && incomingConn.peer) {
          // Only accept paired friend
          if (!incomingConn.peer.startsWith('vxtree-')) {
            incomingConn.close();
            return;
          }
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
    if (!this.peer || !this.config || this.peer.destroyed || this.peer.disconnected) {
      return;
    }
    if (this.conn && this.conn.open) return;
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

  private attachConnection(connection: DataConnection) {
    if (this.conn && this.conn !== connection && this.conn.open) {
      connection.close();
      return;
    }
    this.conn = connection;

    connection.on('open', () => {
      if (this.destroyed || !this.config) return;
      this.handlers.onStatusChange('online', 'Connected P2P');
      connection.send({
        type: 'hello',
        roomCode: this.config.roomCode,
        timestamp: Date.now(),
      } satisfies P2PWireMessage);
    });

    connection.on('data', (raw) => {
      if (this.destroyed || !raw || typeof raw !== 'object') return;
      this.handleWireMessage(raw as P2PWireMessage, 'webrtc');
    });

    connection.on('close', () => {
      if (this.conn === connection) {
        this.conn = null;
      }
      if (!this.destroyed && !this.bcPeerOnline && this.config) {
        this.handlers.onStatusChange('friend-offline', 'Friend is offline');
      }
    });

    connection.on('error', () => {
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
      if (!this.conn || !this.conn.open) {
        this.dialRemote();
      }
    }, 9000);
  }

  private sendWire(msg: P2PWireMessage, prefer?: 'webrtc' | 'broadcast'): boolean {
    if (prefer !== 'broadcast' && this.conn && this.conn.open) {
      try {
        this.conn.send(msg);
        return true;
      } catch {
        return false;
      }
    }
    if (this.bcPeerOnline && this.bc) {
      this.postBroadcast(msg);
      return true;
    }
    return false;
  }

  private handleWireMessage(msg: P2PWireMessage, via: 'webrtc' | 'broadcast') {
    if (msg.type === 'hello') {
      this.handlers.onStatusChange('online', via === 'webrtc' ? 'Connected P2P' : 'Connected (Local P2P)');
      return;
    }

    if (msg.type === 'gift-ack') {
      this.handlers.onGiftAck(msg.giftId);
      return;
    }

    if (msg.type === 'gift-meta') {
      this.incomingAssemblies.set(msg.giftId, {
        meta: msg,
        chunks: new Array(msg.totalChunks),
        receivedCount: 0,
      });
      return;
    }

    if (msg.type === 'gift-chunk') {
      const assembly = this.incomingAssemblies.get(msg.giftId);
      if (!assembly) return;
      if (assembly.chunks[msg.index] === undefined) {
        assembly.receivedCount++;
      }
      assembly.chunks[msg.index] = msg.data;
      return;
    }

    if (msg.type === 'gift-end') {
      const assembly = this.incomingAssemblies.get(msg.giftId);
      if (!assembly) return;
      this.incomingAssemblies.delete(msg.giftId);
      const { meta, chunks } = assembly;
      const joined = chunks.join('');
      const gift: Omit<SharedGift, 'slotIndex'> = {
        id: meta.giftId,
        kind: meta.kind,
        name: meta.name,
        url: meta.url,
        mimeType: meta.mimeType,
        size: meta.size,
        dataBase64: joined || undefined,
        createdAt: meta.createdAt,
        colorIndex: meta.colorIndex,
      };
      this.handlers.onGiftReceived(gift);
      this.sendWire({ type: 'gift-ack', giftId: meta.giftId }, via);
    }
  }

  public isConnected(): boolean {
    return Boolean((this.conn && this.conn.open) || this.bcPeerOnline);
  }

  public async sendGift(gift: SharedGift): Promise<boolean> {
    if (!this.isConnected()) return false;
    const payload = gift.dataBase64 || '';
    const totalChunks = payload ? Math.ceil(payload.length / CHUNK_SIZE) : 0;

    const okMeta = this.sendWire({
      type: 'gift-meta',
      giftId: gift.id,
      kind: gift.kind,
      name: gift.name,
      url: gift.url,
      mimeType: gift.mimeType,
      size: gift.size,
      totalChunks,
      colorIndex: gift.colorIndex,
      createdAt: gift.createdAt,
    });
    if (!okMeta) return false;

    for (let i = 0; i < totalChunks; i++) {
      const slice = payload.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      const okChunk = this.sendWire({
        type: 'gift-chunk',
        giftId: gift.id,
        index: i,
        data: slice,
      });
      if (!okChunk) return false;
      if (i % 8 === 7) {
        await new Promise((r) => window.setTimeout(r, 4));
      }
    }

    return this.sendWire({ type: 'gift-end', giftId: gift.id });
  }

  public disconnect() {
    if (this.reconnectTimer !== null) {
      window.clearInterval(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.incomingAssemblies.clear();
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

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Gift,
  GripHorizontal,
  Link2,
  Maximize2,
  Minimize2,
  Monitor,
  MousePointerClick,
  Pin,
  RotateCw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { DesktopPackageModal } from './components/DesktopPackageModal';
import { GiftPreviewModal } from './components/GiftPreviewModal';
import { GiftsPopover } from './components/GiftsPopover';
import { NotificationsPopover } from './components/NotificationsPopover';
import { PairingPopover } from './components/PairingPopover';
import { VoxelTreeCanvas } from './components/VoxelTreeCanvas';
import { P2PService } from './services/p2pService';
import type {
  ConnectionStatus,
  LocalNotification,
  PairingConfig,
  QueuedOutgoingGift,
  SharedGift,
  TurnServerSettings,
  WidgetSettings,
} from './types/voxelTree';
import { fileToBase64, getElectronAPI, triggerBrowserFileDownload } from './utils/electronBridge';
import { soundEngine } from './utils/sound';
import {
  loadIncomingGifts,
  loadNotifications,
  loadOutgoingQueue,
  loadPairingConfig,
  loadTurnServerSettings,
  loadWidgetSettings,
  saveIncomingGifts,
  saveNotifications,
  saveOutgoingQueue,
  savePairingConfig,
  saveTurnServerSettings,
  saveWidgetSettings,
} from './utils/storage';
import {
  addNotificationOrnament,
  clampWidgetPosition,
  clampWidgetScaleSize,
  createOutgoingGift,
  dismissNotificationOrnament,
  enqueueGiftForDelivery,
  clearPendingOutgoingGifts,
  removePendingOutgoingGift,
  requeueInterruptedGifts,
  getPendingQueueCount,
  isValidShareableUrl,
  markGiftDelivered,
  markGiftQueuedRetry,
  markGiftSending,
  normalizeShareableUrl,
  receiveIncomingGift,
} from './utils/treeState';

type ActivePanel = 'pairing' | 'notifications' | 'gifts' | 'settings' | 'package' | null;

const SAMPLE_NOTIFICATIONS = [
  {
    appName: 'Telegram',
    title: 'Samira sent a message',
    body: 'Just dropped the winter playlist link under your tree — let me know if it opened!',
  },
  {
    appName: 'Instagram',
    title: 'alex_voxels mentioned you',
    body: 'Tagged you in a story: "Desk setup looking extra festive tonight."',
  },
  {
    appName: 'Mail',
    title: 'Holiday Dinner Tonight',
    body: '7:30 PM at Maple Street Bistro — table is booked under Maya.',
  },
  {
    appName: 'Discord',
    title: 'Secret Santa Squad',
    body: 'Voice call starting in #lounge whenever everyone is online.',
  },
];

const SEEDED_KEY = 'voxeltree.seeded.v1';

export default function App() {
  const electron = useMemo(() => getElectronAPI(), []);
  const isElectron = Boolean(electron?.isElectron);

  const [settings, setSettings] = useState<WidgetSettings>(() => loadWidgetSettings());
  const [pairing, setPairing] = useState<PairingConfig | null>(() => loadPairingConfig());
  const [turnServerSettings, setTurnServerSettings] = useState<TurnServerSettings | null>(
    () => loadTurnServerSettings(),
  );
  const [connStatus, setConnStatus] = useState<ConnectionStatus>(() =>
    loadPairingConfig() ? 'connecting' : 'unpaired',
  );
  const [connDetail, setConnDetail] = useState<string>('');

  const [notifications, setNotifications] = useState<LocalNotification[]>(() => {
    const existing = loadNotifications();
    if (existing.length > 0) return existing;
    try {
      if (!localStorage.getItem(SEEDED_KEY)) {
        localStorage.setItem(SEEDED_KEY, '1');
        let seeded: LocalNotification[] = [];
        seeded = addNotificationOrnament(seeded, {
          id: 'welcome-ornament-1',
          appName: 'Windows',
          title: 'Private Notification Ornaments',
          body: 'Local notifications pop onto your tree as glowing ornaments.',
          timestamp: Date.now(),
        });
        seeded = addNotificationOrnament(seeded, {
          id: 'welcome-ornament-2',
          appName: 'Mail',
          title: 'Holiday Wishes',
          body: 'Click any ornament or open Ornaments to view & clear.',
          timestamp: Date.now() - 60000,
        });
        saveNotifications(seeded);
        return seeded;
      }
    } catch {}
    return existing;
  });

  const [incomingGifts, setIncomingGifts] = useState<SharedGift[]>([]);
  const [incomingGiftsHydrated, setIncomingGiftsHydrated] = useState(false);
  const [outgoingQueue, setOutgoingQueue] = useState<QueuedOutgoingGift[]>([]);
  const [outgoingQueueHydrated, setOutgoingQueueHydrated] = useState(false);
  const [activePanel, setActivePanel] = useState<ActivePanel>(null);
  const [toolbarVisible, setToolbarVisible] = useState(true);
  const [highlightedNotifId, setHighlightedNotifId] = useState<string | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{ kind: 'ornament' | 'gift'; id: string } | null>(
    null,
  );
  const [isDragOver, setIsDragOver] = useState(false);
  const [sendBurstTick, setSendBurstTick] = useState(0);
  const [previewGift, setPreviewGift] = useState<SharedGift | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [clickThroughLocked, setClickThroughLocked] = useState(false);
  const [notifAccessStatus, setNotifAccessStatus] = useState<string>('unknown');

  const p2pRef = useRef<P2PService | null>(null);
  const incomingGiftsRef = useRef<SharedGift[]>(incomingGifts);
  const outgoingQueueRef = useRef<QueuedOutgoingGift[]>(outgoingQueue);
  const flushingRef = useRef(false);
  const flushRequestedRef = useRef(false);
  const flushOutgoingQueueRef = useRef<() => void>(() => undefined);
  const sampleIdxRef = useRef(0);

  const updateIncomingGifts = useCallback((update: (current: SharedGift[]) => SharedGift[]) => {
    const nextGifts = update(incomingGiftsRef.current);
    incomingGiftsRef.current = nextGifts;
    setIncomingGifts(nextGifts);
    return nextGifts;
  }, []);

  const updateOutgoingQueue = useCallback((update: (current: QueuedOutgoingGift[]) => QueuedOutgoingGift[]) => {
    const nextQueue = update(outgoingQueueRef.current);
    outgoingQueueRef.current = nextQueue;
    setOutgoingQueue(nextQueue);
  }, []);

  const flushOutgoingQueue = useCallback(async () => {
    const svc = p2pRef.current;
    if (!svc || !svc.isConnected()) return;
    if (flushingRef.current) {
      // A reconnect can happen while the previous send is still unwinding.
      // Remember the request so it is not lost when that send releases the lock.
      flushRequestedRef.current = true;
      return;
    }
    flushingRef.current = true;
    try {
      // Read from the live queue each iteration so new items added mid-transfer
      // are picked up by this sender without racing a second sender.
      while (svc.isConnected()) {
        const item = outgoingQueueRef.current.find((entry) => entry.status === 'queued');
        if (!item) break;
        updateOutgoingQueue((current) => markGiftSending(current, item.id));
        const sent = await svc.sendGift(item.gift);
        if (!sent) {
          updateOutgoingQueue((current) =>
            markGiftQueuedRetry(current, item.id, 'Transfer interrupted. Waiting to retry.'),
          );
          break;
        }
      }
    } finally {
      flushingRef.current = false;
      if (flushRequestedRef.current) {
        flushRequestedRef.current = false;
        // Re-run after the active sender has released its lock. This closes
        // the race where the online event arrived just before the old send exited.
        window.setTimeout(() => {
          if (p2pRef.current?.isConnected()) flushOutgoingQueueRef.current();
        }, 0);
      }
    }
  }, [updateOutgoingQueue]);
  flushOutgoingQueueRef.current = () => {
    void flushOutgoingQueue();
  };

  // Sync mute state with Web Audio engine
  useEffect(() => {
    soundEngine.setMuted(settings.muted);
  }, [settings.muted]);

  // Persist widget settings
  useEffect(() => {
    saveWidgetSettings(settings);
  }, [settings]);

  // Persist local notification ornaments
  useEffect(() => {
    saveNotifications(notifications);
  }, [notifications]);

  // Hydrate IndexedDB gift piles once on mount
  useEffect(() => {
    let alive = true;
    loadIncomingGifts().then((gifts) => {
      if (alive) {
        const liveGifts = incomingGiftsRef.current;
        const merged = [
          ...gifts,
          ...liveGifts.filter((liveGift) => !gifts.some((savedGift) => savedGift.id === liveGift.id)),
        ];
        incomingGiftsRef.current = merged;
        setIncomingGifts(merged);
        setIncomingGiftsHydrated(true);
        if (merged.length !== gifts.length) {
          void saveIncomingGifts(merged).catch(() => {
            showToast('A received gift could not be saved to local storage.');
          });
        }
      }
    });
    loadOutgoingQueue().then((q) => {
      if (alive) {
        const recovered = requeueInterruptedGifts(q);
        const liveQueue = outgoingQueueRef.current;
        const merged = [
          ...recovered,
          ...liveQueue.filter((liveItem) => !recovered.some((savedItem) => savedItem.id === liveItem.id)),
        ];
        outgoingQueueRef.current = merged;
        setOutgoingQueue(merged);
        setOutgoingQueueHydrated(true);
        if (merged !== q) void saveOutgoingQueue(merged);
        if (p2pRef.current?.isConnected()) void flushOutgoingQueue();
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    outgoingQueueRef.current = outgoingQueue;
    // Do not write the initial empty state over IndexedDB before hydration finishes.
    if (outgoingQueueHydrated) void saveOutgoingQueue(outgoingQueue);
  }, [outgoingQueue, outgoingQueueHydrated]);

  useEffect(() => {
    incomingGiftsRef.current = incomingGifts;
    // Do not write an initial empty array over the saved gift pile before hydration.
    if (incomingGiftsHydrated) {
      void saveIncomingGifts(incomingGifts).catch(() => {
        showToast('Could not save the received gift pile.');
      });
    }
  }, [incomingGifts, incomingGiftsHydrated]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  // Queue delivery is handled by the single serialized flusher above.

  // Initialize P2P service once
  useEffect(() => {
    const svc = new P2PService({
      onStatusChange: (status, detail) => {
        setConnStatus(status);
        setConnDetail(detail || '');
        if (status === 'online') {
          void flushOutgoingQueue();
        }
      },
      onGiftReceived: async (gift) => {
        const nextGifts = updateIncomingGifts((current) => receiveIncomingGift(current, gift));
        await saveIncomingGifts(nextGifts);
        soundEngine.playGiftReceivedChime();
        showToast(`New gift arrived: ${gift.name}`);
      },
      onGiftAck: (giftId) => {
        updateOutgoingQueue((current) => markGiftDelivered(current, giftId));
      },
    });
    svc.setTurnServerSettings(turnServerSettings);
    p2pRef.current = svc;
    svc.connect(pairing);

    return () => {
      svc.destroy();
      p2pRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveTurnServerSettings = useCallback((next: TurnServerSettings | null) => {
    saveTurnServerSettings(next);
    setTurnServerSettings(next);
    p2pRef.current?.setTurnServerSettings(next);
    showToast(
      next
        ? 'TURN relay saved. Reconnecting with cross-network support...'
        : 'TURN relay removed. Using direct STUN connections.',
    );
  }, [showToast]);

  // Reconnect when pairing config changes
  const handleSetPairing = useCallback((next: PairingConfig | null) => {
    setPairing(next);
    savePairingConfig(next);
    p2pRef.current?.connect(next);
    if (!next) {
      setConnStatus('unpaired');
      setConnDetail('');
    }
  }, []);

  // Listen for real Windows notifications & permission status in Electron
  useEffect(() => {
    const unsubNotif = electron?.onWindowsNotification?.((notif) => {
      setNotifications((prev) => addNotificationOrnament(prev, notif));
      soundEngine.playOrnamentChime();
    });
    const unsubStatus = electron?.onNotificationAccessStatus?.((status) => {
      setNotifAccessStatus(status);
    });
    return () => {
      unsubNotif?.();
      unsubStatus?.();
    };
  }, [electron]);

  // Add test local ornament
  const handleAddSampleNotification = useCallback(() => {
    const sample = SAMPLE_NOTIFICATIONS[sampleIdxRef.current % SAMPLE_NOTIFICATIONS.length];
    sampleIdxRef.current += 1;
    const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setNotifications((prev) =>
      addNotificationOrnament(prev, {
        id,
        appName: sample.appName,
        title: sample.title,
        body: sample.body,
        timestamp: Date.now(),
      }),
    );
    soundEngine.playOrnamentChime();
  }, []);

  const handleDismissNotification = useCallback((id: string) => {
    setNotifications((prev) => dismissNotificationOrnament(prev, id));
    setHighlightedNotifId((prev) => (prev === id ? null : prev));
  }, []);

  const handleClearAllNotifications = useCallback(() => {
    setNotifications([]);
    setHighlightedNotifId(null);
  }, []);

  // Queue & send gift helper
  const dispatchGift = useCallback(
    async (gift: SharedGift) => {
      if (!pairing) {
        showToast('Pair with a friend first to send gifts.');
        setActivePanel('pairing');
        return;
      }
      setSendBurstTick((t) => t + 1);
      soundEngine.playGiftSendWhoosh();
      updateOutgoingQueue((current) => enqueueGiftForDelivery(current, gift));

      if (p2pRef.current?.isConnected()) {
        showToast(`Sending "${gift.name}" — waiting for the other device to confirm.`);
        void flushOutgoingQueue();
      } else {
        showToast(`Queued "${gift.name}" — delivers when friend is online.`);
      }
    },
    [pairing, showToast, updateOutgoingQueue, flushOutgoingQueue],
  );

  const handleClearOutgoingQueue = useCallback(() => {
    const pending = outgoingQueueRef.current.filter((item) => item.status === 'queued' || item.status === 'sending');
    for (const item of pending) p2pRef.current?.cancelGift(item.id);
    updateOutgoingQueue(clearPendingOutgoingGifts);
    showToast(pending.length ? `Cleared ${pending.length} queued transfer(s).` : 'The outgoing queue is already empty.');
  }, [showToast, updateOutgoingQueue]);

  const handleRemoveQueuedGift = useCallback((giftId: string) => {
    p2pRef.current?.cancelGift(giftId);
    updateOutgoingQueue((current) => removePendingOutgoingGift(current, giftId));
    showToast('Transfer removed from the queue.');
  }, [showToast, updateOutgoingQueue]);

  const handleSendLink = useCallback(
    (url: string) => {
      const normalized = normalizeShareableUrl(url);
      let label = normalized;
      try {
        label = new URL(normalized).hostname.replace(/^www\./, '');
      } catch {}
      const gift = createOutgoingGift(
        {
          id: `gift-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'link',
          name: label,
          url: normalized,
        },
        outgoingQueueRef.current.length,
      );
      dispatchGift(gift);
    },
    [dispatchGift],
  );

  const handleSendFile = useCallback(
    async (file: File) => {
      const MAX_BYTES = 15 * 1024 * 1024;
      if (file.size > MAX_BYTES) {
        showToast('File exceeds 15 MB limit for P2P gift transfer.');
        return;
      }
      try {
        const base64 = await fileToBase64(file);
        const gift = createOutgoingGift(
          {
            id: `gift-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'file',
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            size: file.size,
            dataBase64: base64,
          },
          outgoingQueueRef.current.length,
        );
        dispatchGift(gift);
      } catch {
        showToast('Could not read dropped file.');
      }
    },
    [dispatchGift, showToast],
  );

  const handlePreviewGift = useCallback((id: string) => {
    const gift = incomingGiftsRef.current.find((item) => item.id === id);
    if (gift) setPreviewGift(gift);
  }, []);

  const handleDownloadGift = useCallback(
    async (id: string) => {
      const gift = incomingGiftsRef.current.find((item) => item.id === id);
      if (!gift || gift.kind !== 'file' || !gift.dataBase64) return;
      try {
        let saved = true;
        if (electron?.saveFile) {
          saved = await electron.saveFile(gift.name, gift.dataBase64);
        } else {
          triggerBrowserFileDownload(gift.name, gift.dataBase64, gift.mimeType);
        }
        if (!saved) {
          showToast('Save cancelled. The gift is still here.');
          return;
        }
        updateIncomingGifts((current) => current.filter((item) => item.id !== id));
        setPreviewGift(null);
        soundEngine.playGiftUnwrapChime();
        showToast(`Saved ${gift.name}`);
      } catch {
        showToast(`Could not save ${gift.name}. The gift is still here to retry.`);
      }
    },
    [electron, showToast, updateIncomingGifts],
  );

  const handleOpenGiftLink = useCallback(
    (id: string) => {
      const gift = incomingGiftsRef.current.find((item) => item.id === id);
      if (!gift || gift.kind !== 'link' || !gift.url) return;
      window.open(gift.url, '_blank', 'noopener,noreferrer');
      updateIncomingGifts((current) => current.filter((item) => item.id !== id));
      setPreviewGift(null);
      soundEngine.playGiftUnwrapChime();
      showToast(`Opened ${gift.name}`);
    },
    [showToast, updateIncomingGifts],
  );

  // Drag & Drop files or URLs directly onto the floating tree
  const handleDropOnTree = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const files = Array.from(e.dataTransfer.files);
      for (const f of files.slice(0, 3)) {
        await handleSendFile(f);
      }
      return;
    }

    const uri =
      e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    if (uri && isValidShareableUrl(uri)) {
      handleSendLink(uri);
    } else if (uri && uri.trim()) {
      showToast('Drop a file or valid web link (https://...) to send as a gift.');
    }
  };

  // Widget Move (drag bar / handle, or Alt+Left-Drag / Right-Drag anywhere on tree)
  const moveDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );
  const startWindowDrag = (e: React.PointerEvent, allowAnyButton: boolean = false) => {
    if (!allowAnyButton && e.button !== 0) return;
    e.preventDefault();
    moveDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: settings.x,
      origY: settings.y,
    };

    const onMove = (ev: PointerEvent) => {
      if (!moveDragRef.current) return;
      const dx = ev.clientX - moveDragRef.current.startX;
      const dy = ev.clientY - moveDragRef.current.startY;
      if (isElectron && electron) {
        electron.moveWindowBy(dx, dy);
        moveDragRef.current.startX = ev.clientX;
        moveDragRef.current.startY = ev.clientY;
        return;
      }
      const next = clampWidgetPosition(
        moveDragRef.current.origX + dx,
        moveDragRef.current.origY + dy,
        settings.size,
        window.innerWidth,
        window.innerHeight,
      );
      setSettings((prev) => ({ ...prev, x: next.x, y: next.y }));
    };

    const onUp = () => {
      moveDragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Corner Resize handle
  const startCornerResize = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origSize = settings.size;

    const onMove = (ev: PointerEvent) => {
      const delta = Math.max(ev.clientX - startX, ev.clientY - startY);
      const nextSize = clampWidgetScaleSize(origSize + delta);
      if (isElectron && electron) {
        electron.resizeWindowTo(nextSize, nextSize + 72);
      }
      setSettings((prev) => ({ ...prev, size: nextSize }));
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleScaleStep = (delta: number) => {
    const nextSize = clampWidgetScaleSize(settings.size + delta);
    if (isElectron && electron) {
      electron.resizeWindowTo(nextSize, nextSize + 72);
    }
    setSettings((prev) => ({ ...prev, size: nextSize }));
  };

  // Close popovers on Escape & sync Electron click-through state
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActivePanel(null);
        setPreviewGift(null);
      }
    };
    window.addEventListener('keydown', onKey);
    const unsubClickThrough = electron?.onClickThroughChanged?.((locked) => {
      setClickThroughLocked(locked);
      showToast(
        locked
          ? 'Click-Through ON (Ctrl+Shift+X to unlock)'
          : 'Overlay Interactive (Drag & Click enabled)',
      );
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      unsubClickThrough?.();
    };
  }, [electron, showToast]);

  const pendingQueueCount = getPendingQueueCount(outgoingQueue);

  const previewBackdropClass = isElectron
    ? 'bg-transparent'
    : settings.previewBackdrop === 'light'
      ? 'bg-slate-200'
      : settings.previewBackdrop === 'transparent'
        ? 'bg-transparent'
        : 'bg-[#0e121a]';

  const hoveredNotification =
    hoverInfo?.kind === 'ornament'
      ? notifications.find((n) => n.id === hoverInfo.id) ?? null
      : null;
  const hoveredGift =
    hoverInfo?.kind === 'gift'
      ? incomingGifts.find((g) => g.id === hoverInfo.id) ?? null
      : null;

  return (
    <main
      className={`relative w-screen h-screen overflow-hidden ${previewBackdropClass}`}
      data-state={settings.collapsed ? 'collapsed' : 'expanded'}
    >
      {/* Floating Zero-Background Widget Container */}
      <div
        style={
          isElectron
            ? { width: '100%', height: '100%' }
            : {
                left: `${settings.x}px`,
                top: `${settings.y}px`,
                width: settings.collapsed ? 'auto' : `${settings.size}px`,
              }
        }
        className={`${
          isElectron ? 'relative flex flex-col items-center' : 'fixed flex flex-col items-center'
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDragOver) setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDropOnTree}
      >
        {settings.collapsed ? (
          /* Collapsed Compact Floating Pill */
          <div className="flex items-center gap-2 rounded-full bg-slate-900/92 border border-white/15 shadow-2xl px-3 py-2 text-slate-100">
            <button
              type="button"
              onPointerDown={startWindowDrag}
              aria-label="Drag collapsed widget"
              className="p-1 text-slate-400 hover:text-white cursor-move"
            >
              <GripHorizontal className="w-4 h-4" />
            </button>
            <span className="text-xs font-semibold text-amber-300 whitespace-nowrap">
              VoxelTree
            </span>
            <span className="text-xs text-slate-400 font-mono-tabular whitespace-nowrap">
              {notifications.length} ornaments · {incomingGifts.length} gifts
            </span>
            <button
              type="button"
              onClick={() => setSettings((s) => ({ ...s, collapsed: false }))}
              aria-label="Expand tree widget"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Expand</span>
            </button>
          </div>
        ) : (
          /* Expanded Zero-Background 3D Tree + Minimal Floating Action Bar */
          <>
            {/* 3D Voxel Diorama (100% transparent, no box/card behind tree) */}
            <div
              style={{
                width: isElectron ? '100%' : `${settings.size}px`,
                height: isElectron ? 'calc(100vh - 68px)' : `${settings.size}px`,
              }}
              className={`relative transition-transform duration-150 ${
                isDragOver ? 'scale-[1.03]' : ''
              }`}
              onContextMenu={(e) => e.preventDefault()}
              onPointerDownCapture={(e) => {
                if (e.button === 2 || (e.button === 0 && e.altKey)) {
                  e.stopPropagation();
                  startWindowDrag(e, true);
                }
              }}
              onWheel={(e) => {
                if (e.ctrlKey) {
                  e.preventDefault();
                  handleScaleStep(e.deltaY < 0 ? 24 : -24);
                }
              }}
            >
              <VoxelTreeCanvas
                notifications={notifications}
                gifts={incomingGifts}
                autoRotate={settings.autoRotate}
                sendBurstTick={sendBurstTick}
                onOrnamentClick={(id) => {
                  setHighlightedNotifId(id);
                  setActivePanel('notifications');
                }}
                onGiftClick={(id) => {
                  handlePreviewGift(id);
                }}
                onHoverChange={setHoverInfo}
                onStarClick={() => {
                  setActivePanel(null);
                  setToolbarVisible((visible) => !visible);
                }}
              />

              {/* Subtle Drop Indicator Ring (only visible while dragging a file/link over the tree) */}
              {isDragOver && (
                <div className="pointer-events-none absolute inset-4 rounded-full border-2 border-dashed border-amber-300/80 flex items-end justify-center pb-6">
                  <span className="px-3 py-1 rounded-lg bg-slate-900/90 text-xs font-semibold text-amber-200 border border-amber-300/30">
                    Drop to wrap & send gift to friend
                  </span>
                </div>
              )}

              {/* Hover Tooltip for Ornament or Gift */}
              {(hoveredNotification || hoveredGift) && (
                <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-lg bg-slate-900/92 border border-white/15 text-xs text-white shadow-lg whitespace-nowrap max-w-[280px] truncate">
                  {hoveredNotification
                    ? `Ornament: ${hoveredNotification.title}`
                    : `Click to preview: ${hoveredGift?.name}`}
                </div>
              )}

              {/* Corner Resize Grip (bottom-right of diorama) */}
              <button
                type="button"
                onPointerDown={startCornerResize}
                aria-label="Resize tree widget"
                title="Drag corner to resize"
                className="absolute bottom-2 right-2 w-6 h-6 rounded-md flex items-center justify-center text-slate-400/70 hover:text-white hover:bg-slate-900/70 cursor-nwse-resize transition-colors"
              >
                <svg viewBox="0 0 12 12" className="w-3.5 h-3.5" fill="currentColor" aria-hidden="true">
                  <path d="M11 7v4H7l4-4zm0-5v2.5L4.5 11H2L11 2z" />
                </svg>
              </button>
            </div>

            {toastMsg && !previewGift && (
              <div
                role="status"
                className="mb-2 px-3 py-1.5 rounded-lg bg-slate-900/92 border border-white/15 text-xs font-medium text-slate-100 shadow-lg max-w-[340px] truncate"
              >
                {toastMsg}
              </div>
            )}

            {/* Click the tree star to hide or restore this lower control bar */}
            {toolbarVisible && (
            <div className="relative flex items-center gap-1 rounded-xl bg-slate-900/90 border border-white/15 shadow-2xl px-2 py-1.5 text-slate-100">
              {/* Drag to move window */}
              <button
                type="button"
                onPointerDown={startWindowDrag}
                aria-label="Move tree widget"
                title="Drag to move anywhere on screen"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-move shrink-0"
              >
                <GripHorizontal className="w-4 h-4" />
              </button>

              {/* Pair Status Button */}
              <button
                type="button"
                onClick={() =>
                  setActivePanel((p) => (p === 'pairing' ? null : 'pairing'))
                }
                aria-label="Open pairing settings"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activePanel === 'pairing'
                    ? 'bg-white/20 text-white'
                    : 'hover:bg-white/10 text-slate-200'
                }`}
              >
                <Link2
                  className={`w-3.5 h-3.5 ${
                    connStatus === 'online'
                      ? 'text-emerald-400'
                      : pairing
                        ? 'text-amber-300'
                        : 'text-slate-400'
                  }`}
                />
                <span className="font-mono-tabular">
                  {pairing ? pairing.roomCode : 'Pair'}
                </span>
              </button>

              {/* Personal Notification Ornaments Button */}
              <button
                type="button"
                onClick={() =>
                  setActivePanel((p) => (p === 'notifications' ? null : 'notifications'))
                }
                aria-label={`Open notification ornaments (${notifications.length} unread)`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activePanel === 'notifications'
                    ? 'bg-white/20 text-white'
                    : 'hover:bg-white/10 text-slate-200'
                }`}
              >
                <Bell className="w-3.5 h-3.5 text-rose-300" />
                <span className="font-mono-tabular">{notifications.length}</span>
              </button>

              {/* Shared Friend Gifts Button */}
              <button
                type="button"
                onClick={() => setActivePanel((p) => (p === 'gifts' ? null : 'gifts'))}
                aria-label={`Open shared gifts (${incomingGifts.length} unopened)`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activePanel === 'gifts'
                    ? 'bg-white/20 text-white'
                    : 'hover:bg-white/10 text-slate-200'
                }`}
              >
                <Gift className="w-3.5 h-3.5 text-amber-300" />
                <span className="font-mono-tabular">{incomingGifts.length}</span>
                {pendingQueueCount > 0 && (
                  <span className="text-[11px] text-amber-300 font-mono-tabular">
                    (+{pendingQueueCount})
                  </span>
                )}
              </button>

              {/* Mute SFX Toggle */}
              <button
                type="button"
                onClick={() => setSettings((s) => ({ ...s, muted: !s.muted }))}
                aria-label={settings.muted ? 'Unmute sounds' : 'Mute sounds'}
                title={settings.muted ? 'Unmute chimes' : 'Mute chimes'}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors shrink-0"
              >
                {settings.muted ? (
                  <VolumeX className="w-4 h-4 text-slate-400" />
                ) : (
                  <Volume2 className="w-4 h-4 text-emerald-300" />
                )}
              </button>

              {/* Auto-Rotate Toggle */}
              <button
                type="button"
                onClick={() =>
                  setSettings((s) => ({ ...s, autoRotate: !s.autoRotate }))
                }
                aria-label={
                  settings.autoRotate ? 'Pause idle spin' : 'Enable idle spin'
                }
                title="Toggle gentle idle rotation"
                className={`p-1.5 rounded-lg transition-colors shrink-0 ${
                  settings.autoRotate
                    ? 'text-sky-300 hover:bg-white/10'
                    : 'text-slate-400 hover:text-white hover:bg-white/10'
                }`}
              >
                <RotateCw className={`w-4 h-4 ${settings.autoRotate ? 'animate-spin' : ''}`} />
              </button>

              {/* Desktop / Size / Settings Popover */}
              <button
                type="button"
                onClick={() =>
                  setActivePanel((p) => (p === 'settings' ? null : 'settings'))
                }
                aria-label="Open window and size options"
                className={`p-1.5 rounded-lg transition-colors shrink-0 ${
                  activePanel === 'settings'
                    ? 'bg-white/20 text-white'
                    : 'text-slate-300 hover:text-white hover:bg-white/10'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              {/* Collapse Button */}
              <button
                type="button"
                onClick={() => {
                  setActivePanel(null);
                  setSettings((s) => ({ ...s, collapsed: true }));
                }}
                aria-label="Collapse tree widget"
                title="Minimize out of the way"
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors shrink-0"
              >
                <Minimize2 className="w-4 h-4" />
              </button>

              {/* Anchored Popover Layer */}
              {activePanel && (
                <div className="absolute bottom-full mb-3 left-1/2 -translate-x-1/2 z-30">
                  {activePanel === 'pairing' && (
                    <PairingPopover
                      pairing={pairing}
                      status={connStatus}
                      statusDetail={connDetail}
                      outgoingQueue={outgoingQueue}
                      turnSettings={turnServerSettings}
                      onSetPairing={handleSetPairing}
                      onSaveTurnSettings={handleSaveTurnServerSettings}
                      onClose={() => setActivePanel(null)}
                    />
                  )}
                  {activePanel === 'notifications' && (
                    <NotificationsPopover
                      notifications={notifications}
                      highlightedId={highlightedNotifId}
                      isElectron={isElectron}
                      notifAccessStatus={notifAccessStatus}
                      onSelectNotification={(id) =>
                        setHighlightedNotifId((prev) => (prev === id ? null : id))
                      }
                      onDismiss={handleDismissNotification}
                      onClearAll={handleClearAllNotifications}
                      onAddSample={handleAddSampleNotification}
                      onOpenNotificationSettings={() => electron?.openNotificationSettings?.()}
                      onClose={() => setActivePanel(null)}
                    />
                  )}
                  {activePanel === 'gifts' && (
                    <GiftsPopover
                      pairing={pairing}
                      status={connStatus}
                      incomingGifts={incomingGifts}
                      outgoingQueue={outgoingQueue}
                      onSendLink={handleSendLink}
                      onSendFile={handleSendFile}
                      onPreviewGift={handlePreviewGift}
                      onOpenPairing={() => setActivePanel('pairing')}
                       onClearQueue={handleClearOutgoingQueue}
                       onRemoveQueuedGift={handleRemoveQueuedGift}
                      onClose={() => setActivePanel(null)}
                    />
                  )}
                  {activePanel === 'settings' && (
                    <div
                      role="dialog"
                      aria-label="Window and Overlay Preferences"
                      className="w-[300px] rounded-xl bg-slate-900/95 border border-white/15 shadow-2xl p-4 text-slate-100 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <h2 className="text-sm font-semibold text-white">
                          Overlay Controls
                        </h2>
                        <button
                          type="button"
                          onClick={() => setActivePanel(null)}
                          aria-label="Close overlay controls"
                          className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Scale Control */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-slate-300">Tree Size</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleScaleStep(-40)}
                            aria-label="Decrease tree size"
                            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                          <span className="font-mono-tabular text-xs w-12 text-center">
                            {settings.size}px
                          </span>
                          <button
                            type="button"
                            onClick={() => handleScaleStep(40)}
                            aria-label="Increase tree size"
                            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Always on Top */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                          <Pin className="w-3.5 h-3.5 text-slate-400" />
                          <span>Keep Always on Top</span>
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={settings.alwaysOnTop}
                          onClick={() => {
                            const next = !settings.alwaysOnTop;
                            electron?.setAlwaysOnTop(next);
                            setSettings((s) => ({ ...s, alwaysOnTop: next }));
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                            settings.alwaysOnTop
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {settings.alwaysOnTop ? 'On' : 'Off'}
                        </button>
                      </div>

                      {/* Launch with Windows */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-slate-300">
                          Start with Windows
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={settings.autoLaunch}
                          onClick={() => {
                            const next = !settings.autoLaunch;
                            electron?.setAutoLaunch(next);
                            setSettings((s) => ({ ...s, autoLaunch: next }));
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                            settings.autoLaunch
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {settings.autoLaunch ? 'On' : 'Off'}
                        </button>
                      </div>

                      {/* Game / Video Click-Through Lock */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                          <MousePointerClick className="w-3.5 h-3.5 text-slate-400" />
                          <span>Click-Through (Ctrl+Shift+X)</span>
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={clickThroughLocked}
                          onClick={() => {
                            const next = !clickThroughLocked;
                            electron?.setClickThrough?.(next);
                            setClickThroughLocked(next);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                            clickThroughLocked
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {clickThroughLocked ? 'On' : 'Off'}
                        </button>
                      </div>

                      {/* Preview Desktop Backdrop Switcher (browser preview only) */}
                      {!isElectron && (
                        <div className="space-y-1.5 pt-1 border-t border-white/10">
                          <span className="block text-xs text-slate-400">
                            Preview Desktop Surface
                          </span>
                          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-800">
                            {(['dark', 'light', 'transparent'] as const).map((mode) => (
                              <button
                                key={mode}
                                type="button"
                                onClick={() =>
                                  setSettings((s) => ({ ...s, previewBackdrop: mode }))
                                }
                                className={`py-1 rounded-md text-xs font-medium capitalize transition-colors ${
                                  settings.previewBackdrop === mode
                                    ? 'bg-white/20 text-white'
                                    : 'text-slate-400 hover:text-white'
                                }`}
                              >
                                {mode}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => setActivePanel('package')}
                        className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors"
                      >
                        <Monitor className="w-3.5 h-3.5 text-amber-300" />
                        <span>Windows Standalone .exe Guide</span>
                      </button>
                    </div>
                  )}
                  {activePanel === 'package' && (
                    <DesktopPackageModal onClose={() => setActivePanel(null)} />
                  )}
                </div>
              )}
            </div>
            )}
          </>
        )}
      </div>
      <GiftPreviewModal
        gift={previewGift}
        onClose={() => setPreviewGift(null)}
        onDownload={handleDownloadGift}
        onOpenLink={handleOpenGiftLink}
      />
    </main>
  );
}

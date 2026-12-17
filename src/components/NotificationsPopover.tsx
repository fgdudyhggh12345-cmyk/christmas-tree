import React, { useEffect, useRef } from 'react';
import { Bell, CheckCheck, ExternalLink, Plus, ShieldAlert, Trash2, X } from 'lucide-react';
import type { LocalNotification } from '../types/voxelTree';

interface NotificationsPopoverProps {
  notifications: LocalNotification[];
  highlightedId: string | null;
  isElectron?: boolean;
  notifAccessStatus?: string;
  onSelectNotification?: (id: string) => void;
  onDismiss: (id: string) => void;
  onClearAll: () => void;
  onAddSample: () => void;
  onOpenNotificationSettings?: () => void;
  onClose: () => void;
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function NotificationsPopover({
  notifications,
  highlightedId,
  isElectron = false,
  notifAccessStatus = 'unknown',
  onSelectNotification,
  onDismiss,
  onClearAll,
  onAddSample,
  onOpenNotificationSettings,
  onClose,
}: NotificationsPopoverProps) {
  const itemRefs = useRef<Record<string, HTMLLIElement | null>>({});

  useEffect(() => {
    if (highlightedId && itemRefs.current[highlightedId]) {
      itemRefs.current[highlightedId]?.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth',
      });
    }
  }, [highlightedId]);

  return (
    <div
      role="dialog"
      aria-label="Private Windows Notification Ornaments"
      className="w-[340px] rounded-xl bg-slate-900/95 border border-white/15 shadow-2xl p-4 text-slate-100"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Ornaments · Local Notifications
          </h2>
          <p className="text-xs text-slate-400">
            Click any ornament on the tree to read its full message
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close notifications panel"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {isElectron && notifAccessStatus !== 'unknown' && (
        <div className="mb-3 rounded-lg bg-amber-500/12 border border-amber-400/30 p-2.5 text-xs text-amber-100 space-y-1.5">
          <div className="flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <p className="leading-snug">
              {notifAccessStatus === 'Allowed'
                ? 'Windows notification access is allowed. The app is reading new Action Center notifications.'
                : notifAccessStatus === 'ToastFallback'
                  ? 'Watching visible Windows toast banners. Alerts that do not appear as banners, or older Action Center alerts, may not be detected in this portable build.'
                  : notifAccessStatus === 'Denied'
                    ? 'Windows did not grant Action Center access. The app is switching to visible toast-banner detection.'
                    : notifAccessStatus === 'Starting'
                      ? 'Starting the Windows notification watcher…'
                      : notifAccessStatus === 'ScriptNotFound'
                        ? 'The notification script is missing from this build. Reinstall using the latest VoxelTree package.'
                        : notifAccessStatus === 'ToastFallbackUnavailable'
                          ? 'Windows toast fallback could not start. Check notification-watcher.log in the VoxelTree app data folder.'
                          : 'Notification watcher: ' + notifAccessStatus}
            </p>
          </div>
          {notifAccessStatus === 'Denied' && onOpenNotificationSettings && (
            <button
              type="button"
              onClick={onOpenNotificationSettings}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold transition-colors"
            >
              <span>Open Windows Settings</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 mb-3">
        <button
          type="button"
          onClick={onAddSample}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Test Ornament</span>
        </button>

        {notifications.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-rose-500/20 text-xs font-medium text-slate-200 hover:text-rose-200 transition-colors whitespace-nowrap shrink-0"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span>Clear All</span>
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="py-6 text-center rounded-lg bg-slate-800/50 border border-white/5 px-4">
          <Bell className="w-5 h-5 text-slate-500 mx-auto mb-2" />
          <p className="text-xs font-medium text-slate-300">
            No unread notifications
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Notifications from Telegram, Instagram, or Windows apps will pop onto the branches as glowing ornaments.
          </p>
        </div>
      ) : (
        <ul className="space-y-2 max-h-[250px] overflow-y-auto pr-1">
          {notifications.map((n) => {
            const isHighlighted = highlightedId === n.id;
            return (
              <li
                key={n.id}
                ref={(el) => {
                  itemRefs.current[n.id] = el;
                }}
                data-highlighted={isHighlighted ? 'true' : 'false'}
                className={`rounded-lg border p-2.5 transition-colors ${
                  isHighlighted
                    ? 'bg-slate-800 border-amber-400/70'
                    : 'bg-slate-800/70 border-white/10'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectNotification?.(n.id)}
                    aria-expanded={isHighlighted}
                    className="flex items-start gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <span
                      aria-hidden="true"
                      className="w-3 h-3 rounded-sm mt-1 shrink-0 border border-white/25"
                      style={{ backgroundColor: n.colorHex }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-xs text-slate-400">
                        <span className="font-medium text-slate-300 truncate">
                          {n.appName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular shrink-0">
                          {formatTime(n.timestamp)}
                        </span>
                      </div>
                      <p
                        className={`text-xs font-semibold text-white mt-0.5 ${
                          isHighlighted ? 'whitespace-normal break-words' : 'truncate'
                        }`}
                      >
                        {n.title}
                      </p>
                      {n.body && (
                        <p
                          className={`text-xs text-slate-300 mt-0.5 whitespace-pre-wrap break-words ${
                            isHighlighted ? '' : 'line-clamp-2'
                          }`}
                        >
                          {n.body}
                        </p>
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismiss(n.id)}
                    aria-label={`Dismiss notification ${n.title}`}
                    className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

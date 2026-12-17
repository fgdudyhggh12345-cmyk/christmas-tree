import React, { useRef, useState } from 'react';
import { ExternalLink, FileUp, Gift, Link2, Send, Trash2, X } from 'lucide-react';
import type { ConnectionStatus, PairingConfig, QueuedOutgoingGift, SharedGift } from '../types/voxelTree';
import { formatFileSize, GIFT_PALETTES, isValidShareableUrl, normalizeShareableUrl } from '../utils/treeState';

interface GiftsPopoverProps {
  pairing: PairingConfig | null;
  status: ConnectionStatus;
  incomingGifts: SharedGift[];
  outgoingQueue: QueuedOutgoingGift[];
  onSendLink: (url: string, label?: string) => void;
  onSendFile: (file: File) => void;
  onUnwrapGift: (id: string) => void;
  onOpenPairing: () => void;
  onClearQueue: () => void;
  onRemoveQueuedGift: (id: string) => void;
  onClose: () => void;
}

export function GiftsPopover({
  pairing,
  status,
  incomingGifts,
  outgoingQueue,
  onSendLink,
  onSendFile,
  onUnwrapGift,
  onOpenPairing,
  onClearQueue,
  onRemoveQueuedGift,
  onClose,
}: GiftsPopoverProps) {
  const [urlInput, setUrlInput] = useState('');
  const [urlError, setUrlError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleLinkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidShareableUrl(urlInput)) {
      setUrlError('Enter a valid URL (e.g. https://youtube.com/...)');
      return;
    }
    setUrlError('');
    onSendLink(normalizeShareableUrl(urlInput));
    setUrlInput('');
  };

  const pendingOutgoing = outgoingQueue.filter(
    (q) => q.status === 'queued' || q.status === 'sending',
  );

  return (
    <div
      role="dialog"
      aria-label="Shared Friend Gifts"
      className="w-[360px] rounded-xl bg-slate-900/95 border border-white/15 shadow-2xl p-4 text-slate-100"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Gifts · Shared With Friend
          </h2>
          <p className="text-xs text-slate-400">
            Drop files or links onto the tree to wrap & send
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close gifts panel"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {!pairing ? (
        <div className="rounded-lg bg-slate-800/70 border border-white/10 p-3 mb-3 flex items-center justify-between gap-2">
          <p className="text-xs text-slate-300">
            Pair with a friend first to exchange gifts.
          </p>
          <button
            type="button"
            onClick={onOpenPairing}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white whitespace-nowrap shrink-0"
          >
            Pair Now
          </button>
        </div>
      ) : (
        <form onSubmit={handleLinkSubmit} className="space-y-2 mb-3">
          <label htmlFor="gift-url-input" className="block text-xs font-medium text-slate-300">
            Send a Link or File {status !== 'online' ? '(Queues Offline)' : ''}
          </label>
          <div className="flex items-center gap-2">
            <input
              id="gift-url-input"
              type="text"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (urlError) setUrlError('');
              }}
              placeholder="https://example.com"
              className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-800 border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
            />
            <button
              type="submit"
              aria-label="Send link as gift"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </div>
          {urlError && <p className="text-xs text-rose-300">{urlError}</p>}

          <div className="flex items-center justify-between gap-2 pt-1">
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onSendFile(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-slate-100 transition-colors whitespace-nowrap"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>Attach File (up to 15 MB)</span>
            </button>
          </div>
        </form>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>Unopened Gifts Beneath Tree</span>
          <span className="font-mono-tabular font-semibold text-white">
            {incomingGifts.length}
          </span>
        </div>

        {incomingGifts.length === 0 ? (
          <div className="py-5 text-center rounded-lg bg-slate-800/50 border border-white/5 px-3">
            <Gift className="w-5 h-5 text-slate-500 mx-auto mb-1.5" />
            <p className="text-xs text-slate-400">
              No unopened gifts yet. When your friend sends a file or link, a gift box will pop under your tree.
            </p>
          </div>
        ) : (
          <ul className="space-y-1.5 max-h-[160px] overflow-y-auto pr-1">
            {incomingGifts.map((g) => {
              const palette = GIFT_PALETTES[g.colorIndex % GIFT_PALETTES.length];
              return (
                <li
                  key={g.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-slate-800/80 border border-white/10 px-2.5 py-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-3.5 h-3.5 rounded-sm shrink-0 border border-white/25"
                      style={{ backgroundColor: palette.box }}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-white truncate">
                        {g.name}
                      </p>
                      <p className="text-xs text-slate-400">
                        {g.kind === 'link' ? 'Shared link' : formatFileSize(g.size)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onUnwrapGift(g.id)}
                    aria-label={`Unwrap gift ${g.name}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-slate-950 transition-colors whitespace-nowrap shrink-0"
                  >
                    {g.kind === 'link' ? <Link2 className="w-3 h-3" /> : <ExternalLink className="w-3 h-3" />}
                    <span>Unwrap</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {pendingOutgoing.length > 0 && (
          <div className="pt-2 border-t border-white/10">
            <div className="flex items-center justify-between gap-2 mb-1">
              <p className="text-xs text-amber-300 font-medium">Outgoing Queue ({pendingOutgoing.length})</p>
              <button type="button" onClick={onClearQueue}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-rose-200 hover:bg-rose-500/15 transition-colors"
                aria-label="Clear all pending outgoing transfers">
                <Trash2 className="w-3 h-3" /><span>Clear queue</span>
              </button>
            </div>
            <ul className="space-y-1 max-h-[84px] overflow-y-auto">
              {pendingOutgoing.map((q) => (
                <li
                  key={q.id}
                  className="flex items-center justify-between text-xs text-slate-300 bg-slate-800/40 rounded px-2 py-1"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate">{q.gift.name}</p>
                    <p className="text-[10px] text-slate-500 truncate">
                      {q.status === 'sending' ? 'Transferring · waiting for confirmation' : q.error || 'Waiting for connection'}
                    </p>
                  </div>
                  <span className="text-amber-200 shrink-0 ml-2">{q.status === 'sending' ? 'Sending' : 'Queued'}</span>
                  <button type="button" onClick={() => onRemoveQueuedGift(q.id)}
                    aria-label={`Remove ${q.gift.name} from outgoing queue`}
                    className="p-1 rounded text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 shrink-0">
                    <X className="w-3 h-3" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

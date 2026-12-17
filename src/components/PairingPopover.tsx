import React, { useState } from 'react';
import { Check, Copy, Link2, RefreshCw, Unlink, X } from 'lucide-react';
import type { ConnectionStatus, PairingConfig, QueuedOutgoingGift, TurnServerSettings } from '../types/voxelTree';
import { createPairingConfig, generateRoomCode, isValidRoomCode, normalizeRoomCode } from '../utils/pairing';
import { getPendingQueueCount } from '../utils/treeState';

interface PairingPopoverProps {
  pairing: PairingConfig | null;
  status: ConnectionStatus;
  statusDetail: string;
  outgoingQueue: QueuedOutgoingGift[];
  turnSettings: TurnServerSettings | null;
  onSetPairing: (config: PairingConfig | null) => void;
  onSaveTurnSettings: (settings: TurnServerSettings | null) => void;
  onClose: () => void;
}

export function PairingPopover({
  pairing,
  status,
  statusDetail,
  outgoingQueue,
  turnSettings,
  onSetPairing,
  onSaveTurnSettings,
  onClose,
}: PairingPopoverProps) {
  const [codeInput, setCodeInput] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [showTurnForm, setShowTurnForm] = useState(false);
  const [turnUrls, setTurnUrls] = useState(turnSettings?.urls.join('\n') ?? '');
  const [turnUsername, setTurnUsername] = useState(turnSettings?.username ?? '');
  const [turnCredential, setTurnCredential] = useState(turnSettings?.credential ?? '');
  const [turnError, setTurnError] = useState('');

  const pendingCount = getPendingQueueCount(outgoingQueue);

  const handleGenerate = () => {
    setError('');
    const code = generateRoomCode();
    const cfg = createPairingConfig(code, 'host');
    onSetPairing(cfg);
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeRoomCode(codeInput);
    if (!isValidRoomCode(normalized)) {
      setError('Enter a valid pairing code like XMAS-4829.');
      return;
    }
    setError('');
    const cfg = createPairingConfig(normalized, 'guest');
    onSetPairing(cfg);
    setCodeInput('');
  };

  const handleSaveTurnSettings = () => {
    const urls = turnUrls
      .split(/\r?\n/)
      .map((url) => url.trim())
      .filter(Boolean);

    if (!urls.length || urls.some((url) => !/^turns?:/i.test(url))) {
      setTurnError('Enter at least one valid TURN URL (turn: or turns:), one per line.');
      return;
    }
    if (!turnUsername.trim() || !turnCredential.trim()) {
      setTurnError('Enter the TURN username and credential supplied by your relay provider.');
      return;
    }

    setTurnError('');
    onSaveTurnSettings({
      urls,
      username: turnUsername.trim(),
      credential: turnCredential.trim(),
    });
    setShowTurnForm(false);
  };

  const handleCopy = async () => {
    if (!pairing) return;
    try {
      await navigator.clipboard.writeText(pairing.roomCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const statusLabel =
    status === 'online'
      ? 'Connected P2P'
      : status === 'connecting'
        ? 'Connecting...'
        : status === 'friend-offline'
          ? 'Friend Offline (Auto-Queue Active)'
          : status === 'error'
            ? statusDetail || 'Connection Issue'
            : 'Not Paired';

  const statusColor =
    status === 'online'
      ? 'text-emerald-300'
      : status === 'connecting'
        ? 'text-amber-300'
        : status === 'error'
          ? 'text-rose-300'
          : 'text-slate-300';

  return (
    <div
      role="dialog"
      aria-label="Pair with a Friend"
      className="w-[340px] rounded-xl bg-slate-900/95 border border-white/15 shadow-2xl p-4 text-slate-100"
    >
      <div className="flex items-center justify-between gap-3 mb-3">
        <div>
          <h2 className="text-sm font-semibold text-white">Pair Your Tree</h2>
          <p className="text-xs text-slate-400">
            WebRTC direct connection with optional TURN relay for different networks
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close pairing panel"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {pairing ? (
        <div className="space-y-3">
          <div className="rounded-lg bg-slate-800/80 border border-white/10 p-3">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-xs text-slate-400">Room Code</span>
              <span className={`text-xs font-medium ${statusColor}`}>
                {statusLabel}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tabular text-lg font-semibold tracking-wider text-amber-300">
                {pairing.roomCode}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                aria-label="Copy room code"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-400">
              {pairing.role === 'host'
                ? 'Send this code to your friend. Your trees stay linked on every Windows startup.'
                : 'Linked to your friend’s tree. Reconnects automatically on startup.'}
            </p>
          </div>

          {pendingCount > 0 && (
            <div className="rounded-lg bg-amber-500/10 border border-amber-400/25 px-3 py-2 text-xs text-amber-200">
              {pendingCount} {pendingCount === 1 ? 'gift is' : 'gifts are'} queued locally and will deliver automatically once your friend comes online.
            </div>
          )}

          <div className="rounded-lg border border-white/10 bg-slate-800/60 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-white">Cross-network relay (TURN)</p>
                <p className="text-[11px] text-slate-400">
                  {turnSettings ? 'Configured on this device' : 'Not configured on this device'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTurnError('');
                  setShowTurnForm((visible) => !visible);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white"
              >
                {showTurnForm ? 'Close' : turnSettings ? 'Edit' : 'Configure'}
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-400">
              TURN relays data when a direct connection is blocked by a router or firewall.
              Configure the same provider on both PCs. Credentials are stored locally on this device.
            </p>

            {showTurnForm && (
              <div className="space-y-2 pt-1">
                <label className="block text-[11px] font-medium text-slate-300" htmlFor="turn-server-urls">
                  TURN server URLs (one per line)
                </label>
                <textarea
                  id="turn-server-urls"
                  rows={4}
                  value={turnUrls}
                  onChange={(event) => setTurnUrls(event.target.value)}
                  placeholder={'turn:standard.relay.metered.ca:80\nturn:standard.relay.metered.ca:80?transport=tcp\nturn:standard.relay.metered.ca:443\nturns:standard.relay.metered.ca:443?transport=tcp'}
                  className="w-full resize-y rounded-lg bg-slate-950 border border-white/15 px-2.5 py-2 text-[11px] font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-400"
                />
                <label className="block text-[11px] font-medium text-slate-300" htmlFor="turn-server-username">
                  TURN username
                </label>
                <input
                  id="turn-server-username"
                  value={turnUsername}
                  onChange={(event) => setTurnUsername(event.target.value)}
                  autoComplete="off"
                  placeholder="Provider-issued username"
                  className="w-full rounded-lg bg-slate-950 border border-white/15 px-2.5 py-2 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-400"
                />
                <label className="block text-[11px] font-medium text-slate-300" htmlFor="turn-server-credential">
                  TURN password / credential
                </label>
                <input
                  id="turn-server-credential"
                  type="password"
                  value={turnCredential}
                  onChange={(event) => setTurnCredential(event.target.value)}
                  autoComplete="new-password"
                  placeholder="Provider-issued TURN credential"
                  className="w-full rounded-lg bg-slate-950 border border-white/15 px-2.5 py-2 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-400"
                />
                {turnError && <p className="text-[11px] text-rose-300">{turnError}</p>}
                <div className="flex items-center justify-between gap-2 pt-1">
                  {turnSettings ? (
                    <button
                      type="button"
                      onClick={() => {
                        onSaveTurnSettings(null);
                        setTurnUrls('');
                        setTurnUsername('');
                        setTurnCredential('');
                        setShowTurnForm(false);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-[11px] font-medium text-rose-200"
                    >
                      Remove relay
                    </button>
                  ) : <span />}
                  <button
                    type="button"
                    onClick={handleSaveTurnSettings}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white"
                  >
                    Save and reconnect
                  </button>
                </div>
                <p className="text-[10px] leading-relaxed text-slate-500">
                  Use TURN credentials, not your provider account password or API secret.
                </p>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={handleGenerate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>New Code</span>
            </button>
            <button
              type="button"
              onClick={() => onSetPairing(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-xs font-medium text-rose-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Unlink className="w-3.5 h-3.5" />
              <span>Unpair</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <button
            type="button"
            onClick={handleGenerate}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold text-white transition-colors whitespace-nowrap"
          >
            <Link2 className="w-4 h-4" />
            <span>Generate Pairing Code</span>
          </button>

          <div className="relative flex items-center justify-center">
            <div className="w-full border-t border-white/10" />
            <span className="px-2.5 bg-slate-900 text-xs text-slate-400">or</span>
            <div className="w-full border-t border-white/10" />
          </div>

          <form onSubmit={handleJoin} className="space-y-2">
            <label
              htmlFor="friend-room-code"
              className="block text-xs font-medium text-slate-300"
            >
              Enter Friend’s Code
            </label>
            <div className="flex items-center gap-2">
              <input
                id="friend-room-code"
                type="text"
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value.toUpperCase());
                  if (error) setError('');
                }}
                placeholder="XMAS-4829"
                className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-800 border border-white/15 text-sm font-mono-tabular text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
              >
                Link
              </button>
            </div>
            {error && <p className="text-xs text-rose-300">{error}</p>}
          </form>
        </div>
      )}
    </div>
  );
}

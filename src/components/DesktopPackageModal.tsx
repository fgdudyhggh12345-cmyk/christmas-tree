import React from 'react';
import { BellRing, Monitor, MousePointerClick, ShieldCheck, Wifi, X } from 'lucide-react';

interface DesktopPackageModalProps {
  onClose: () => void;
}

export function DesktopPackageModal({ onClose }: DesktopPackageModalProps) {
  return (
    <div
      role="dialog"
      aria-label="Windows Standalone App Info"
      className="w-[380px] max-w-[92vw] rounded-xl bg-slate-900/95 border border-white/15 shadow-2xl p-4 text-slate-100"
    >
      <div className="flex items-center justify-between gap-3 mb-3">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Windows Overlay & Standalone .exe
          </h2>
          <p className="text-xs text-slate-400">
            Floats above apps, fullscreen videos, and games
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Windows packaging guide"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="space-y-2.5 text-xs text-slate-300 leading-relaxed max-h-[340px] overflow-y-auto pr-1">
        <div className="rounded-lg bg-slate-800/80 border border-white/10 p-3 space-y-1">
          <div className="flex items-center gap-2 font-semibold text-white">
            <Monitor className="w-4 h-4 text-amber-300 shrink-0" />
            <span>Right-Side Tray Overlay</span>
          </div>
          <p>
            Starts docked above your Windows system tray at <code className="font-mono-tabular text-amber-200">screen-saver</code> Z-order so it stays over apps, videos, and Borderless Windowed games.
          </p>
        </div>

        <div className="rounded-lg bg-slate-800/80 border border-white/10 p-3 space-y-1">
          <div className="flex items-center gap-2 font-semibold text-white">
            <BellRing className="w-4 h-4 text-rose-300 shrink-0" />
            <span>Telegram, Instagram & App Ornaments</span>
          </div>
          <p>
            Reads Windows Action Center via WinRT (enable Privacy &rarr; Notification access) plus live UIAutomation toast popups automatically. Click any ornament to read the full alert.
          </p>
        </div>

        <div className="rounded-lg bg-slate-800/80 border border-white/10 p-3 space-y-1">
          <div className="flex items-center gap-2 font-semibold text-white">
            <MousePointerClick className="w-4 h-4 text-sky-400 shrink-0" />
            <span>Drag Anywhere & Click-Through</span>
          </div>
          <p>
            <strong className="text-white">Right-Drag / Alt+Drag</strong> anywhere on the tree to move across screens. Press <code className="font-mono-tabular text-amber-200">Ctrl+Shift+X</code> to toggle game Click-Through Lock.
          </p>
        </div>

        <div className="rounded-lg bg-slate-800/80 border border-white/10 p-3 space-y-1">
          <div className="flex items-center gap-2 font-semibold text-white">
            <Wifi className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>$0 Forever Cross-City P2P</span>
          </div>
          <p>
            Direct WebRTC + free public signaling/STUN with an offline IndexedDB queue. Zero extra apps required.
          </p>
        </div>

        <div className="rounded-lg bg-slate-950 border border-white/10 p-3">
          <div className="flex items-center gap-2 font-semibold text-white mb-1.5">
            <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
            <span>Build Single Windows .exe (or GitHub Release)</span>
          </div>
          <pre className="font-mono-tabular text-[11px] text-emerald-300 overflow-x-auto whitespace-pre-wrap">
{`npm run build
cd electron && npm install && npm run dist:win`}
          </pre>
        </div>
      </div>
    </div>
  );
}

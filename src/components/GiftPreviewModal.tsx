import React, { useMemo } from 'react';
import { Download, ExternalLink, Eye, File, FileImage, FileText, Music2, X } from 'lucide-react';
import type { SharedGift } from '../types/voxelTree';
import { formatFileSize } from '../utils/treeState';

interface GiftPreviewModalProps {
  gift: SharedGift | null;
  onClose: () => void;
  onDownload: (giftId: string) => void;
  onOpenLink: (giftId: string) => void;
}

function getExtension(name: string): string {
  const index = name.lastIndexOf('.');
  return index >= 0 ? name.slice(index + 1).toLowerCase() : '';
}

function decodeText(base64: string): string | null {
  try {
    const binary = window.atob(base64);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return null;
  }
}

export function GiftPreviewModal({
  gift,
  onClose,
  onDownload,
  onOpenLink,
}: GiftPreviewModalProps) {
  const extension = gift?.kind === 'file' ? getExtension(gift.name) : '';
  const mimeType = gift?.mimeType || 'application/octet-stream';
  const base64 = gift?.dataBase64 || '';

  const textPreview = useMemo(() => {
    if (!gift || gift.kind !== 'file' || !base64) return null;
    const isText = mimeType.startsWith('text/') ||
      ['txt', 'md', 'csv', 'json', 'log', 'xml', 'html', 'css', 'js', 'ts', 'yaml', 'yml'].includes(extension);
    if (!isText || base64.length > 700000) return null;
    return decodeText(base64);
  }, [gift, base64, mimeType, extension]);

  if (!gift) return null;

  const dataUrl = base64 ? `data:${mimeType};base64,${base64}` : '';
  const isImage = gift.kind === 'file' && mimeType.startsWith('image/') && Boolean(dataUrl);
  const isPdf = gift.kind === 'file' && (mimeType === 'application/pdf' || extension === 'pdf') && Boolean(dataUrl);
  const isAudio = gift.kind === 'file' && mimeType.startsWith('audio/') && Boolean(dataUrl);
  const isVideo = gift.kind === 'file' && mimeType.startsWith('video/') && Boolean(dataUrl);

  const PreviewIcon = isImage ? FileImage : textPreview !== null ? FileText : isAudio ? Music2 : File;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`Preview ${gift.name}`}
        className="w-full max-w-[520px] max-h-[85vh] overflow-hidden rounded-2xl border border-white/15 bg-slate-900 text-slate-100 shadow-2xl"
      >
        <header className="flex items-start gap-3 border-b border-white/10 p-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-400/15 text-amber-300">
            {gift.kind === 'link' ? <ExternalLink className="h-5 w-5" /> : <PreviewIcon className="h-5 w-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-300">
              {gift.kind === 'link' ? 'Shared link' : 'Gift preview'}
            </p>
            <h2 className="mt-0.5 break-all text-base font-semibold text-white">{gift.name}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close gift preview"
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="max-h-[58vh] space-y-4 overflow-y-auto p-4">
          {gift.kind === 'link' ? (
            <div className="rounded-xl border border-white/10 bg-slate-800/70 p-4">
              <p className="mb-1 text-xs text-slate-400">Link address</p>
              <p className="break-all text-sm text-sky-300">{gift.url || 'No link address was included.'}</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-white/10 bg-slate-800/70 p-3">
                  <p className="text-[11px] text-slate-400">File type</p>
                  <p className="mt-1 break-all text-sm font-medium text-white">{mimeType}</p>
                  {extension && <p className="mt-0.5 text-xs text-slate-400">.{extension}</p>}
                </div>
                <div className="rounded-xl border border-white/10 bg-slate-800/70 p-3">
                  <p className="text-[11px] text-slate-400">File size</p>
                  <p className="mt-1 text-sm font-medium text-white">{formatFileSize(gift.size || 0)}</p>
                </div>
              </div>

              {isImage && (
                <div className="flex max-h-[340px] items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black/30 p-2">
                  <img src={dataUrl} alt={gift.name} className="max-h-[320px] max-w-full object-contain" />
                </div>
              )}
              {textPreview !== null && (
                <div className="overflow-hidden rounded-xl border border-white/10 bg-slate-950/80">
                  <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2 text-xs text-slate-400">
                    <FileText className="h-3.5 w-3.5" />
                    Text preview
                  </div>
                  <pre className="max-h-[300px] overflow-auto whitespace-pre-wrap break-words p-3 text-xs leading-relaxed text-slate-200">{textPreview.slice(0, 12000)}{textPreview.length > 12000 ? '\n\n… preview shortened' : ''}</pre>
                </div>
              )}
              {isPdf && (
                <iframe title={`PDF preview: ${gift.name}`} src={dataUrl} className="h-[340px] w-full rounded-xl border border-white/10 bg-white" />
              )}
              {isAudio && (
                <div className="rounded-xl border border-white/10 bg-slate-800/70 p-4">
                  <audio controls src={dataUrl} className="w-full">Audio preview is not supported by this browser.</audio>
                </div>
              )}
              {isVideo && (
                <div className="overflow-hidden rounded-xl border border-white/10 bg-black">
                  <video controls src={dataUrl} className="max-h-[340px] w-full">Video preview is not supported by this browser.</video>
                </div>
              )}
              {!isImage && textPreview === null && !isPdf && !isAudio && !isVideo && (
                <div className="rounded-xl border border-dashed border-white/15 bg-slate-800/40 p-5 text-center">
                  <Eye className="mx-auto mb-2 h-6 w-6 text-slate-400" />
                  <p className="text-sm font-medium text-white">File details are ready</p>
                  <p className="mt-1 text-xs text-slate-400">This format can’t be previewed here. You can still save the file to open it with the right app.</p>
                </div>
              )}
            </>
          )}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-white/10 bg-slate-950/40 p-4">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-white">
            Close
          </button>
          {gift.kind === 'link' ? (
            <button type="button" onClick={() => onOpenLink(gift.id)} disabled={!gift.url} className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40">
              <ExternalLink className="h-3.5 w-3.5" /> Open link
            </button>
          ) : (
            <button type="button" onClick={() => onDownload(gift.id)} disabled={!gift.dataBase64} className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40">
              <Download className="h-3.5 w-3.5" /> Save file
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}

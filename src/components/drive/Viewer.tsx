"use client";

import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, ExternalLink, FolderInput, Info, Pencil, Sparkles, Trash2, X } from "lucide-react";
import { Portal } from "@/components/Portal";
import { formatBytes, type DriveItem } from "@/lib/masterDrive";
import type { ManageMode } from "@/components/drive/ManageSheet";
import { DriveImg, formatDate } from "@/components/drive/DriveBits";
import { cn } from "@/lib/utils";

/**
 * Master Drive's full-screen viewer: swipe (or arrow keys) between photos and videos, play videos,
 * see a file's details, and download, rename, move or delete it.
 */

const KIND_NAMES: Record<string, string> = { image: "Photo", video: "Video" };

export function Viewer({
  items,
  index,
  accountsById,
  onClose,
  onMove,
  onManage,
  onDownload,
}: {
  items: DriveItem[];
  index: number;
  accountsById: Map<string, { email: string; dot: string }>;
  onClose: () => void;
  onMove: (next: number) => void;
  onManage: (item: DriveItem, mode: ManageMode) => void;
  onDownload: (items: DriveItem[]) => void;
}) {
  const item = items[index];
  const [showInfo, setShowInfo] = useState(false);
  const [loaded, setLoaded] = useState<string | null>(null);
  // Files whose original the user asked for, and previews Google couldn't give (keyed by file).
  const [original, setOriginal] = useState<Set<string>>(() => new Set());
  const [previewFailed, setPreviewFailed] = useState<Set<string>>(() => new Set());
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const [drag, setDrag] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && index > 0) onMove(index - 1);
      else if (e.key === "ArrowRight" && index < items.length - 1) onMove(index + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, items.length, onClose, onMove]);

  if (!item) return null;
  const account = accountsById.get(item.accountId);
  const next = items[index + 1];
  const prev = items[index - 1];
  const key = `${item.accountId}:${item.id}`;
  // Photos open as a large picture from Google (quick), not the original file (can be many MB).
  // The original loads when asked for, or when Google has no preview.
  const showOriginal = !item.previewDirect || original.has(key) || previewFailed.has(key);
  const mainSrc = item.kind === "image" ? (showOriginal ? item.fileUrl : item.previewDirect) : null;
  const isLoaded = loaded === `${key}:${mainSrc}`;
  const keepPreview = showOriginal && !!item.previewDirect && original.has(key) && !previewFailed.has(key);
  const nextKey = next ? `${next.accountId}:${next.id}` : "";
  const nextSrc = next?.kind === "image" ? (next.previewDirect && !original.has(nextKey) && !previewFailed.has(nextKey) ? next.previewDirect : next.fileUrl) : null;

  // Swipe left/right to move; a short, mostly sideways swipe only.
  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (!touch.current || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - touch.current.x;
    const dy = e.touches[0].clientY - touch.current.y;
    if (Math.abs(dx) > Math.abs(dy)) setDrag(dx);
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touch.current;
    touch.current = null;
    setDrag(0);
    if (!start) return;
    const end = e.changedTouches[0];
    const dx = end.clientX - start.x;
    const dy = end.clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) {
      // A downward swipe closes the viewer.
      if (dy > 120 && Math.abs(dy) > Math.abs(dx) * 1.5) onClose();
      return;
    }
    if (dx < 0 && next) onMove(index + 1);
    else if (dx > 0 && prev) onMove(index - 1);
  };

  const button = "p-2 rounded-full bg-neutral-900/90 border border-neutral-800 text-neutral-300 hover:text-white";

  return (
    <Portal>
      <div className="fixed inset-0 z-[80] bg-black flex flex-col text-white" role="dialog" aria-label={item.name}>
        <div className="flex items-center justify-between gap-2 px-4 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-2">
          <button type="button" onClick={onClose} className={button} aria-label="Close">
            <X className="w-4 h-4" />
          </button>
          <div className="min-w-0 flex-1 text-center">
            <p className="text-sm font-semibold truncate">{item.name}</p>
            <p className="text-[11px] text-neutral-400">
              {index + 1} of {items.length}
              {item.time ? ` · ${formatDate(item.time)}` : ""}
            </p>
          </div>
          <button type="button" onClick={() => setShowInfo((v) => !v)} className={cn(button, showInfo && "text-white border-neutral-600")} aria-label="Details" aria-pressed={showInfo}>
            <Info className="w-4 h-4" />
          </button>
        </div>

        <div
          className="relative flex-1 min-h-0 flex items-center justify-center px-2 touch-pan-y select-none"
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
        >
          <div className="max-w-full max-h-full flex items-center justify-center transition-transform duration-75" style={{ transform: drag ? `translateX(${drag}px)` : undefined }}>
            {item.kind === "video" && item.fileUrl ? (
              <video key={item.id} src={item.fileUrl} poster={item.thumbDirect ?? item.thumbUrl ?? undefined} controls playsInline className="max-w-full max-h-[calc(100dvh-11rem)] rounded-lg" />
            ) : mainSrc ? (
              <div className="relative">
                {/* The small picture (already on the phone from the grid) shows at once; the large one fades in over it. */}
                {!isLoaded && keepPreview && (
                  // While the original loads, the large preview stays in place.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.previewDirect ?? ""} alt="" referrerPolicy="no-referrer" className="max-w-full max-h-[calc(100dvh-11rem)] object-contain rounded-lg" />
                )}
                {!isLoaded && !keepPreview && (item.thumbDirect || item.thumbUrl) && (
                  <DriveImg
                    direct={item.thumbDirect}
                    fallback={item.thumbUrl}
                    alt=""
                    className="max-w-full max-h-[calc(100dvh-11rem)] object-contain rounded-lg blur-[2px] opacity-70"
                  />
                )}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  key={mainSrc}
                  src={mainSrc}
                  alt={item.name}
                  referrerPolicy="no-referrer"
                  onLoad={() => setLoaded(`${key}:${mainSrc}`)}
                  onError={() => {
                    // Google's preview link only lasts a few hours: fall back to the original.
                    if (!showOriginal) setPreviewFailed((s) => new Set(s).add(key));
                  }}
                  className={cn(
                    "max-w-full max-h-[calc(100dvh-11rem)] object-contain rounded-lg transition-opacity duration-200",
                    isLoaded ? "opacity-100" : "opacity-0 absolute inset-0 m-auto"
                  )}
                />
                {!isLoaded && <span className="absolute inset-x-0 bottom-2 mx-auto w-16 h-1 rounded-full bg-white/30 animate-pulse" aria-label="Loading photo" />}
              </div>
            ) : (
              <p className="text-sm text-neutral-400">This file can only be opened in Google Drive.</p>
            )}
          </div>
          {/* Fetch the next photo early so swiping feels instant. */}
          {nextSrc && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={nextSrc} alt="" aria-hidden referrerPolicy="no-referrer" className="hidden" />
          )}
          {item.kind === "image" && item.fileUrl && !showOriginal && (
            <button
              type="button"
              onClick={() => setOriginal((s) => new Set(s).add(key))}
              className="absolute top-2 right-3 flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/60 border border-neutral-700 text-[11px] font-semibold text-neutral-200 hover:text-white"
              aria-label="Show the original photo"
            >
              <Sparkles className="w-3 h-3" />
              Original
            </button>
          )}
          {prev && (
            <button type="button" onClick={() => onMove(index - 1)} className="hidden sm:block absolute left-2 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/60 border border-neutral-800" aria-label="Previous">
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
          {next && (
            <button type="button" onClick={() => onMove(index + 1)} className="hidden sm:block absolute right-2 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/60 border border-neutral-800" aria-label="Next">
              <ChevronRight className="w-5 h-5" />
            </button>
          )}
        </div>

        {showInfo && (
          <dl className="mx-4 mb-2 p-3 rounded-2xl bg-neutral-900/95 border border-neutral-800 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
            <dt className="text-neutral-500">Drive</dt>
            <dd className="flex items-center gap-1.5 min-w-0">
              {account && <span className={cn("w-2 h-2 rounded-full flex-shrink-0", account.dot)} />}
              <span className="truncate">{account?.email ?? "Unknown"}</span>
            </dd>
            <dt className="text-neutral-500">Type</dt>
            <dd className="truncate">{KIND_NAMES[item.kind] ?? item.kind} · {item.mimeType}</dd>
            {item.size !== null && (
              <>
                <dt className="text-neutral-500">Size</dt>
                <dd>{formatBytes(item.size)}</dd>
              </>
            )}
            {item.width && item.height && (
              <>
                <dt className="text-neutral-500">Dimensions</dt>
                <dd>
                  {item.width} × {item.height}
                </dd>
              </>
            )}
            {item.time && (
              <>
                <dt className="text-neutral-500">Taken or added</dt>
                <dd>{formatDate(item.time)}</dd>
              </>
            )}
            {item.modifiedTime && (
              <>
                <dt className="text-neutral-500">Changed</dt>
                <dd>{formatDate(item.modifiedTime)}</dd>
              </>
            )}
          </dl>
        )}

        <div className="flex items-center justify-center gap-3 px-4 pt-1 pb-[calc(env(safe-area-inset-bottom,0px)+0.9rem)]">
          {item.downloadUrl && (
            <button type="button" onClick={() => onDownload([item])} className={button} aria-label="Download">
              <Download className="w-4 h-4" />
            </button>
          )}
          <button type="button" onClick={() => onManage(item, "rename")} className={button} aria-label="Rename">
            <Pencil className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => onManage(item, "move")} className={button} aria-label="Move to a folder">
            <FolderInput className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => onManage(item, "trash")} className={cn(button, "text-red-300 hover:text-red-200")} aria-label="Delete">
            <Trash2 className="w-4 h-4" />
          </button>
          {item.webViewLink && (
            <a href={item.webViewLink} target="_blank" rel="noopener noreferrer" className={button} aria-label="Open in Google Drive">
              <ExternalLink className="w-4 h-4" />
            </a>
          )}
        </div>
      </div>
    </Portal>
  );
}

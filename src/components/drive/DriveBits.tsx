"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  Loader2,
  Presentation,
  X,
} from "lucide-react";
import { Portal } from "@/components/Portal";
import { combineQuota, formatBytes, freeBytes, type AccountSummary, type FileKind } from "@/lib/masterDrive";
import { cn } from "@/lib/utils";

/** Small shared pieces of Master Drive's screen: icons, loading placeholders, storage, confirm. */

export function KindIcon({ kind, className }: { kind: FileKind; className?: string }) {
  const Icon =
    kind === "folder" ? Folder
    : kind === "image" ? FileImage
    : kind === "video" ? FileVideo
    : kind === "audio" ? FileAudio
    : kind === "sheet" ? FileSpreadsheet
    : kind === "slides" ? Presentation
    : kind === "archive" ? FileArchive
    : kind === "doc" || kind === "pdf" ? FileText
    : FileIcon;
  return <Icon className={className} />;
}

export function formatDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

// ---- Loading placeholders --------------------------------------------------------------------

/** Grey tiles in the shape of the photo grid, while the first photos load. */
export function GridSkeleton({ count = 18 }: { count?: number }) {
  return (
    <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-1" aria-label="Loading photos" role="status">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="aspect-square rounded-md bg-neutral-800/70 animate-pulse" style={{ animationDelay: `${(i % 6) * 80}ms` }} />
      ))}
    </div>
  );
}

/** Grey rows in the shape of the file list, while it loads. */
export function RowSkeleton({ count = 8 }: { count?: number }) {
  return (
    <ul className="divide-y divide-neutral-900 rounded-2xl border border-neutral-800 bg-neutral-900/50 overflow-hidden" aria-label="Loading files" role="status">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="flex items-center gap-3 px-3 py-2.5">
          <span className="w-9 h-9 rounded-lg bg-neutral-800 animate-pulse flex-shrink-0" />
          <span className="flex-1 space-y-1.5">
            <span className="block h-3 rounded bg-neutral-800 animate-pulse" style={{ width: `${55 + ((i * 17) % 35)}%` }} />
            <span className="block h-2.5 w-1/3 rounded bg-neutral-800/70 animate-pulse" />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A grey card in the shape of a storage card. */
export function CardSkeleton({ lines = 2 }: { lines?: number }) {
  return (
    <div className="p-4 rounded-2xl bg-neutral-900/75 border border-neutral-800" role="status" aria-label="Loading">
      <div className="h-3.5 w-2/5 rounded bg-neutral-800 animate-pulse" />
      <div className="mt-3 h-2 rounded-full bg-neutral-800 animate-pulse" />
      {Array.from({ length: lines - 1 }, (_, i) => (
        <div key={i} className="mt-2 h-2.5 w-3/5 rounded bg-neutral-800/70 animate-pulse" />
      ))}
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="py-6 flex justify-center">
      <Loader2 className="w-5 h-5 text-neutral-500 animate-spin" aria-label={label} />
    </div>
  );
}

/**
 * Loads the next page when the end of a list scrolls into view (with a button as a fallback),
 * and shows a spinner while it loads.
 */
export function LoadMore({ hasMore, loading, onLoad }: { hasMore: boolean; loading: boolean; onLoad: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(onLoad);
  useEffect(() => {
    latest.current = onLoad;
  });
  useEffect(() => {
    const node = ref.current;
    if (!node || !hasMore || loading || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) latest.current();
    }, { rootMargin: "600px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading]);
  if (loading) return <Spinner label="Loading more" />;
  if (!hasMore) return null;
  return (
    <div ref={ref} className="pt-4 flex justify-center">
      <button type="button" onClick={onLoad} className="px-4 py-2 rounded-full bg-neutral-900 border border-neutral-800 text-xs font-semibold">
        Load more
      </button>
    </div>
  );
}

// ---- Storage ---------------------------------------------------------------------------------

export function StorageBar({ account }: { account: AccountSummary }) {
  const quota = account.quota;
  if (!quota) return null;
  const free = freeBytes(quota);
  const pct = quota.limit && quota.usage !== null ? Math.min(100, Math.round((quota.usage / quota.limit) * 100)) : 0;
  return (
    <div className="mt-2">
      <div className="h-1.5 rounded-full bg-neutral-800 overflow-hidden">
        <div className={cn("h-full rounded-full", pct > 90 ? "bg-red-500" : pct > 75 ? "bg-amber-400" : "bg-blue-500")} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-neutral-400">
        {quota.limit === null
          ? `${formatBytes(quota.usage)} used · no limit`
          : `${formatBytes(quota.usage)} of ${formatBytes(quota.limit)} used · ${formatBytes(free === Infinity ? null : free)} free`}
        {quota.trash ? ` · ${formatBytes(quota.trash)} in trash` : ""}
      </p>
    </div>
  );
}

/**
 * Every Drive's storage as one bar: each Drive is a coloured part, with a line per Drive under it.
 * Shows a placeholder while the accounts load.
 */
export function CombinedStorage({
  accounts,
  dots,
  compact = false,
}: {
  accounts: AccountSummary[] | null;
  dots: Map<string, { email: string; dot: string }>;
  compact?: boolean;
}) {
  if (accounts === null) return <CardSkeleton lines={compact ? 2 : 4} />;
  const total = combineQuota(accounts);
  if (!total) return null;
  const working = accounts.filter((a) => a.status === "ok" && !a.error && a.quota?.usage !== null && a.quota);
  const scale = total.limit ?? total.usage;
  const pct = total.limit ? Math.min(100, Math.round((total.usage / total.limit) * 100)) : null;
  return (
    <div className="p-4 rounded-2xl bg-neutral-900/75 border border-neutral-800">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">All Drives</p>
        <p className="text-[11px] text-neutral-400">
          {total.limit === null ? `${formatBytes(total.usage)} used · no limit` : `${formatBytes(total.usage)} of ${formatBytes(total.limit)} · ${pct}% used`}
        </p>
      </div>
      <div className="mt-2 h-2.5 rounded-full bg-neutral-800 overflow-hidden flex" role="img" aria-label="Storage used by each Drive">
        {scale > 0 &&
          working.map((a) => (
            <div
              key={a.id}
              className={cn("h-full first:rounded-l-full", dots.get(a.id)?.dot ?? "bg-blue-500")}
              style={{ width: `${((a.quota?.usage ?? 0) / scale) * 100}%` }}
            />
          ))}
      </div>
      <p className="mt-1.5 text-[11px] text-neutral-400">
        {total.free !== null ? `${formatBytes(total.free)} free in ${total.counted} ${total.counted === 1 ? "Drive" : "Drives"}` : `${total.counted} Drives`}
        {total.trash > 0 ? ` · ${formatBytes(total.trash)} in the trash` : ""}
      </p>
      {!compact && working.length > 1 && (
        <ul className="mt-3 space-y-1.5">
          {working.map((a) => {
            const free = freeBytes(a.quota);
            return (
              <li key={a.id} className="flex items-center gap-2 text-[11px]">
                <span className={cn("w-2 h-2 rounded-full flex-shrink-0", dots.get(a.id)?.dot)} />
                <span className="truncate text-neutral-300 flex-1">{a.email}</span>
                <span className="text-neutral-500 flex-shrink-0">
                  {formatBytes(a.quota?.usage)}
                  {free === Infinity ? " · no limit" : free !== null ? ` · ${formatBytes(free)} free` : ""}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ---- Progress and confirm --------------------------------------------------------------------

/** A small bar at the top of the screen while several files are being changed. */
export function WorkProgress({ work }: { work: { label: string; done: number; total: number } | null }) {
  if (!work) return null;
  const pct = work.total > 0 ? Math.round((work.done / work.total) * 100) : 0;
  return (
    <Portal>
      <div className="fixed inset-x-0 top-0 z-[100] flex justify-center pointer-events-none pt-[calc(env(safe-area-inset-top,0px)+0.5rem)] px-4" role="status" aria-live="polite">
        <div className="w-full max-w-sm rounded-2xl bg-neutral-900/95 border border-neutral-700 shadow-xl px-3 py-2 text-white">
          <div className="flex items-center gap-2 text-xs">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-300" />
            <span className="flex-1 truncate">{work.label}</span>
            <span className="text-neutral-400">
              {work.done} of {work.total}
            </span>
          </div>
          <div className="mt-1.5 h-1 rounded-full bg-neutral-800 overflow-hidden">
            <div className="h-full bg-blue-500 transition-[width]" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>
    </Portal>
  );
}

/** A confirm sheet for steps that can't be undone. */
export function ConfirmSheet({
  title,
  lines,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  title: string;
  lines: string[];
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Portal>
      <div className="fixed inset-0 z-[90] bg-black/70 flex items-end sm:items-center justify-center" onClick={onCancel}>
        <motion.div
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="w-full sm:max-w-md bg-neutral-900 border border-neutral-800 rounded-t-3xl sm:rounded-3xl p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] text-white"
          onClick={(e) => e.stopPropagation()}
          role="alertdialog"
          aria-label={title}
        >
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-base font-extrabold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0" /> {title}
            </h2>
            <button type="button" onClick={onCancel} className="p-1.5 rounded-full text-neutral-400 hover:text-white" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="mt-3 space-y-1.5">
            {lines.map((line) => (
              <p key={line} className="text-xs text-neutral-300">
                {line}
              </p>
            ))}
            <p className="text-xs font-semibold text-red-300">This can&apos;t be undone. Google doesn&apos;t keep a copy.</p>
          </div>
          <div className="mt-5 flex gap-2">
            <button type="button" onClick={onCancel} className="flex-1 py-2.5 rounded-full bg-neutral-800 text-sm font-semibold">
              Cancel
            </button>
            <button type="button" onClick={onConfirm} className="flex-1 py-2.5 rounded-full bg-red-600 hover:bg-red-500 text-sm font-bold">
              {confirmLabel}
            </button>
          </div>
        </motion.div>
      </div>
    </Portal>
  );
}

/**
 * A picture that loads straight from Google when it can (fast, no trip through Flow State's
 * server) and switches to the server's link if Google's short-lived link fails.
 */
export function DriveImg({
  direct,
  fallback,
  ...rest
}: { direct: string | null; fallback: string | null } & Omit<React.ImgHTMLAttributes<HTMLImageElement>, "src">) {
  const [failed, setFailed] = useState<string | null>(null);
  const useDirect = direct && failed !== direct;
  const src = useDirect ? direct : fallback;
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      {...rest}
      src={src}
      referrerPolicy="no-referrer"
      onError={(e) => {
        if (useDirect) setFailed(direct);
        else rest.onError?.(e);
      }}
    />
  );
}

"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CloudUpload,
  Ellipsis,
  ExternalLink,
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  FolderInput,
  FolderOpen,
  HardDrive,
  Images,
  Link2,
  ListChecks,
  Loader2,
  Pencil,
  Play,
  Presentation,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Undo2,
  Unlink,
  UserCircle2,
  X,
} from "lucide-react";
import { AppSwitcher } from "@/components/AppSwitcher";
import { Portal } from "@/components/Portal";
import { ManageSheet, type ManageChange, type ManageMode } from "@/components/drive/ManageSheet";
import { DriveApiError, driveApi, sendToGoogle } from "@/lib/masterDriveClient";
import {
  SCOPE_EXPLAINERS,
  UPLOAD_FOLDER_NAME,
  formatBytes,
  freeBytes,
  type AccountSummary,
  type DriveItem,
  type FileKind,
} from "@/lib/masterDrive";
import type { AppView } from "@/lib/subApps";
import { cn } from "@/lib/utils";

/**
 * Master Drive: the owner's Google Drives in one place (supabase/master_drive.sql,
 * src/app/api/master-drive). Gallery of every photo and video, a file browser per Drive with search
 * across all of them, uploads from the phone, and the linked accounts with their storage.
 */

type Tab = "gallery" | "files" | "accounts";

const ACCOUNT_DOTS = ["bg-sky-400", "bg-emerald-400", "bg-amber-400", "bg-fuchsia-400", "bg-rose-400", "bg-lime-400", "bg-cyan-400", "bg-orange-400"];

const LINK_RESULTS: Record<string, { ok: boolean; text: string }> = {
  ok: { ok: true, text: "Google account linked." },
  denied: { ok: false, text: "Google sign-in was cancelled, so nothing was linked." },
  scopes: { ok: false, text: "The Drive box needs to be ticked on Google's screen. Nothing was linked; try again." },
  expired: { ok: false, text: "That sign-in took too long or was opened in another browser. Try again." },
  no_refresh: { ok: false, text: "Google didn't send a lasting sign-in. Remove Flow State in that Google account's Third-party connections, then link again." },
  too_many: { ok: false, text: "You can link up to 8 Google accounts." },
  not_configured: { ok: false, text: "Master Drive isn't set up in Vercel yet." },
  save_failed: { ok: false, text: "Couldn't save the account. Are Master Drive's database tables added?" },
  google_error: { ok: false, text: "Google sign-in didn't finish. Try again." },
};

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong";
}

function KindIcon({ kind, className }: { kind: FileKind; className?: string }) {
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

function formatDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function StorageBar({ account }: { account: AccountSummary }) {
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
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Viewer
// ---------------------------------------------------------------------------

function Viewer({
  items,
  index,
  accountsById,
  onClose,
  onMove,
  onManage,
}: {
  items: DriveItem[];
  index: number;
  accountsById: Map<string, { email: string; dot: string }>;
  onClose: () => void;
  onMove: (next: number) => void;
  onManage: (item: DriveItem, mode: ManageMode) => void;
}) {
  const item = items[index];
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

  return (
    <Portal>
      <div className="fixed inset-0 z-[80] bg-black/95 flex flex-col text-white" role="dialog" aria-label={item.name}>
        <div className="flex items-center justify-between gap-2 px-4 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">{item.name}</p>
            <p className="text-[11px] text-neutral-400 flex items-center gap-1.5 truncate">
              {account && <span className={cn("w-2 h-2 rounded-full flex-shrink-0", account.dot)} />}
              {account?.email} {item.size ? `· ${formatBytes(item.size)}` : ""} {item.time ? `· ${formatDate(item.time)}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button type="button" onClick={() => onManage(item, "rename")} className="p-2 rounded-full bg-neutral-900 border border-neutral-800 text-neutral-300 hover:text-white" aria-label="Rename">
              <Pencil className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => onManage(item, "move")} className="p-2 rounded-full bg-neutral-900 border border-neutral-800 text-neutral-300 hover:text-white" aria-label="Move to a folder">
              <FolderInput className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => onManage(item, "trash")} className="p-2 rounded-full bg-neutral-900 border border-neutral-800 text-red-300 hover:text-red-200" aria-label="Delete">
              <Trash2 className="w-4 h-4" />
            </button>
            {item.webViewLink && (
              <a
                href={item.webViewLink}
                target="_blank"
                rel="noopener noreferrer"
                className="p-2 rounded-full bg-neutral-900 border border-neutral-800 text-neutral-300 hover:text-white"
                aria-label="Open in Google Drive"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
            <button type="button" onClick={onClose} className="p-2 rounded-full bg-neutral-900 border border-neutral-800 text-neutral-300 hover:text-white" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="relative flex-1 min-h-0 flex items-center justify-center px-2 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)]">
          {item.kind === "video" && item.fileUrl ? (
            <video key={item.id} src={item.fileUrl} poster={item.thumbUrl ?? undefined} controls playsInline className="max-w-full max-h-full rounded-lg" />
          ) : item.fileUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={item.id} src={item.fileUrl} alt={item.name} className="max-w-full max-h-full object-contain rounded-lg" />
          ) : (
            <p className="text-sm text-neutral-400">This file can only be opened in Google Drive.</p>
          )}
          {index > 0 && (
            <button type="button" onClick={() => onMove(index - 1)} className="absolute left-2 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/60 border border-neutral-800" aria-label="Previous">
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
          {index < items.length - 1 && (
            <button type="button" onClick={() => onMove(index + 1)} className="absolute right-2 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/60 border border-neutral-800" aria-label="Next">
              <ChevronRight className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>
    </Portal>
  );
}

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------

interface UploadJob {
  key: string;
  file: File;
  progress: number;
  state: "waiting" | "uploading" | "done" | "failed";
  message: string | null;
}

function UploadSheet({
  files,
  accounts,
  onClose,
  onDone,
}: {
  files: File[];
  accounts: AccountSummary[];
  onClose: () => void;
  onDone: () => void;
}) {
  const usable = accounts.filter((a) => a.status === "ok" && !a.error);
  const [target, setTarget] = useState<string>("auto");
  const [jobs, setJobs] = useState<UploadJob[]>(() =>
    files.map((file, i) => ({ key: `${i}:${file.name}:${file.size}`, file, progress: 0, state: "waiting", message: null }))
  );
  const [running, setRunning] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const total = files.reduce((sum, f) => sum + f.size, 0);
  const finished = jobs.every((j) => j.state === "done" || j.state === "failed");
  const started = jobs.some((j) => j.state !== "waiting");

  const update = (key: string, patch: Partial<UploadJob>) => setJobs((list) => list.map((j) => (j.key === key ? { ...j, ...patch } : j)));

  const start = async () => {
    setRunning(true);
    abort.current = new AbortController();
    let anyDone = false;
    for (const job of jobs) {
      if (job.state === "done") continue;
      if (abort.current.signal.aborted) break;
      update(job.key, { state: "uploading", progress: 0, message: null });
      try {
        const opened = await driveApi<{ uploadUrl: string; account: { id: string; email: string } }>("/upload", {
          method: "POST",
          body: JSON.stringify({ name: job.file.name, mimeType: job.file.type || "application/octet-stream", size: job.file.size, target }),
        });
        await sendToGoogle(opened.uploadUrl, job.file, (p) => update(job.key, { progress: p }), abort.current.signal);
        update(job.key, { state: "done", progress: 1, message: opened.account.email });
        anyDone = true;
      } catch (e) {
        update(job.key, { state: "failed", message: errorText(e) });
      }
    }
    setRunning(false);
    if (anyDone) onDone();
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-[70] bg-black/70 flex items-end sm:items-center justify-center" onClick={() => !running && onClose()}>
        <motion.div
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="w-full sm:max-w-md max-h-[85vh] overflow-y-auto bg-neutral-900 border border-neutral-800 rounded-t-3xl sm:rounded-3xl p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] text-white"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-extrabold">
              Upload {files.length} {files.length === 1 ? "file" : "files"} · {formatBytes(total)}
            </h2>
            <button type="button" disabled={running} onClick={onClose} className="p-1.5 rounded-full text-neutral-400 hover:text-white disabled:opacity-40" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          </div>

          {!started && (
            <div className="mt-4 space-y-2">
              <p className="text-xs text-neutral-400">Which Drive? Files go into a &ldquo;{UPLOAD_FOLDER_NAME}&rdquo; folder there.</p>
              <label className={cn("flex items-center gap-3 p-3 rounded-2xl border cursor-pointer", target === "auto" ? "border-blue-500/60 bg-blue-500/10" : "border-neutral-800")}>
                <input type="radio" name="target" checked={target === "auto"} onChange={() => setTarget("auto")} className="accent-blue-500" />
                <span className="text-sm font-semibold">Most free space</span>
                <span className="text-[11px] text-neutral-400 ml-auto">picked for each file</span>
              </label>
              {usable.map((a) => {
                const free = freeBytes(a.quota);
                return (
                  <label key={a.id} className={cn("flex items-center gap-3 p-3 rounded-2xl border cursor-pointer", target === a.id ? "border-blue-500/60 bg-blue-500/10" : "border-neutral-800")}>
                    <input type="radio" name="target" checked={target === a.id} onChange={() => setTarget(a.id)} className="accent-blue-500" />
                    <span className="text-sm truncate">{a.email}</span>
                    <span className="text-[11px] text-neutral-400 ml-auto flex-shrink-0">{free === Infinity ? "no limit" : free !== null ? `${formatBytes(free)} free` : ""}</span>
                  </label>
                );
              })}
            </div>
          )}

          <ul className="mt-4 space-y-2">
            {jobs.map((job) => (
              <li key={job.key} className="p-2.5 rounded-xl bg-neutral-950/60 border border-neutral-800">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate">{job.file.name}</span>
                  <span
                    className={cn(
                      "flex-shrink-0 font-semibold",
                      job.state === "done" ? "text-emerald-300" : job.state === "failed" ? "text-red-300" : "text-neutral-400"
                    )}
                  >
                    {job.state === "done" ? "Done" : job.state === "failed" ? "Failed" : job.state === "uploading" ? `${Math.round(job.progress * 100)}%` : formatBytes(job.file.size)}
                  </span>
                </div>
                {job.state === "uploading" && (
                  <div className="mt-1.5 h-1 rounded-full bg-neutral-800 overflow-hidden">
                    <div className="h-full bg-blue-500 transition-[width]" style={{ width: `${Math.round(job.progress * 100)}%` }} />
                  </div>
                )}
                {job.message && <p className={cn("mt-1 text-[11px]", job.state === "failed" ? "text-red-300" : "text-neutral-500")}>{job.state === "done" ? `In ${job.message}` : job.message}</p>}
              </li>
            ))}
          </ul>

          <div className="mt-4 flex gap-2">
            {running ? (
              <button type="button" onClick={() => abort.current?.abort()} className="flex-1 py-2.5 rounded-full bg-neutral-800 text-sm font-semibold">
                Stop after this file
              </button>
            ) : finished && started ? (
              <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-full bg-blue-600 hover:bg-blue-500 text-sm font-bold">
                Close
              </button>
            ) : (
              <button
                type="button"
                disabled={usable.length === 0}
                onClick={() => void start()}
                className="flex-1 py-2.5 rounded-full bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-sm font-bold flex items-center justify-center gap-1.5"
              >
                <CloudUpload className="w-4 h-4" /> {started ? "Retry failed" : "Upload"}
              </button>
            )}
          </div>
          {usable.length === 0 && <p className="mt-2 text-[11px] text-amber-300">Link a Google account first, on the Accounts tab.</p>}
        </motion.div>
      </div>
    </Portal>
  );
}

// ---------------------------------------------------------------------------
// The app
// ---------------------------------------------------------------------------

interface ListState {
  items: DriveItem[];
  cursor: string | null;
  loading: boolean;
  error: string | null;
  problems: { accountId: string; error: string }[];
}

const EMPTY_LIST: ListState = { items: [], cursor: null, loading: false, error: null, problems: [] };

export function MasterDriveApp({ onSwitchApp }: { onSwitchApp: (view: AppView) => void }) {
  const [tab, setTab] = useState<Tab>("gallery");
  const [accounts, setAccounts] = useState<AccountSummary[] | null>(null);
  const [redirectUri, setRedirectUri] = useState<string | null>(null);
  const [setupError, setSetupError] = useState<DriveApiError | null>(null);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string; undo?: () => void } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [galleryAccount, setGalleryAccount] = useState<string>("all");
  const [gallery, setGallery] = useState<ListState>(EMPTY_LIST);
  const [folderPath, setFolderPath] = useState<{ accountId: string; trail: { id: string; name: string }[] } | null>(null);
  const [folder, setFolder] = useState<ListState>(EMPTY_LIST);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<ListState>(EMPTY_LIST);
  const [viewer, setViewer] = useState<{ items: DriveItem[]; index: number } | null>(null);
  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [manage, setManage] = useState<{ items: DriveItem[]; mode: ManageMode } | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Map<string, DriveItem>>(new Map());

  const accountsById = useMemo(() => {
    const map = new Map<string, { email: string; dot: string }>();
    (accounts ?? []).forEach((a, i) => map.set(a.id, { email: a.email, dot: ACCOUNT_DOTS[i % ACCOUNT_DOTS.length] }));
    return map;
  }, [accounts]);

  const loadAccounts = useCallback(async () => {
    setAccountsError(null);
    try {
      const data = await driveApi<{ accounts: AccountSummary[]; redirectUri: string }>("/accounts");
      setAccounts(data.accounts);
      setRedirectUri(data.redirectUri);
      setSetupError(null);
    } catch (e) {
      if (e instanceof DriveApiError && (e.code === "not_configured" || e.code === "no_tables" || e.code === "key_mismatch" || e.status === 403)) {
        setSetupError(e);
        setAccounts([]);
      } else {
        setAccountsError(errorText(e));
        setAccounts((current) => current ?? []);
      }
    }
  }, []);

  // Result of a Google sign-in (?linked=...), then tidy the address bar.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const linked = params.get("linked");
    if (!linked) return;
    const frame = window.requestAnimationFrame(() => {
      setNotice(LINK_RESULTS[linked] ?? LINK_RESULTS.google_error);
      setTab(linked === "ok" ? "gallery" : "accounts");
    });
    params.delete("linked");
    const rest = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadAccounts(), 0);
    return () => window.clearTimeout(timer);
  }, [loadAccounts]);

  const linkedCount = (accounts ?? []).filter((a) => a.status === "ok").length;


  const loadGallery = useCallback(
    async (more = false) => {
      setGallery((s) => ({ ...s, loading: true, error: null, ...(more ? {} : { items: [], cursor: null }) }));
      try {
        const params = new URLSearchParams({ view: "gallery" });
        if (galleryAccount !== "all") params.set("account", galleryAccount);
        if (more && gallery.cursor) params.set("cursor", gallery.cursor);
        const data = await driveApi<{ items: DriveItem[]; cursor: string | null; problems: ListState["problems"] }>(`/files?${params}`);
        setGallery((s) => ({ items: more ? [...s.items, ...data.items] : data.items, cursor: data.cursor, loading: false, error: null, problems: data.problems }));
      } catch (e) {
        setGallery((s) => ({ ...s, loading: false, error: errorText(e) }));
      }
    },
    [galleryAccount, gallery.cursor]
  );

  // Gallery: (re)load when shown with linked accounts, or when the account filter changes.
  const galleryKey = `${galleryAccount}:${linkedCount}`;
  const loadedGalleryKey = useRef<string | null>(null);
  useEffect(() => {
    if (tab !== "gallery" || linkedCount === 0 || loadedGalleryKey.current === galleryKey) return;
    loadedGalleryKey.current = galleryKey;
    const timer = window.setTimeout(() => void loadGallery(false), 0);
    return () => window.clearTimeout(timer);
  }, [tab, linkedCount, galleryKey, loadGallery]);

  const openFolder = useCallback(async (accountId: string, trail: { id: string; name: string }[]) => {
    setFolderPath({ accountId, trail });
    setFolder({ ...EMPTY_LIST, loading: true });
    try {
      const current = trail[trail.length - 1];
      const params = new URLSearchParams({ view: "folder", account: accountId, folder: current.id });
      const data = await driveApi<{ items: DriveItem[]; cursor: string | null; problems: ListState["problems"] }>(`/files?${params}`);
      setFolder({ items: data.items, cursor: data.cursor, loading: false, error: data.problems[0]?.error ?? null, problems: data.problems });
    } catch (e) {
      setFolder({ ...EMPTY_LIST, error: errorText(e) });
    }
  }, []);

  const moreInFolder = async () => {
    if (!folderPath || !folder.cursor) return;
    setFolder((s) => ({ ...s, loading: true }));
    try {
      const current = folderPath.trail[folderPath.trail.length - 1];
      const params = new URLSearchParams({ view: "folder", account: folderPath.accountId, folder: current.id, cursor: folder.cursor });
      const data = await driveApi<{ items: DriveItem[]; cursor: string | null }>(`/files?${params}`);
      setFolder((s) => ({ ...s, items: [...s.items, ...data.items], cursor: data.cursor, loading: false }));
    } catch (e) {
      setFolder((s) => ({ ...s, loading: false, error: errorText(e) }));
    }
  };

  // Search across every Drive, a moment after typing stops.
  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) {
      const frame = window.requestAnimationFrame(() => setSearch(EMPTY_LIST));
      return () => window.cancelAnimationFrame(frame);
    }
    const timer = window.setTimeout(async () => {
      setSearch((s) => ({ ...s, loading: true, error: null }));
      try {
        const data = await driveApi<{ items: DriveItem[]; cursor: string | null; problems: ListState["problems"] }>(`/files?${new URLSearchParams({ view: "search", q: text })}`);
        setSearch({ items: data.items, cursor: data.cursor, loading: false, error: null, problems: data.problems });
      } catch (e) {
        setSearch({ ...EMPTY_LIST, error: errorText(e) });
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [query]);

  // ---- Rename, move and delete -------------------------------------------------------------------

  const itemKey = (item: { accountId: string; id: string }) => `${item.accountId}:${item.id}`;

  /** Applies a change to every list on screen (gallery, folder, search and the open viewer). */
  const patchLists = useCallback((fn: (items: DriveItem[]) => DriveItem[]) => {
    setGallery((s) => ({ ...s, items: fn(s.items) }));
    setFolder((s) => ({ ...s, items: fn(s.items) }));
    setSearch((s) => ({ ...s, items: fn(s.items) }));
    setViewer((v) => {
      if (!v) return v;
      const current = v.items[v.index];
      const items = fn(v.items);
      if (items.length === 0) return null;
      const stillThere = current ? items.findIndex((i) => i.id === current.id && i.accountId === current.accountId) : -1;
      return { items, index: stillThere >= 0 ? stillThere : Math.min(v.index, items.length - 1) };
    });
  }, []);

  /** Why these items can't be changed (an account linked before delete and move existed), or null. */
  const manageBlocked = (items: DriveItem[]): string | null => {
    const old = (accounts ?? []).filter((a) => items.some((i) => i.accountId === a.id) && !a.canManage);
    if (old.length === 0) return null;
    return `Reconnect ${old.map((a) => a.email).join(", ")} on the Accounts tab to turn on rename, move and delete. Google will ask for full Drive access once.`;
  };

  const callManage = (item: DriveItem, body: Record<string, unknown>) =>
    driveApi<{ item: DriveItem }>("/manage", { method: "POST", body: JSON.stringify({ accountId: item.accountId, fileId: item.id, ...body }) });

  const restore = async (items: DriveItem[]) => {
    setNotice({ ok: true, text: `Restoring ${items.length === 1 ? "1 file" : `${items.length} files`}…` });
    let back = 0;
    for (const item of items) {
      try {
        await callManage(item, { action: "restore" });
        back += 1;
      } catch {
        // Counted below.
      }
    }
    setNotice({
      ok: back === items.length,
      text: back === items.length ? `Restored ${back === 1 ? "1 file" : `${back} files`}.` : `Restored ${back} of ${items.length}. The rest are still in Google Drive's trash.`,
    });
    loadedGalleryKey.current = null;
    if (tab === "gallery") void loadGallery(false);
    else if (folderPath) void openFolder(folderPath.accountId, folderPath.trail);
  };

  /** Runs a change on each item in turn. Throws only when nothing worked, so the sheet can show why. */
  const runManage = async (items: DriveItem[], change: ManageChange) => {
    const done: DriveItem[] = [];
    const updated = new Map<string, DriveItem>();
    let lastError: string | null = null;
    for (const item of items) {
      try {
        const body =
          change.action === "rename" ? { action: "rename", name: change.name }
          : change.action === "move" ? { action: "move", folderId: change.folderId }
          : { action: "trash" };
        const result = await callManage(item, body);
        done.push(item);
        updated.set(itemKey(item), result.item);
      } catch (e) {
        lastError = errorText(e);
      }
    }
    if (done.length === 0) throw new Error(lastError ?? "Nothing changed.");

    const doneKeys = new Set(done.map(itemKey));
    if (change.action === "trash") {
      patchLists((list) => list.filter((i) => !doneKeys.has(itemKey(i))));
    } else if (change.action === "move") {
      // It left the folder on screen; elsewhere it stays, with its new details.
      setFolder((s) => ({ ...s, items: s.items.filter((i) => !doneKeys.has(itemKey(i))) }));
      setGallery((s) => ({ ...s, items: s.items.map((i) => updated.get(itemKey(i)) ?? i) }));
      setSearch((s) => ({ ...s, items: s.items.map((i) => updated.get(itemKey(i)) ?? i) }));
    } else {
      patchLists((list) => list.map((i) => updated.get(itemKey(i)) ?? i));
    }
    setSelected(new Map());
    setSelecting(false);

    const count = done.length === 1 ? (change.action === "rename" ? "Renamed" : "1 file") : `${done.length} files`;
    const failedPart = done.length < items.length ? ` ${items.length - done.length} couldn't be changed: ${lastError}` : "";
    if (change.action === "trash") {
      setNotice({ ok: !failedPart, text: `Moved ${count} to the trash.${failedPart}`, undo: () => void restore(done) });
      void loadAccounts();
    } else if (change.action === "move") {
      setNotice({ ok: !failedPart, text: `Moved ${count} to "${change.folderName}".${failedPart}` });
    } else {
      setNotice({ ok: true, text: `Renamed to "${change.name}".` });
    }
  };

  const toggleSelected = (item: DriveItem) =>
    setSelected((current) => {
      const next = new Map(current);
      const key = itemKey(item);
      if (next.has(key)) next.delete(key);
      else next.set(key, item);
      return next;
    });

  const connect = async (loginHint?: string) => {
    setBusy(loginHint ? `reconnect:${loginHint}` : "connect");
    setNotice(null);
    try {
      const data = await driveApi<{ url: string }>("/connect", { method: "POST", body: JSON.stringify({ loginHint }) });
      const url = new URL(data.url);
      if (url.protocol !== "https:" || url.hostname !== "accounts.google.com") throw new Error("Unexpected sign-in address");
      window.location.assign(url.toString());
    } catch (e) {
      setBusy(null);
      setNotice({ ok: false, text: errorText(e) });
    }
  };

  const disconnect = async (account: AccountSummary) => {
    if (!window.confirm(`Unlink ${account.email}? Its files stay in Google Drive; Master Drive just stops showing them.`)) return;
    setBusy(`unlink:${account.id}`);
    try {
      const result = await driveApi<{ revoked: boolean }>(`/accounts?id=${encodeURIComponent(account.id)}`, { method: "DELETE" });
      setNotice({
        ok: true,
        text: result.revoked ? `${account.email} unlinked and its sign-in cancelled at Google.` : `${account.email} unlinked. Google didn't confirm the sign-in was cancelled; you can remove Flow State in that account's Third-party connections.`,
      });
      loadedGalleryKey.current = null;
      if (folderPath?.accountId === account.id) setFolderPath(null);
      await loadAccounts();
    } catch (e) {
      setNotice({ ok: false, text: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const forgetAll = async () => {
    if (!window.confirm("Forget every linked Google account? Use this only after changing MASTER_DRIVE_KEY. You'll link them again afterwards.")) return;
    setBusy("forget");
    try {
      await driveApi("/forget", { method: "POST" });
      setNotice({ ok: true, text: "All accounts forgotten. Link them again, and remove the old Flow State access in each Google account's Third-party connections." });
      await loadAccounts();
    } catch (e) {
      setNotice({ ok: false, text: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const pickFiles = () => fileInput.current?.click();

  const openItem = (item: DriveItem, list: DriveItem[]) => {
    if (item.kind === "folder") {
      setQuery("");
      const trail = folderPath && folderPath.accountId === item.accountId && !query ? [...folderPath.trail, { id: item.id, name: item.name }] : [{ id: "root", name: "My Drive" }, { id: item.id, name: item.name }];
      setTab("files");
      void openFolder(item.accountId, trail);
      return;
    }
    if (item.fileUrl) {
      const media = list.filter((i) => i.fileUrl);
      setViewer({ items: media, index: Math.max(0, media.findIndex((i) => i.id === item.id && i.accountId === item.accountId)) });
      return;
    }
    if (item.webViewLink) window.open(item.webViewLink, "_blank", "noopener,noreferrer");
  };

  const refresh = () => {
    if (tab === "accounts") void loadAccounts();
    else if (tab === "gallery") void loadGallery(false);
    else if (folderPath) void openFolder(folderPath.accountId, folderPath.trail);
    else void loadAccounts();
  };

  const header = (
    <header className="relative flex-shrink-0 flex items-center justify-between gap-2 px-4 lg:px-8 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] lg:pt-4 pb-3 max-w-6xl mx-auto w-full border-b border-neutral-900">
      <div className="flex items-center gap-2 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-500 via-blue-600 to-violet-600 flex items-center justify-center flex-shrink-0 shadow-lg shadow-blue-500/20">
          <HardDrive className="w-4 h-4 text-white" />
        </div>
        <div className="min-w-0">
          <h1 className="text-sm lg:text-lg font-extrabold tracking-tight truncate">Master Drive</h1>
          <p className="text-[10px] lg:text-xs text-neutral-400 truncate">
            {accounts === null ? "Loading…" : `${linkedCount} ${linkedCount === 1 ? "Drive" : "Drives"} linked`}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        <button type="button" onClick={refresh} className="p-2 rounded-full bg-neutral-900 border border-neutral-800 text-neutral-300 hover:text-white" aria-label="Refresh">
          <RefreshCw className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={pickFiles}
          disabled={linkedCount === 0}
          className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-full bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-bold"
        >
          <CloudUpload className="w-4 h-4" /> Upload
        </button>
        <AppSwitcher current="drive" onSelect={onSwitchApp} />
      </div>
    </header>
  );

  const tabs: { id: Tab; label: string; icon: React.ElementType }[] = [
    { id: "gallery", label: "Gallery", icon: Images },
    { id: "files", label: "Files", icon: FolderOpen },
    { id: "accounts", label: "Accounts", icon: UserCircle2 },
  ];

  const problemsLine = (problems: ListState["problems"]) =>
    problems.length > 0 && (
      <p className="mb-3 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-200">
        {problems.map((p) => `${accountsById.get(p.accountId)?.email ?? "A Drive"}: ${p.error}`).join(" · ")}
      </p>
    );

  const fileRows = (items: DriveItem[], showAccount: boolean) => (
    <ul className="divide-y divide-neutral-900 rounded-2xl border border-neutral-800 bg-neutral-900/50 overflow-hidden">
      {items.map((item) => {
        const acct = accountsById.get(item.accountId);
        return (
          <li key={`${item.accountId}:${item.id}`} className="flex items-center">
            <button type="button" onClick={() => openItem(item, items)} className="flex-1 min-w-0 flex items-center gap-3 px-3 py-2.5 text-left hover:bg-neutral-800/50">
              {item.thumbUrl && item.kind !== "folder" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.thumbUrl} alt="" loading="lazy" decoding="async" className="w-9 h-9 rounded-lg object-cover flex-shrink-0 bg-neutral-800" />
              ) : (
                <span className="w-9 h-9 rounded-lg bg-neutral-800 flex items-center justify-center flex-shrink-0">
                  <KindIcon kind={item.kind} className={cn("w-4 h-4", item.kind === "folder" ? "text-blue-300" : "text-neutral-300")} />
                </span>
              )}
              <span className="flex-1 min-w-0">
                <span className="block text-sm truncate">{item.name}</span>
                <span className="block text-[11px] text-neutral-500 truncate">
                  {showAccount && acct ? `${acct.email} · ` : ""}
                  {item.kind === "folder" ? "Folder" : [formatBytes(item.size), formatDate(item.modifiedTime)].filter(Boolean).join(" · ")}
                </span>
              </span>
              {showAccount && acct && <span className={cn("w-2 h-2 rounded-full flex-shrink-0", acct.dot)} />}
            </button>
            <button
              type="button"
              onClick={() => setManage({ items: [item], mode: "menu" })}
              className="flex-shrink-0 p-3 text-neutral-500 hover:text-white"
              aria-label={`Rename, move or delete ${item.name}`}
            >
              <Ellipsis className="w-4 h-4" />
            </button>
          </li>
        );
      })}
    </ul>
  );

  const noAccounts = accounts !== null && linkedCount === 0 && !setupError;

  return (
    <div className="fixed inset-0 w-full flex flex-col bg-neutral-950 text-white overflow-hidden">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(59,130,246,0.12),transparent_55%)]" />
      {header}

      <nav className="relative flex-shrink-0 max-w-6xl mx-auto w-full px-4 lg:px-8 pt-3 flex gap-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border",
              tab === t.id ? "bg-blue-600/20 border-blue-500/50 text-blue-200" : "bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white"
            )}
          >
            <t.icon className="w-3.5 h-3.5" /> {t.label}
          </button>
        ))}
      </nav>

      <main className="relative flex-1 min-h-0 overflow-y-auto overscroll-y-contain">
        <div className="max-w-6xl mx-auto w-full px-4 lg:px-8 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)]">
          <AnimatePresence>
            {notice && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className={cn(
                  "mb-3 px-3 py-2 rounded-xl border text-xs flex items-start gap-2",
                  notice.ok ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-200" : "bg-red-500/10 border-red-500/25 text-red-200"
                )}
              >
                <span className="flex-1">{notice.text}</span>
                {notice.undo && (
                  <button
                    type="button"
                    onClick={() => {
                      const undo = notice.undo;
                      setNotice(null);
                      undo?.();
                    }}
                    className="flex items-center gap-1 font-bold underline underline-offset-2"
                  >
                    <Undo2 className="w-3.5 h-3.5" /> Undo
                  </button>
                )}
                <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="opacity-70 hover:opacity-100">
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {setupError && (
            <div className="mb-4 p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-sm">
              <p className="font-semibold text-amber-200 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" /> {setupError.message}
              </p>
              {setupError.code === "not_configured" && (
                <div className="mt-2 text-xs text-amber-100/90 space-y-1">
                  {setupError.missing.length > 0 && <p>Add these in Vercel (Production), then redeploy: {setupError.missing.join(", ")}.</p>}
                  {setupError.problem && <p>{setupError.problem}</p>}
                </div>
              )}
              {setupError.code === "key_mismatch" && (
                <button type="button" disabled={busy === "forget"} onClick={() => void forgetAll()} className="mt-3 px-3 py-1.5 rounded-full bg-red-600 hover:bg-red-500 text-xs font-bold disabled:opacity-50">
                  Forget all accounts
                </button>
              )}
            </div>
          )}

          {accountsError && tab !== "accounts" && <p className="mb-3 text-xs text-red-300">{accountsError}</p>}

          {/* Gallery */}
          {tab === "gallery" &&
            (noAccounts ? (
              <EmptyState onConnect={() => setTab("accounts")} />
            ) : (
              <>
                {(accounts?.length ?? 0) > 1 && (
                  <div className="flex gap-1.5 overflow-x-auto pb-2 -mx-1 px-1">
                    {[{ id: "all", email: "All Drives" }, ...(accounts ?? []).filter((a) => a.status === "ok")].map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setGalleryAccount(a.id)}
                        className={cn(
                          "flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border whitespace-nowrap",
                          galleryAccount === a.id ? "bg-neutral-100 text-neutral-900 border-neutral-100" : "bg-neutral-900 border-neutral-800 text-neutral-300"
                        )}
                      >
                        {a.id !== "all" && <span className={cn("w-2 h-2 rounded-full", accountsById.get(a.id)?.dot)} />}
                        {a.email}
                      </button>
                    ))}
                  </div>
                )}
                {problemsLine(gallery.problems)}
                {gallery.error && <p className="mb-3 text-xs text-red-300">{gallery.error}</p>}
                {gallery.items.length > 0 && (
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[11px] text-neutral-500">{selecting ? (selected.size > 0 ? `${selected.size} selected` : "Tap photos to select them") : `${gallery.items.length} shown`}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setSelecting((on) => !on);
                        setSelected(new Map());
                      }}
                      className={cn(
                        "flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border",
                        selecting ? "bg-neutral-100 text-neutral-900 border-neutral-100" : "bg-neutral-900 border-neutral-800 text-neutral-300"
                      )}
                    >
                      <ListChecks className="w-3.5 h-3.5" /> {selecting ? "Done" : "Select"}
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-1">
                  {gallery.items.map((item, index) => (
                    <button
                      key={`${item.accountId}:${item.id}`}
                      type="button"
                      onClick={() => (selecting ? toggleSelected(item) : setViewer({ items: gallery.items, index }))}
                      className={cn("relative aspect-square overflow-hidden rounded-md bg-neutral-900", selecting && selected.has(itemKey(item)) && "ring-2 ring-blue-500")}
                      aria-label={item.name}
                      aria-pressed={selecting ? selected.has(itemKey(item)) : undefined}
                    >
                      {item.thumbUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.thumbUrl} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                      ) : (
                        <span className="w-full h-full flex items-center justify-center">
                          <KindIcon kind={item.kind} className="w-6 h-6 text-neutral-500" />
                        </span>
                      )}
                      {item.kind === "video" && (
                        <span className="absolute bottom-1 left-1 p-1 rounded-full bg-black/60">
                          <Play className="w-3 h-3 fill-current" />
                        </span>
                      )}
                      {galleryAccount === "all" && (accounts?.length ?? 0) > 1 && !selecting && (
                        <span className={cn("absolute top-1 right-1 w-2 h-2 rounded-full ring-2 ring-black/40", accountsById.get(item.accountId)?.dot)} />
                      )}
                      {selecting && (
                        <span className={cn("absolute top-1 right-1 rounded-full", selected.has(itemKey(item)) ? "text-blue-400 bg-white" : "w-5 h-5 border-2 border-white/80 bg-black/30")}>
                          {selected.has(itemKey(item)) && <CircleCheck className="w-5 h-5" />}
                        </span>
                      )}
                      {selecting && selected.has(itemKey(item)) && <span className="absolute inset-0 bg-blue-500/20" />}
                    </button>
                  ))}
                </div>
                {gallery.loading && <Loading />}
                {!gallery.loading && gallery.items.length === 0 && !gallery.error && linkedCount > 0 && (
                  <p className="mt-8 text-center text-sm text-neutral-500">No photos or videos yet.</p>
                )}
                {!gallery.loading && gallery.cursor && (
                  <button type="button" onClick={() => void loadGallery(true)} className="mt-4 mx-auto block px-4 py-2 rounded-full bg-neutral-900 border border-neutral-800 text-xs font-semibold">
                    Load more
                  </button>
                )}
              </>
            ))}

          {/* Files */}
          {tab === "files" &&
            (noAccounts ? (
              <EmptyState onConnect={() => setTab("accounts")} />
            ) : (
              <>
                <label className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-neutral-900 border border-neutral-800 mb-3">
                  <Search className="w-4 h-4 text-neutral-500" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search every Drive"
                    className="flex-1 bg-transparent text-sm outline-none placeholder:text-neutral-500"
                    enterKeyHint="search"
                  />
                  {query && (
                    <button type="button" onClick={() => setQuery("")} aria-label="Clear search">
                      <X className="w-4 h-4 text-neutral-500" />
                    </button>
                  )}
                </label>

                {query.trim().length >= 2 ? (
                  <>
                    {problemsLine(search.problems)}
                    {search.error && <p className="mb-3 text-xs text-red-300">{search.error}</p>}
                    {search.items.length > 0 && fileRows(search.items, true)}
                    {search.loading && <Loading />}
                    {!search.loading && !search.error && search.items.length === 0 && <p className="mt-6 text-center text-sm text-neutral-500">Nothing with that name.</p>}
                  </>
                ) : folderPath ? (
                  <>
                    <div className="flex items-center gap-1 text-xs text-neutral-400 mb-3 overflow-x-auto whitespace-nowrap">
                      <button type="button" onClick={() => setFolderPath(null)} className="hover:text-white">
                        Drives
                      </button>
                      <ChevronRight className="w-3 h-3 flex-shrink-0" />
                      <span className={cn("w-2 h-2 rounded-full flex-shrink-0", accountsById.get(folderPath.accountId)?.dot)} />
                      <span className="text-neutral-300">{accountsById.get(folderPath.accountId)?.email}</span>
                      {folderPath.trail.map((crumb, i) => (
                        <React.Fragment key={`${crumb.id}:${i}`}>
                          <ChevronRight className="w-3 h-3 flex-shrink-0" />
                          <button
                            type="button"
                            disabled={i === folderPath.trail.length - 1}
                            onClick={() => void openFolder(folderPath.accountId, folderPath.trail.slice(0, i + 1))}
                            className={cn(i === folderPath.trail.length - 1 ? "text-white font-semibold" : "hover:text-white")}
                          >
                            {crumb.name}
                          </button>
                        </React.Fragment>
                      ))}
                    </div>
                    {folder.error && <p className="mb-3 text-xs text-red-300">{folder.error}</p>}
                    {folder.items.length > 0 && fileRows(folder.items, false)}
                    {folder.loading && <Loading />}
                    {!folder.loading && !folder.error && folder.items.length === 0 && <p className="mt-6 text-center text-sm text-neutral-500">This folder is empty.</p>}
                    {!folder.loading && folder.cursor && (
                      <button type="button" onClick={() => void moreInFolder()} className="mt-4 mx-auto block px-4 py-2 rounded-full bg-neutral-900 border border-neutral-800 text-xs font-semibold">
                        Load more
                      </button>
                    )}
                  </>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(accounts ?? []).map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        disabled={a.status !== "ok"}
                        onClick={() => void openFolder(a.id, [{ id: "root", name: "My Drive" }])}
                        className="text-left p-4 rounded-2xl bg-neutral-900/75 border border-neutral-800 hover:border-blue-500/40 disabled:opacity-50"
                      >
                        <div className="flex items-center gap-2">
                          <span className={cn("w-2.5 h-2.5 rounded-full", accountsById.get(a.id)?.dot)} />
                          <span className="text-sm font-semibold truncate">{a.email}</span>
                        </div>
                        {a.status !== "ok" ? <p className="mt-1 text-[11px] text-amber-300">Needs reconnecting (Accounts tab)</p> : <StorageBar account={a} />}
                      </button>
                    ))}
                  </div>
                )}
              </>
            ))}

          {/* Accounts */}
          {tab === "accounts" && (
            <div className="space-y-3">
              {accountsError && <p className="text-xs text-red-300">{accountsError}</p>}
              {accounts === null && <Loading />}
              {(accounts ?? []).map((a) => (
                <div key={a.id} className="p-4 rounded-2xl bg-neutral-900/75 border border-neutral-800">
                  <div className="flex items-start gap-2">
                    <span className={cn("mt-1.5 w-2.5 h-2.5 rounded-full flex-shrink-0", accountsById.get(a.id)?.dot)} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold truncate">{a.email}</p>
                      {a.name && <p className="text-[11px] text-neutral-400 truncate">{a.name}</p>}
                      {a.status === "reconnect" ? (
                        <p className="mt-1 text-[11px] text-amber-300">{a.statusDetail ?? "Reconnect this account."}</p>
                      ) : a.error ? (
                        <p className="mt-1 text-[11px] text-red-300">{a.error}</p>
                      ) : (
                        <>
                          <StorageBar account={a} />
                          {!a.canManage && (
                            <p className="mt-1.5 text-[11px] text-amber-300">Reconnect to turn on rename, move and delete. Google will ask for full Drive access once.</p>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => void connect(a.email)}
                      className={cn(
                        "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold disabled:opacity-50",
                        a.status === "reconnect" || !a.canManage ? "bg-amber-500 text-neutral-950" : "bg-neutral-800 text-neutral-200"
                      )}
                    >
                      <Link2 className="w-3.5 h-3.5" /> Reconnect
                    </button>
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => void disconnect(a)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-neutral-800 text-xs font-semibold text-red-300 disabled:opacity-50"
                    >
                      {busy === `unlink:${a.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Unlink className="w-3.5 h-3.5" />} Unlink
                    </button>
                  </div>
                </div>
              ))}

              <button
                type="button"
                disabled={!!busy || !!setupError}
                onClick={() => void connect()}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-sm font-bold"
              >
                {busy === "connect" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />} Connect Google account
              </button>

              <div className="p-4 rounded-2xl bg-neutral-900/50 border border-neutral-800">
                <p className="text-xs font-semibold text-neutral-200 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" /> What Master Drive asks Google for
                </p>
                <ul className="mt-2 space-y-1.5">
                  {SCOPE_EXPLAINERS.map((s) => (
                    <li key={s.scope} className="text-[11px] text-neutral-400">
                      <span className="text-neutral-200 font-semibold">{s.label}.</span> {s.allows}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[11px] text-neutral-500">
                  Sign-ins are kept encrypted on the server and never reach this phone. Only your Flow State account can open Master Drive. In Google&apos;s testing mode a sign-in lasts 7 days, then shows Reconnect here.
                </p>
                {redirectUri && <p className="mt-2 text-[11px] text-neutral-500 break-all">Redirect address for Google Cloud: {redirectUri}</p>}
              </div>

              {(accounts?.length ?? 0) > 0 && (
                <button type="button" disabled={!!busy} onClick={() => void forgetAll()} className="text-[11px] text-neutral-500 hover:text-red-300 disabled:opacity-50">
                  Changed MASTER_DRIVE_KEY? Forget all accounts
                </button>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Upload button for phones */}
      {linkedCount > 0 && !(selecting && tab === "gallery") && (
        <button
          type="button"
          onClick={pickFiles}
          className="sm:hidden fixed right-4 bottom-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] z-30 flex items-center gap-1.5 px-4 py-3 rounded-full bg-blue-600 shadow-xl shadow-blue-600/30 text-sm font-bold"
        >
          <CloudUpload className="w-4 h-4" /> Upload
        </button>
      )}
      {selecting && tab === "gallery" && (
        <div className="fixed inset-x-0 bottom-0 z-40 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.9rem)] bg-neutral-950/95 border-t border-neutral-800 backdrop-blur">
          <div className="max-w-6xl mx-auto flex items-center gap-2">
            <span className="text-xs text-neutral-300 flex-1">
              {selected.size} selected
              {selected.size > 0 ? ` · ${formatBytes(Array.from(selected.values()).reduce((sum, i) => sum + (i.size ?? 0), 0))}` : ""}
            </span>
            <button
              type="button"
              disabled={selected.size === 0}
              onClick={() => setManage({ items: Array.from(selected.values()), mode: "move" })}
              className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-neutral-800 text-xs font-semibold disabled:opacity-40"
            >
              <FolderInput className="w-4 h-4" /> Move
            </button>
            <button
              type="button"
              disabled={selected.size === 0}
              onClick={() => setManage({ items: Array.from(selected.values()), mode: "trash" })}
              className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-red-600 hover:bg-red-500 text-xs font-bold disabled:opacity-40"
            >
              <Trash2 className="w-4 h-4" /> Delete
            </button>
          </div>
        </div>
      )}
      <input
        ref={fileInput}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const list = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (list.length > 0) setPendingFiles(list);
        }}
      />

      {pendingFiles && accounts && (
        <UploadSheet
          files={pendingFiles}
          accounts={accounts}
          onClose={() => setPendingFiles(null)}
          onDone={() => {
            loadedGalleryKey.current = null;
            void loadAccounts();
            if (tab === "gallery") void loadGallery(false);
            else if (folderPath) void openFolder(folderPath.accountId, folderPath.trail);
          }}
        />
      )}

      {viewer && (
        <Viewer
          items={viewer.items}
          index={viewer.index}
          accountsById={accountsById}
          onClose={() => setViewer(null)}
          onMove={(index) => setViewer((v) => (v ? { ...v, index } : v))}
          onManage={(item, mode) => setManage({ items: [item], mode })}
        />
      )}

      {manage && (
        <ManageSheet
          key={`${manage.mode}:${manage.items.map(itemKey).join(",")}`}
          items={manage.items}
          initialMode={manage.mode}
          accountEmail={(id) => accountsById.get(id)?.email ?? "A Drive"}
          allowed={manageBlocked(manage.items)}
          onClose={() => setManage(null)}
          onRun={(change) => runManage(manage.items, change)}
        />
      )}
    </div>
  );
}

function Loading() {
  return (
    <div className="py-8 flex justify-center">
      <Loader2 className="w-5 h-5 text-neutral-500 animate-spin" aria-label="Loading" />
    </div>
  );
}

function EmptyState({ onConnect }: { onConnect: () => void }) {
  return (
    <div className="mt-10 max-w-sm mx-auto text-center">
      <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-sky-500 via-blue-600 to-violet-600 flex items-center justify-center opacity-80">
        <HardDrive className="w-7 h-7 text-white" />
      </div>
      <p className="mt-4 text-sm font-semibold">Link your first Google Drive</p>
      <p className="mt-1 text-xs text-neutral-400">Each Google account signs in once. Its photos and files then show up here with the others.</p>
      <button type="button" onClick={onConnect} className="mt-4 px-4 py-2 rounded-full bg-blue-600 hover:bg-blue-500 text-xs font-bold">
        Go to Accounts
      </button>
    </div>
  );
}

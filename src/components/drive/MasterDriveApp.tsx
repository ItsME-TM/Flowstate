"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArchiveRestore,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CloudUpload,
  Copy,
  Download,
  Ellipsis,
  FolderInput,
  FolderOpen,
  HardDrive,
  Images,
  LayoutGrid,
  Link2,
  List,
  ListChecks,
  Loader2,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Unlink,
  UserCircle2,
  X,
} from "lucide-react";
import { AppSwitcher } from "@/components/AppSwitcher";
import { ManageSheet, type ManageChange, type ManageMode } from "@/components/drive/ManageSheet";
import { FilterSheet } from "@/components/drive/FilterSheet";
import { UploadSheet } from "@/components/drive/UploadSheet";
import { Viewer } from "@/components/drive/Viewer";
import {
  CardSkeleton,
  CombinedStorage,
  ConfirmSheet,
  GridSkeleton,
  KindIcon,
  LoadMore,
  RowSkeleton,
  StorageBar,
  WorkProgress,
  formatDate,
} from "@/components/drive/DriveBits";
import { DriveApiError, driveApi } from "@/lib/masterDriveClient";
import {
  DEFAULT_FILTERS,
  SCOPE_EXPLAINERS,
  SIZE_STEPS,
  SORT_LABELS,
  TYPE_LABELS,
  activeFilterCount,
  combineQuota,
  filtersToParams,
  formatBytes,
  groupByMonth,
  hasSearch,
  keysBetween,
  sortForFolder,
  type AccountSummary,
  type DriveItem,
  type DuplicateGroup,
  type FileFilters,
  type SortOrder,
  type TypeFilter,
} from "@/lib/masterDrive";
import type { AppView } from "@/lib/subApps";
import { cn } from "@/lib/utils";

/**
 * Master Drive: the owner's Google Drives in one place (supabase/master_drive.sql,
 * src/app/api/master-drive). A gallery of every photo and video by month, a file browser per Drive,
 * search with filters across all of them, uploads from the phone, a Clean up tab (largest files and
 * duplicates), one Trash for every Drive, and the linked accounts with their storage.
 * Long-press anything to start selecting; long-press another item to select everything between.
 */

type Tab = "gallery" | "files" | "cleanup" | "trash" | "accounts";
type ListName = "gallery" | "folder" | "find" | "largest" | "trash";
/** Which list a selection belongs to. */
type Scope = ListName | "duplicates";
type GridSize = "large" | "medium" | "small";
type FolderSort = "name" | "newest" | "largest";

const ACCOUNT_DOTS = ["bg-sky-400", "bg-emerald-400", "bg-amber-400", "bg-fuchsia-400", "bg-rose-400", "bg-lime-400", "bg-cyan-400", "bg-orange-400"];

const GRID_CLASSES: Record<GridSize, string> = {
  large: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4",
  medium: "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6",
  small: "grid-cols-5 sm:grid-cols-6 lg:grid-cols-8",
};
const GRID_ORDER: GridSize[] = ["large", "medium", "small"];
const FOLDER_LAYOUTS = ["list", "grid"] as const;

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

const itemKey = (item: { accountId: string; id: string }) => `${item.accountId}:${item.id}`;

function mergeUnique(current: DriveItem[], more: DriveItem[]): DriveItem[] {
  const seen = new Set(current.map(itemKey));
  return [...current, ...more.filter((i) => !seen.has(itemKey(i)))];
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function readSetting<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = window.localStorage.getItem(key) as T | null;
    return value && allowed.includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function saveSetting(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode: the choice just isn't remembered.
  }
}

interface ListState {
  items: DriveItem[];
  cursor: string | null;
  loading: boolean;
  error: string | null;
  problems: { accountId: string; error: string }[];
}

interface FilesAnswer {
  items: DriveItem[];
  cursor: string | null;
  problems: ListState["problems"];
}

interface DuplicateState {
  loading: boolean;
  error: string | null;
  groups: DuplicateGroup<DriveItem>[];
  scanned: number;
  partial: boolean;
  problems: ListState["problems"];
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
  const [work, setWork] = useState<{ label: string; done: number; total: number } | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; lines: string[]; confirmLabel: string; run: () => void } | null>(null);

  // Gallery
  const [galleryAccount, setGalleryAccount] = useState<string>("all");
  const [galleryType, setGalleryType] = useState<"all" | "photos" | "videos">("all");
  const [gallerySort, setGallerySort] = useState<"newest" | "oldest">("newest");
  const [gridSize, setGridSize] = useState<GridSize>("medium");
  const [gallery, setGallery] = useState<ListState>(EMPTY_LIST);

  // Files
  const [folderPath, setFolderPath] = useState<{ accountId: string; trail: { id: string; name: string }[] } | null>(null);
  const [folder, setFolder] = useState<ListState>(EMPTY_LIST);
  const [folderSort, setFolderSort] = useState<FolderSort>("name");
  const [folderLayout, setFolderLayout] = useState<"list" | "grid">("list");
  const [filters, setFilters] = useState<FileFilters>(DEFAULT_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [find, setFind] = useState<ListState>(EMPTY_LIST);

  // Clean up and Trash
  const [cleanupView, setCleanupView] = useState<"largest" | "duplicates">("largest");
  const [largest, setLargest] = useState<ListState>(EMPTY_LIST);
  const [dupes, setDupes] = useState<DuplicateState | null>(null);
  const [trash, setTrash] = useState<ListState>(EMPTY_LIST);

  const [viewer, setViewer] = useState<{ items: DriveItem[]; index: number } | null>(null);
  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [manage, setManage] = useState<{ items: DriveItem[]; mode: ManageMode } | null>(null);
  const [selection, setSelection] = useState<{ scope: Scope; items: Map<string, DriveItem> } | null>(null);
  const anchor = useRef<string | null>(null);

  // Remembered view choices.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setGridSize(readSetting("md-grid", GRID_ORDER, "medium"));
      setFolderLayout(readSetting("md-folder-layout", FOLDER_LAYOUTS, "list"));
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const accountsById = useMemo(() => {
    const map = new Map<string, { email: string; dot: string }>();
    (accounts ?? []).forEach((a, i) => map.set(a.id, { email: a.email, dot: ACCOUNT_DOTS[i % ACCOUNT_DOTS.length] }));
    return map;
  }, [accounts]);
  const emailOf = (id: string) => accountsById.get(id)?.email ?? "a Drive";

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
  const combined = accounts ? combineQuota(accounts) : null;

  // ---- Loading lists ---------------------------------------------------------------------------

  const seq = useRef<Record<ListName, number>>({ gallery: 0, folder: 0, find: 0, largest: 0, trash: 0 });
  /** The query each list was last loaded with; cleared to make lists load again when shown. */
  const loaded = useRef<Partial<Record<ListName, string>>>({});
  const [tick, setTick] = useState(0);

  /** Loads the first page of a list (cursor null) or the next one. Older answers are ignored. */
  const fetchPage = useCallback(async (name: ListName, query: string, cursor: string | null) => {
    const set = name === "gallery" ? setGallery : name === "folder" ? setFolder : name === "find" ? setFind : name === "largest" ? setLargest : setTrash;
    const id = ++seq.current[name];
    const more = !!cursor;
    set((s) => ({ ...s, loading: true, error: null, ...(more ? {} : { items: [], cursor: null, problems: [] }) }));
    try {
      const params = new URLSearchParams(query);
      if (cursor) params.set("cursor", cursor);
      const data = await driveApi<FilesAnswer>(`/files?${params}`);
      if (seq.current[name] !== id) return;
      set((s) => ({
        items: more ? mergeUnique(s.items, data.items) : data.items,
        cursor: data.cursor,
        loading: false,
        error: name === "folder" && !more ? (data.problems[0]?.error ?? null) : null,
        problems: data.problems,
      }));
    } catch (e) {
      if (seq.current[name] !== id) return;
      set((s) => ({ ...s, loading: false, error: errorText(e) }));
    }
  }, []);

  const galleryQuery = useMemo(() => {
    const params = new URLSearchParams({ view: "gallery" });
    if (galleryAccount !== "all") params.set("account", galleryAccount);
    if (galleryType !== "all") params.set("type", galleryType);
    if (gallerySort !== "newest") params.set("sort", gallerySort);
    return params.toString();
  }, [galleryAccount, galleryType, gallerySort]);
  const searching = hasSearch(filters);
  const findQuery = useMemo(() => {
    const params = filtersToParams(filters);
    params.set("view", "find");
    return params.toString();
  }, [filters]);

  // Load the list on screen when it's shown, or when what it asks for changes.
  useEffect(() => {
    if (linkedCount === 0) return;
    let name: ListName | null = null;
    let query = "";
    let delay = 0;
    if (tab === "gallery") {
      name = "gallery";
      query = galleryQuery;
    } else if (tab === "files" && searching) {
      name = "find";
      query = findQuery;
      delay = 350;
    } else if (tab === "cleanup" && cleanupView === "largest") {
      name = "largest";
      query = "view=largest";
    } else if (tab === "trash") {
      name = "trash";
      query = "view=trash";
    }
    if (!name) return;
    const list: ListName = name;
    const key = `${query}|${linkedCount}`;
    if (loaded.current[list] === key) return;
    const timer = window.setTimeout(() => {
      loaded.current[list] = key;
      void fetchPage(list, query, null);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [tab, galleryQuery, findQuery, searching, cleanupView, linkedCount, tick, fetchPage]);

  /** Every list loads again the next time it's shown; the one on screen loads now. */
  const reloadLists = useCallback(() => {
    loaded.current = {};
    setTick((t) => t + 1);
  }, []);

  const loadMore = (name: ListName, list: ListState, query: string) => {
    if (list.cursor && !list.loading) void fetchPage(name, query, list.cursor);
  };

  const folderQuery = (accountId: string, folderId: string) => new URLSearchParams({ view: "folder", account: accountId, folder: folderId }).toString();

  const openFolder = useCallback(
    (accountId: string, trail: { id: string; name: string }[]) => {
      setFolderPath({ accountId, trail });
      setSelection(null);
      void fetchPage("folder", new URLSearchParams({ view: "folder", account: accountId, folder: trail[trail.length - 1].id }).toString(), null);
    },
    [fetchPage]
  );

  const findDuplicates = async () => {
    setSelection(null);
    setDupes({ loading: true, error: null, groups: [], scanned: 0, partial: false, problems: [] });
    try {
      const data = await driveApi<{ groups: DuplicateGroup<DriveItem>[]; scanned: number; partial: boolean; problems: ListState["problems"] }>("/files?view=duplicates");
      setDupes({ loading: false, error: null, groups: data.groups, scanned: data.scanned, partial: data.partial, problems: data.problems });
    } catch (e) {
      setDupes({ loading: false, error: errorText(e), groups: [], scanned: 0, partial: false, problems: [] });
    }
  };

  const sortedFolder = useMemo(() => sortForFolder(folder.items, folderSort), [folder.items, folderSort]);
  const galleryGroups = useMemo(() => groupByMonth(gallery.items), [gallery.items]);

  // ---- Changing files --------------------------------------------------------------------------

  /** Applies a change to every list on screen (and the open viewer). */
  const patchLists = useCallback((fn: (items: DriveItem[]) => DriveItem[]) => {
    for (const set of [setGallery, setFolder, setFind, setLargest]) set((s) => ({ ...s, items: fn(s.items) }));
    setDupes((d) => {
      if (!d) return d;
      const groups = d.groups
        .map((g) => {
          const items = fn(g.items);
          return { ...g, items, wasted: g.size * Math.max(0, items.length - 1) };
        })
        .filter((g) => g.items.length > 1);
      return { ...d, groups };
    });
    setViewer((v) => {
      if (!v) return v;
      const current = v.items[v.index];
      const items = fn(v.items);
      if (items.length === 0) return null;
      const stillThere = current ? items.findIndex((i) => itemKey(i) === itemKey(current)) : -1;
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
    driveApi<{ item: DriveItem | null }>("/manage", { method: "POST", body: JSON.stringify({ accountId: item.accountId, fileId: item.id, ...body }) });

  /** Runs one step on each file in turn, with a progress bar when there's more than one. */
  const runEach = async (items: DriveItem[], label: string, step: (item: DriveItem) => Promise<DriveItem | null>) => {
    const done: DriveItem[] = [];
    const updated = new Map<string, DriveItem>();
    let lastError: string | null = null;
    if (items.length > 1) setWork({ label, done: 0, total: items.length });
    for (const [i, item] of items.entries()) {
      try {
        const result = await step(item);
        done.push(item);
        if (result) updated.set(itemKey(item), result);
      } catch (e) {
        lastError = errorText(e);
      }
      if (items.length > 1) setWork({ label, done: i + 1, total: items.length });
    }
    setWork(null);
    return { done, updated, lastError };
  };

  const restore = async (items: DriveItem[]) => {
    const { done, lastError } = await runEach(items, "Restoring", async (item) => (await callManage(item, { action: "restore" })).item);
    const doneKeys = new Set(done.map(itemKey));
    setTrash((s) => ({ ...s, items: s.items.filter((i) => !doneKeys.has(itemKey(i))) }));
    setNotice({
      ok: done.length === items.length,
      text:
        done.length === items.length
          ? `Restored ${plural(done.length, "file")}.`
          : `Restored ${done.length} of ${items.length}. The rest are still in the trash${lastError ? `: ${lastError}` : "."}`,
    });
    setSelection(null);
    loaded.current = { trash: loaded.current.trash };
    setTick((t) => t + 1);
    void loadAccounts();
    if (folderPath && tab === "files" && !searching) openFolder(folderPath.accountId, folderPath.trail);
  };

  /** Rename, move or move to trash, from the manage sheet. Throws only when nothing worked. */
  const runManage = async (items: DriveItem[], change: ManageChange) => {
    const body =
      change.action === "rename" ? { action: "rename", name: change.name }
      : change.action === "move" ? { action: "move", folderId: change.folderId }
      : { action: "trash" };
    const label = change.action === "move" ? "Moving" : change.action === "rename" ? "Renaming" : "Moving to the trash";
    const { done, updated, lastError } = await runEach(items, label, async (item) => (await callManage(item, body)).item);
    if (done.length === 0) throw new Error(lastError ?? "Nothing changed.");

    const doneKeys = new Set(done.map(itemKey));
    if (change.action === "trash") {
      patchLists((list) => list.filter((i) => !doneKeys.has(itemKey(i))));
      loaded.current.trash = undefined;
    } else if (change.action === "move") {
      // It left the folder on screen; elsewhere it stays, with its new details.
      setFolder((s) => ({ ...s, items: s.items.filter((i) => !doneKeys.has(itemKey(i))) }));
      patchLists((list) => list.map((i) => updated.get(itemKey(i)) ?? i));
    } else {
      patchLists((list) => list.map((i) => updated.get(itemKey(i)) ?? i));
    }
    setSelection(null);

    const count = done.length === 1 ? "1 file" : `${done.length} files`;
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

  /** Asks, then deletes files that are in the trash for good. */
  const askDeleteForever = (items: DriveItem[]) => {
    const blocked = manageBlocked(items);
    if (blocked) {
      setNotice({ ok: false, text: blocked });
      return;
    }
    const size = items.reduce((sum, i) => sum + (i.size ?? 0), 0);
    const emails = [...new Set(items.map((i) => emailOf(i.accountId)))];
    setConfirm({
      title: `Delete ${plural(items.length, "file")} for good?`,
      lines: [`From ${emails.join(", ")}.`, size > 0 ? `This frees ${formatBytes(size)}.` : ""].filter(Boolean),
      confirmLabel: "Delete for good",
      run: async () => {
        setConfirm(null);
        const { done, lastError } = await runEach(items, "Deleting for good", async (item) => (await callManage(item, { action: "delete" })).item);
        const doneKeys = new Set(done.map(itemKey));
        setTrash((s) => ({ ...s, items: s.items.filter((i) => !doneKeys.has(itemKey(i))) }));
        setSelection(null);
        setNotice({
          ok: done.length === items.length,
          text: done.length === items.length ? `Deleted ${plural(done.length, "file")} for good.` : `Deleted ${done.length} of ${items.length}. ${lastError ?? ""}`,
        });
        void loadAccounts();
      },
    });
  };

  /** Asks, then empties the trash of the given Drives. */
  const askEmptyTrash = (targets: AccountSummary[]) => {
    const usable = targets.filter((a) => a.status === "ok");
    if (usable.length === 0) return;
    const blocked = usable.filter((a) => !a.canManage);
    if (blocked.length > 0) {
      setNotice({ ok: false, text: `Reconnect ${blocked.map((a) => a.email).join(", ")} on the Accounts tab to turn on emptying the trash.` });
      return;
    }
    const ids = new Set(usable.map((a) => a.id));
    const shown = trash.items.filter((i) => ids.has(i.accountId)).length;
    const knownAll = !trash.cursor;
    const bytes = usable.reduce((sum, a) => sum + (a.quota?.trash ?? 0), 0);
    const countLine =
      shown > 0
        ? `That's ${knownAll ? "" : "at least "}${plural(shown, "file")}${bytes > 0 ? `, and about ${formatBytes(bytes)} of space comes back.` : "."}`
        : bytes > 0
          ? `About ${formatBytes(bytes)} of space comes back.`
          : "";
    setConfirm({
      title: usable.length === 1 ? `Empty the trash in ${usable[0].email}?` : `Empty the trash in ${plural(usable.length, "Drive")}?`,
      lines: [`Deletes every file in the trash of ${usable.map((a) => a.email).join(", ")}.`, countLine].filter(Boolean),
      confirmLabel: "Empty trash",
      run: async () => {
        setConfirm(null);
        let emptied = 0;
        let lastError: string | null = null;
        setWork({ label: "Emptying the trash", done: 0, total: usable.length });
        for (const [i, account] of usable.entries()) {
          try {
            await driveApi("/manage", { method: "POST", body: JSON.stringify({ action: "emptyTrash", accountId: account.id }) });
            emptied += 1;
          } catch (e) {
            lastError = errorText(e);
          }
          setWork({ label: "Emptying the trash", done: i + 1, total: usable.length });
        }
        setWork(null);
        setSelection(null);
        setNotice({
          ok: emptied === usable.length,
          text: emptied === usable.length ? `Trash emptied in ${plural(emptied, "Drive")}.` : `Emptied ${emptied} of ${usable.length}. ${lastError ?? ""}`,
        });
        loaded.current.trash = undefined;
        setTick((t) => t + 1);
        void loadAccounts();
      },
    });
  };

  /** Saves files to the phone, one after another (Google Docs and folders are skipped). */
  const downloadItems = async (items: DriveItem[]) => {
    const files = items.filter((i) => i.downloadUrl);
    const batch = files.slice(0, 20);
    const skipped = items.length - files.length;
    if (batch.length === 0) {
      setNotice({ ok: false, text: "Folders and Google Docs, Sheets and Slides can't be downloaded here. Open them in Google Drive." });
      return;
    }
    if (batch.length > 1) setWork({ label: "Downloading", done: 0, total: batch.length });
    for (const [i, item] of batch.entries()) {
      const a = document.createElement("a");
      a.href = item.downloadUrl as string;
      a.download = item.name;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (batch.length > 1) {
        setWork({ label: "Downloading", done: i + 1, total: batch.length });
        await new Promise((r) => window.setTimeout(r, 900));
      }
    }
    setWork(null);
    const notes = [
      files.length > batch.length ? "Only the first 20 were downloaded; select fewer for the rest." : "",
      skipped > 0 ? `${plural(skipped, "item")} skipped (folders and Google Docs open in Drive).` : "",
    ].filter(Boolean);
    setNotice({ ok: true, text: `Downloading ${plural(batch.length, "file")}.${notes.length ? ` ${notes.join(" ")}` : ""}` });
  };

  // ---- Selecting -------------------------------------------------------------------------------

  const listFor = (scope: Scope): DriveItem[] =>
    scope === "gallery" ? gallery.items
    : scope === "folder" ? sortedFolder
    : scope === "find" ? find.items
    : scope === "largest" ? largest.items
    : scope === "trash" ? trash.items
    : (dupes?.groups.flatMap((g) => g.items) ?? []);

  const canPick = (scope: Scope, item: DriveItem) => item.kind !== "folder" || scope === "trash";
  const isSelected = (scope: Scope, item: DriveItem) => selection?.scope === scope && selection.items.has(itemKey(item));

  const toggleSelected = (scope: Scope, item: DriveItem) => {
    if (!canPick(scope, item)) return;
    anchor.current = itemKey(item);
    setSelection((current) => {
      const items = new Map(current?.scope === scope ? current.items : []);
      const key = itemKey(item);
      if (items.has(key)) items.delete(key);
      else items.set(key, item);
      return { scope, items };
    });
  };

  /** Long-press: starts selecting, or, while selecting, selects everything from the last pick. */
  const longPress = (scope: Scope, item: DriveItem) => {
    if (!canPick(scope, item)) return;
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(12);
    const key = itemKey(item);
    if (selection?.scope === scope && anchor.current) {
      const list = listFor(scope).filter((i) => canPick(scope, i));
      const keys = keysBetween(list.map(itemKey), anchor.current, key);
      const byKey = new Map(list.map((i) => [itemKey(i), i] as const));
      setSelection((current) => {
        const items = new Map(current?.scope === scope ? current.items : []);
        for (const k of keys) {
          const found = byKey.get(k);
          if (found) items.set(k, found);
        }
        return { scope, items };
      });
      anchor.current = key;
      return;
    }
    anchor.current = key;
    setSelection({ scope, items: new Map([[key, item]]) });
  };

  /** Selects every item given, or unselects them when they're all already selected. */
  const selectAll = (scope: Scope, items: DriveItem[]) => {
    const pickable = items.filter((i) => canPick(scope, i));
    setSelection((current) => {
      const existing = new Map(current?.scope === scope ? current.items : []);
      const allOn = pickable.length > 0 && pickable.every((i) => existing.has(itemKey(i)));
      for (const i of pickable) {
        if (allOn) existing.delete(itemKey(i));
        else existing.set(itemKey(i), i);
      }
      return { scope, items: existing };
    });
  };

  // A press that lasts 450 ms is a long-press; moving the finger (scrolling) cancels it.
  const press = useRef<{ timer: number | null; fired: boolean; x: number; y: number }>({ timer: null, fired: false, x: 0, y: 0 });
  const clearPress = () => {
    if (press.current.timer) window.clearTimeout(press.current.timer);
    press.current.timer = null;
  };
  const pressProps = (onLong: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      clearPress();
      press.current.fired = false;
      press.current.x = e.clientX;
      press.current.y = e.clientY;
      press.current.timer = window.setTimeout(() => {
        press.current.fired = true;
        press.current.timer = null;
        onLong();
      }, 450);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (press.current.timer && (Math.abs(e.clientX - press.current.x) > 8 || Math.abs(e.clientY - press.current.y) > 8)) clearPress();
    },
    onPointerUp: clearPress,
    onPointerCancel: clearPress,
    onPointerLeave: clearPress,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
  /** False right after a long-press, so the click that follows it doesn't also open the item. */
  const wasTap = () => {
    if (press.current.fired) {
      press.current.fired = false;
      return false;
    }
    return true;
  };

  // ---- Accounts --------------------------------------------------------------------------------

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
        text: result.revoked
          ? `${account.email} unlinked and its sign-in cancelled at Google.`
          : `${account.email} unlinked. Google didn't confirm the sign-in was cancelled; you can remove Flow State in that account's Third-party connections.`,
      });
      if (folderPath?.accountId === account.id) setFolderPath(null);
      reloadLists();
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
      const inThisDrive = folderPath && folderPath.accountId === item.accountId && !searching && tab === "files";
      const trail = inThisDrive ? [...folderPath.trail, { id: item.id, name: item.name }] : [{ id: "root", name: "My Drive" }, { id: item.id, name: item.name }];
      if (searching) setFilters(DEFAULT_FILTERS);
      setTab("files");
      openFolder(item.accountId, trail);
      return;
    }
    if (item.fileUrl) {
      const media = list.filter((i) => i.fileUrl);
      setViewer({ items: media, index: Math.max(0, media.findIndex((i) => itemKey(i) === itemKey(item))) });
      return;
    }
    if (item.webViewLink) window.open(item.webViewLink, "_blank", "noopener,noreferrer");
  };

  const switchTab = (next: Tab) => {
    setSelection(null);
    setTab(next);
  };

  const refresh = () => {
    setSelection(null);
    void loadAccounts();
    reloadLists();
    if (tab === "files" && folderPath && !searching) openFolder(folderPath.accountId, folderPath.trail);
    if (tab === "cleanup" && cleanupView === "duplicates" && dupes) void findDuplicates();
  };

  // ---- Pieces ----------------------------------------------------------------------------------

  const tabs: { id: Tab; label: string; icon: React.ElementType }[] = [
    { id: "gallery", label: "Gallery", icon: Images },
    { id: "files", label: "Files", icon: FolderOpen },
    { id: "cleanup", label: "Clean up", icon: Sparkles },
    { id: "trash", label: "Trash", icon: Trash2 },
    { id: "accounts", label: "Accounts", icon: UserCircle2 },
  ];

  const anyLoading = gallery.loading || folder.loading || find.loading || largest.loading || trash.loading || accounts === null;

  const header = (
    <header className="relative flex-shrink-0 flex items-center justify-between gap-2 px-4 lg:px-8 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] lg:pt-4 pb-3 max-w-6xl mx-auto w-full border-b border-neutral-900">
      <div className="flex items-center gap-2 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-500 via-blue-600 to-violet-600 flex items-center justify-center flex-shrink-0 shadow-lg shadow-blue-500/20">
          <HardDrive className="w-4 h-4 text-white" />
        </div>
        <div className="min-w-0">
          <h1 className="text-sm lg:text-lg font-extrabold tracking-tight truncate">Master Drive</h1>
          <p className="text-[10px] lg:text-xs text-neutral-400 truncate">
            {accounts === null ? (
              <span className="inline-block h-2.5 w-28 rounded bg-neutral-800 animate-pulse align-middle" />
            ) : (
              `${plural(linkedCount, "Drive")}${combined ? ` · ${formatBytes(combined.usage)}${combined.limit !== null ? ` of ${formatBytes(combined.limit)}` : ""} used` : ""}`
            )}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        <button type="button" onClick={refresh} className="p-2 rounded-full bg-neutral-900 border border-neutral-800 text-neutral-300 hover:text-white" aria-label="Refresh">
          <RefreshCw className={cn("w-4 h-4", anyLoading && "animate-spin")} />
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

  const problemsLine = (problems: ListState["problems"]) =>
    problems.length > 0 ? (
      <p className="mb-3 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-200">
        {problems.map((p) => `${emailOf(p.accountId)}: ${p.error}`).join(" · ")}
      </p>
    ) : null;

  const chip = (on: boolean, onClick: () => void, label: React.ReactNode, key?: string) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border whitespace-nowrap flex-shrink-0",
        on ? "bg-neutral-100 text-neutral-900 border-neutral-100" : "bg-neutral-900 border-neutral-800 text-neutral-300"
      )}
    >
      {label}
    </button>
  );

  /** "12 shown" with Select / All buttons, above a list. */
  const listBar = (scope: Scope, items: DriveItem[], label: string, extra?: React.ReactNode) => {
    const count = selection?.scope === scope ? selection.items.size : null;
    return (
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-[11px] text-neutral-500 truncate">
          {count === null ? label : count > 0 ? `${count} selected · long-press another to add the ones between` : "Tap to select"}
        </p>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {extra}
          {count !== null && chip(false, () => selectAll(scope, items), "All")}
          <button
            type="button"
            onClick={() => {
              anchor.current = null;
              setSelection(count !== null ? null : { scope, items: new Map() });
            }}
            className={cn(
              "flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border",
              count !== null ? "bg-neutral-100 text-neutral-900 border-neutral-100" : "bg-neutral-900 border-neutral-800 text-neutral-300"
            )}
          >
            <ListChecks className="w-3.5 h-3.5" /> {count !== null ? "Done" : "Select"}
          </button>
        </div>
      </div>
    );
  };

  /** A square picture tile (gallery, folder grid). */
  const tile = (item: DriveItem, scope: Scope, list: DriveItem[], opts: { caption?: boolean; showDot?: boolean } = {}) => {
    const selecting = selection?.scope === scope;
    const on = isSelected(scope, item);
    const pickable = canPick(scope, item);
    return (
      <button
        key={itemKey(item)}
        type="button"
        {...pressProps(() => longPress(scope, item))}
        onClick={() => {
          if (!wasTap()) return;
          if (selecting && pickable) toggleSelected(scope, item);
          else openItem(item, list);
        }}
        draggable={false}
        className="relative text-left select-none [-webkit-touch-callout:none]"
        aria-label={item.name}
        aria-pressed={selecting && pickable ? on : undefined}
      >
        <span className={cn("relative block aspect-square overflow-hidden rounded-md bg-neutral-900", on && "ring-2 ring-blue-500")}>
          {item.thumbUrl && item.kind !== "folder" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.thumbUrl} alt="" loading="lazy" decoding="async" draggable={false} className="w-full h-full object-cover bg-neutral-800" />
          ) : (
            <span className="w-full h-full flex items-center justify-center">
              <KindIcon kind={item.kind} className={cn("w-7 h-7", item.kind === "folder" ? "text-blue-300" : "text-neutral-500")} />
            </span>
          )}
          {item.kind === "video" && (
            <span className="absolute bottom-1 left-1 p-1 rounded-full bg-black/60">
              <Play className="w-3 h-3 fill-current" />
            </span>
          )}
          {opts.showDot && !selecting && <span className={cn("absolute top-1 right-1 w-2 h-2 rounded-full ring-2 ring-black/40", accountsById.get(item.accountId)?.dot)} />}
          {on && <span className="absolute inset-0 bg-blue-500/20" />}
          {selecting && pickable && (
            <span className={cn("absolute top-1 right-1 w-5 h-5 rounded-full flex items-center justify-center", on ? "bg-white text-blue-500" : "border-2 border-white/80 bg-black/30")}>
              {on && <CircleCheck className="w-5 h-5" />}
            </span>
          )}
        </span>
        {opts.caption && <span className="block mt-1 text-[11px] text-neutral-300 truncate">{item.name}</span>}
      </button>
    );
  };

  /** A list of files with thumbnails, details, and a menu (or a tick while selecting). */
  const fileRows = (
    items: DriveItem[],
    scope: Scope,
    opts: { showAccount?: boolean; detail?: (item: DriveItem) => string; tag?: (item: DriveItem) => string | null } = {}
  ) => {
    const selecting = selection?.scope === scope;
    return (
      <ul className="divide-y divide-neutral-900 rounded-2xl border border-neutral-800 bg-neutral-900/50 overflow-hidden">
        {items.map((item) => {
          const acct = accountsById.get(item.accountId);
          const on = isSelected(scope, item);
          const pickable = canPick(scope, item);
          const tag = opts.tag?.(item);
          return (
            <li key={itemKey(item)} className={cn("flex items-center", on && "bg-blue-500/10")}>
              <button
                type="button"
                {...pressProps(() => longPress(scope, item))}
                onClick={() => {
                  if (!wasTap()) return;
                  if (selecting && pickable) toggleSelected(scope, item);
                  else if (scope === "trash") longPress(scope, item);
                  else openItem(item, items);
                }}
                draggable={false}
                className="flex-1 min-w-0 flex items-center gap-3 px-3 py-2.5 text-left hover:bg-neutral-800/50 select-none [-webkit-touch-callout:none]"
              >
                {selecting && pickable && (
                  <span className={cn("w-5 h-5 rounded-full flex-shrink-0 flex items-center justify-center", on ? "text-blue-400" : "border-2 border-neutral-600")}>
                    {on && <CircleCheck className="w-5 h-5" />}
                  </span>
                )}
                {item.thumbUrl && item.kind !== "folder" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.thumbUrl} alt="" loading="lazy" decoding="async" draggable={false} className="w-10 h-10 rounded-lg object-cover flex-shrink-0 bg-neutral-800" />
                ) : (
                  <span className="w-10 h-10 rounded-lg bg-neutral-800 flex items-center justify-center flex-shrink-0">
                    <KindIcon kind={item.kind} className={cn("w-4 h-4", item.kind === "folder" ? "text-blue-300" : "text-neutral-300")} />
                  </span>
                )}
                <span className="flex-1 min-w-0">
                  <span className="block text-sm truncate">{item.name}</span>
                  <span className="block text-[11px] text-neutral-500 truncate">
                    {tag && <span className="text-emerald-300">{tag} · </span>}
                    {opts.showAccount && acct ? `${acct.email} · ` : ""}
                    {opts.detail ? opts.detail(item) : item.kind === "folder" ? "Folder" : [formatBytes(item.size), formatDate(item.modifiedTime)].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {opts.showAccount && acct && <span className={cn("w-2 h-2 rounded-full flex-shrink-0", acct.dot)} />}
              </button>
              {!selecting && scope !== "trash" && (
                <button
                  type="button"
                  onClick={() => setManage({ items: [item], mode: "menu" })}
                  className="flex-shrink-0 p-3 text-neutral-500 hover:text-white"
                  aria-label={`Rename, move or delete ${item.name}`}
                >
                  <Ellipsis className="w-4 h-4" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    );
  };

  const setGrid = (next: GridSize) => {
    setGridSize(next);
    saveSetting("md-grid", next);
  };

  // Pinch the gallery to make the photos bigger or smaller.
  const pinch = useRef<number | null>(null);
  const pinchProps = {
    onTouchStart: (e: React.TouchEvent) => {
      if (e.touches.length === 2) pinch.current = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    },
    onTouchMove: (e: React.TouchEvent) => {
      const start = pinch.current;
      if (start === null || e.touches.length !== 2) return;
      const now = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      const at = GRID_ORDER.indexOf(gridSize);
      if (now / start > 1.3 && at > 0) {
        pinch.current = now;
        setGrid(GRID_ORDER[at - 1]);
      } else if (now / start < 0.77 && at < GRID_ORDER.length - 1) {
        pinch.current = now;
        setGrid(GRID_ORDER[at + 1]);
      }
    },
    onTouchEnd: (e: React.TouchEvent) => {
      if (e.touches.length < 2) pinch.current = null;
    },
  };

  const noAccounts = accounts !== null && linkedCount === 0 && !setupError;
  const selected = selection ? Array.from(selection.items.values()) : [];
  const selectedSize = selected.reduce((sum, i) => sum + (i.size ?? 0), 0);
  const filterCount = activeFilterCount(filters);
  const typeChips: TypeFilter[] = ["all", "photos", "videos", "docs", "other"];
  const sizeLabel = (bytes: number) => SIZE_STEPS.find((s) => s.bytes === bytes)?.label ?? `${formatBytes(bytes)}+`;
  const dateLabel = filters.after && filters.before
    ? `${formatDate(filters.after)} to ${formatDate(filters.before)}`
    : filters.after
      ? `From ${formatDate(filters.after)}`
      : `Until ${formatDate(filters.before)}`;

  return (
    <div className="fixed inset-0 w-full flex flex-col bg-neutral-950 text-white overflow-hidden">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(59,130,246,0.12),transparent_55%)]" />
      {header}

      <nav className="relative flex-shrink-0 max-w-6xl mx-auto w-full px-4 lg:px-8 pt-3 flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => switchTab(t.id)}
            className={cn(
              "flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap",
              tab === t.id ? "bg-blue-600/20 border-blue-500/50 text-blue-200" : "bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white"
            )}
          >
            <t.icon className="w-3.5 h-3.5" /> {t.label}
          </button>
        ))}
      </nav>

      <main className="relative flex-1 min-h-0 overflow-y-auto overscroll-y-contain">
        <div className="max-w-6xl mx-auto w-full px-4 lg:px-8 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+7rem)]">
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
                <button
                  type="button"
                  disabled={busy === "forget"}
                  onClick={() => void forgetAll()}
                  className="mt-3 px-3 py-1.5 rounded-full bg-red-600 hover:bg-red-500 text-xs font-bold disabled:opacity-50"
                >
                  Forget all accounts
                </button>
              )}
            </div>
          )}

          {accountsError && tab !== "accounts" && <p className="mb-3 text-xs text-red-300">{accountsError}</p>}

          {/* Gallery */}
          {tab === "gallery" &&
            (accounts === null ? (
              <GridSkeleton />
            ) : noAccounts ? (
              <EmptyState onConnect={() => switchTab("accounts")} />
            ) : (
              <div {...pinchProps}>
                <div className="flex gap-1.5 overflow-x-auto pb-2 -mx-1 px-1 [scrollbar-width:none]">
                  {(["all", "photos", "videos"] as const).map((t) => chip(galleryType === t, () => setGalleryType(t), t === "all" ? "All" : TYPE_LABELS[t], t))}
                  <span className="w-px bg-neutral-800 mx-0.5 flex-shrink-0" />
                  {chip(false, () => setGallerySort(gallerySort === "newest" ? "oldest" : "newest"), gallerySort === "newest" ? "Newest first" : "Oldest first", "sort")}
                  {chip(
                    false,
                    () => setGrid(GRID_ORDER[(GRID_ORDER.indexOf(gridSize) + 1) % GRID_ORDER.length]),
                    <>
                      <LayoutGrid className="w-3.5 h-3.5" /> {gridSize === "large" ? "Big" : gridSize === "medium" ? "Medium" : "Small"}
                    </>,
                    "grid"
                  )}
                </div>
                {linkedCount > 1 && (
                  <div className="flex gap-1.5 overflow-x-auto pb-2 -mx-1 px-1 [scrollbar-width:none]">
                    {chip(galleryAccount === "all", () => setGalleryAccount("all"), "All Drives", "all")}
                    {(accounts ?? [])
                      .filter((a) => a.status === "ok")
                      .map((a) =>
                        chip(
                          galleryAccount === a.id,
                          () => setGalleryAccount(a.id),
                          <>
                            <span className={cn("w-2 h-2 rounded-full", accountsById.get(a.id)?.dot)} />
                            {a.email}
                          </>,
                          a.id
                        )
                      )}
                  </div>
                )}
                {problemsLine(gallery.problems)}
                {gallery.error && <p className="mb-3 text-xs text-red-300">{gallery.error}</p>}
                {gallery.items.length > 0 && listBar("gallery", gallery.items, `${gallery.items.length} shown${gallery.cursor ? ", more below" : ""} · pinch to resize`)}
                {gallery.loading && gallery.items.length === 0 && <GridSkeleton />}
                {galleryGroups.map((group) => (
                  <section key={group.key} className="mb-3">
                    <div className="sticky top-0 z-10 -mx-4 px-4 lg:-mx-8 lg:px-8 py-1.5 bg-neutral-950/90 backdrop-blur flex items-center justify-between">
                      <h2 className="text-xs font-bold text-neutral-200">{group.label}</h2>
                      {selection?.scope === "gallery" ? (
                        <button type="button" onClick={() => selectAll("gallery", group.items)} className="text-[11px] font-semibold text-blue-300">
                          {group.items.every((i) => selection.items.has(itemKey(i))) ? "Unselect month" : "Select month"}
                        </button>
                      ) : (
                        <span className="text-[11px] text-neutral-500">{group.items.length}</span>
                      )}
                    </div>
                    <div className={cn("grid gap-1", GRID_CLASSES[gridSize])}>
                      {group.items.map((item) => tile(item, "gallery", gallery.items, { showDot: galleryAccount === "all" && linkedCount > 1 }))}
                    </div>
                  </section>
                ))}
                {!gallery.loading && gallery.items.length === 0 && !gallery.error && linkedCount > 0 && (
                  <p className="mt-8 text-center text-sm text-neutral-500">
                    {galleryType === "videos" ? "No videos yet." : galleryType === "photos" ? "No photos yet." : "No photos or videos yet."}
                  </p>
                )}
                {gallery.items.length > 0 && <LoadMore hasMore={!!gallery.cursor} loading={gallery.loading} onLoad={() => loadMore("gallery", gallery, galleryQuery)} />}
              </div>
            ))}

          {/* Files */}
          {tab === "files" &&
            (noAccounts ? (
              <EmptyState onConnect={() => switchTab("accounts")} />
            ) : (
              <>
                <div className="flex gap-2 mb-2">
                  <label className="flex-1 flex items-center gap-2 px-3 py-2 rounded-2xl bg-neutral-900 border border-neutral-800">
                    <Search className="w-4 h-4 text-neutral-500" />
                    <input
                      value={filters.text}
                      onChange={(e) => setFilters((f) => ({ ...f, text: e.target.value }))}
                      placeholder="Search every Drive"
                      className="flex-1 min-w-0 bg-transparent text-base sm:text-sm outline-none placeholder:text-neutral-500"
                      enterKeyHint="search"
                    />
                    {filters.text && (
                      <button type="button" onClick={() => setFilters((f) => ({ ...f, text: "" }))} aria-label="Clear search">
                        <X className="w-4 h-4 text-neutral-500" />
                      </button>
                    )}
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowFilters(true)}
                    disabled={!accounts}
                    className={cn(
                      "relative flex items-center gap-1.5 px-3 rounded-2xl border text-xs font-semibold",
                      filterCount > 0 ? "bg-blue-600/20 border-blue-500/50 text-blue-200" : "bg-neutral-900 border-neutral-800 text-neutral-300"
                    )}
                    aria-label="Filters"
                  >
                    <SlidersHorizontal className="w-4 h-4" />
                    <span className="hidden sm:inline">Filters</span>
                    {filterCount > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-blue-500 text-[10px] font-bold flex items-center justify-center">{filterCount}</span>
                    )}
                  </button>
                </div>
                <div className="flex gap-1.5 overflow-x-auto pb-2 -mx-1 px-1 [scrollbar-width:none]">
                  {typeChips.map((t) => chip(filters.type === t, () => setFilters((f) => ({ ...f, type: t })), t === "all" ? "All types" : TYPE_LABELS[t], t))}
                  <span className="w-px bg-neutral-800 mx-0.5 flex-shrink-0" />
                  <label className="flex-shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border bg-neutral-900 border-neutral-800 text-neutral-300 whitespace-nowrap">
                    Sort
                    <select
                      value={filters.sort}
                      onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value as SortOrder }))}
                      className="bg-transparent outline-none text-white"
                      aria-label="Sort results"
                    >
                      {(Object.keys(SORT_LABELS) as SortOrder[]).map((s) => (
                        <option key={s} value={s} className="bg-neutral-900">
                          {SORT_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {(filters.accountId || filters.after || filters.before || filters.minSize) && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {filters.accountId &&
                      chip(
                        true,
                        () => setFilters((f) => ({ ...f, accountId: null })),
                        <>
                          {emailOf(filters.accountId)} <X className="w-3 h-3" />
                        </>,
                        "acct"
                      )}
                    {(filters.after || filters.before) &&
                      chip(
                        true,
                        () => setFilters((f) => ({ ...f, after: null, before: null })),
                        <>
                          {dateLabel} <X className="w-3 h-3" />
                        </>,
                        "date"
                      )}
                    {filters.minSize &&
                      chip(
                        true,
                        () => setFilters((f) => ({ ...f, minSize: null })),
                        <>
                          {sizeLabel(filters.minSize)} <X className="w-3 h-3" />
                        </>,
                        "size"
                      )}
                    {chip(false, () => setFilters((f) => ({ ...DEFAULT_FILTERS, text: f.text })), "Clear filters", "clear")}
                  </div>
                )}

                {searching ? (
                  <>
                    {problemsLine(find.problems)}
                    {find.error && <p className="mb-3 text-xs text-red-300">{find.error}</p>}
                    {find.items.length > 0 && listBar("find", find.items, `${find.items.length} found${find.cursor ? ", more below" : ""}`)}
                    {find.loading && find.items.length === 0 ? <RowSkeleton /> : find.items.length > 0 && fileRows(find.items, "find", { showAccount: true })}
                    {!find.loading && !find.error && find.items.length === 0 && (
                      <p className="mt-6 text-center text-sm text-neutral-500">{find.cursor ? "Nothing on this page. Load more to keep looking." : "Nothing matches. Try fewer filters."}</p>
                    )}
                    <LoadMore hasMore={!!find.cursor} loading={find.loading && find.items.length > 0} onLoad={() => loadMore("find", find, findQuery)} />
                  </>
                ) : folderPath ? (
                  <>
                    <div className="flex items-center gap-1 text-xs text-neutral-400 mb-2 overflow-x-auto whitespace-nowrap [scrollbar-width:none]">
                      <button
                        type="button"
                        onClick={() => (folderPath.trail.length > 1 ? openFolder(folderPath.accountId, folderPath.trail.slice(0, -1)) : setFolderPath(null))}
                        className="flex-shrink-0 flex items-center gap-0.5 pr-2 mr-1 border-r border-neutral-800 text-neutral-200 hover:text-white"
                      >
                        <ChevronLeft className="w-4 h-4" /> Back
                      </button>
                      <button type="button" onClick={() => setFolderPath(null)} className="flex-shrink-0 hover:text-white">
                        Drives
                      </button>
                      <ChevronRight className="w-3 h-3 flex-shrink-0" />
                      <span className={cn("w-2 h-2 rounded-full flex-shrink-0", accountsById.get(folderPath.accountId)?.dot)} />
                      {folderPath.trail.map((crumb, i) => (
                        <React.Fragment key={`${crumb.id}:${i}`}>
                          {i > 0 && <ChevronRight className="w-3 h-3 flex-shrink-0" />}
                          <button
                            type="button"
                            disabled={i === folderPath.trail.length - 1}
                            onClick={() => openFolder(folderPath.accountId, folderPath.trail.slice(0, i + 1))}
                            className={cn("flex-shrink-0", i === folderPath.trail.length - 1 ? "text-white font-semibold" : "hover:text-white")}
                          >
                            {crumb.name}
                          </button>
                        </React.Fragment>
                      ))}
                    </div>
                    {listBar(
                      "folder",
                      sortedFolder,
                      folder.loading && folder.items.length === 0
                        ? "Loading…"
                        : `${plural(sortedFolder.filter((i) => i.kind === "folder").length, "folder")}, ${plural(sortedFolder.filter((i) => i.kind !== "folder").length, "file")}`,
                      <>
                        <select
                          value={folderSort}
                          onChange={(e) => setFolderSort(e.target.value as FolderSort)}
                          className="px-2 py-1 rounded-full text-[11px] font-semibold border bg-neutral-900 border-neutral-800 text-neutral-300 outline-none"
                          aria-label="Sort this folder"
                        >
                          <option value="name">Name</option>
                          <option value="newest">Newest</option>
                          <option value="largest">Largest</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            const next = folderLayout === "list" ? "grid" : "list";
                            setFolderLayout(next);
                            saveSetting("md-folder-layout", next);
                          }}
                          className="p-1.5 rounded-full border bg-neutral-900 border-neutral-800 text-neutral-300"
                          aria-label={folderLayout === "list" ? "Show as grid" : "Show as list"}
                        >
                          {folderLayout === "list" ? <LayoutGrid className="w-3.5 h-3.5" /> : <List className="w-3.5 h-3.5" />}
                        </button>
                      </>
                    )}
                    {folder.error && <p className="mb-3 text-xs text-red-300">{folder.error}</p>}
                    {folder.loading && folder.items.length === 0 ? (
                      folderLayout === "grid" ? (
                        <GridSkeleton count={12} />
                      ) : (
                        <RowSkeleton />
                      )
                    ) : sortedFolder.length > 0 && folderLayout === "grid" ? (
                      <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-x-2 gap-y-3">
                        {sortedFolder.map((item) => tile(item, "folder", sortedFolder, { caption: true }))}
                      </div>
                    ) : (
                      sortedFolder.length > 0 && fileRows(sortedFolder, "folder")
                    )}
                    {!folder.loading && !folder.error && folder.items.length === 0 && <p className="mt-6 text-center text-sm text-neutral-500">This folder is empty.</p>}
                    {folder.items.length > 0 && (
                      <LoadMore
                        hasMore={!!folder.cursor}
                        loading={folder.loading}
                        onLoad={() => loadMore("folder", folder, folderQuery(folderPath.accountId, folderPath.trail[folderPath.trail.length - 1].id))}
                      />
                    )}
                  </>
                ) : (
                  <div className="space-y-3">
                    <CombinedStorage accounts={accounts} dots={accountsById} compact />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {accounts === null && [0, 1].map((i) => <CardSkeleton key={i} />)}
                      {(accounts ?? []).map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          disabled={a.status !== "ok"}
                          onClick={() => openFolder(a.id, [{ id: "root", name: "My Drive" }])}
                          className="text-left p-4 rounded-2xl bg-neutral-900/75 border border-neutral-800 hover:border-blue-500/40 disabled:opacity-50"
                        >
                          <div className="flex items-center gap-2">
                            <span className={cn("w-2.5 h-2.5 rounded-full", accountsById.get(a.id)?.dot)} />
                            <span className="text-sm font-semibold truncate flex-1">{a.email}</span>
                            <ChevronRight className="w-4 h-4 text-neutral-600" />
                          </div>
                          {a.status !== "ok" ? <p className="mt-1 text-[11px] text-amber-300">Needs reconnecting (Accounts tab)</p> : <StorageBar account={a} />}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ))}

          {/* Clean up */}
          {tab === "cleanup" &&
            (noAccounts ? (
              <EmptyState onConnect={() => switchTab("accounts")} />
            ) : (
              <div className="space-y-3">
                <CombinedStorage accounts={accounts} dots={accountsById} />
                {(combined?.trash ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => switchTab("trash")}
                    className="w-full text-left px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-200"
                  >
                    {formatBytes(combined?.trash)} is in the trash and still counts against your storage. Open Trash to empty it.
                  </button>
                )}
                <div className="flex gap-1.5">
                  {chip(
                    cleanupView === "largest",
                    () => {
                      setSelection(null);
                      setCleanupView("largest");
                    },
                    "Largest files",
                    "largest"
                  )}
                  {chip(
                    cleanupView === "duplicates",
                    () => {
                      setSelection(null);
                      setCleanupView("duplicates");
                    },
                    "Duplicates",
                    "dupes"
                  )}
                </div>

                {cleanupView === "largest" && (
                  <div>
                    {problemsLine(largest.problems)}
                    {largest.error && <p className="mb-3 text-xs text-red-300">{largest.error}</p>}
                    {largest.items.length > 0 && listBar("largest", largest.items, "Your biggest files across every Drive")}
                    {largest.loading && largest.items.length === 0 ? (
                      <RowSkeleton />
                    ) : (
                      largest.items.length > 0 &&
                      fileRows(largest.items, "largest", { showAccount: true, detail: (i) => [formatBytes(i.size), formatDate(i.time)].filter(Boolean).join(" · ") })
                    )}
                    {!largest.loading && !largest.error && largest.items.length === 0 && <p className="mt-6 text-center text-sm text-neutral-500">No files yet.</p>}
                    {largest.items.length > 0 && <LoadMore hasMore={!!largest.cursor} loading={largest.loading} onLoad={() => loadMore("largest", largest, "view=largest")} />}
                  </div>
                )}

                {cleanupView === "duplicates" && (
                  <div>
                    {!dupes && (
                      <div className="p-4 rounded-2xl bg-neutral-900/75 border border-neutral-800">
                        <p className="text-sm font-semibold flex items-center gap-1.5">
                          <Copy className="w-4 h-4 text-blue-300" /> Find files kept more than once
                        </p>
                        <p className="mt-1 text-[11px] text-neutral-400">
                          Looks through every Drive for files with the same contents, or the same name and size. You pick which copies go to the trash.
                        </p>
                        <button type="button" onClick={() => void findDuplicates()} className="mt-3 px-4 py-2 rounded-full bg-blue-600 hover:bg-blue-500 text-xs font-bold">
                          Find duplicates
                        </button>
                      </div>
                    )}
                    {dupes?.loading && (
                      <div className="space-y-2">
                        <p className="text-[11px] text-neutral-400 flex items-center gap-1.5">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking every Drive. This can take up to a minute.
                        </p>
                        <RowSkeleton count={6} />
                      </div>
                    )}
                    {dupes && !dupes.loading && (
                      <>
                        {problemsLine(dupes.problems)}
                        {dupes.error && <p className="mb-3 text-xs text-red-300">{dupes.error}</p>}
                        {!dupes.error && (
                          <div className="mb-3 p-3 rounded-2xl bg-neutral-900/75 border border-neutral-800">
                            <p className="text-sm font-semibold">
                              {dupes.groups.length === 0
                                ? "No duplicates found."
                                : `${plural(dupes.groups.length, "file")} kept more than once · ${formatBytes(dupes.groups.reduce((s, g) => s + g.wasted, 0))} could be freed`}
                            </p>
                            <p className="mt-0.5 text-[11px] text-neutral-500">
                              Checked {dupes.scanned.toLocaleString()} files{dupes.partial ? ", biggest first. Some Drives have more; check again after tidying." : "."}
                            </p>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {dupes.groups.length > 0 &&
                                chip(
                                  false,
                                  () => {
                                    const extras = dupes.groups.flatMap((g) => g.items.slice(1));
                                    anchor.current = null;
                                    setSelection({ scope: "duplicates", items: new Map(extras.map((i) => [itemKey(i), i] as const)) });
                                  },
                                  "Select extra copies",
                                  "extras"
                                )}
                              {chip(false, () => void findDuplicates(), "Check again", "again")}
                              {selection?.scope === "duplicates" && chip(false, () => setSelection(null), "Clear selection", "clear")}
                            </div>
                          </div>
                        )}
                        <div className="space-y-3">
                          {dupes.groups.map((group) => (
                            <div key={group.key}>
                              <p className="mb-1 text-[11px] text-neutral-400 truncate">
                                {plural(group.items.length, "copy", "copies")} of {group.items[0].name} · {formatBytes(group.size)} each
                              </p>
                              {fileRows(group.items, "duplicates", {
                                showAccount: true,
                                detail: (i) => [formatBytes(i.size), formatDate(i.time)].filter(Boolean).join(" · "),
                                tag: (i) => (itemKey(i) === itemKey(group.items[0]) ? "Oldest" : null),
                              })}
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}

          {/* Trash */}
          {tab === "trash" &&
            (noAccounts ? (
              <EmptyState onConnect={() => switchTab("accounts")} />
            ) : (
              <div className="space-y-3">
                <div className="p-4 rounded-2xl bg-neutral-900/75 border border-neutral-800">
                  {accounts === null ? (
                    <div className="space-y-2">
                      <div className="h-4 w-1/2 rounded bg-neutral-800 animate-pulse" />
                      <div className="h-3 w-3/4 rounded bg-neutral-800 animate-pulse" />
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold">{combined && combined.trash > 0 ? `${formatBytes(combined.trash)} in the trash` : "Trash across every Drive"}</p>
                          <p className="mt-0.5 text-[11px] text-neutral-500">Google deletes trashed files for good after 30 days. Until then they still use storage.</p>
                        </div>
                        <button
                          type="button"
                          disabled={!!work || linkedCount === 0}
                          onClick={() => askEmptyTrash(accounts)}
                          className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-red-600 hover:bg-red-500 text-xs font-bold disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Empty all
                        </button>
                      </div>
                      <ul className="mt-3 space-y-1.5">
                        {accounts
                          .filter((a) => a.status === "ok")
                          .map((a) => (
                            <li key={a.id} className="flex items-center gap-2 text-[11px]">
                              <span className={cn("w-2 h-2 rounded-full flex-shrink-0", accountsById.get(a.id)?.dot)} />
                              <span className="truncate flex-1 text-neutral-300">{a.email}</span>
                              <span className="text-neutral-500">{a.quota?.trash ? formatBytes(a.quota.trash) : "empty"}</span>
                              <button
                                type="button"
                                disabled={!!work}
                                onClick={() => askEmptyTrash([a])}
                                className="px-2 py-0.5 rounded-full bg-neutral-800 text-red-300 font-semibold disabled:opacity-30"
                              >
                                Empty
                              </button>
                            </li>
                          ))}
                      </ul>
                    </>
                  )}
                </div>
                {problemsLine(trash.problems)}
                {trash.error && <p className="text-xs text-red-300">{trash.error}</p>}
                {trash.items.length > 0 && listBar("trash", trash.items, `${trash.items.length} shown · tap to select, then restore or delete for good`)}
                {trash.loading && trash.items.length === 0 ? (
                  <RowSkeleton />
                ) : (
                  trash.items.length > 0 &&
                  fileRows(trash.items, "trash", {
                    showAccount: true,
                    detail: (i) => [i.kind === "folder" ? "Folder" : formatBytes(i.size), i.trashedTime ? `deleted ${formatDate(i.trashedTime)}` : ""].filter(Boolean).join(" · "),
                  })
                )}
                {!trash.loading && !trash.error && trash.items.length === 0 && <p className="mt-6 text-center text-sm text-neutral-500">Nothing in the trash.</p>}
                {trash.items.length > 0 && <LoadMore hasMore={!!trash.cursor} loading={trash.loading} onLoad={() => loadMore("trash", trash, "view=trash")} />}
              </div>
            ))}

          {/* Accounts */}
          {tab === "accounts" && (
            <div className="space-y-3">
              {accountsError && <p className="text-xs text-red-300">{accountsError}</p>}
              {accounts === null && [0, 1, 2].map((i) => <CardSkeleton key={i} />)}
              {linkedCount > 1 && <CombinedStorage accounts={accounts} dots={accountsById} />}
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
                      {busy === `reconnect:${a.email}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />} Reconnect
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
                  Sign-ins are kept encrypted on the server and never reach this phone. Only your Flow State account can open Master Drive. In Google&apos;s testing mode a sign-in
                  lasts 7 days, then shows Reconnect here.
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
      {linkedCount > 0 && !selection && tab !== "trash" && tab !== "accounts" && (
        <button
          type="button"
          onClick={pickFiles}
          className="sm:hidden fixed right-4 bottom-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] z-30 flex items-center gap-1.5 px-4 py-3 rounded-full bg-blue-600 shadow-xl shadow-blue-600/30 text-sm font-bold"
        >
          <CloudUpload className="w-4 h-4" /> Upload
        </button>
      )}

      {/* Selection bar */}
      {selection && (
        <div className="fixed inset-x-0 bottom-0 z-40 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.9rem)] bg-neutral-950/95 border-t border-neutral-800 backdrop-blur">
          <div className="max-w-6xl mx-auto flex items-center gap-2">
            <button type="button" onClick={() => setSelection(null)} className="p-2 rounded-full bg-neutral-800 text-neutral-300" aria-label="Stop selecting">
              <X className="w-4 h-4" />
            </button>
            <span className="text-xs text-neutral-300 flex-1 min-w-0 truncate">
              {selection.items.size} selected{selectedSize > 0 ? ` · ${formatBytes(selectedSize)}` : ""}
            </span>
            {selection.scope === "trash" ? (
              <>
                <button
                  type="button"
                  disabled={selected.length === 0 || !!work}
                  onClick={() => void restore(selected)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-neutral-800 text-xs font-semibold disabled:opacity-40"
                >
                  <ArchiveRestore className="w-4 h-4" /> Restore
                </button>
                <button
                  type="button"
                  disabled={selected.length === 0 || !!work}
                  onClick={() => askDeleteForever(selected)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-red-600 hover:bg-red-500 text-xs font-bold disabled:opacity-40"
                >
                  <Trash2 className="w-4 h-4" /> Delete for good
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={selected.length === 0 || !!work}
                  onClick={() => void downloadItems(selected)}
                  className="p-2 sm:px-3 rounded-full bg-neutral-800 text-xs font-semibold disabled:opacity-40 flex items-center gap-1.5"
                  aria-label="Download"
                >
                  <Download className="w-4 h-4" /> <span className="hidden sm:inline">Download</span>
                </button>
                <button
                  type="button"
                  disabled={selected.length === 0 || !!work}
                  onClick={() => setManage({ items: selected, mode: "move" })}
                  className="p-2 sm:px-3 rounded-full bg-neutral-800 text-xs font-semibold disabled:opacity-40 flex items-center gap-1.5"
                  aria-label="Move"
                >
                  <FolderInput className="w-4 h-4" /> <span className="hidden sm:inline">Move</span>
                </button>
                <button
                  type="button"
                  disabled={selected.length === 0 || !!work}
                  onClick={() => setManage({ items: selected, mode: "trash" })}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-red-600 hover:bg-red-500 text-xs font-bold disabled:opacity-40"
                >
                  <Trash2 className="w-4 h-4" /> Delete
                </button>
              </>
            )}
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
            void loadAccounts();
            reloadLists();
            if (tab === "files" && folderPath && !searching) openFolder(folderPath.accountId, folderPath.trail);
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
          onDownload={(items) => void downloadItems(items)}
        />
      )}

      {manage && (
        <ManageSheet
          key={`${manage.mode}:${manage.items.map(itemKey).join(",")}`}
          items={manage.items}
          initialMode={manage.mode}
          accountEmail={emailOf}
          allowed={manageBlocked(manage.items)}
          onClose={() => setManage(null)}
          onRun={(change) => runManage(manage.items, change)}
        />
      )}

      {showFilters && accounts && <FilterSheet filters={filters} accounts={accounts} dots={accountsById} onApply={setFilters} onClose={() => setShowFilters(false)} />}

      {confirm && <ConfirmSheet title={confirm.title} lines={confirm.lines} confirmLabel={confirm.confirmLabel} onCancel={() => setConfirm(null)} onConfirm={confirm.run} />}

      <WorkProgress work={work} />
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

"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ManageChange, ManageMode } from "@/components/drive/ManageSheet";
import { formatDate } from "@/components/drive/DriveBits";
import { DriveApiError, driveApi } from "@/lib/masterDriveClient";
import {
  DEFAULT_FILTERS,
  SIZE_STEPS,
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
  type TypeFilter,
} from "@/lib/masterDrive";
import {
  ACCOUNT_DOTS,
  GRID_ORDER,
  FOLDER_LAYOUTS,
  LINK_RESULTS,
  errorText,
  itemKey,
  mergeUnique,
  plural,
  readSetting,
  EMPTY_LIST,
  type Tab,
  type ListName,
  type Scope,
  type GridSize,
  type FolderSort,
  type ListState,
  type FilesAnswer,
  type DuplicateState,
} from "@/components/drive/driveShared";

/** Everything Master Drive knows and does: the lists, the selection, and every change to files and accounts. */
export function useMasterDrive() {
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
  const anchorRef = useRef<string | null>(null);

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
    anchorRef.current = itemKey(item);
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
    if (selection?.scope === scope && anchorRef.current) {
      const list = listFor(scope).filter((i) => canPick(scope, i));
      const keys = keysBetween(list.map(itemKey), anchorRef.current, key);
      const byKey = new Map(list.map((i) => [itemKey(i), i] as const));
      setSelection((current) => {
        const items = new Map(current?.scope === scope ? current.items : []);
        for (const k of keys) {
          const found = byKey.get(k);
          if (found) items.set(k, found);
        }
        return { scope, items };
      });
      anchorRef.current = key;
      return;
    }
    anchorRef.current = key;
    setSelection({ scope, items: new Map([[key, item]]) });
  };

  /** Starts a fresh selection with these items (or none yet). */
  const startSelecting = (scope: Scope, items: DriveItem[]) => {
    anchorRef.current = null;
    setSelection({ scope, items: new Map(items.map((i) => [itemKey(i), i] as const)) });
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

  return {
    tab,
    accounts,
    redirectUri,
    setupError,
    accountsError,
    notice,
    setNotice,
    busy,
    work,
    confirm,
    setConfirm,
    galleryAccount,
    setGalleryAccount,
    galleryType,
    setGalleryType,
    gallerySort,
    setGallerySort,
    gridSize,
    setGridSize,
    gallery,
    folderPath,
    setFolderPath,
    folder,
    folderSort,
    setFolderSort,
    folderLayout,
    setFolderLayout,
    filters,
    setFilters,
    showFilters,
    setShowFilters,
    find,
    cleanupView,
    setCleanupView,
    largest,
    dupes,
    trash,
    viewer,
    setViewer,
    pendingFiles,
    setPendingFiles,
    fileInput,
    manage,
    setManage,
    selection,
    setSelection,
    accountsById,
    emailOf,
    loadAccounts,
    linkedCount,
    combined,
    galleryQuery,
    searching,
    findQuery,
    reloadLists,
    loadMore,
    folderQuery,
    openFolder,
    findDuplicates,
    sortedFolder,
    galleryGroups,
    manageBlocked,
    restore,
    runManage,
    askDeleteForever,
    askEmptyTrash,
    downloadItems,
    canPick,
    isSelected,
    toggleSelected,
    longPress,
    startSelecting,
    selectAll,
    pressProps,
    wasTap,
    connect,
    disconnect,
    forgetAll,
    pickFiles,
    openItem,
    switchTab,
    refresh,
    noAccounts,
    selected,
    selectedSize,
    filterCount,
    typeChips,
    sizeLabel,
    dateLabel,
  };
}

export type MasterDrive = ReturnType<typeof useMasterDrive>;

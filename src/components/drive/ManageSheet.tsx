"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { ChevronRight, Folder, FolderInput, Loader2, Pencil, Trash2, X } from "lucide-react";
import { Portal } from "@/components/Portal";
import { driveApi } from "@/lib/masterDriveClient";
import { cleanFileName, formatBytes, type DriveItem } from "@/lib/masterDrive";
import { cn } from "@/lib/utils";

/**
 * Master Drive's sheet for tidying files: rename, move to another folder in the same Drive, or move
 * to Drive's trash (with a confirm step). Works on one file, or on several picked in the gallery.
 * The parent does the work (runManage) so it can update every list and offer Undo.
 */

export type ManageMode = "menu" | "rename" | "move" | "trash";

export type ManageChange = { action: "trash" } | { action: "rename"; name: string } | { action: "move"; folderId: string; folderName: string };

export function ManageSheet({
  items,
  initialMode,
  accountEmail,
  allowed,
  onClose,
  onRun,
}: {
  items: DriveItem[];
  initialMode: ManageMode;
  accountEmail: (accountId: string) => string;
  /** Null when every item can be changed; otherwise why not (e.g. the account needs reconnecting). */
  allowed: string | null;
  onClose: () => void;
  /** Does the change; resolves when finished (the parent shows the result). */
  onRun: (change: ManageChange) => Promise<void>;
}) {
  const [mode, setMode] = useState<ManageMode>(initialMode);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const single = items.length === 1 ? items[0] : null;
  const [name, setName] = useState(single?.name ?? "");
  const sameAccount = items.every((i) => i.accountId === items[0]?.accountId);
  const totalSize = items.reduce((sum, i) => sum + (i.size ?? 0), 0);
  const canRename = !!single && single.canRename;
  const canMove = sameAccount && items.every((i) => i.canMove);
  const canTrash = items.every((i) => i.canTrash);
  const title = single ? single.name : `${items.length} files`;
  const exclude = useMemo(() => new Set(items.map((i) => i.id)), [items]);

  const run = async (change: ManageChange) => {
    setRunning(true);
    setError(null);
    try {
      await onRun(change);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      setRunning(false);
    }
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-[90] bg-black/70 flex items-end sm:items-center justify-center" onClick={() => !running && onClose()}>
        <motion.div
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="w-full sm:max-w-md max-h-[85vh] overflow-y-auto bg-neutral-900 border border-neutral-800 rounded-t-3xl sm:rounded-3xl p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] text-white"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-label={title}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-extrabold truncate">{title}</h2>
              <p className="text-[11px] text-neutral-400 truncate">
                {sameAccount && items[0] ? accountEmail(items[0].accountId) : "Several Drives"}
                {totalSize > 0 ? ` · ${formatBytes(totalSize)}` : ""}
              </p>
            </div>
            <button type="button" disabled={running} onClick={onClose} className="p-1.5 rounded-full text-neutral-400 hover:text-white disabled:opacity-40" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          </div>

          {allowed ? (
            <p className="mt-4 text-sm text-amber-200">{allowed}</p>
          ) : mode === "menu" ? (
            <div className="mt-4 space-y-2">
              <MenuButton icon={Pencil} label="Rename" disabled={!canRename} hint={!canRename ? "Google doesn't allow renaming this one" : undefined} onClick={() => setMode("rename")} />
              <MenuButton
                icon={FolderInput}
                label="Move to a folder"
                disabled={!canMove}
                hint={!canMove ? (sameAccount ? "Google doesn't allow moving this one" : "Pick files from one Drive to move them") : undefined}
                onClick={() => setMode("move")}
              />
              <MenuButton icon={Trash2} label="Delete" danger disabled={!canTrash} hint={!canTrash ? "Only its owner can delete this one" : undefined} onClick={() => setMode("trash")} />
            </div>
          ) : mode === "rename" && single ? (
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                const clean = cleanFileName(name);
                if (!clean) return setError("The new name can't be empty.");
                if (clean === single.name) return onClose();
                void run({ action: "rename", name: clean });
              }}
            >
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={250}
                className="w-full px-3 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-sm outline-none focus:border-blue-500"
                aria-label="New name"
                enterKeyHint="done"
              />
              <button type="submit" disabled={running} className="w-full py-2.5 rounded-full bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-bold flex items-center justify-center gap-1.5">
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Pencil className="w-4 h-4" />} Rename
              </button>
            </form>
          ) : mode === "move" && items[0] && canMove ? (
            <FolderPicker accountId={items[0].accountId} exclude={exclude} running={running} onPick={(folderId, folderName) => void run({ action: "move", folderId, folderName })} />
          ) : mode === "trash" && canTrash ? (
            <div className="mt-4 space-y-3">
              <p className="text-sm text-neutral-200">
                Move {single ? <>&ldquo;{single.name}&rdquo;</> : `these ${items.length} files`} to the trash?
              </p>
              <p className="text-[11px] text-neutral-400">
                You can restore {single ? "it" : "them"} from Google Drive&apos;s trash for 30 days. Trashed files still use storage until Google empties the trash or you empty it in Google Drive.
              </p>
              <button
                type="button"
                disabled={running}
                onClick={() => void run({ action: "trash" })}
                className="w-full py-2.5 rounded-full bg-red-600 hover:bg-red-500 disabled:opacity-50 text-sm font-bold flex items-center justify-center gap-1.5"
              >
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} Move to trash
              </button>
              <button type="button" disabled={running} onClick={onClose} className="w-full py-2.5 rounded-full bg-neutral-800 text-sm font-semibold disabled:opacity-50">
                Cancel
              </button>
            </div>
          ) : (
            <p className="mt-4 text-sm text-neutral-400">This can&apos;t be done to {single ? "this file" : "all of these files"}.</p>
          )}

          {error && <p className="mt-3 text-xs text-red-300">{error}</p>}
        </motion.div>
      </div>
    </Portal>
  );
}

function MenuButton({
  icon: Icon,
  label,
  hint,
  danger,
  disabled,
  onClick,
}: {
  icon: React.ElementType;
  label: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "w-full flex items-center gap-3 px-3 py-3 rounded-2xl border border-neutral-800 bg-neutral-950/60 text-left disabled:opacity-40",
        danger ? "text-red-300" : "text-neutral-100"
      )}
    >
      <Icon className="w-4 h-4 flex-shrink-0" />
      <span className="flex-1">
        <span className="block text-sm font-semibold">{label}</span>
        {hint && <span className="block text-[11px] text-neutral-500">{hint}</span>}
      </span>
    </button>
  );
}

interface FolderRow {
  id: string;
  name: string;
}

/** Browse one Drive's folders and pick where to move files. */
function FolderPicker({
  accountId,
  exclude,
  running,
  onPick,
}: {
  accountId: string;
  exclude: Set<string>;
  running: boolean;
  onPick: (folderId: string, folderName: string) => void;
}) {
  const [trail, setTrail] = useState<FolderRow[]>([{ id: "root", name: "My Drive" }]);
  const [folders, setFolders] = useState<FolderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const current = trail[trail.length - 1];

  const load = useCallback(
    async (folderId: string) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ view: "folder", account: accountId, folder: folderId, foldersOnly: "1" });
        const data = await driveApi<{ items: DriveItem[]; problems: { error: string }[] }>(`/files?${params}`);
        setFolders(data.items.filter((i) => i.kind === "folder" && !exclude.has(i.id)).map((i) => ({ id: i.id, name: i.name })));
        setError(data.problems[0]?.error ?? null);
      } catch (e) {
        setFolders([]);
        setError(e instanceof Error ? e.message : "Couldn't open this folder");
      } finally {
        setLoading(false);
      }
    },
    [accountId, exclude]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => void load(current.id), 0);
    return () => window.clearTimeout(timer);
  }, [current.id, load]);

  return (
    <div className="mt-4">
      <div className="flex items-center gap-1 text-xs text-neutral-400 mb-2 overflow-x-auto whitespace-nowrap">
        {trail.map((crumb, i) => (
          <React.Fragment key={`${crumb.id}:${i}`}>
            {i > 0 && <ChevronRight className="w-3 h-3 flex-shrink-0" />}
            <button
              type="button"
              disabled={i === trail.length - 1 || running}
              onClick={() => setTrail(trail.slice(0, i + 1))}
              className={cn(i === trail.length - 1 ? "text-white font-semibold" : "hover:text-white")}
            >
              {crumb.name}
            </button>
          </React.Fragment>
        ))}
      </div>
      <ul className="max-h-[40vh] overflow-y-auto divide-y divide-neutral-900 rounded-2xl border border-neutral-800 bg-neutral-950/60">
        {folders.map((f) => (
          <li key={f.id}>
            <button type="button" disabled={running} onClick={() => setTrail([...trail, f])} className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left text-sm hover:bg-neutral-800/50">
              <Folder className="w-4 h-4 text-blue-300 flex-shrink-0" />
              <span className="flex-1 truncate">{f.name}</span>
              <ChevronRight className="w-3.5 h-3.5 text-neutral-600" />
            </button>
          </li>
        ))}
        {loading && (
          <li className="py-4 flex justify-center">
            <Loader2 className="w-4 h-4 text-neutral-500 animate-spin" aria-label="Loading" />
          </li>
        )}
        {!loading && folders.length === 0 && <li className="px-3 py-3 text-[11px] text-neutral-500">No folders inside.</li>}
      </ul>
      {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
      <button
        type="button"
        disabled={running || loading}
        onClick={() => onPick(current.id, current.name)}
        className="mt-3 w-full py-2.5 rounded-full bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-bold flex items-center justify-center gap-1.5"
      >
        {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderInput className="w-4 h-4" />} Move to &ldquo;{current.name}&rdquo;
      </button>
    </div>
  );
}

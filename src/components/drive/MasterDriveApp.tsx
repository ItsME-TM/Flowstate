"use client";

import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArchiveRestore,
  CloudUpload,
  Download,
  FolderInput,
  FolderOpen,
  HardDrive,
  Images,
  RefreshCw,
  Sparkles,
  Trash2,
  Undo2,
  UserCircle2,
  X,
} from "lucide-react";
import { AppSwitcher } from "@/components/AppSwitcher";
import { ManageSheet } from "@/components/drive/ManageSheet";
import { FilterSheet } from "@/components/drive/FilterSheet";
import { UploadSheet } from "@/components/drive/UploadSheet";
import { Viewer } from "@/components/drive/Viewer";
import { ConfirmSheet, WorkProgress } from "@/components/drive/DriveBits";
import { formatBytes } from "@/lib/masterDrive";
import type { AppView } from "@/lib/subApps";
import { cn } from "@/lib/utils";
import { itemKey, plural, type Tab } from "@/components/drive/driveShared";
import { GalleryTab } from "@/components/drive/GalleryTab";
import { FilesTab } from "@/components/drive/FilesTab";
import { CleanupTab } from "@/components/drive/CleanupTab";
import { TrashTab } from "@/components/drive/TrashTab";
import { AccountsTab } from "@/components/drive/AccountsTab";
import { useMasterDrive } from "@/components/drive/useMasterDrive";

/**
 * Master Drive: the owner's Google Drives in one place (supabase/master_drive.sql,
 * src/app/api/master-drive). A gallery of every photo and video by month, a file browser per Drive,
 * search with filters across all of them, uploads from the phone, a Clean up tab (largest files and
 * duplicates), one Trash for every Drive, and the linked accounts with their storage.
 * Long-press anything to start selecting; long-press another item to select everything between.
 */
export function MasterDriveApp({ onSwitchApp }: { onSwitchApp: (view: AppView) => void }) {
  const drive = useMasterDrive();
  const {
    tab,
    accounts,
    setupError,
    accountsError,
    notice,
    setNotice,
    busy,
    work,
    confirm,
    setConfirm,
    gallery,
    folderPath,
    folder,
    filters,
    setFilters,
    showFilters,
    setShowFilters,
    find,
    largest,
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
    searching,
    reloadLists,
    openFolder,
    manageBlocked,
    restore,
    runManage,
    askDeleteForever,
    downloadItems,
    forgetAll,
    pickFiles,
    switchTab,
    refresh,
    selected,
    selectedSize,
  } = drive;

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
          {tab === "gallery" && <GalleryTab drive={drive} />}
          {tab === "files" && <FilesTab drive={drive} />}
          {tab === "cleanup" && <CleanupTab drive={drive} />}
          {tab === "trash" && <TrashTab drive={drive} />}
          {tab === "accounts" && <AccountsTab drive={drive} />}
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

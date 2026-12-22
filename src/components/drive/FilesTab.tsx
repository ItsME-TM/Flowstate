"use client";

import React from "react";
import { ChevronLeft, ChevronRight, LayoutGrid, List, Search, SlidersHorizontal, X } from "lucide-react";
import { CardSkeleton, CombinedStorage, GridSkeleton, LoadMore, RowSkeleton, StorageBar } from "@/components/drive/DriveBits";
import { DEFAULT_FILTERS, SORT_LABELS, TYPE_LABELS, type SortOrder } from "@/lib/masterDrive";
import { cn } from "@/lib/utils";
import { plural, saveSetting, type FolderSort } from "@/components/drive/driveShared";
import type { MasterDrive } from "@/components/drive/useMasterDrive";
import { drivePieces, EmptyState } from "@/components/drive/drivePieces";

/** Search across every Drive, or browse one folder by folder. */
export function FilesTab({ drive }: { drive: MasterDrive }) {
  const {
    accounts,
    folderPath,
    setFolderPath,
    folder,
    folderSort,
    setFolderSort,
    folderLayout,
    setFolderLayout,
    filters,
    setFilters,
    setShowFilters,
    find,
    accountsById,
    emailOf,
    searching,
    findQuery,
    loadMore,
    folderQuery,
    openFolder,
    sortedFolder,
    switchTab,
    noAccounts,
    filterCount,
    typeChips,
    sizeLabel,
    dateLabel,
  } = drive;
  const { problemsLine, chip, listBar, tile, fileRows } = drivePieces(drive);

  return noAccounts ? (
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
  );
}

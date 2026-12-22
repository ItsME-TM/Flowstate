"use client";

import { Copy, Loader2 } from "lucide-react";
import { CombinedStorage, LoadMore, RowSkeleton, formatDate } from "@/components/drive/DriveBits";
import { formatBytes } from "@/lib/masterDrive";
import { itemKey, plural } from "@/components/drive/driveShared";
import type { MasterDrive } from "@/components/drive/useMasterDrive";
import { drivePieces, EmptyState } from "@/components/drive/drivePieces";

/** The largest files, and files kept more than once. */
export function CleanupTab({ drive }: { drive: MasterDrive }) {
  const {
    accounts,
    cleanupView,
    setCleanupView,
    largest,
    dupes,
    selection,
    setSelection,
    startSelecting,
    accountsById,
    combined,
    loadMore,
    findDuplicates,
    switchTab,
    noAccounts,
  } = drive;
  const { problemsLine, chip, listBar, fileRows } = drivePieces(drive);

  return noAccounts ? (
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
                          startSelecting("duplicates", dupes.groups.flatMap((g) => g.items.slice(1)));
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
  );
}

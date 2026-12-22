"use client";

import { Trash2 } from "lucide-react";
import { LoadMore, RowSkeleton, formatDate } from "@/components/drive/DriveBits";
import { formatBytes } from "@/lib/masterDrive";
import { cn } from "@/lib/utils";
import type { MasterDrive } from "@/components/drive/useMasterDrive";
import { drivePieces, EmptyState } from "@/components/drive/drivePieces";

/** One trash for every Drive. */
export function TrashTab({ drive }: { drive: MasterDrive }) {
  const { accounts, work, trash, accountsById, linkedCount, combined, loadMore, askEmptyTrash, switchTab, noAccounts } = drive;
  const { problemsLine, listBar, fileRows } = drivePieces(drive);

  return noAccounts ? (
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
  );
}

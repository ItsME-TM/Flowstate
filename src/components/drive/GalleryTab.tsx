"use client";

import React, { useRef } from "react";
import { LayoutGrid } from "lucide-react";
import { GridSkeleton, LoadMore } from "@/components/drive/DriveBits";
import { TYPE_LABELS } from "@/lib/masterDrive";
import { cn } from "@/lib/utils";
import { GRID_CLASSES, GRID_ORDER, itemKey, saveSetting, type GridSize } from "@/components/drive/driveShared";
import type { MasterDrive } from "@/components/drive/useMasterDrive";
import { drivePieces, EmptyState } from "@/components/drive/drivePieces";

/** Every photo and video, by month. Pinch to resize. */
export function GalleryTab({ drive }: { drive: MasterDrive }) {
  const {
    accounts,
    galleryAccount,
    setGalleryAccount,
    galleryType,
    setGalleryType,
    gallerySort,
    setGallerySort,
    gridSize,
    setGridSize,
    gallery,
    selection,
    accountsById,
    linkedCount,
    galleryQuery,
    loadMore,
    galleryGroups,
    selectAll,
    switchTab,
    noAccounts,
  } = drive;
  const { problemsLine, chip, listBar, tile } = drivePieces(drive);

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

  return accounts === null ? (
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
  );
}

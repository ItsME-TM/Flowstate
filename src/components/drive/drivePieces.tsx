"use client";

import React from "react";
import { CircleCheck, Ellipsis, HardDrive, ListChecks, Play } from "lucide-react";
import { DriveImg, KindIcon, formatDate } from "@/components/drive/DriveBits";
import { formatBytes, type DriveItem } from "@/lib/masterDrive";
import { cn } from "@/lib/utils";
import { itemKey, type Scope, type ListState } from "@/components/drive/driveShared";
import type { MasterDrive } from "@/components/drive/useMasterDrive";

/** The building blocks every tab uses (chips, list bar, picture tiles, file rows), tied to the current selection. */
export function drivePieces(drive: MasterDrive) {
  const {
    setManage,
    selection,
    setSelection,
    startSelecting,
    accountsById,
    emailOf,
    canPick,
    isSelected,
    toggleSelected,
    longPress,
    selectAll,
    pressProps,
    wasTap,
    openItem,
  } = drive;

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
              if (count !== null) setSelection(null);
              else startSelecting(scope, []);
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
          {(item.thumbDirect || item.thumbUrl) && item.kind !== "folder" ? (
            <DriveImg direct={item.thumbDirect} fallback={item.thumbUrl} alt="" loading="lazy" decoding="async" draggable={false} className="w-full h-full object-cover bg-neutral-800" />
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
                {(item.thumbDirect || item.thumbUrl) && item.kind !== "folder" ? (
                  <DriveImg direct={item.thumbDirect} fallback={item.thumbUrl} alt="" loading="lazy" decoding="async" draggable={false} className="w-10 h-10 rounded-lg object-cover flex-shrink-0 bg-neutral-800" />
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

  return { problemsLine, chip, listBar, tile, fileRows };
}

export function EmptyState({ onConnect }: { onConnect: () => void }) {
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

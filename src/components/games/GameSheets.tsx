"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Flag, ImageOff, Loader2, RefreshCw, Star, Trash2, Trophy, X } from "lucide-react";
import type { CoverOption, GameEntry, GameStatus } from "@/types/games";
import { getFormattedDate } from "@/lib/storage";
import { Portal } from "@/components/Portal";
import { useVisualViewportStyle, scrollFocusedIntoView, shouldAutoFocus } from "@/lib/useVisualViewport";
import { IOS_EASE, SPRING_BOUNCE, SPRING_SHEET } from "@/lib/animations";
import { cn } from "@/lib/utils";
import { gameCoverStore } from "@/lib/coverCache";
import { CoverImage } from "@/components/shared/CoverImage";
import { TiltCard } from "@/components/shared/Effects";

/** The game card and the sheets that add, edit and finish a game. */

// iPhone Safari gives date boxes a fixed minimum width and centred text, so they spill out of a
// half-width column. appearance-none + min-w-0 lets them shrink to the column; the CSS in
// globals.css (.game-date) left-aligns the date inside.
const DATE_INPUT =
  "game-date mt-1 block w-full min-w-0 max-w-full h-[38px] appearance-none px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-xs text-white text-left [color-scheme:dark] focus:outline-none focus:border-violet-500";

const PLATFORMS = ["PC", "PlayStation", "Xbox", "Switch", "Mobile"];

/** Ask our server for covers that match a game's name (Steam + Wikipedia). Throws when offline. */
export async function findCovers(title: string): Promise<CoverOption[]> {
  const res = await fetch(`/api/games/cover?q=${encodeURIComponent(title.trim())}`);
  if (!res.ok) return [];
  const data = (await res.json()) as { covers?: CoverOption[] };
  return Array.isArray(data.covers) ? data.covers : [];
}

function formatDay(day?: string): string {
  if (!day) return "";
  const date = new Date(`${day}T00:00:00`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

// ---------------------------------------------------------------------------
// Card in the grid
// ---------------------------------------------------------------------------

export function GameCard({
  game,
  onOpen,
  onFinish,
}: {
  game: GameEntry;
  onOpen: () => void;
  onFinish: () => void;
}) {
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.22, ease: IOS_EASE }}
      className="relative"
    >
      {/* 3D tilt follows the mouse on a computer; on a phone the cover just presses in when tapped. */}
      <TiltCard>
      <button
        type="button"
        onClick={onOpen}
        className="group block w-full text-left rounded-2xl overflow-hidden border border-neutral-800 bg-neutral-900 hover:border-violet-500/50 transition-colors"
      >
        <div className="relative aspect-[2/3] w-full">
          <CoverImage
            store={gameCoverStore}
            key={game.cover?.urls.join("|") ?? "none"}
            title={game.title}
            urls={game.cover?.urls}
            className="absolute inset-0 w-full h-full"
            saveCopy
          />
          <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/90 via-black/50 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-2.5">
            <p className="text-[13px] font-bold text-white leading-tight line-clamp-2">{game.title}</p>
            <div className="flex items-center gap-1.5 mt-1 text-[10px] text-neutral-300">
              {game.platform && <span className="truncate">{game.platform}</span>}
              {game.status === "finished" && game.rating ? (
                <span className="flex items-center gap-0.5 text-amber-300 font-bold">
                  <Star className="w-2.5 h-2.5 fill-current" />
                  {game.rating}
                </span>
              ) : null}
              {game.hours ? <span className="font-mono">{game.hours}h</span> : null}
            </div>
          </div>
          {game.status === "finished" && (
            <div className="absolute top-2 left-2 flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/90 text-[10px] font-bold text-white">
              <Trophy className="w-2.5 h-2.5" />
              {game.finishedOn ? formatDay(game.finishedOn) : "Done"}
            </div>
          )}
        </div>
      </button>
      </TiltCard>
      {game.status === "playing" && (
        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          transition={SPRING_BOUNCE}
          onClick={onFinish}
          className="absolute top-2 right-2 flex items-center gap-1 px-2 py-1 rounded-full bg-black/70 border border-white/15 backdrop-blur text-[10px] font-bold text-white hover:bg-emerald-600"
          aria-label={`Mark ${game.title} as finished`}
        >
          <Flag className="w-3 h-3" /> Mark finished
        </motion.button>
      )}
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Finish sheet: final hours, rating and date, then the game moves to Finished
// ---------------------------------------------------------------------------

export interface FinishDetails {
  hours?: number;
  rating?: number;
  finishedOn: string;
}

export function FinishSheet({
  game,
  onClose,
  onFinish,
}: {
  game: GameEntry;
  onClose: () => void;
  onFinish: (details: FinishDetails) => void;
}) {
  const [hours, setHours] = useState(game.hours ? String(game.hours) : "");
  const [rating, setRating] = useState(game.rating ?? 0);
  const [finishedOn, setFinishedOn] = useState(getFormattedDate(0));
  // Keep the sheet inside the visible area when the keyboard opens (iOS & Android)
  const vvStyle = useVisualViewportStyle(true);

  const save = () => {
    const parsed = Number.parseFloat(hours);
    onFinish({
      hours: Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 10) / 10 : undefined,
      rating: rating || undefined,
      finishedOn: finishedOn || getFormattedDate(0),
    });
  };

  return (
    <Portal>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] sm:p-6"
        style={vvStyle}
        onClick={onClose}
      >
        <motion.div
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={SPRING_SHEET}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-sm max-h-full flex flex-col rounded-t-3xl sm:rounded-3xl bg-neutral-900 border border-neutral-800 shadow-2xl overflow-hidden"
        >
          <div className="flex items-center justify-between px-5 pt-4 pb-1">
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-white">Finished it?</h2>
              <p className="text-xs text-neutral-400 truncate">{game.title}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full bg-neutral-800 text-neutral-400 hover:text-white"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-5 py-3 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="block min-w-0">
                <span className="text-[11px] font-semibold text-neutral-400">Total hours played</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={hours}
                  onChange={(e) => setHours(e.target.value)}
                  placeholder="0"
                  className="mt-1 w-full h-[38px] px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-sm text-white placeholder:text-neutral-600 focus:outline-none focus:border-violet-500"
                />
              </label>
              <label className="block min-w-0">
                <span className="text-[11px] font-semibold text-neutral-400">Finished on</span>
                <input
                  type="date"
                  value={finishedOn}
                  onChange={(e) => setFinishedOn(e.target.value)}
                  className={DATE_INPUT}
                />
              </label>
            </div>

            <div>
              <span className="text-[11px] font-semibold text-neutral-400">Your rating</span>
              <div className="flex gap-1 mt-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRating(rating === n ? 0 : n)}
                    aria-label={`${n} star${n > 1 ? "s" : ""}`}
                    className="p-0.5"
                  >
                    <Star className={cn("w-7 h-7", n <= rating ? "text-amber-400 fill-current" : "text-neutral-700")} />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 px-5 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] border-t border-neutral-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-xs font-bold text-neutral-300"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={save}
              className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white"
            >
              <Trophy className="w-4 h-4" /> Mark as finished
            </button>
          </div>
        </motion.div>
      </motion.div>
    </Portal>
  );
}

// ---------------------------------------------------------------------------
// Add / edit sheet
// ---------------------------------------------------------------------------

export interface Draft {
  title: string;
  status: GameStatus;
  platform: string;
  startedOn: string;
  finishedOn: string;
  rating: number;
  hours: string;
  notes: string;
  cover?: CoverOption;
  noCover: boolean;
}

function draftFrom(game: GameEntry | null, status: GameStatus): Draft {
  return {
    title: game?.title ?? "",
    status: game?.status ?? status,
    platform: game?.platform ?? "",
    startedOn: game?.startedOn ?? (game ? "" : getFormattedDate(0)),
    finishedOn: game?.finishedOn ?? (status === "finished" ? getFormattedDate(0) : ""),
    rating: game?.rating ?? 0,
    hours: game?.hours ? String(game.hours) : "",
    notes: game?.notes ?? "",
    cover: game?.cover,
    noCover: !!game?.noCover,
  };
}

export function GameSheet({
  game,
  initialStatus,
  onClose,
  onSave,
  onDelete,
}: {
  game: GameEntry | null;
  initialStatus: GameStatus;
  onClose: () => void;
  onSave: (draft: Draft, coverSearched: boolean) => void;
  onDelete?: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(game, initialStatus));
  const [options, setOptions] = useState<CoverOption[]>(() => (game?.cover ? [game.cover] : []));
  const [searching, setSearching] = useState(false);
  const [searchedFor, setSearchedFor] = useState<string | null>(game?.cover ? game.title.trim() : null);
  const [coverPicked, setCoverPicked] = useState(!!game?.cover || !!game?.noCover);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const requestRef = useRef(0);

  const update = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  // Keep the sheet inside the visible area when the keyboard opens (iOS & Android)
  const vvStyle = useVisualViewportStyle(true);

  const runSearch = useCallback(async (title: string, keepPick: boolean) => {
    const name = title.trim();
    if (name.length < 2) return;
    const request = ++requestRef.current;
    setSearching(true);
    try {
      const found = await findCovers(name);
      if (request !== requestRef.current) return;
      setOptions(found);
      setSearchedFor(name);
      if (!keepPick) setDraft((d) => ({ ...d, cover: found[0], noCover: false }));
    } catch {
      if (request === requestRef.current) setSearchedFor(null);
    } finally {
      if (request === requestRef.current) setSearching(false);
    }
  }, []);

  // Look the cover up by itself shortly after the name is typed (until the user picks one).
  const trimmedTitle = draft.title.trim();
  useEffect(() => {
    if (coverPicked || trimmedTitle.length < 2 || trimmedTitle === searchedFor) return;
    const timer = window.setTimeout(() => runSearch(trimmedTitle, false), 650);
    return () => window.clearTimeout(timer);
  }, [trimmedTitle, searchedFor, coverPicked, runSearch]);

  const canSave = trimmedTitle.length > 0;
  const coverSearched = searchedFor === trimmedTitle;

  return (
    <Portal>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] sm:p-6"
        style={vvStyle}
        onClick={onClose}
      >
        <motion.div
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={SPRING_SHEET}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-lg max-h-full flex flex-col rounded-t-3xl sm:rounded-3xl bg-neutral-900 border border-neutral-800 shadow-2xl overflow-hidden"
        >
          <div className="flex items-center justify-between px-5 pt-4 pb-2 flex-shrink-0">
            <h2 className="text-base font-extrabold text-white">{game ? "Edit game" : "Add a game"}</h2>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full text-neutral-400 hover:bg-neutral-800"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div
            onFocusCapture={scrollFocusedIntoView}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pb-4 space-y-4"
          >
            {/* Cover preview + alternatives */}
            <div className="flex gap-3">
              <div className="relative w-28 sm:w-32 aspect-[2/3] rounded-xl overflow-hidden border border-neutral-800 flex-shrink-0">
                <CoverImage
                  store={gameCoverStore}
                  key={draft.cover?.urls.join("|") ?? "none"}
                  title={draft.title || "Game"}
                  urls={draft.cover?.urls}
                  className="absolute inset-0 w-full h-full"
                />
                {searching && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/50">
                    <Loader2 className="w-5 h-5 text-white animate-spin" />
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0 flex flex-col">
                <p className="text-xs text-neutral-400">
                  {searching
                    ? "Finding the cover online…"
                    : draft.cover
                    ? `Cover found${draft.cover.label ? `: ${draft.cover.label}` : ""}`
                    : draft.noCover
                    ? "Kept without a cover."
                    : trimmedTitle.length < 2
                    ? "Type the name and the cover is found online for you."
                    : coverSearched
                    ? "No cover found for this name. Check the spelling, or keep it without one."
                    : "The cover is found online when you stop typing."}
                </p>
                {options.length > 1 && (
                  <>
                    <p className="text-[11px] text-neutral-500 mt-2">Wrong game? Pick another:</p>
                    <div className="flex gap-1.5 mt-1.5 overflow-x-auto pb-1">
                      {options.map((option) => {
                        const selected = option.urls[0] === draft.cover?.urls[0];
                        return (
                          <button
                            key={option.urls[0]}
                            type="button"
                            title={option.label}
                            onClick={() => {
                              update({ cover: option, noCover: false });
                              setCoverPicked(true);
                            }}
                            className={cn(
                              "relative w-11 aspect-[2/3] rounded-md overflow-hidden border-2 flex-shrink-0",
                              selected ? "border-violet-400" : "border-transparent opacity-70 hover:opacity-100"
                            )}
                          >
                            <CoverImage
                              store={gameCoverStore}
                              key={option.urls.join("|")}
                              title={option.label}
                              urls={option.urls}
                              className="absolute inset-0 w-full h-full"
                            />
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
                <div className="mt-auto flex flex-wrap gap-1.5 pt-2">
                  {trimmedTitle.length >= 2 && !searching && (
                    <button
                      type="button"
                      onClick={() => {
                        setCoverPicked(false);
                        runSearch(trimmedTitle, false);
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-neutral-800 text-[11px] font-semibold text-neutral-200 hover:bg-neutral-700"
                    >
                      <RefreshCw className="w-3 h-3" /> Find cover again
                    </button>
                  )}
                  {draft.cover && (
                    <button
                      type="button"
                      onClick={() => {
                        update({ cover: undefined, noCover: true });
                        setCoverPicked(true);
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-neutral-800 text-[11px] font-semibold text-neutral-400 hover:text-neutral-200"
                    >
                      <ImageOff className="w-3 h-3" /> No cover
                    </button>
                  )}
                </div>
              </div>
            </div>

            <label className="block">
              <span className="text-[11px] font-semibold text-neutral-400">Game name</span>
              <input
                // Only with a real keyboard: on phones it pops the keyboard before the sheet has settled
                autoFocus={!game && shouldAutoFocus()}
                value={draft.title}
                onChange={(e) => {
                  update({ title: e.target.value });
                  if (!game) setCoverPicked(false);
                }}
                placeholder="e.g. Elden Ring"
                className="mt-1 w-full px-3 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-sm text-white placeholder:text-neutral-600 focus:outline-none focus:border-violet-500"
              />
            </label>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-neutral-950 border border-neutral-800">
              {(["playing", "finished"] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() =>
                    update({
                      status,
                      finishedOn: status === "finished" ? draft.finishedOn || getFormattedDate(0) : draft.finishedOn,
                    })
                  }
                  className={cn(
                    "py-2 rounded-lg text-xs font-bold transition-colors",
                    draft.status === status
                      ? status === "playing"
                        ? "bg-violet-600 text-white"
                        : "bg-emerald-600 text-white"
                      : "text-neutral-400 hover:text-white"
                  )}
                >
                  {status === "playing" ? "Playing now" : "Finished"}
                </button>
              ))}
            </div>

            <div>
              <span className="text-[11px] font-semibold text-neutral-400">Platform</span>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {PLATFORMS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => update({ platform: draft.platform === p ? "" : p })}
                    className={cn(
                      "px-2.5 py-1 rounded-full text-[11px] font-semibold border",
                      draft.platform === p
                        ? "bg-violet-500/20 border-violet-500/60 text-violet-200"
                        : "bg-neutral-950 border-neutral-800 text-neutral-400 hover:text-white"
                    )}
                  >
                    {p}
                  </button>
                ))}
              </div>
              <input
                value={PLATFORMS.includes(draft.platform) ? "" : draft.platform}
                onChange={(e) => update({ platform: e.target.value })}
                placeholder="Or type another (e.g. Steam Deck)"
                className="mt-2 w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-xs text-white placeholder:text-neutral-600 focus:outline-none focus:border-violet-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block min-w-0">
                <span className="text-[11px] font-semibold text-neutral-400">Started</span>
                <input
                  type="date"
                  value={draft.startedOn}
                  onChange={(e) => update({ startedOn: e.target.value })}
                  className={DATE_INPUT}
                />
              </label>
              {draft.status === "finished" ? (
                <label className="block min-w-0">
                  <span className="text-[11px] font-semibold text-neutral-400">Finished</span>
                  <input
                    type="date"
                    value={draft.finishedOn}
                    onChange={(e) => update({ finishedOn: e.target.value })}
                    className={DATE_INPUT}
                  />
                </label>
              ) : (
                <label className="block min-w-0">
                  <span className="text-[11px] font-semibold text-neutral-400">Hours played</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    value={draft.hours}
                    onChange={(e) => update({ hours: e.target.value })}
                    placeholder="0"
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-xs text-white placeholder:text-neutral-600 focus:outline-none focus:border-violet-500"
                  />
                </label>
              )}
            </div>

            {draft.status === "finished" && (
              <div className="grid grid-cols-2 gap-3 items-start">
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold text-neutral-400">Your rating</span>
                  <div className="flex gap-1 mt-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => update({ rating: draft.rating === n ? 0 : n })}
                        aria-label={`${n} star${n > 1 ? "s" : ""}`}
                        className="p-0.5"
                      >
                        <Star
                          className={cn(
                            "w-6 h-6",
                            n <= draft.rating ? "text-amber-400 fill-current" : "text-neutral-700"
                          )}
                        />
                      </button>
                    ))}
                  </div>
                </div>
                <label className="block min-w-0">
                  <span className="text-[11px] font-semibold text-neutral-400">Hours played</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    value={draft.hours}
                    onChange={(e) => update({ hours: e.target.value })}
                    placeholder="0"
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-xs text-white placeholder:text-neutral-600 focus:outline-none focus:border-violet-500"
                  />
                </label>
              </div>
            )}

            <label className="block">
              <span className="text-[11px] font-semibold text-neutral-400">Notes</span>
              <textarea
                value={draft.notes}
                onChange={(e) => update({ notes: e.target.value })}
                rows={2}
                placeholder="Thoughts, where you left off…"
                className="mt-1 w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-xs text-white placeholder:text-neutral-600 resize-none focus:outline-none focus:border-violet-500"
              />
            </label>
          </div>

          <div className="flex items-center gap-2 px-5 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] border-t border-neutral-800 flex-shrink-0">
            {onDelete && (
              <button
                type="button"
                onClick={() => (confirmDelete ? onDelete() : setConfirmDelete(true))}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold border transition-colors",
                  confirmDelete
                    ? "bg-red-600 border-red-500 text-white"
                    : "bg-neutral-950 border-neutral-800 text-red-400 hover:border-red-500/50"
                )}
              >
                <Trash2 className="w-3.5 h-3.5" />
                {confirmDelete ? "Tap again to remove" : "Remove"}
              </button>
            )}
            <button
              type="button"
              disabled={!canSave}
              onClick={() => onSave(draft, coverSearched || coverPicked)}
              className="flex-1 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-sm font-bold text-white"
            >
              {game ? "Save" : "Add game"}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </Portal>
  );
}

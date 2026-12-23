"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { BookCheck, Flag, ImageOff, Link2, Loader2, RefreshCw, Star, Trash2, X } from "lucide-react";
import type { CoverOption } from "@/types/games";
import { BOOK_FORMATS, type BookEntry, type BookStatus } from "@/types/books";
import { getFormattedDate } from "@/lib/storage";
import { Portal } from "@/components/Portal";
import { useVisualViewportStyle, scrollFocusedIntoView, shouldAutoFocus } from "@/lib/useVisualViewport";
import { CoverImage } from "@/components/shared/CoverImage";
import { TiltCard } from "@/components/shared/Effects";
import { bookCoverStore } from "@/lib/coverCache";
import { coverFromLink, isLinkCover, parseCoverLink } from "@/lib/coverLink";
import { IOS_EASE, SPRING_BOUNCE, SPRING_SHEET } from "@/lib/animations";
import { cn } from "@/lib/utils";

/** The book card and the sheets that add, edit and finish a book. */

// The Book Collection: built like the Game Tracker. Type a book's title (and author) and its
// cover is found online; books are Reading or Finished, with dates, a rating, pages and notes.
// Saved on the device first, then synced to public.books when signed in.

// Same iPhone date-box fix as the Game Tracker (see .game-date in globals.css).
const DATE_INPUT =
  "game-date mt-1 block w-full min-w-0 max-w-full h-[38px] appearance-none px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-xs text-white text-left [color-scheme:dark] focus:outline-none focus:border-teal-500";

const TEXT_INPUT =
  "mt-1 w-full px-3 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-sm text-white placeholder:text-neutral-600 focus:outline-none focus:border-teal-500";

const PLACEHOLDER_TINT = "from-teal-600/40 via-emerald-700/30 to-neutral-900";

/** Load a picture link in the browser to check it really is a picture (gives up after 12 seconds). */
function pictureLoads(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    const timer = window.setTimeout(() => done(false), 12000);
    function done(ok: boolean) {
      window.clearTimeout(timer);
      img.onload = img.onerror = null;
      resolve(ok);
    }
    img.referrerPolicy = "no-referrer";
    img.onload = () => done(img.naturalWidth > 0);
    img.onerror = () => done(false);
    img.src = url;
  });
}

/** Ask our server for covers that match a book (Open Library + Google Books). Throws when offline. */
export async function findBookCovers(title: string, author?: string): Promise<CoverOption[]> {
  const params = new URLSearchParams({ q: title.trim() });
  if (author?.trim()) params.set("author", author.trim());
  const res = await fetch(`/api/books/cover?${params.toString()}`);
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

function StarPicker({ value, onChange, size = "w-6 h-6" }: { value: number; onChange: (n: number) => void; size?: string }) {
  return (
    <div className="flex gap-1 mt-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(value === n ? 0 : n)}
          aria-label={`${n} star${n > 1 ? "s" : ""}`}
          className="p-0.5"
        >
          <Star className={cn(size, n <= value ? "text-amber-400 fill-current" : "text-neutral-700")} />
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Card in the grid
// ---------------------------------------------------------------------------

export function BookCard({ book, onOpen, onFinish }: { book: BookEntry; onOpen: () => void; onFinish: () => void }) {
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
        className="group block w-full text-left rounded-2xl overflow-hidden border border-neutral-800 bg-neutral-900 hover:border-teal-500/50 transition-colors"
      >
        <div className="relative aspect-[2/3] w-full">
          <CoverImage
            store={bookCoverStore}
            key={book.cover?.urls.join("|") ?? "none"}
            title={book.title}
            urls={book.cover?.urls}
            className="absolute inset-0 w-full h-full"
            placeholderTint={PLACEHOLDER_TINT}
            saveCopy
          />
          <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/90 via-black/50 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-2.5">
            <p className="text-[13px] font-bold text-white leading-tight line-clamp-2">{book.title}</p>
            <div className="flex items-center gap-1.5 mt-1 text-[10px] text-neutral-300 min-w-0">
              {book.author && <span className="truncate">{book.author}</span>}
              {book.status === "finished" && book.rating ? (
                <span className="flex items-center gap-0.5 text-amber-300 font-bold flex-shrink-0">
                  <Star className="w-2.5 h-2.5 fill-current" />
                  {book.rating}
                </span>
              ) : null}
            </div>
          </div>
          {book.status === "finished" && (
            <div className="absolute top-2 left-2 flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/90 text-[10px] font-bold text-white">
              <BookCheck className="w-2.5 h-2.5" />
              {book.finishedOn ? formatDay(book.finishedOn) : "Read"}
            </div>
          )}
        </div>
      </button>
      </TiltCard>
      {book.status === "reading" && (
        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          transition={SPRING_BOUNCE}
          onClick={onFinish}
          className="absolute top-2 right-2 flex items-center gap-1 px-2 py-1 rounded-full bg-black/70 border border-white/15 backdrop-blur text-[10px] font-bold text-white hover:bg-emerald-600"
          aria-label={`Mark ${book.title} as finished`}
        >
          <Flag className="w-3 h-3" /> Mark finished
        </motion.button>
      )}
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Finish sheet: rating and date, then the book moves to Finished
// ---------------------------------------------------------------------------

export interface FinishDetails {
  rating?: number;
  finishedOn: string;
}

export function FinishSheet({
  book,
  onClose,
  onFinish,
}: {
  book: BookEntry;
  onClose: () => void;
  onFinish: (details: FinishDetails) => void;
}) {
  const [rating, setRating] = useState(book.rating ?? 0);
  const [finishedOn, setFinishedOn] = useState(getFormattedDate(0));
  // Keep the sheet inside the visible area when the keyboard opens (iOS & Android)
  const vvStyle = useVisualViewportStyle(true);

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
              <p className="text-xs text-neutral-400 truncate">{book.title}</p>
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
            <div>
              <span className="text-[11px] font-semibold text-neutral-400">Your rating</span>
              <StarPicker value={rating} onChange={setRating} size="w-7 h-7" />
            </div>
            <label className="block min-w-0 max-w-[12rem]">
              <span className="text-[11px] font-semibold text-neutral-400">Finished on</span>
              <input
                type="date"
                value={finishedOn}
                onChange={(e) => setFinishedOn(e.target.value)}
                className={DATE_INPUT}
              />
            </label>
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
              onClick={() => onFinish({ rating: rating || undefined, finishedOn: finishedOn || getFormattedDate(0) })}
              className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white"
            >
              <BookCheck className="w-4 h-4" /> Mark as finished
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
  author: string;
  status: BookStatus;
  format: string;
  startedOn: string;
  finishedOn: string;
  rating: number;
  pages: string;
  notes: string;
  cover?: CoverOption;
  noCover: boolean;
}

function draftFrom(book: BookEntry | null, status: BookStatus): Draft {
  return {
    title: book?.title ?? "",
    author: book?.author ?? "",
    status: book?.status ?? status,
    format: book?.format ?? "",
    startedOn: book?.startedOn ?? (book ? "" : getFormattedDate(0)),
    finishedOn: book?.finishedOn ?? (status === "finished" ? getFormattedDate(0) : ""),
    rating: book?.rating ?? 0,
    pages: book?.pages ? String(book.pages) : "",
    notes: book?.notes ?? "",
    cover: book?.cover,
    noCover: !!book?.noCover,
  };
}

/** What a cover search was run for: the title, plus the author when one is typed. */
function searchKey(title: string, author: string): string {
  return `${title.trim()}|${author.trim()}`;
}

export function BookSheet({
  book,
  initialStatus,
  onClose,
  onSave,
  onDelete,
}: {
  book: BookEntry | null;
  initialStatus: BookStatus;
  onClose: () => void;
  onSave: (draft: Draft, coverSearched: boolean) => void;
  onDelete?: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(book, initialStatus));
  const [options, setOptions] = useState<CoverOption[]>(() => (book?.cover ? [book.cover] : []));
  const [searching, setSearching] = useState(false);
  const [searchedFor, setSearchedFor] = useState<string | null>(
    book?.cover ? searchKey(book.title, book.author ?? "") : null
  );
  const [coverPicked, setCoverPicked] = useState(!!book?.cover || !!book?.noCover);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const requestRef = useRef(0);
  // Pasting a cover link by hand, for books the search can't find.
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkText, setLinkText] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkChecking, setLinkChecking] = useState(false);

  const applyCoverLink = async () => {
    const parsed = parseCoverLink(linkText);
    if (!parsed.ok) {
      setLinkError(parsed.error);
      return;
    }
    setLinkError(null);
    setLinkChecking(true);
    const loads = await pictureLoads(parsed.url);
    setLinkChecking(false);
    if (!loads) {
      setLinkError("That link didn't open as a picture. Copy the image's own link (it often ends in .jpg or .png).");
      return;
    }
    requestRef.current++; // a cover search still running mustn't replace the pasted cover
    setSearching(false);
    setDraft((d) => ({ ...d, cover: coverFromLink(parsed.url), noCover: false }));
    setCoverPicked(true);
    setLinkOpen(false);
    setLinkText("");
  };

  const update = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  // Keep the sheet inside the visible area when the keyboard opens (iOS & Android)
  const vvStyle = useVisualViewportStyle(true);

  const runSearch = useCallback(async (title: string, author: string, keepPick: boolean) => {
    const name = title.trim();
    if (name.length < 2) return;
    const request = ++requestRef.current;
    setSearching(true);
    try {
      const found = await findBookCovers(name, author);
      if (request !== requestRef.current) return;
      setOptions(found);
      setSearchedFor(searchKey(name, author));
      if (!keepPick) setDraft((d) => ({ ...d, cover: found[0], noCover: false }));
    } catch {
      if (request === requestRef.current) setSearchedFor(null);
    } finally {
      if (request === requestRef.current) setSearching(false);
    }
  }, []);

  // Look the cover up by itself shortly after the title (or author) is typed, until one is picked.
  const trimmedTitle = draft.title.trim();
  const trimmedAuthor = draft.author.trim();
  const currentKey = searchKey(trimmedTitle, trimmedAuthor);
  useEffect(() => {
    if (coverPicked || trimmedTitle.length < 2 || currentKey === searchedFor) return;
    const timer = window.setTimeout(() => runSearch(trimmedTitle, trimmedAuthor, false), 700);
    return () => window.clearTimeout(timer);
  }, [trimmedTitle, trimmedAuthor, currentKey, searchedFor, coverPicked, runSearch]);

  const canSave = trimmedTitle.length > 0;
  const coverSearched = searchedFor === currentKey;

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
            <h2 className="text-base font-extrabold text-white">{book ? "Edit book" : "Add a book"}</h2>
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
                  store={bookCoverStore}
                  key={draft.cover?.urls.join("|") ?? "none"}
                  title={draft.title || "Book"}
                  urls={draft.cover?.urls}
                  className="absolute inset-0 w-full h-full"
                  placeholderTint={PLACEHOLDER_TINT}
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
                    : isLinkCover(draft.cover)
                    ? "Using the cover from your link."
                    : draft.cover
                    ? `Cover found${draft.cover.label ? `: ${draft.cover.label}` : ""}`
                    : draft.noCover
                    ? "Kept without a cover."
                    : trimmedTitle.length < 2
                    ? "Type the title (and author) and the cover is found online for you."
                    : coverSearched
                    ? "No cover found. Check the spelling, add the author, or paste a link to the cover."
                    : "The cover is found online when you stop typing."}
                </p>
                {options.length > 1 && (
                  <>
                    <p className="text-[11px] text-neutral-500 mt-2">Wrong edition? Pick another:</p>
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
                              selected ? "border-teal-400" : "border-transparent opacity-70 hover:opacity-100"
                            )}
                          >
                            <CoverImage
                              store={bookCoverStore}
                              key={option.urls.join("|")}
                              title={option.label}
                              urls={option.urls}
                              className="absolute inset-0 w-full h-full"
                              placeholderTint={PLACEHOLDER_TINT}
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
                        runSearch(trimmedTitle, trimmedAuthor, false);
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-neutral-800 text-[11px] font-semibold text-neutral-200 hover:bg-neutral-700"
                    >
                      <RefreshCw className="w-3 h-3" /> Find cover again
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setLinkOpen((open) => !open);
                      setLinkError(null);
                    }}
                    aria-expanded={linkOpen}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-neutral-800 text-[11px] font-semibold text-neutral-200 hover:bg-neutral-700"
                  >
                    <Link2 className="w-3 h-3" /> Paste cover link
                  </button>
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

            {linkOpen && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void applyCoverLink();
                }}
                className="rounded-xl border border-neutral-800 bg-neutral-950/60 p-3"
              >
                <label className="block">
                  <span className="text-[11px] font-semibold text-neutral-400">Link to the cover picture</span>
                  <input
                    type="url"
                    inputMode="url"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={linkText}
                    onChange={(e) => {
                      setLinkText(e.target.value);
                      setLinkError(null);
                    }}
                    placeholder="https://…/cover.jpg"
                    className={TEXT_INPUT}
                  />
                </label>
                <p className={cn("text-[11px] mt-1.5", linkError ? "text-rose-400" : "text-neutral-500")}>
                  {linkError ?? "Find the cover online, copy the image's link, and paste it here."}
                </p>
                <div className="flex gap-1.5 mt-2">
                  <button
                    type="submit"
                    disabled={linkChecking || !linkText.trim()}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-teal-500 text-[11px] font-bold text-neutral-950 disabled:opacity-50"
                  >
                    {linkChecking && <Loader2 className="w-3 h-3 animate-spin" />}
                    {linkChecking ? "Checking…" : "Use this cover"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLinkOpen(false);
                      setLinkError(null);
                    }}
                    className="px-3 py-1.5 rounded-full bg-neutral-800 text-[11px] font-semibold text-neutral-300"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            <label className="block">
              <span className="text-[11px] font-semibold text-neutral-400">Book title</span>
              <input
                // Only with a real keyboard: on phones it pops the keyboard before the sheet has settled
                autoFocus={!book && shouldAutoFocus()}
                value={draft.title}
                onChange={(e) => {
                  update({ title: e.target.value });
                  if (!book && !isLinkCover(draft.cover)) setCoverPicked(false);
                }}
                placeholder="e.g. Atomic Habits"
                className={TEXT_INPUT}
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-semibold text-neutral-400">Author</span>
              <input
                value={draft.author}
                onChange={(e) => {
                  update({ author: e.target.value });
                  if (!book && !isLinkCover(draft.cover)) setCoverPicked(false);
                }}
                placeholder="e.g. James Clear"
                className={TEXT_INPUT}
              />
            </label>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-neutral-950 border border-neutral-800">
              {(["reading", "finished"] as const).map((status) => (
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
                      ? status === "reading"
                        ? "bg-teal-600 text-white"
                        : "bg-emerald-600 text-white"
                      : "text-neutral-400 hover:text-white"
                  )}
                >
                  {status === "reading" ? "Reading now" : "Finished"}
                </button>
              ))}
            </div>

            <div>
              <span className="text-[11px] font-semibold text-neutral-400">Format</span>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {BOOK_FORMATS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => update({ format: draft.format === f ? "" : f })}
                    className={cn(
                      "px-2.5 py-1 rounded-full text-[11px] font-semibold border",
                      draft.format === f
                        ? "bg-teal-500/20 border-teal-500/60 text-teal-200"
                        : "bg-neutral-950 border-neutral-800 text-neutral-400 hover:text-white"
                    )}
                  >
                    {f}
                  </button>
                ))}
              </div>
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
                  <span className="text-[11px] font-semibold text-neutral-400">Pages</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={draft.pages}
                    onChange={(e) => update({ pages: e.target.value })}
                    placeholder="0"
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-xs text-white placeholder:text-neutral-600 focus:outline-none focus:border-teal-500"
                  />
                </label>
              )}
            </div>

            {draft.status === "finished" && (
              <div className="grid grid-cols-2 gap-3 items-start">
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold text-neutral-400">Your rating</span>
                  <StarPicker value={draft.rating} onChange={(rating) => update({ rating })} />
                </div>
                <label className="block min-w-0">
                  <span className="text-[11px] font-semibold text-neutral-400">Pages</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={draft.pages}
                    onChange={(e) => update({ pages: e.target.value })}
                    placeholder="0"
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-xs text-white placeholder:text-neutral-600 focus:outline-none focus:border-teal-500"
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
                placeholder="Thoughts, favourite quotes, where you left off…"
                className="mt-1 w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-xs text-white placeholder:text-neutral-600 resize-none focus:outline-none focus:border-teal-500"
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
              className="flex-1 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-sm font-bold text-white"
            >
              {book ? "Save" : "Add book"}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </Portal>
  );
}

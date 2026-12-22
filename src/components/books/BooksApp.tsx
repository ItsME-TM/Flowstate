"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BookCheck, BookOpen, FileText, Plus } from "lucide-react";
import { type BookEntry, type BookStatus } from "@/types/books";
import { StorageService, getFormattedDate } from "@/lib/storage";
import { AppSwitcher } from "@/components/AppSwitcher";
import { SearchField } from "@/components/shared/Effects";
import { fireConfetti } from "@/lib/effects";
import { useEntryCloudSync } from "@/components/shared/useEntryCloudSync";
import { booksRowSync } from "@/lib/booksSync";
import { bookCoverStore, coverUrlsInUse } from "@/lib/coverCache";
import type { AppView } from "@/lib/subApps";
import { SPRING_BOUNCE } from "@/lib/animations";
import { cn } from "@/lib/utils";
import { findBookCovers, BookCard, FinishSheet, BookSheet, type FinishDetails, type Draft } from "@/components/books/BookSheets";

const RETRY_COVER_AFTER_MS = 24 * 60 * 60 * 1000;

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `book_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function parsePages(value: string): number | undefined {
  const pages = Number.parseInt(value, 10);
  return Number.isFinite(pages) && pages > 0 ? pages : undefined;
}

// ---------------------------------------------------------------------------
// The app
// ---------------------------------------------------------------------------

interface BooksAppProps {
  /** Show another part of Flow State (picked in the top-right menu). */
  onSwitchApp: (view: AppView) => void;
}

export function BooksApp({ onSwitchApp }: BooksAppProps) {
  const [books, setBooks] = useState<BookEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<BookStatus>("reading");
  const [query, setQuery] = useState("");
  const [sheet, setSheet] = useState<{ bookId: string | null; status: BookStatus } | null>(null);
  const [finishingId, setFinishingId] = useState<string | null>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setBooks(StorageService.getBooks());
      setLoaded(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (loaded) StorageService.saveBooks(books);
  }, [books, loaded]);

  const cloudSync = useEntryCloudSync(booksRowSync, "Books", books, setBooks, loaded);

  // Find covers for books saved without one (added offline, or before the lookup finished).
  const triedCovers = useRef(new Set<string>());
  useEffect(() => {
    if (!loaded) return;
    const now = Date.now();
    const next = books.find(
      (b) =>
        !b.cover &&
        !b.noCover &&
        !triedCovers.current.has(b.id) &&
        (!b.coverCheckedAt || now - new Date(b.coverCheckedAt).getTime() > RETRY_COVER_AFTER_MS)
    );
    if (!next) return;
    triedCovers.current.add(next.id);
    findBookCovers(next.title, next.author)
      .then((found) => {
        const stamp = new Date().toISOString();
        setBooks((list) =>
          list.map((b) =>
            b.id === next.id && !b.cover
              ? found[0]
                ? { ...b, cover: found[0], coverCheckedAt: undefined, updatedAt: stamp }
                : { ...b, coverCheckedAt: stamp, updatedAt: stamp }
              : b
          )
        );
      })
      .catch(() => {
        /* offline: try again next time the collection opens */
      });
  }, [books, loaded]);

  // Delete saved cover copies that no book uses any more (book removed, or its cover changed).
  useEffect(() => {
    if (!loaded) return;
    const timer = window.setTimeout(() => void bookCoverStore.pruneCoverCache(coverUrlsInUse(books)), 3000);
    return () => window.clearTimeout(timer);
  }, [books, loaded]);

  const reading = useMemo(
    () => books.filter((b) => b.status === "reading").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [books]
  );
  const finished = useMemo(
    () =>
      books
        .filter((b) => b.status === "finished")
        .sort(
          (a, b) =>
            (b.finishedOn ?? "").localeCompare(a.finishedOn ?? "") || b.updatedAt.localeCompare(a.updatedAt)
        ),
    [books]
  );

  const thisYear = String(new Date().getFullYear());
  const finishedThisYear = finished.filter((b) => b.finishedOn?.startsWith(thisYear)).length;
  const pagesRead = finished.reduce((sum, b) => sum + (b.pages ?? 0), 0);

  const list = tab === "reading" ? reading : finished;
  const q = query.trim().toLowerCase();
  const shown = q
    ? list.filter((b) => b.title.toLowerCase().includes(q) || (b.author ?? "").toLowerCase().includes(q))
    : list;

  const editingBook = sheet?.bookId ? books.find((b) => b.id === sheet.bookId) ?? null : null;

  const saveDraft = (draft: Draft, coverSearched: boolean) => {
    const stamp = new Date().toISOString();
    const fields = {
      title: draft.title.trim(),
      author: draft.author.trim() || undefined,
      status: draft.status,
      format: draft.format.trim() || undefined,
      startedOn: draft.startedOn || undefined,
      finishedOn: draft.status === "finished" ? draft.finishedOn || getFormattedDate(0) : undefined,
      rating: draft.status === "finished" && draft.rating ? draft.rating : undefined,
      pages: parsePages(draft.pages),
      notes: draft.notes.trim() || undefined,
      cover: draft.cover,
      noCover: !draft.cover && draft.noCover ? true : undefined,
      // Searched with this exact title and author and nothing turned up: don't ask again for a day.
      coverCheckedAt: !draft.cover && coverSearched ? stamp : undefined,
      updatedAt: stamp,
    };
    if (editingBook) {
      setBooks((all) => all.map((b) => (b.id === editingBook.id ? { ...b, ...fields } : b)));
    } else {
      setBooks((all) => [...all, { id: newId(), createdAt: stamp, ...fields }]);
    }
    setTab(draft.status);
    setSheet(null);
  };

  const finishingBook = finishingId ? books.find((b) => b.id === finishingId) ?? null : null;

  const finishBook = (book: BookEntry, details: FinishDetails) => {
    const stamp = new Date().toISOString();
    setBooks((all) =>
      all.map((b) =>
        b.id === book.id
          ? { ...b, status: "finished", finishedOn: details.finishedOn, rating: details.rating, updatedAt: stamp }
          : b
      )
    );
    setFinishingId(null);
    // Confetti burst: something finished is worth a small celebration.
    fireConfetti();
  };

  const syncNote = !cloudSync.isSignedIn
    ? "Saved on this device · sign in to back it up"
    : cloudSync.syncError
    ? `Cloud sync failed: ${cloudSync.syncError}`
    : cloudSync.isCloudReady
    ? "Synced to your account"
    : "Syncing…";

  return (
    <div className="fixed inset-0 w-full flex flex-col bg-neutral-950 text-white overflow-hidden">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(20,184,166,0.12),transparent_55%)]" />

      <header className="relative flex-shrink-0 flex items-center justify-between gap-2 px-4 lg:px-8 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] lg:pt-4 pb-3 max-w-5xl mx-auto w-full border-b border-neutral-900">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-teal-500 via-emerald-500 to-cyan-600 flex items-center justify-center flex-shrink-0 shadow-lg shadow-teal-500/20">
            <BookOpen className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm lg:text-lg font-extrabold tracking-tight truncate">Book Collection</h1>
            <p className="text-[10px] lg:text-xs text-neutral-400 truncate">
              {reading.length} reading · {finished.length} finished
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={() => setSheet({ bookId: null, status: tab })}
            className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-full bg-teal-600 hover:bg-teal-500 text-xs font-bold"
          >
            <Plus className="w-4 h-4" /> Add book
          </button>
          <AppSwitcher current="books" onSelect={onSwitchApp} />
        </div>
      </header>

      <main className="relative flex-1 min-h-0 w-full overflow-y-auto overscroll-y-contain">
        <div className="max-w-5xl mx-auto w-full px-4 lg:px-8 pt-4 pb-32 space-y-4">
          {/* Stats */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: "Reading now", value: reading.length, icon: BookOpen, color: "text-teal-300" },
              { label: `Finished in ${thisYear}`, value: finishedThisYear, icon: BookCheck, color: "text-emerald-300" },
              { label: "Pages read", value: pagesRead.toLocaleString(), icon: FileText, color: "text-amber-300" },
            ].map((s) => (
              <div key={s.label} className="p-3 rounded-2xl bg-neutral-900/70 border border-neutral-800">
                <s.icon className={cn("w-4 h-4", s.color)} />
                <p className="text-lg font-extrabold mt-1 font-mono">{s.value}</p>
                <p className="text-[10px] text-neutral-400 leading-tight">{s.label}</p>
              </div>
            ))}
          </div>

          {/* Tabs + search */}
          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-neutral-900 border border-neutral-800 sm:w-72">
              {(["reading", "finished"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={cn(
                    "py-2 rounded-lg text-xs font-bold transition-colors",
                    tab === t ? "bg-neutral-700 text-white" : "text-neutral-400 hover:text-white"
                  )}
                >
                  {t === "reading" ? `Reading (${reading.length})` : `Finished (${finished.length})`}
                </button>
              ))}
            </div>
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder="Search by title or author"
              focusClass="focus:border-teal-500"
            />
          </div>

          {/* Grid */}
          {loaded && shown.length === 0 ? (
            <div className="text-center py-14 px-6 rounded-3xl border border-dashed border-neutral-800">
              <BookOpen className="w-10 h-10 mx-auto text-neutral-700" />
              <p className="text-sm font-bold mt-3">
                {q
                  ? "No books match that search"
                  : tab === "reading"
                  ? "No book on the go right now"
                  : "No finished books yet"}
              </p>
              {!q && (
                <>
                  <p className="text-xs text-neutral-500 mt-1">
                    Add a book by its title and author and the cover is found for you.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSheet({ bookId: null, status: tab })}
                    className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-teal-600 hover:bg-teal-500 text-xs font-bold"
                  >
                    <Plus className="w-4 h-4" /> Add book
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <AnimatePresence initial={false}>
                {shown.map((book) => (
                  <BookCard
                    key={book.id}
                    book={book}
                    onOpen={() => setSheet({ bookId: book.id, status: book.status })}
                    onFinish={() => setFinishingId(book.id)}
                  />
                ))}
              </AnimatePresence>
            </div>
          )}

          <p className={cn("text-center text-[11px] pt-2", cloudSync.syncError ? "text-red-400" : "text-neutral-600")}>
            {syncNote}
          </p>
        </div>
      </main>

      {/* Floating add button on phones */}
      <motion.button
        type="button"
        whileTap={{ scale: 0.92 }}
        transition={SPRING_BOUNCE}
        onClick={() => setSheet({ bookId: null, status: tab })}
        className="sm:hidden fixed right-5 bottom-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] z-30 flex items-center gap-1.5 px-4 py-3 rounded-full bg-teal-600 shadow-xl shadow-teal-600/30 text-sm font-bold"
      >
        <Plus className="w-5 h-5" /> Add book
      </motion.button>

      <AnimatePresence>
        {sheet && (
          <BookSheet
            key={sheet.bookId ?? "new"}
            book={editingBook}
            initialStatus={sheet.status}
            onClose={() => setSheet(null)}
            onSave={saveDraft}
            onDelete={
              editingBook
                ? () => {
                    setBooks((all) => all.filter((b) => b.id !== editingBook.id));
                    setSheet(null);
                  }
                : undefined
            }
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {finishingBook && (
          <FinishSheet
            key={finishingBook.id}
            book={finishingBook}
            onClose={() => setFinishingId(null)}
            onFinish={(details) => finishBook(finishingBook, details)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

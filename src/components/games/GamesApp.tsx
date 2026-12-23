"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Clock, Gamepad2, Gift, Plus, Trophy } from "lucide-react";
import type { GameEntry, GameStatus } from "@/types/games";
import { StorageService, getFormattedDate } from "@/lib/storage";
import { SPRING_BOUNCE } from "@/lib/animations";
import { cn } from "@/lib/utils";
import { coverUrlsInUse, gameCoverStore } from "@/lib/coverCache";
import { SearchField } from "@/components/shared/Effects";
import { fireConfetti } from "@/lib/effects";
import { AppSwitcher } from "@/components/AppSwitcher";
import type { AppView } from "@/lib/subApps";
import { useGamesCloudSync } from "./useGamesCloudSync";
import { FriendsButton, FriendsScreen } from "./GameFriends";
import { FreeGames } from "./FreeGames";
import { findCovers, GameCard, FinishSheet, GameSheet, type FinishDetails, type Draft } from "@/components/games/GameSheets";

const RETRY_COVER_AFTER_MS = 24 * 60 * 60 * 1000;

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `game_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// ---------------------------------------------------------------------------
// The app
// ---------------------------------------------------------------------------

interface GamesAppProps {
  /** Show another part of Flow State (picked in the top-right menu). */
  onSwitchApp: (view: AppView) => void;
}

export function GamesApp({ onSwitchApp }: GamesAppProps) {
  const [games, setGames] = useState<GameEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  // "free" is the Free now tab: games that are free to keep in the stores (components/games/FreeGames.tsx).
  const [tab, setTab] = useState<GameStatus | "free">("playing");
  const addStatus: GameStatus = tab === "free" ? "playing" : tab;
  const [query, setQuery] = useState("");
  const [sheet, setSheet] = useState<{ gameId: string | null; status: GameStatus } | null>(null);
  const [finishingId, setFinishingId] = useState<string | null>(null);
  const [showFriends, setShowFriends] = useState(false);
  const [friendsSeen, setFriendsSeen] = useState(0);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setGames(StorageService.getGames());
      setLoaded(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (loaded) StorageService.saveGames(games);
  }, [games, loaded]);

  const cloudSync = useGamesCloudSync(games, setGames, loaded);

  // Find covers for games saved without one (added offline, or before the lookup finished).
  const triedCovers = useRef(new Set<string>());
  useEffect(() => {
    if (!loaded) return;
    const now = Date.now();
    const next = games.find(
      (g) =>
        !g.cover &&
        !g.noCover &&
        !triedCovers.current.has(g.id) &&
        (!g.coverCheckedAt || now - new Date(g.coverCheckedAt).getTime() > RETRY_COVER_AFTER_MS)
    );
    if (!next) return;
    triedCovers.current.add(next.id);
    findCovers(next.title)
      .then((found) => {
        const stamp = new Date().toISOString();
        setGames((list) =>
          list.map((g) =>
            g.id === next.id && !g.cover
              ? found[0]
                ? { ...g, cover: found[0], coverCheckedAt: undefined, updatedAt: stamp }
                : { ...g, coverCheckedAt: stamp, updatedAt: stamp }
              : g
          )
        );
      })
      .catch(() => {
        /* offline: try again next time the tracker opens */
      });
  }, [games, loaded]);

  // Delete saved cover copies that no game uses any more (game removed, or its cover changed).
  // Waits a moment so a burst of edits or a cloud sync is pruned once.
  useEffect(() => {
    if (!loaded) return;
    const timer = window.setTimeout(() => void gameCoverStore.pruneCoverCache(coverUrlsInUse(games)), 3000);
    return () => window.clearTimeout(timer);
  }, [games, loaded]);

  const playing = useMemo(
    () => games.filter((g) => g.status === "playing").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [games]
  );
  const finished = useMemo(
    () =>
      games
        .filter((g) => g.status === "finished")
        .sort(
          (a, b) =>
            (b.finishedOn ?? "").localeCompare(a.finishedOn ?? "") || b.updatedAt.localeCompare(a.updatedAt)
        ),
    [games]
  );

  const thisYear = String(new Date().getFullYear());
  const finishedThisYear = finished.filter((g) => g.finishedOn?.startsWith(thisYear)).length;
  const totalHours = Math.round(games.reduce((sum, g) => sum + (g.hours ?? 0), 0));

  const list = tab === "playing" ? playing : finished;
  const q = query.trim().toLowerCase();
  const shown = q
    ? list.filter((g) => g.title.toLowerCase().includes(q) || (g.platform ?? "").toLowerCase().includes(q))
    : list;

  const editingGame = sheet?.gameId ? games.find((g) => g.id === sheet.gameId) ?? null : null;

  const saveDraft = (draft: Draft, coverSearched: boolean) => {
    const stamp = new Date().toISOString();
    const hours = Number.parseFloat(draft.hours);
    const fields = {
      title: draft.title.trim(),
      status: draft.status,
      platform: draft.platform.trim() || undefined,
      startedOn: draft.startedOn || undefined,
      finishedOn: draft.status === "finished" ? draft.finishedOn || getFormattedDate(0) : undefined,
      rating: draft.status === "finished" && draft.rating ? draft.rating : undefined,
      hours: Number.isFinite(hours) && hours > 0 ? Math.round(hours * 10) / 10 : undefined,
      notes: draft.notes.trim() || undefined,
      cover: draft.cover,
      noCover: !draft.cover && draft.noCover ? true : undefined,
      // Searched with this exact name and nothing turned up: don't ask again for a day.
      coverCheckedAt: !draft.cover && coverSearched ? stamp : undefined,
      updatedAt: stamp,
    };
    if (editingGame) {
      setGames((all) => all.map((g) => (g.id === editingGame.id ? { ...g, ...fields } : g)));
    } else {
      setGames((all) => [...all, { id: newId(), createdAt: stamp, ...fields }]);
    }
    setTab(draft.status);
    setSheet(null);
  };

  const finishingGame = finishingId ? games.find((g) => g.id === finishingId) ?? null : null;

  const finishGame = (game: GameEntry, details: FinishDetails) => {
    const stamp = new Date().toISOString();
    setGames((all) =>
      all.map((g) =>
        g.id === game.id
          ? {
              ...g,
              status: "finished",
              finishedOn: details.finishedOn,
              hours: details.hours,
              rating: details.rating,
              updatedAt: stamp,
            }
          : g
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
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(139,92,246,0.12),transparent_55%)]" />

      <header className="relative flex-shrink-0 flex items-center justify-between gap-2 px-4 lg:px-8 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] lg:pt-4 pb-3 max-w-5xl mx-auto w-full border-b border-neutral-900">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-500 via-indigo-500 to-fuchsia-600 flex items-center justify-center flex-shrink-0 shadow-lg shadow-violet-500/20">
            <Gamepad2 className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm lg:text-lg font-extrabold tracking-tight truncate">Game Tracker</h1>
            <p className="text-[10px] lg:text-xs text-neutral-400 truncate">
              {playing.length} playing · {finished.length} finished
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={() => setSheet({ gameId: null, status: addStatus })}
            className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-full bg-violet-600 hover:bg-violet-500 text-xs font-bold"
          >
            <Plus className="w-4 h-4" /> Add game
          </button>
          <FriendsButton onClick={() => setShowFriends(true)} refreshKey={friendsSeen} />
          <AppSwitcher current="games" onSelect={onSwitchApp} />
        </div>
      </header>

      <main className="relative flex-1 min-h-0 w-full overflow-y-auto overscroll-y-contain">
        <div className="max-w-5xl mx-auto w-full px-4 lg:px-8 pt-4 pb-32 space-y-4">
          {/* Stats */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: "Playing now", value: playing.length, icon: Gamepad2, color: "text-violet-300" },
              { label: `Finished in ${thisYear}`, value: finishedThisYear, icon: Trophy, color: "text-emerald-300" },
              { label: "Hours logged", value: totalHours, icon: Clock, color: "text-amber-300" },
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
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-neutral-900 border border-neutral-800 sm:w-96">
              {(["playing", "finished", "free"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={cn(
                    "py-2 rounded-lg text-xs font-bold transition-colors",
                    tab === t ? "bg-neutral-700 text-white" : "text-neutral-400 hover:text-white"
                  )}
                >
                  {t === "playing" ? (
                    `Playing (${playing.length})`
                  ) : t === "finished" ? (
                    `Finished (${finished.length})`
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <Gift className="w-3.5 h-3.5" /> Free now
                    </span>
                  )}
                </button>
              ))}
            </div>
            {tab !== "free" && (
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder="Search your games"
              focusClass="focus:border-violet-500"
            />
            )}
          </div>

          {/* Grid */}
          {tab === "free" ? (
            <FreeGames />
          ) : loaded && shown.length === 0 ? (
            <div className="text-center py-14 px-6 rounded-3xl border border-dashed border-neutral-800">
              <Gamepad2 className="w-10 h-10 mx-auto text-neutral-700" />
              <p className="text-sm font-bold mt-3">
                {q
                  ? "No games match that search"
                  : tab === "playing"
                  ? "Nothing on the go right now"
                  : "No finished games yet"}
              </p>
              {!q && (
                <>
                  <p className="text-xs text-neutral-500 mt-1">
                    Add a game by its name and the cover is found for you.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSheet({ gameId: null, status: addStatus })}
                    className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-violet-600 hover:bg-violet-500 text-xs font-bold"
                  >
                    <Plus className="w-4 h-4" /> Add game
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <AnimatePresence initial={false}>
                {shown.map((game) => (
                  <GameCard
                    key={game.id}
                    game={game}
                    onOpen={() => setSheet({ gameId: game.id, status: game.status })}
                    onFinish={() => setFinishingId(game.id)}
                  />
                ))}
              </AnimatePresence>
            </div>
          )}

          <p
            className={cn(
              "text-center text-[11px] pt-2",
              cloudSync.syncError ? "text-red-400" : "text-neutral-600"
            )}
          >
            {syncNote}
          </p>
        </div>
      </main>

      {/* Floating add button on phones */}
      <motion.button
        type="button"
        whileTap={{ scale: 0.92 }}
        transition={SPRING_BOUNCE}
        onClick={() => setSheet({ gameId: null, status: addStatus })}
        className="sm:hidden fixed right-5 bottom-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] z-30 flex items-center gap-1.5 px-4 py-3 rounded-full bg-violet-600 shadow-xl shadow-violet-600/30 text-sm font-bold"
      >
        <Plus className="w-5 h-5" /> Add game
      </motion.button>

      <AnimatePresence>
        {sheet && (
          <GameSheet
            key={sheet.gameId ?? "new"}
            game={editingGame}
            initialStatus={sheet.status}
            onClose={() => setSheet(null)}
            onSave={saveDraft}
            onDelete={
              editingGame
                ? () => {
                    setGames((all) => all.filter((g) => g.id !== editingGame.id));
                    setSheet(null);
                  }
                : undefined
            }
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showFriends && (
          <FriendsScreen
            onClose={() => {
              setShowFriends(false);
              setFriendsSeen((n) => n + 1);
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {finishingGame && (
          <FinishSheet
            key={finishingGame.id}
            game={finishingGame}
            onClose={() => setFinishingId(null)}
            onFinish={(details) => finishGame(finishingGame, details)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

"use client";

import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { CheckSquare, Flame, ArrowRight, Sparkles, LogOut, CloudOff, Cloud, Gamepad2, BookOpen, TrendingUp, ShieldCheck, Lock, HardDrive, Link2 } from "lucide-react";
import { useAccess } from "@/context/AccessContext";
import { StorageService, getFormattedDate } from "@/lib/storage";
import { useAuth } from "@/context/AuthContext";
import { getEntryCalories } from "@/lib/calories";
import { getWeekStart } from "@/lib/progressStats";
import { getBeltRank } from "@/lib/kickboxingRanks";
import { IOS_EASE } from "@/lib/animations";
import { REQUESTABLE_APPS, pendingRequests } from "@/lib/appRequests";
import { useAllAppRequests, useMyAppRequests } from "@/lib/useAppRequests";
import { RequestAppTiles } from "@/components/RequestAppTiles";

interface AppLauncherProps {
  activeTasksCount: number;
  overdueCount: number;
  onSelectTasks: () => void;
  onSelectKickboxing: () => void;
  onSelectGames: () => void;
  onSelectBooks: () => void;
  onSelectSongs: () => void;
  onSelectLinks: () => void;
  /** Master Drive (admin only). */
  onSelectDrive: () => void;
  /** Admin: the admin account's app with Users and Automations inside. */
  onOpenAdmin: () => void;
}

export function AppLauncher({
  activeTasksCount,
  overdueCount,
  onSelectTasks,
  onSelectKickboxing,
  onSelectGames,
  onSelectBooks,
  onSelectSongs,
  onSelectLinks,
  onSelectDrive,
  onOpenAdmin,
}: AppLauncherProps) {
  // Only the apps this account may use are shown (the admin sees all of them, plus Admin).
  const { canUse, isAdmin, apps } = useAccess();
  const [kbXp, setKbXp] = useState(0);
  const [kbStreak, setKbStreak] = useState(0);
  const [kbWeekCalories, setKbWeekCalories] = useState(0);
  const [gamesPlaying, setGamesPlaying] = useState(0);
  const [gamesFinished, setGamesFinished] = useState(0);
  const [booksReading, setBooksReading] = useState(0);
  const [booksFinished, setBooksFinished] = useState(0);
  const [songsSaved, setSongsSaved] = useState(0);
  const [linksSaved, setLinksSaved] = useState(0);
  const [linksFavorites, setLinksFavorites] = useState(0);
  const { cloudConfigured, user, signOut, requestSignIn } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  // Apps this account can ask the admin for (only for signed-in accounts that aren't the admin).
  const canAsk = cloudConfigured && !!user && !isAdmin;
  const mine = useMyAppRequests(canAsk);
  const lockedApps = canAsk ? REQUESTABLE_APPS.filter((app) => !canUse(app)) : [];
  // The admin's tile shows how many requests are waiting.
  const all = useAllAppRequests(isAdmin);
  const waitingCount = all.requests ? pendingRequests(all.requests).length : 0;

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const p = StorageService.getKickboxingProgress();
      setKbXp(p.xp);
      setKbStreak(p.streakDays);
      const weekStart = getWeekStart(getFormattedDate(0));
      setKbWeekCalories(
        p.workoutLog
          .filter((entry) => entry.performedOn >= weekStart)
          .reduce((total, entry) => total + getEntryCalories(entry, p.bodyWeightKg), 0)
      );
      const games = StorageService.getGames();
      setGamesPlaying(games.filter((g) => g.status === "playing").length);
      setGamesFinished(games.filter((g) => g.status === "finished").length);
      const books = StorageService.getBooks();
      setBooksReading(books.filter((b) => b.status === "reading").length);
      setBooksFinished(books.filter((b) => b.status === "finished").length);
      const links = StorageService.getLinks();
      setLinksSaved(links.length);
      setLinksFavorites(links.filter((l) => l.favorite).length);
      try {
        const count = (key: string) => {
          const list = JSON.parse(localStorage.getItem(key) ?? "[]");
          return Array.isArray(list) ? list.length : 0;
        };
        setSongsSaved(count("flowstate_songs_saved_v1") + count("flowstate_trending_saved_v1"));
      } catch {
        setSongsSaved(0);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "1" && canUse("tasks")) onSelectTasks();
      else if (e.key === "2" && canUse("kickboxing")) onSelectKickboxing();
      else if (e.key === "3" && canUse("games")) onSelectGames();
      else if (e.key === "4" && canUse("books")) onSelectBooks();
      else if (e.key === "5" && canUse("songs")) onSelectSongs();
      else if (e.key === "6" && canUse("drive")) onSelectDrive();
      else if (e.key === "7" && canUse("links")) onSelectLinks();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSelectTasks, onSelectKickboxing, onSelectGames, onSelectBooks, onSelectSongs, onSelectLinks, onSelectDrive, canUse]);

  const belt = getBeltRank(kbXp);

  return (
    <div className="fixed inset-0 w-full bg-neutral-950 text-white flex flex-col overflow-y-auto overscroll-y-contain">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(228,67,50,0.12),transparent_55%)]" />
      <div className="relative flex-1 flex flex-col items-center justify-center px-5 pt-[calc(env(safe-area-inset-top,0px)+1.5rem)] pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] max-w-5xl mx-auto w-full">
        {/* Brand Header */}
        <motion.div
          initial={false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: IOS_EASE }}
          className="text-center mb-8 sm:mb-10"
        >
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-neutral-900 border border-neutral-800 text-[11px] font-semibold text-neutral-400 mb-3">
            <Sparkles className="w-3.5 h-3.5 text-red-400" />
            <span>FlowState Hub</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Choose your mode
          </h1>
          <p className="text-xs sm:text-sm text-neutral-400 mt-1.5">
            Switch between tasks, kickboxing training, your games, your books, what&apos;s trending and your saved links anytime
          </p>
        </motion.div>

        {/* App Icons Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full">
          {/* App Icon 1: FlowState Todo & Focus */}
          {canUse("tasks") && (
            <motion.button
              type="button"
              initial={false}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              onClick={onSelectTasks}
              className="group relative text-left p-5 sm:p-6 rounded-3xl bg-neutral-900/75 border border-neutral-800 hover:border-red-500/50 glass shadow-2xl transition-colors flex sm:flex-col items-center sm:items-start gap-4"
            >
              <div
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-red-500 to-rose-600 flex items-center justify-center flex-shrink-0 shadow-xl shadow-red-500/30"
              >
                <CheckSquare className="w-8 h-8 sm:w-10 sm:h-10 text-white stroke-[2.2]" />
              </div>

              <div className="flex-1 min-w-0 w-full">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
                    FlowState Tasks
                  </h2>
                  <ArrowRight className="w-4 h-4 text-neutral-500 group-hover:text-red-400 group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                </div>
                <p className="text-xs text-neutral-400 mt-1">
                  Tasks, timeline flow, deep focus timer & notes
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-3">
                  <span className="px-2.5 py-0.5 rounded-full bg-neutral-800 text-[11px] font-semibold text-neutral-200">
                    {activeTasksCount} pending
                  </span>
                  {overdueCount > 0 && (
                    <span className="px-2.5 py-0.5 rounded-full bg-red-500/15 border border-red-500/30 text-[11px] font-semibold text-red-300">
                      {overdueCount} overdue
                    </span>
                  )}
                </div>
              </div>
            </motion.button>
          )}

          {/* App Icon 2: Kickboxing Dojo */}
          {canUse("kickboxing") && (
            <motion.button
              type="button"
              initial={false}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              onClick={onSelectKickboxing}
              className="group relative text-left p-5 sm:p-6 rounded-3xl bg-neutral-900/75 border border-neutral-800 hover:border-amber-500/50 glass shadow-2xl transition-colors flex sm:flex-col items-center sm:items-start gap-4"
            >
              <div
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-amber-500 via-orange-500 to-red-600 flex items-center justify-center flex-shrink-0 shadow-xl shadow-amber-500/25"
              >
                <Flame className="w-8 h-8 sm:w-10 sm:h-10 text-white fill-current" />
              </div>

              <div className="flex-1 min-w-0 w-full">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
                    Kickboxing Dojo
                  </h2>
                  <ArrowRight className="w-4 h-4 text-neutral-500 group-hover:text-amber-400 group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                </div>
                <p className="text-xs text-neutral-400 mt-1">
                  Animated skills, home cardio, strength & round timer
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-3">
                  <span
                    className="px-2.5 py-0.5 rounded-full bg-neutral-800 text-[11px] font-semibold"
                    style={{ color: belt.color }}
                  >
                    {belt.name.split(" · ")[0]} • {kbXp} XP
                  </span>
                  {kbStreak > 0 && (
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-[11px] font-semibold text-amber-300">
                      {kbStreak}d streak
                    </span>
                  )}
                  {kbWeekCalories > 0 && (
                    <span className="px-2.5 py-0.5 rounded-full bg-neutral-800 text-[11px] font-semibold text-neutral-200">
                      {kbWeekCalories} kcal this week
                    </span>
                  )}
                </div>
              </div>
            </motion.button>
          )}

          {/* App Icon 3: Game Tracker */}
          {canUse("games") && (
            <motion.button
              type="button"
              initial={false}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              onClick={onSelectGames}
              className="group relative text-left p-5 sm:p-6 rounded-3xl bg-neutral-900/75 border border-neutral-800 hover:border-violet-500/50 glass shadow-2xl transition-colors flex sm:flex-col items-center sm:items-start gap-4"
            >
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-violet-500 via-indigo-500 to-fuchsia-600 flex items-center justify-center flex-shrink-0 shadow-xl shadow-violet-500/25">
                <Gamepad2 className="w-8 h-8 sm:w-10 sm:h-10 text-white stroke-[2.2]" />
              </div>

              <div className="flex-1 min-w-0 w-full">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
                    Game Tracker
                  </h2>
                  <ArrowRight className="w-4 h-4 text-neutral-500 group-hover:text-violet-400 group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                </div>
                <p className="text-xs text-neutral-400 mt-1">
                  Games you&apos;re playing and finished, with covers
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-3">
                  <span className="px-2.5 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/30 text-[11px] font-semibold text-violet-300">
                    {gamesPlaying} playing
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-neutral-800 text-[11px] font-semibold text-neutral-200">
                    {gamesFinished} finished
                  </span>
                </div>
              </div>
            </motion.button>
          )}

          {/* App Icon 4: Book Collection */}
          {canUse("books") && (
            <motion.button
              type="button"
              initial={false}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              onClick={onSelectBooks}
              className="group relative text-left p-5 sm:p-6 rounded-3xl bg-neutral-900/75 border border-neutral-800 hover:border-teal-500/50 glass shadow-2xl transition-colors flex sm:flex-col items-center sm:items-start gap-4"
            >
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-teal-500 via-emerald-500 to-cyan-600 flex items-center justify-center flex-shrink-0 shadow-xl shadow-teal-500/25">
                <BookOpen className="w-8 h-8 sm:w-10 sm:h-10 text-white stroke-[2.2]" />
              </div>

              <div className="flex-1 min-w-0 w-full">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
                    Book Collection
                  </h2>
                  <ArrowRight className="w-4 h-4 text-neutral-500 group-hover:text-teal-400 group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                </div>
                <p className="text-xs text-neutral-400 mt-1">
                  Books you&apos;re reading and finished, with covers
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-3">
                  <span className="px-2.5 py-0.5 rounded-full bg-teal-500/15 border border-teal-500/30 text-[11px] font-semibold text-teal-300">
                    {booksReading} reading
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-neutral-800 text-[11px] font-semibold text-neutral-200">
                    {booksFinished} finished
                  </span>
                </div>
              </div>
            </motion.button>
          )}
          {/* App Icon 5: Trending */}
          {canUse("songs") && (
            <motion.button
              type="button"
              initial={false}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              onClick={onSelectSongs}
              className="group relative text-left p-5 sm:p-6 rounded-3xl bg-neutral-900/75 border border-neutral-800 hover:border-rose-500/50 glass shadow-2xl transition-colors flex sm:flex-col items-center sm:items-start gap-4"
            >
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-pink-500 via-rose-500 to-orange-500 flex items-center justify-center flex-shrink-0 shadow-xl shadow-rose-500/25">
                <TrendingUp className="w-8 h-8 sm:w-10 sm:h-10 text-white stroke-[2.2]" />
              </div>

              <div className="flex-1 min-w-0 w-full">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
                    Trending
                  </h2>
                  <ArrowRight className="w-4 h-4 text-neutral-500 group-hover:text-rose-400 group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                </div>
                <p className="text-xs text-neutral-400 mt-1">
                  New songs, movies, TV, Sri Lanka food and card deals, and tech news for engineers
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-3">
                  <span className="px-2.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-[11px] font-semibold text-rose-300">
                    7 tabs
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-neutral-800 text-[11px] font-semibold text-neutral-200">
                    {songsSaved} saved
                  </span>
                </div>
              </div>
            </motion.button>
          )}
          {/* App Icon: Links */}
          {canUse("links") && (
            <motion.button
              type="button"
              initial={false}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              onClick={onSelectLinks}
              className="group relative text-left p-5 sm:p-6 rounded-3xl bg-neutral-900/75 border border-neutral-800 hover:border-sky-500/50 glass shadow-2xl transition-colors flex sm:flex-col items-center sm:items-start gap-4"
            >
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-indigo-500 via-sky-500 to-cyan-400 flex items-center justify-center flex-shrink-0 shadow-xl shadow-sky-500/25">
                <Link2 className="w-8 h-8 sm:w-10 sm:h-10 text-white stroke-[2.2]" />
              </div>

              <div className="flex-1 min-w-0 w-full">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
                    Links
                  </h2>
                  <ArrowRight className="w-4 h-4 text-neutral-500 group-hover:text-sky-400 group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                </div>
                <p className="text-xs text-neutral-400 mt-1">
                  Facebook pages, YouTube channels and links that open in their own apps
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-3">
                  <span className="px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/30 text-[11px] font-semibold text-sky-300">
                    {linksSaved} saved
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-neutral-800 text-[11px] font-semibold text-neutral-200">
                    {linksFavorites} favourites
                  </span>
                </div>
              </div>
            </motion.button>
          )}
          {/* App Icon 6: Master Drive (admin only) */}
          {canUse("drive") && (
            <motion.button
              type="button"
              initial={false}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              onClick={onSelectDrive}
              className="group relative text-left p-5 sm:p-6 rounded-3xl bg-neutral-900/75 border border-neutral-800 hover:border-blue-500/50 glass shadow-2xl transition-colors flex sm:flex-col items-center sm:items-start gap-4"
            >
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-sky-500 via-blue-600 to-violet-600 flex items-center justify-center flex-shrink-0 shadow-xl shadow-blue-500/25">
                <HardDrive className="w-8 h-8 sm:w-10 sm:h-10 text-white stroke-[2.2]" />
              </div>

              <div className="flex-1 min-w-0 w-full">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">Master Drive</h2>
                  <ArrowRight className="w-4 h-4 text-neutral-500 group-hover:text-blue-400 group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                </div>
                <p className="text-xs text-neutral-400 mt-1">All your Google Drives as one gallery and file browser</p>
                <div className="flex flex-wrap items-center gap-1.5 mt-3">
                  <span className="px-2.5 py-0.5 rounded-full bg-blue-500/15 border border-blue-500/30 text-[11px] font-semibold text-blue-300">
                    Only you
                  </span>
                </div>
              </div>
            </motion.button>
          )}
          {/* Admin only: Users and Automations */}
          {isAdmin && (
            <motion.button
              type="button"
              initial={false}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              onClick={onOpenAdmin}
              className="group relative text-left p-5 sm:p-6 rounded-3xl bg-neutral-900/75 border border-neutral-800 hover:border-sky-500/50 glass shadow-2xl transition-colors flex sm:flex-col items-center sm:items-start gap-4"
            >
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-sky-500 via-blue-500 to-indigo-600 flex items-center justify-center flex-shrink-0 shadow-xl shadow-sky-500/25">
                <ShieldCheck className="w-8 h-8 sm:w-10 sm:h-10 text-white stroke-[2.2]" />
              </div>

              <div className="flex-1 min-w-0 w-full">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">Admin</h2>
                  <ArrowRight className="w-4 h-4 text-neutral-500 group-hover:text-sky-400 group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                </div>
                <p className="text-xs text-neutral-400 mt-1">Who can use which app, app requests, and how the automated jobs ran</p>
                <div className="flex flex-wrap items-center gap-1.5 mt-3">
                  {waitingCount > 0 && (
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-[11px] font-semibold text-amber-300">
                      {waitingCount} {waitingCount === 1 ? "request" : "requests"} waiting
                    </span>
                  )}
                  <span className="px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/30 text-[11px] font-semibold text-sky-300">
                    Users
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-semibold text-emerald-300">
                    Automations
                  </span>
                </div>
              </div>
            </motion.button>
          )}
        </div>

        <RequestAppTiles
          apps={lockedApps}
          requests={mine.requests}
          asking={mine.asking}
          error={mine.error}
          onAsk={(app) => void mine.ask(app)}
        />

        {apps.length === 0 && (
          <div className="w-full max-w-md mx-auto mt-2 p-5 rounded-3xl bg-neutral-900/75 border border-neutral-800 text-center">
            <Lock className="w-5 h-5 text-neutral-400 mx-auto" />
            <p className="mt-2 text-sm font-semibold text-white">No apps on your account yet</p>
            <p className="mt-1 text-xs text-neutral-400">Ask the Flow State admin to switch some on for you.</p>
          </div>
        )}

        <p className="text-[11px] text-neutral-600 mt-8 text-center">
          Tip: Press 1 for Tasks, 2 for Kickboxing, 3 for Games, 4 for Books, 5 for Trending{canUse("drive") ? ", 6 for Master Drive" : ""}{canUse("links") ? ", 7 for Links" : ""}. Use the menu in the top-right corner to switch anytime.
        </p>

        {cloudConfigured && (
          <div className="mt-5 flex items-center justify-center gap-2 text-xs">
            {user ? (
              <>
                <Cloud className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-neutral-400 truncate max-w-[14rem]">{user.email}</span>
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={async () => {
                    setSigningOut(true);
                    await signOut();
                    setSigningOut(false);
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-neutral-900 border border-neutral-800 text-neutral-300 hover:text-red-400 disabled:opacity-50"
                >
                  <LogOut className="w-3 h-3" /> {signingOut ? "Signing out…" : "Sign out"}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={requestSignIn}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-red-500/10 border border-red-500/30 text-red-300 font-semibold"
              >
                <CloudOff className="w-3.5 h-3.5" /> Offline · sign in to sync
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

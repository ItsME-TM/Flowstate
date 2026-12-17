import type { GameEntry } from "@/types/games";
import { createRowSync, mergeEntries } from "@/lib/rowSync";

// Cloud sync for the game tracker: one row per game in public.games (see supabase/schema.sql).

export const gamesRowSync = createRowSync<GameEntry>("games");

export const resetGamesSyncState = () => gamesRowSync.reset();

/** Download every game of the signed-in account. */
export const pullGames = (userId: string) => gamesRowSync.pull(userId);

/** Upload new or changed games and delete the ones removed on this device. */
export const pushGames = (games: GameEntry[], userId: string) => gamesRowSync.push(games, userId);

/** Join this device's list with the account's: every game kept once, the newer edit wins. */
export const mergeGames = (local: GameEntry[], remote: GameEntry[]) => mergeEntries(local, remote);

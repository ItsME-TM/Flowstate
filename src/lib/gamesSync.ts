import { supabase } from "@/lib/supabase";
import type { GameEntry } from "@/types/games";

// Cloud sync for the game tracker: one row per game in public.games (see supabase/schema.sql),
// the app's own object in `data`, scoped to the signed-in user by RLS.

const TABLE = "games";
const PAGE_SIZE = 1000;
const CHUNK = 200;

// What the server has, so each push only sends real changes (and deletes what was removed here).
const snapshot = new Map<string, string>();

export function resetGamesSyncState() {
  snapshot.clear();
}

/** Download every game of the signed-in account. */
export async function pullGames(): Promise<GameEntry[]> {
  if (!supabase) return [];
  const games: GameEntry[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from(TABLE)
      .select("id,data")
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    (data ?? []).forEach((row) => games.push(row.data as GameEntry));
    if (!data || data.length < PAGE_SIZE) break;
  }
  snapshot.clear();
  games.forEach((game) => snapshot.set(game.id, JSON.stringify(game)));
  return games;
}

/** Upload new or changed games and delete the ones removed on this device. */
export async function pushGames(games: GameEntry[], userId: string) {
  if (!supabase) return;
  const next = new Map(games.map((game) => [game.id, JSON.stringify(game)]));
  const changed = games.filter((game) => snapshot.get(game.id) !== next.get(game.id));
  const removed = [...snapshot.keys()].filter((id) => !next.has(id));

  for (let i = 0; i < changed.length; i += CHUNK) {
    const slice = changed.slice(i, i + CHUNK);
    const { error } = await supabase.from(TABLE).upsert(
      slice.map((game) => ({ user_id: userId, id: game.id, data: game, updated_at: new Date().toISOString() })),
      { onConflict: "user_id,id" }
    );
    if (error) throw error;
    slice.forEach((game) => snapshot.set(game.id, next.get(game.id) as string));
  }

  for (let i = 0; i < removed.length; i += CHUNK) {
    const slice = removed.slice(i, i + CHUNK);
    const { error } = await supabase.from(TABLE).delete().eq("user_id", userId).in("id", slice);
    if (error) throw error;
    slice.forEach((id) => snapshot.delete(id));
  }
}

/** Join this device's list with the account's: every game kept once, the newer edit wins. */
export function mergeGames(local: GameEntry[], remote: GameEntry[]): GameEntry[] {
  const byId = new Map<string, GameEntry>();
  for (const game of [...remote, ...local]) {
    const existing = byId.get(game.id);
    if (!existing || (game.updatedAt ?? "") > (existing.updatedAt ?? "")) byId.set(game.id, game);
  }
  return [...byId.values()];
}

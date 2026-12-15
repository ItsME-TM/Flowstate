import { supabase } from "@/lib/supabase";

// Cloud sync for a simple list (games, books): one row per entry in a table shaped
// (user_id, id, data jsonb, updated_at), the app's own object in `data`, scoped to the
// signed-in user by RLS. See supabase/schema.sql.

const PAGE_SIZE = 1000;
const CHUNK = 200;

export interface SyncedEntry {
  id: string;
  updatedAt: string;
}

export interface RowSync<T extends SyncedEntry> {
  /** Forget what the server had (after sign-in changes). */
  reset(): void;
  /** Download every entry of the signed-in account. */
  pull(): Promise<T[]>;
  /** Upload new or changed entries and delete the ones removed on this device. */
  push(entries: T[], userId: string): Promise<void>;
}

export function createRowSync<T extends SyncedEntry>(table: string): RowSync<T> {
  // What the server has, so each push only sends real changes (and deletes what was removed here).
  const snapshot = new Map<string, string>();

  return {
    reset() {
      snapshot.clear();
    },

    async pull() {
      if (!supabase) return [];
      const entries: T[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await supabase
          .from(table)
          .select("id,data")
          .order("id", { ascending: true })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        (data ?? []).forEach((row) => entries.push(row.data as T));
        if (!data || data.length < PAGE_SIZE) break;
      }
      snapshot.clear();
      entries.forEach((entry) => snapshot.set(entry.id, JSON.stringify(entry)));
      return entries;
    },

    async push(entries, userId) {
      if (!supabase) return;
      const next = new Map(entries.map((entry) => [entry.id, JSON.stringify(entry)]));
      const changed = entries.filter((entry) => snapshot.get(entry.id) !== next.get(entry.id));
      const removed = [...snapshot.keys()].filter((id) => !next.has(id));

      for (let i = 0; i < changed.length; i += CHUNK) {
        const slice = changed.slice(i, i + CHUNK);
        const { error } = await supabase.from(table).upsert(
          slice.map((entry) => ({ user_id: userId, id: entry.id, data: entry, updated_at: new Date().toISOString() })),
          { onConflict: "user_id,id" }
        );
        if (error) throw error;
        slice.forEach((entry) => snapshot.set(entry.id, next.get(entry.id) as string));
      }

      for (let i = 0; i < removed.length; i += CHUNK) {
        const slice = removed.slice(i, i + CHUNK);
        const { error } = await supabase.from(table).delete().eq("user_id", userId).in("id", slice);
        if (error) throw error;
        slice.forEach((id) => snapshot.delete(id));
      }
    },
  };
}

/** Join this device's list with the account's: every entry kept once, the newer edit wins. */
export function mergeEntries<T extends SyncedEntry>(local: T[], remote: T[]): T[] {
  const byId = new Map<string, T>();
  for (const entry of [...remote, ...local]) {
    const existing = byId.get(entry.id);
    if (!existing || (entry.updatedAt ?? "") > (existing.updatedAt ?? "")) byId.set(entry.id, entry);
  }
  return [...byId.values()];
}

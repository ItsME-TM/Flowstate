import { supabase } from "@/lib/supabase";
import { applyChanges, changedIds, toCache, type RowCache, type RowStamp, type StampedRow } from "@/lib/deltaPull";
import { isNewer, readSyncBase, stableStringify, writeSyncBase, type SyncBase } from "@/lib/syncBase";

export type CloudTable = "tasks" | "projects" | "pages" | "property_defs" | "activity_logs";

interface HasId {
  id: string;
}

const PAGE_SIZE = 1000;
const CHUNK = 200;

// Last known serialized state of each row on the server (to push only real changes)
const snapshots: Record<CloudTable, Map<string, string>> = {
  tasks: new Map(),
  projects: new Map(),
  pages: new Map(),
  property_defs: new Map(),
  activity_logs: new Map(),
};

// Each table's rows as last downloaded, for one account, while the app is open.
let pulledFor: string | null = null;
const pulled = new Map<CloudTable, RowCache<unknown>>();

/** With more changed rows than this, reading the whole table again takes fewer requests. */
const MAX_CHANGED = 400;

export function resetCloudSnapshots() {
  (Object.keys(snapshots) as CloudTable[]).forEach((k) => snapshots[k].clear());
  pulled.clear();
  pulledFor = null;
}

/** Every row's chosen columns, 1000 at a time (Supabase's limit for one request). */
async function readAll<R>(table: CloudTable, columns: string): Promise<R[]> {
  if (!supabase) return [];
  const out: R[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    out.push(...((data ?? []) as unknown as R[]));
    if (!data || data.length < PAGE_SIZE) return out;
  }
}

/**
 * Every row of a table as the server has it now. The first call downloads the table; later ones
 * download only the rows that changed since.
 */
export async function pullTable<T extends HasId>(table: CloudTable, userId: string): Promise<T[]> {
  if (!supabase) return [];
  if (pulledFor !== userId) {
    pulled.clear();
    pulledFor = userId;
  }
  const cache = pulled.get(table) as RowCache<T> | undefined;
  let next: RowCache<T> | null = null;
  if (cache) {
    const listed = await readAll<RowStamp>(table, "id,updated_at");
    const ids = changedIds(cache, listed);
    if (ids.length <= MAX_CHANGED) {
      const fetched: StampedRow<T>[] = [];
      for (let i = 0; i < ids.length; i += CHUNK) {
        const { data, error } = await supabase.from(table).select("id,data,updated_at").in("id", ids.slice(i, i + CHUNK));
        if (error) throw error;
        fetched.push(...((data ?? []) as StampedRow<T>[]));
      }
      next = applyChanges(cache, listed, fetched);
    }
  }
  next ??= toCache(await readAll<StampedRow<T>>(table, "id,data,updated_at"));
  if (pulledFor === userId) pulled.set(table, next); // not after a sign-out in the meantime
  return [...next.values()].map((row) => row.data);
}

/** What the server had at this device's last sync (null if it never synced this table). */
export function readCloudBase(table: CloudTable, userId: string): SyncBase | null {
  return readSyncBase(table, userId);
}

/**
 * Remember what the server has so the next push only sends differences. The same state is saved
 * on the device, so changes made offline (even after the app was closed) are found and uploaded.
 */
export function markPulled<T extends HasId>(table: CloudTable, items: T[], userId: string) {
  const snap = snapshots[table];
  snap.clear();
  items.forEach((i) => snap.set(i.id, stableStringify(i)));
  writeSyncBase(table, userId, snap);
}

export function serializeAll<T extends HasId>(items: T[]): string {
  return JSON.stringify(items.map((i) => [i.id, stableStringify(i)]).sort());
}

/**
 * Upload new/changed rows and delete rows that no longer exist locally. With `checkNewer`, rows that
 * another device edited more recently are left alone and returned, for the caller to show instead.
 */
export async function pushTable<T extends HasId>(
  table: CloudTable,
  items: T[],
  userId: string,
  checkNewer = false
): Promise<T[]> {
  if (!supabase) return [];
  const snap = snapshots[table];
  const next = new Map(items.map((i) => [i.id, stableStringify(i)]));

  let changed = items.filter((i) => snap.get(i.id) !== next.get(i.id));
  const removed = [...snap.keys()].filter((id) => !next.has(id));
  if (!changed.length && !removed.length) return [];

  const newer: T[] = [];
  try {
    const known = checkNewer ? changed.filter((i) => snap.has(i.id)) : [];
    for (let i = 0; i < known.length; i += CHUNK) {
      const slice = new Map(known.slice(i, i + CHUNK).map((item) => [item.id, item]));
      const { data, error } = await supabase.from(table).select("id,data").in("id", [...slice.keys()]);
      if (error) throw error;
      for (const row of (data || []) as { id: string; data: T }[]) {
        const json = stableStringify(row.data);
        if (json === snap.get(row.id) || !isNewer(row.data, slice.get(row.id))) continue;
        newer.push(row.data);
        snap.set(row.id, json);
      }
    }
    const skip = new Set(newer.map((row) => row.id));
    changed = changed.filter((i) => !skip.has(i.id));

    for (let i = 0; i < changed.length; i += CHUNK) {
      const slice = changed.slice(i, i + CHUNK);
      const { error } = await supabase.from(table).upsert(
        slice.map((item) => ({
          user_id: userId,
          id: item.id,
          data: item,
          updated_at: new Date().toISOString(),
        })),
        { onConflict: "user_id,id" }
      );
      if (error) throw error;
      slice.forEach((item) => snap.set(item.id, next.get(item.id) as string));
    }

    for (let i = 0; i < removed.length; i += CHUNK) {
      const slice = removed.slice(i, i + CHUNK);
      const { error } = await supabase.from(table).delete().eq("user_id", userId).in("id", slice);
      if (error) throw error;
      slice.forEach((id) => snap.delete(id));
    }
  } finally {
    // Save whatever reached the server, even if a later chunk failed.
    writeSyncBase(table, userId, snap);
  }
  return newer;
}

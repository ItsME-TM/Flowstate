// Offline sync support: remember, on the device, what the server had at the last successful sync
// (one short fingerprint per row). When the app reconnects, comparing that "base" with this device's
// list and the server's list shows who changed what while offline, so nothing is lost:
// - changed only on this device  -> keep this device's version (and upload it)
// - changed only on the server   -> take the server's version
// - changed on both              -> the newer edit wins (rows with updatedAt), else this device's edit
// - deleted on one side only     -> stays deleted, unless the other side edited it meanwhile

const BASE_PREFIX = "flowstate_sync_base_v1:";

interface HasId {
  id: string;
}

export type SyncBase = Map<string, string>;

/**
 * JSON with object keys sorted, so the same row gives the same text whichever side it came from
 * (Postgres jsonb hands keys back in its own order).
 */
export function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, val: unknown) => {
    if (!val || typeof val !== "object" || Array.isArray(val)) return val;
    const sorted: Record<string, unknown> = {};
    Object.keys(val as Record<string, unknown>)
      .sort()
      .forEach((k) => {
        sorted[k] = (val as Record<string, unknown>)[k];
      });
    return sorted;
  });
}

/** Short, stable fingerprint of a row's JSON (FNV-1a, 32 bit, plus the length). */
export function fingerprint(json: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < json.length; i += 1) {
    hash ^= json.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36) + "." + json.length.toString(36);
}

function key(table: string, userId: string): string {
  return `${BASE_PREFIX}${userId}:${table}`;
}

/** The server state this device last saw for a table, or null when it never synced it. */
export function readSyncBase(table: string, userId: string): SyncBase | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(key(table, userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    return new Map(Object.entries(parsed as Record<string, string>));
  } catch {
    return null;
  }
}

/** Save what the server has now (row id -> stableStringify JSON), as fingerprints. */
export function writeSyncBase(table: string, userId: string, serverRows: Map<string, string>) {
  if (typeof window === "undefined") return;
  try {
    const out: Record<string, string> = {};
    serverRows.forEach((json, id) => {
      out[id] = fingerprint(json);
    });
    localStorage.setItem(key(table, userId), JSON.stringify(out));
  } catch {
    /* storage full or blocked: the next sync falls back to the server's copy */
  }
}

/** Forget every saved base (sign-out, or another account on this device). */
export function clearSyncBases() {
  if (typeof window === "undefined") return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(BASE_PREFIX)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}

function updatedAtOf(row: unknown): string | undefined {
  const value = (row as { updatedAt?: unknown } | undefined)?.updatedAt;
  return typeof value === "string" ? value : undefined;
}

export interface MergeResult<T> {
  rows: T[];
  /** Rows this device changed, added or deleted while out of sync (they get uploaded next). */
  keptLocalChanges: number;
}

/**
 * Three-way merge of a table: this device's rows, the server's rows and the base the device last
 * synced. Row order follows the server, then rows only this device has.
 */
export function mergeWithBase<T extends HasId>(base: SyncBase, local: T[], remote: T[]): MergeResult<T> {
  const localById = new Map(local.map((row) => [row.id, row]));
  const remoteById = new Map(remote.map((row) => [row.id, row]));
  const ids = [...new Set([...remote.map((r) => r.id), ...local.map((r) => r.id)])];

  const rows: T[] = [];
  let keptLocalChanges = 0;

  for (const id of ids) {
    const l = localById.get(id);
    const r = remoteById.get(id);
    const b = base.get(id);
    const lf = l ? fingerprint(stableStringify(l)) : undefined;
    const rf = r ? fingerprint(stableStringify(r)) : undefined;
    const localChanged = lf !== b;
    const remoteChanged = rf !== b;

    let pick: T | undefined;
    if (!localChanged) pick = r;
    else if (!remoteChanged) pick = l;
    else if (l && r) {
      // Both edited: the newer edit wins; rows without a time keep this device's edit.
      const lt = updatedAtOf(l);
      const rt = updatedAtOf(r);
      pick = lt && rt ? (rt > lt ? r : l) : l;
    } else {
      // Edited on one side, deleted on the other: keep the edit.
      pick = l ?? r;
    }

    if (localChanged && pick === l && lf !== rf) keptLocalChanges += 1;
    if (pick) rows.push(pick);
  }

  return { rows, keptLocalChanges };
}

/** How many rows on this device differ from what the server had at the last sync. */
export function countUnsynced(base: SyncBase, local: HasId[]): number {
  const ids = new Set(local.map((row) => row.id));
  const edited = local.filter((row) => base.get(row.id) !== fingerprint(stableStringify(row))).length;
  const deleted = [...base.keys()].filter((id) => !ids.has(id)).length;
  return edited + deleted;
}

/**
 * Give every added or edited row the time it was edited, so when two devices change the same row
 * the newer edit wins. Untouched rows are returned as they are.
 */
export function stampEdits<T extends HasId & { updatedAt?: string }>(
  prev: T[],
  next: T[],
  now: string = new Date().toISOString()
): T[] {
  if (prev === next) return next;
  const before = new Map(prev.map((row) => [row.id, row]));
  return next.map((row) => {
    const old = before.get(row.id);
    if (old === row || (old && stableStringify(old) === stableStringify(row))) return row;
    return { ...row, updatedAt: now };
  });
}

/** Whether the server's copy of a row was edited after this device's copy. */
export function isNewer(remote: unknown, local: unknown): boolean {
  const r = updatedAtOf(remote);
  const l = updatedAtOf(local);
  return !!r && !!l && r > l;
}

// Keeps the server's rows in memory while the app is open, so coming back to the app downloads only
// the rows that changed. The list of ids and edit times is still read in full: that is small, and it
// is what shows which rows were deleted somewhere else.

export interface RowStamp {
  id: string;
  updated_at: string;
}

export interface StampedRow<T> extends RowStamp {
  data: T;
}

export type RowCache<T> = Map<string, { stamp: string; data: T }>;

export function toCache<T>(rows: StampedRow<T>[]): RowCache<T> {
  return new Map(rows.map((row) => [row.id, { stamp: row.updated_at, data: row.data }]));
}

/** Rows that are new, or were edited since the cache was filled. */
export function changedIds<T>(cache: RowCache<T>, listed: RowStamp[]): string[] {
  return listed.filter((row) => cache.get(row.id)?.stamp !== row.updated_at).map((row) => row.id);
}

/**
 * The cache as the server has it now: deleted rows dropped, fetched rows put in. A changed row that
 * was deleted before it could be fetched is left out too.
 */
export function applyChanges<T>(cache: RowCache<T>, listed: RowStamp[], fetched: StampedRow<T>[]): RowCache<T> {
  const fresh = toCache(fetched);
  const next: RowCache<T> = new Map();
  for (const { id, updated_at } of listed) {
    const old = cache.get(id);
    const row = fresh.get(id) ?? (old?.stamp === updated_at ? old : undefined);
    if (row) next.set(id, row);
  }
  return next;
}

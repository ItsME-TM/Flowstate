import { STORAGE_KEYS } from "@/lib/storage";
import { countUnsynced, readSyncBase } from "@/lib/syncBase";

// Which saved list belongs to which table, and rows every new account starts with (those don't
// count as someone's work when the list was never synced).
const LISTS: { table: string; key: string; starterIds?: string[]; onlyIfSynced?: boolean }[] = [
  { table: "tasks", key: STORAGE_KEYS.TASKS },
  { table: "projects", key: STORAGE_KEYS.PROJECTS, starterIds: ["proj-inbox"] },
  { table: "pages", key: STORAGE_KEYS.PAGES, starterIds: ["page-welcome"] },
  { table: "property_defs", key: STORAGE_KEYS.PROPERTIES, onlyIfSynced: true },
  { table: "activity_logs", key: STORAGE_KEYS.ACTIVITY_LOGS, onlyIfSynced: true },
  { table: "games", key: STORAGE_KEYS.GAMES },
  { table: "books", key: STORAGE_KEYS.BOOKS },
  { table: "links", key: STORAGE_KEYS.LINKS },
];

function readRows(key: string): { id: string }[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key) ?? "[]") as unknown;
    return Array.isArray(rows) ? rows.filter((r) => r && typeof r.id === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Whether this device holds changes the account's server copy doesn't have yet, in any app, open
 * or not. Compares the saved lists with what the server had at the last sync.
 */
export function hasUnsyncedData(userId: string): boolean {
  if (typeof window === "undefined") return false;
  const lists = LISTS.some(({ table, key, starterIds = [], onlyIfSynced }) => {
    const rows = readRows(key);
    const base = readSyncBase(table, userId);
    if (base) return countUnsynced(base, rows) > 0;
    return !onlyIfSynced && rows.some((row) => !starterIds.includes(row.id));
  });
  if (lists) return true;

  // Kickboxing is one record, not a list (see kickboxingSync.ts).
  const base = readSyncBase("kickboxing", userId);
  if (!base) return false;
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.KICKBOXING);
    return !!saved && countUnsynced(base, [{ id: "progress", ...JSON.parse(saved) }]) > 0;
  } catch {
    return false;
  }
}

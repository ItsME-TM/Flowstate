/** Types, settings and small helpers shared by Master Drive's screens. */

import type { DriveItem, DuplicateGroup } from "@/lib/masterDrive";

export type Tab = "gallery" | "files" | "cleanup" | "trash" | "accounts";
export type ListName = "gallery" | "folder" | "find" | "largest" | "trash";
/** Which list a selection belongs to. */
export type Scope = ListName | "duplicates";
export type GridSize = "large" | "medium" | "small";
export type FolderSort = "name" | "newest" | "largest";

export const ACCOUNT_DOTS = ["bg-sky-400", "bg-emerald-400", "bg-amber-400", "bg-fuchsia-400", "bg-rose-400", "bg-lime-400", "bg-cyan-400", "bg-orange-400"];

export const GRID_CLASSES: Record<GridSize, string> = {
  large: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4",
  medium: "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6",
  small: "grid-cols-5 sm:grid-cols-6 lg:grid-cols-8",
};
export const GRID_ORDER: GridSize[] = ["large", "medium", "small"];
export const FOLDER_LAYOUTS = ["list", "grid"] as const;

export const LINK_RESULTS: Record<string, { ok: boolean; text: string }> = {
  ok: { ok: true, text: "Google account linked." },
  denied: { ok: false, text: "Google sign-in was cancelled, so nothing was linked." },
  scopes: { ok: false, text: "The Drive box needs to be ticked on Google's screen. Nothing was linked; try again." },
  expired: { ok: false, text: "That sign-in took too long or was opened in another browser. Try again." },
  no_refresh: { ok: false, text: "Google didn't send a lasting sign-in. Remove Flow State in that Google account's Third-party connections, then link again." },
  too_many: { ok: false, text: "You can link up to 8 Google accounts." },
  not_configured: { ok: false, text: "Master Drive isn't set up in Vercel yet." },
  save_failed: { ok: false, text: "Couldn't save the account. Are Master Drive's database tables added?" },
  google_error: { ok: false, text: "Google sign-in didn't finish. Try again." },
};

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong";
}

export const itemKey = (item: { accountId: string; id: string }) => `${item.accountId}:${item.id}`;

export function mergeUnique(current: DriveItem[], more: DriveItem[]): DriveItem[] {
  const seen = new Set(current.map(itemKey));
  return [...current, ...more.filter((i) => !seen.has(itemKey(i)))];
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function readSetting<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = window.localStorage.getItem(key) as T | null;
    return value && allowed.includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

export function saveSetting(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode: the choice just isn't remembered.
  }
}

export interface ListState {
  items: DriveItem[];
  cursor: string | null;
  loading: boolean;
  error: string | null;
  problems: { accountId: string; error: string }[];
}

export interface FilesAnswer {
  items: DriveItem[];
  cursor: string | null;
  problems: ListState["problems"];
}

export interface DuplicateState {
  loading: boolean;
  error: string | null;
  groups: DuplicateGroup<DriveItem>[];
  scanned: number;
  partial: boolean;
  problems: ListState["problems"];
}

export const EMPTY_LIST: ListState = { items: [], cursor: null, loading: false, error: null, problems: [] };

import type { SubApp } from "@/lib/subApps";

// Every app is its own download, fetched when it's opened, so the home screen starts quickly.

export const loadKickboxing = () => import("@/components/kickboxing/KickboxingApp");
export const loadMannequin = () => import("@/components/kickboxing/Mannequin3D");
export const loadGames = () => import("@/components/games/GamesApp");
export const loadBooks = () => import("@/components/books/BooksApp");
export const loadLinks = () => import("@/components/links/LinksApp");
export const loadTrending = () => import("@/components/trending/TrendingApp");
export const loadMasterDrive = () => import("@/components/drive/MasterDriveApp");
export const loadAdmin = () => import("@/components/AdminApp");

// Master Drive and Admin are left out: they need a connection anyway.
const OFFLINE_APPS: Partial<Record<SubApp, (() => Promise<unknown>)[]>> = {
  kickboxing: [loadKickboxing, loadMannequin],
  games: [loadGames],
  books: [loadBooks],
  links: [loadLinks],
  songs: [loadTrending],
};

/**
 * Fetches this account's apps quietly once the screen is up, one at a time. The offline worker
 * saves them, so they open instantly and without a connection. Returns a function that stops it.
 */
export function preloadApps(apps: SubApp[]): () => void {
  let stopped = false;
  const timer = window.setTimeout(async () => {
    for (const load of apps.flatMap((app) => OFFLINE_APPS[app] ?? [])) {
      if (stopped) return;
      try {
        await load();
      } catch {
        return; // no connection: it's fetched when the app is opened, or next time
      }
    }
  }, 4000);
  return () => {
    stopped = true;
    window.clearTimeout(timer);
  };
}

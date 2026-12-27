import { BookOpen, CheckSquare, Flame, Gamepad2, HardDrive, Link2, TrendingUp, type LucideIcon } from "lucide-react";

// The parts of Flow State. The app opens on the home screen (components/AppLauncher.tsx),
// which lists them; the menu in the top-right corner of every screen
// (components/AppSwitcher.tsx) jumps between them or back home.

export type SubApp = "tasks" | "kickboxing" | "games" | "books" | "songs" | "links" | "drive";

/**
 * A part of Flow State, "home" for the screen that lists them, or "admin" for the admin
 * account's own app (Users and Automations, see components/AdminApp.tsx and lib/adminRoute.ts).
 */
export type AppView = SubApp | "home" | "admin";

export interface SubAppInfo {
  id: SubApp;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Tailwind gradient classes for the small icon tile. */
  tile: string;
  /** Filled icons (Flame) look better solid. */
  filledIcon?: boolean;
  /**
   * Only the admin sees it, and the Users screen can't switch it on for anyone. Master Drive's
   * server and database also check its one pinned owner (supabase/master_drive.sql).
   */
  adminOnly?: boolean;
}

export const SUB_APPS: SubAppInfo[] = [
  {
    id: "tasks",
    label: "Tasks",
    description: "Tasks, timeline, focus timer and notes",
    icon: CheckSquare,
    tile: "from-red-500 to-rose-600",
  },
  {
    id: "kickboxing",
    label: "Kickboxing Dojo",
    description: "Lessons, workouts and round timer",
    icon: Flame,
    tile: "from-amber-500 via-orange-500 to-red-600",
    filledIcon: true,
  },
  {
    id: "games",
    label: "Game Tracker",
    description: "Games you're playing and finished",
    icon: Gamepad2,
    tile: "from-violet-500 via-indigo-500 to-fuchsia-600",
  },
  {
    id: "books",
    label: "Book Collection",
    description: "Books you're reading and finished",
    icon: BookOpen,
    tile: "from-teal-500 via-emerald-500 to-cyan-600",
  },
  {
    id: "songs",
    // Kept as "songs" inside the app and in the access list; people see it as Trending.
    label: "Trending",
    description: "New music, movies, TV, food and card deals, tech news",
    icon: TrendingUp,
    tile: "from-pink-500 via-rose-500 to-orange-500",
  },
  {
    id: "links",
    label: "Links",
    description: "Facebook pages, YouTube channels and links that open in their apps",
    icon: Link2,
    tile: "from-indigo-500 via-sky-500 to-cyan-400",
  },
  {
    id: "drive",
    label: "Master Drive",
    description: "All your Google Drives as one gallery and file browser",
    icon: HardDrive,
    tile: "from-sky-500 via-blue-600 to-violet-600",
    adminOnly: true,
  },
];

/** Apps the admin can switch on for other accounts on the Users screen. */
export const SHAREABLE_APPS: SubAppInfo[] = SUB_APPS.filter((app) => !app.adminOnly);

export function isAdminOnlyApp(id: SubApp): boolean {
  return SUB_APPS.some((app) => app.id === id && app.adminOnly);
}

export function isSubApp(value: unknown): value is SubApp {
  return typeof value === "string" && SUB_APPS.some((app) => app.id === value);
}

export function getSubApp(id: SubApp): SubAppInfo {
  return SUB_APPS.find((app) => app.id === id) ?? SUB_APPS[0];
}

/** Address that opens Flow State on this view (used by the /games, /books, /songs, /links, /drive and /kickboxing pages). */
export function subAppHref(view: AppView): string {
  return view === "home" ? "/" : `/?mode=${view}`;
}

export function isAppView(value: unknown): value is AppView {
  return value === "home" || value === "admin" || isSubApp(value);
}

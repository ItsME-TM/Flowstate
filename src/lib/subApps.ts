import { BookOpen, CheckSquare, Flame, Gamepad2, TrendingUp, type LucideIcon } from "lucide-react";

// The parts of Flow State. The app opens on the home screen (components/AppLauncher.tsx),
// which lists them; the menu in the top-right corner of every screen
// (components/AppSwitcher.tsx) jumps between them or back home.

export type SubApp = "tasks" | "kickboxing" | "games" | "books" | "songs";

/**
 * A part of Flow State, "home" for the screen that lists them, "users" for the admin's
 * screen that picks which apps each account may use, or "automations" for the admin's run log
 * of the automated jobs.
 */
export type AppView = SubApp | "home" | "users" | "automations";

export interface SubAppInfo {
  id: SubApp;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Tailwind gradient classes for the small icon tile. */
  tile: string;
  /** Filled icons (Flame) look better solid. */
  filledIcon?: boolean;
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
    description: "New music, movies, TV, food deals and tech",
    icon: TrendingUp,
    tile: "from-pink-500 via-rose-500 to-orange-500",
  },
];

export function isSubApp(value: unknown): value is SubApp {
  return typeof value === "string" && SUB_APPS.some((app) => app.id === value);
}

export function getSubApp(id: SubApp): SubAppInfo {
  return SUB_APPS.find((app) => app.id === id) ?? SUB_APPS[0];
}

/** Address that opens Flow State on this view (used by the /games, /books, /songs and /kickboxing pages). */
export function subAppHref(view: AppView): string {
  return view === "home" ? "/" : `/?mode=${view}`;
}

export function isAppView(value: unknown): value is AppView {
  return value === "home" || value === "users" || value === "automations" || isSubApp(value);
}

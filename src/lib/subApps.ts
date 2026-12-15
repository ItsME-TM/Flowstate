import { BookOpen, CheckSquare, Flame, Gamepad2, type LucideIcon } from "lucide-react";

// The parts of Flow State. Tasks opens first; the others are picked from the menu in the
// top-right corner of every screen (components/AppSwitcher.tsx).

export type SubApp = "tasks" | "kickboxing" | "games" | "books";

export const DEFAULT_SUB_APP: SubApp = "tasks";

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
];

export function isSubApp(value: unknown): value is SubApp {
  return typeof value === "string" && SUB_APPS.some((app) => app.id === value);
}

export function getSubApp(id: SubApp): SubAppInfo {
  return SUB_APPS.find((app) => app.id === id) ?? SUB_APPS[0];
}

/** Address that opens Flow State on this part (used by the /games, /books and /kickboxing pages). */
export function subAppHref(app: SubApp): string {
  return app === DEFAULT_SUB_APP ? "/" : `/?mode=${app}`;
}

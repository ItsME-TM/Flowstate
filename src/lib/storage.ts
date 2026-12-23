import { Task, Project, ActivityLog, Page, PropertyDef, Block, TaskStatus, FocusSessionState } from "@/types/flowstate";
import type { KickboxingProgress } from "@/types/kickboxing";
import type { GameEntry } from "@/types/games";
import type { BookEntry } from "@/types/books";
import type { LinkEntry } from "@/types/links";
import { parseSession } from "@/lib/focusTimer";
import { clearSyncBases } from "@/lib/syncBase";

export const STORAGE_KEYS = {
  TASKS: "flowstate_tasks_v1",
  PROJECTS: "flowstate_projects_v1",
  ACTIVITY_LOGS: "flowstate_activity_logs_v1",
  PAGES: "flowstate_pages_v1",
  PROPERTIES: "flowstate_properties_v1",
  KICKBOXING: "flowstate_kickboxing_v1",
  GAMES: "flowstate_games_v1",
  BOOKS: "flowstate_books_v1",
  LINKS: "flowstate_links_v1",
  /** The running focus session, so a reload or a closed app doesn't lose it. */
  FOCUS: "flowstate_focus_session_v1",
  /** A kickboxing workout under way (src/lib/workoutResume.ts), cleared with the account's data. */
  KICKBOXING_DAILY_IN_PROGRESS: "flowstate_kickboxing_daily_in_progress_v1",
  KICKBOXING_TIMER_IN_PROGRESS: "flowstate_kickboxing_timer_in_progress_v1",
  /** Supabase user id whose data the cache above holds (unset = data made offline, not yet synced). */
  OWNER: "flowstate_cache_owner_v1",
};

export const DEFAULT_KICKBOXING_PROGRESS: KickboxingProgress = {
  xp: 0,
  dailyXp: 0,
  dailyGoalXp: 60,
  lastActiveDate: "",
  streakDays: 0,
  completedLessonIds: [],
  workoutsCompleted: 0,
  roundsLogged: 0,
  minutesTrained: 0,
  stance: "orthodox",
  sessionDates: [],
  sessionLengthMinutes: 30,
  workoutLog: [],
};

export function newId(prefix: string): string {
  return prefix + "-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7);
}

export function newBlock(type: Block["type"] = "paragraph", text = ""): Block {
  return { id: newId("blk"), type, text };
}

export function getTaskStatus(task: Task): TaskStatus {
  if (task.isCompleted) return "done";
  return task.status === "in-progress" ? "in-progress" : "todo";
}

export const DEFAULT_PAGES: Page[] = [
  {
    id: "page-welcome",
    title: "Welcome to your workspace",
    icon: "👋",
    isFavorite: true,
    blocks: [
      { id: "blk-w1", type: "h2", text: "Notes, tasks and databases in one place" },
      { id: "blk-w2", type: "paragraph", text: "Type / on a new line to insert headings, lists, checklists, quotes, code and more." },
      { id: "blk-w3", type: "todo", text: "Try the slash menu", checked: false },
      { id: "blk-w4", type: "todo", text: "Open the Database tab and switch to Board view", checked: false },
      { id: "blk-w5", type: "callout", text: "Pages can be nested: use + in the sidebar next to a page." },
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

export const DEFAULT_PROPERTIES: PropertyDef[] = [
  { id: "prop-area", name: "Area", type: "select", options: ["Work", "Personal", "Learning"] },
];

// A new account starts empty: just the Inbox, no sample tasks, so nobody sees someone else's-looking data.
export const DEFAULT_PROJECTS: Project[] = [
  {
    id: "proj-inbox",
    userId: "user-default",
    name: "Inbox",
    color: "#8E8E93",
    isInbox: true,
    targetWeeklyHours: 0,
    createdAt: new Date().toISOString(),
  },
];

// Helper date utilities
export function getFormattedDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isDateOverdue(dueDate?: string): boolean {
  if (!dueDate) return false;
  const today = getFormattedDate(0);
  return dueDate < today;
}

export function isDateToday(dueDate?: string): boolean {
  if (!dueDate) return false;
  return dueDate === getFormattedDate(0);
}

export function isDateTomorrow(dueDate?: string): boolean {
  if (!dueDate) return false;
  return dueDate === getFormattedDate(1);
}

export function formatFriendlyDate(dueDate?: string): string {
  if (!dueDate) return "No date";
  if (isDateToday(dueDate)) return "Today";
  if (isDateTomorrow(dueDate)) return "Tomorrow";
  if (isDateOverdue(dueDate)) {
    const parts = dueDate.split("-");
    const d = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
  const parts = dueDate.split("-");
  const d = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export const DEFAULT_TASKS: Task[] = [];

export const DEFAULT_LOGS: ActivityLog[] = [];

export class StorageService {
  static getProjects(): Project[] {
    if (typeof window === "undefined") return DEFAULT_PROJECTS;
    try {
      const data = localStorage.getItem(STORAGE_KEYS.PROJECTS);
      if (!data) {
        localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(DEFAULT_PROJECTS));
        return DEFAULT_PROJECTS;
      }
      return JSON.parse(data);
    } catch {
      return DEFAULT_PROJECTS;
    }
  }

  static saveProjects(projects: Project[]): void {
    if (typeof window === "undefined") return;
    localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(projects));
  }

  static getTasks(): Task[] {
    if (typeof window === "undefined") return DEFAULT_TASKS;
    try {
      const data = localStorage.getItem(STORAGE_KEYS.TASKS);
      if (!data) {
        localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(DEFAULT_TASKS));
        return DEFAULT_TASKS;
      }
      return JSON.parse(data);
    } catch {
      return DEFAULT_TASKS;
    }
  }

  static getPages(): Page[] {
    if (typeof window === "undefined") return DEFAULT_PAGES;
    try {
      const data = localStorage.getItem(STORAGE_KEYS.PAGES);
      if (!data) {
        localStorage.setItem(STORAGE_KEYS.PAGES, JSON.stringify(DEFAULT_PAGES));
        return DEFAULT_PAGES;
      }
      return JSON.parse(data);
    } catch {
      return DEFAULT_PAGES;
    }
  }

  static savePages(pages: Page[]): void {
    if (typeof window === "undefined") return;
    localStorage.setItem(STORAGE_KEYS.PAGES, JSON.stringify(pages));
  }

  static getProperties(): PropertyDef[] {
    if (typeof window === "undefined") return DEFAULT_PROPERTIES;
    try {
      const data = localStorage.getItem(STORAGE_KEYS.PROPERTIES);
      if (!data) {
        localStorage.setItem(STORAGE_KEYS.PROPERTIES, JSON.stringify(DEFAULT_PROPERTIES));
        return DEFAULT_PROPERTIES;
      }
      return JSON.parse(data);
    } catch {
      return DEFAULT_PROPERTIES;
    }
  }

  static saveProperties(props: PropertyDef[]): void {
    if (typeof window === "undefined") return;
    localStorage.setItem(STORAGE_KEYS.PROPERTIES, JSON.stringify(props));
  }

  static saveTasks(tasks: Task[]): void {
    if (typeof window === "undefined") return;
    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
  }

  static getActivityLogs(): ActivityLog[] {
    if (typeof window === "undefined") return DEFAULT_LOGS;
    try {
      const data = localStorage.getItem(STORAGE_KEYS.ACTIVITY_LOGS);
      if (!data) {
        localStorage.setItem(STORAGE_KEYS.ACTIVITY_LOGS, JSON.stringify(DEFAULT_LOGS));
        return DEFAULT_LOGS;
      }
      return JSON.parse(data);
    } catch {
      return DEFAULT_LOGS;
    }
  }

  static saveActivityLogs(logs: ActivityLog[]): void {
    if (typeof window === "undefined") return;
    localStorage.setItem(STORAGE_KEYS.ACTIVITY_LOGS, JSON.stringify(logs));
  }

  static resetAll(): {
    tasks: Task[];
    projects: Project[];
    logs: ActivityLog[];
    pages: Page[];
    properties: PropertyDef[];
  } {
    if (typeof window !== "undefined") {
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(DEFAULT_TASKS));
      localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(DEFAULT_PROJECTS));
      localStorage.setItem(STORAGE_KEYS.ACTIVITY_LOGS, JSON.stringify(DEFAULT_LOGS));
      localStorage.setItem(STORAGE_KEYS.PAGES, JSON.stringify(DEFAULT_PAGES));
      localStorage.setItem(STORAGE_KEYS.PROPERTIES, JSON.stringify(DEFAULT_PROPERTIES));
    }
    return {
      pages: DEFAULT_PAGES,
      properties: DEFAULT_PROPERTIES,
      tasks: DEFAULT_TASKS,
      projects: DEFAULT_PROJECTS,
      logs: DEFAULT_LOGS,
    };
  }

  static exportBackup(): string {
    const backup = {
      version: 1,
      exportedAt: new Date().toISOString(),
      projects: this.getProjects(),
      tasks: this.getTasks(),
      activityLogs: this.getActivityLogs(),
      pages: this.getPages(),
      properties: this.getProperties(),
    };
    return JSON.stringify(backup, null, 2);
  }

  static exportTasksCsv(): string {
    const tasks = this.getTasks();
    const projects = new Map(this.getProjects().map((p) => [p.id, p.name]));
    const escape = (val: string | number | boolean | undefined) => {
      const str = String(val ?? "");
      return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const header = [
      "ID",
      "Title",
      "Project",
      "Priority",
      "Status",
      "Due Date",
      "Due Time",
      "Planned Minutes",
      "Actual Minutes",
      "Tags",
      "Completed",
      "Created At",
    ].join(",");

    const rows = tasks.map((t) =>
      [
        t.id,
        t.title,
        projects.get(t.projectId) || "Inbox",
        `P${t.priority || 4}`,
        getTaskStatus(t),
        t.dueDate || "",
        t.wholeDay ? "Whole day" : t.dueTime || "",
        t.durationMinutes || 0,
        t.actualMinutesSpent || 0,
        (t.tags || []).join(" "),
        t.isCompleted ? "Yes" : "No",
        t.createdAt,
      ]
        .map(escape)
        .join(",")
    );

    return [header, ...rows].join("\n");
  }

  static importBackup(jsonString: string): boolean {
    try {
      const parsed = JSON.parse(jsonString);
      if (Array.isArray(parsed.tasks) && Array.isArray(parsed.projects)) {
        this.saveTasks(parsed.tasks);
        this.saveProjects(parsed.projects);
        if (Array.isArray(parsed.activityLogs)) {
          this.saveActivityLogs(parsed.activityLogs);
        }
        if (Array.isArray(parsed.pages)) {
          this.savePages(parsed.pages);
        }
        if (Array.isArray(parsed.properties)) {
          this.saveProperties(parsed.properties);
        }
        return true;
      }
      return false;
    } catch (e) {
      console.error("Backup import error:", e);
      return false;
    }
  }

  static getFocusSession(): FocusSessionState | null {
    if (typeof window === "undefined") return null;
    try {
      return parseSession(localStorage.getItem(STORAGE_KEYS.FOCUS));
    } catch {
      return null;
    }
  }

  static saveFocusSession(session: FocusSessionState | null): void {
    if (typeof window === "undefined") return;
    try {
      if (session) localStorage.setItem(STORAGE_KEYS.FOCUS, JSON.stringify(session));
      else localStorage.removeItem(STORAGE_KEYS.FOCUS);
    } catch {
      /* storage full or blocked: the timer still runs, it just won't survive a reload */
    }
  }

  static getKickboxingProgress(): KickboxingProgress {
    if (typeof window === "undefined") return DEFAULT_KICKBOXING_PROGRESS;
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.KICKBOXING);
      if (!raw) return DEFAULT_KICKBOXING_PROGRESS;
      const parsed = JSON.parse(raw) as Partial<KickboxingProgress>;
      const today = getFormattedDate(0);
      const yesterday = getFormattedDate(-1);
      const sameDay = parsed.lastActiveDate === today;
      const keepStreak = parsed.lastActiveDate === today || parsed.lastActiveDate === yesterday;
      return {
        ...DEFAULT_KICKBOXING_PROGRESS,
        ...parsed,
        dailyXp: sameDay ? parsed.dailyXp ?? 0 : 0,
        streakDays: keepStreak ? parsed.streakDays ?? 0 : 0,
        // Older saves have no workout log yet
        workoutLog: Array.isArray(parsed.workoutLog) ? parsed.workoutLog : [],
      };
    } catch {
      return DEFAULT_KICKBOXING_PROGRESS;
    }
  }

  static saveKickboxingProgress(progress: KickboxingProgress): void {
    if (typeof window === "undefined") return;
    localStorage.setItem(STORAGE_KEYS.KICKBOXING, JSON.stringify(progress));
  }

  /** Remove this device's kickboxing copy (used on sign-out so the next account starts clean). */
  static clearKickboxingProgress(): void {
    if (typeof window === "undefined") return;
    localStorage.removeItem(STORAGE_KEYS.KICKBOXING);
  }

  static getGames(): GameEntry[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.GAMES);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? (parsed as GameEntry[]).filter((g) => g && g.id && g.title) : [];
    } catch {
      return [];
    }
  }

  static saveGames(games: GameEntry[]): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(STORAGE_KEYS.GAMES, JSON.stringify(games));
    } catch (e) {
      console.error("Saving games failed:", e);
    }
  }

  static getBooks(): BookEntry[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.BOOKS);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? (parsed as BookEntry[]).filter((b) => b && b.id && b.title) : [];
    } catch {
      return [];
    }
  }

  static saveBooks(books: BookEntry[]): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(STORAGE_KEYS.BOOKS, JSON.stringify(books));
    } catch (e) {
      console.error("Saving books failed:", e);
    }
  }

  static getLinks(): LinkEntry[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.LINKS);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? (parsed as LinkEntry[]).filter((l) => l && l.id && l.url) : [];
    } catch {
      return [];
    }
  }

  static saveLinks(links: LinkEntry[]): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(STORAGE_KEYS.LINKS, JSON.stringify(links));
    } catch (e) {
      console.error("Saving links failed:", e);
    }
  }

  /** Which account this device's cached data belongs to, if any. */
  static getCacheOwner(): string | null {
    if (typeof window === "undefined") return null;
    try {
      return localStorage.getItem(STORAGE_KEYS.OWNER);
    } catch {
      return null;
    }
  }

  static setCacheOwner(userId: string): void {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(STORAGE_KEYS.OWNER, userId);
    } catch {
      /* storage blocked: not critical */
    }
  }

  /** Remove every account's data from this device (tasks, pages, Dojo progress, games, books, links and the owner tag). */
  static clearAllLocalData(): void {
    if (typeof window === "undefined") return;
    Object.values(STORAGE_KEYS).forEach((key) => {
      try {
        localStorage.removeItem(key);
      } catch {
        /* ignore */
      }
    });
    // What the server had at the last sync belongs to that account too.
    clearSyncBases();
  }
}

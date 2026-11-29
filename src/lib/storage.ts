import { Task, Project, ActivityLog, Priority, Page, PropertyDef, Block, TaskStatus } from "@/types/flowstate";
import type { KickboxingProgress } from "@/types/kickboxing";

const STORAGE_KEYS = {
  TASKS: "flowstate_tasks_v1",
  PROJECTS: "flowstate_projects_v1",
  ACTIVITY_LOGS: "flowstate_activity_logs_v1",
  PAGES: "flowstate_pages_v1",
  PROPERTIES: "flowstate_properties_v1",
  KICKBOXING: "flowstate_kickboxing_v1",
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
  {
    id: "proj-deepwork",
    userId: "user-default",
    name: "Engineering & Code",
    color: "#E44332",
    isInbox: false,
    targetWeeklyHours: 18,
    createdAt: new Date().toISOString(),
  },
  {
    id: "proj-finance",
    userId: "user-default",
    name: "Strategy & Finance",
    color: "#10B981",
    isInbox: false,
    targetWeeklyHours: 6,
    createdAt: new Date().toISOString(),
  },
  {
    id: "proj-health",
    userId: "user-default",
    name: "Health & Vitality",
    color: "#3B82F6",
    isInbox: false,
    targetWeeklyHours: 7,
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

export const DEFAULT_TASKS: Task[] = [
  {
    id: "task-1",
    userId: "user-default",
    projectId: "proj-inbox",
    title: "Analyze the stocks already bought",
    description: "Review quarterly portfolio asset allocation and profit targets.",
    isCompleted: false,
    priority: 1,
    dueDate: getFormattedDate(-2), // 2 days overdue
    dueTime: "11:30",
    durationMinutes: 45,
    actualMinutesSpent: 0,
    subtasks: [
      { id: "sub-1-1", title: "Export trade statements", isCompleted: true },
      { id: "sub-1-2", title: "Calculate risk-adjusted yield", isCompleted: false },
    ],
    createdAt: new Date(Date.now() - 86400000 * 2).toISOString(),
  },
  {
    id: "task-2",
    userId: "user-default",
    projectId: "proj-finance",
    title: "Review quarterly budget & projections",
    description: "Align operational expenditures with runway model for next quarter.",
    isCompleted: false,
    priority: 2,
    dueDate: getFormattedDate(0), // Today
    dueTime: "10:00",
    durationMinutes: 30,
    actualMinutesSpent: 15,
    subtasks: [
      { id: "sub-2-1", title: "Audit recurring SaaS subscriptions", isCompleted: true },
      { id: "sub-2-2", title: "Update runway spreadsheet", isCompleted: false },
    ],
    createdAt: new Date().toISOString(),
  },
  {
    id: "task-3",
    userId: "user-default",
    projectId: "proj-deepwork",
    title: "Architect FlowState offline sync & timer engine",
    description: "Ensure local-first fast performance, smooth animations, and sound feedback.",
    isCompleted: false,
    priority: 1,
    dueDate: getFormattedDate(0), // Today
    dueTime: "14:00",
    durationMinutes: 50,
    actualMinutesSpent: 0,
    subtasks: [
      { id: "sub-3-1", title: "Build Pomodoro timer countdown ring", isCompleted: false },
      { id: "sub-3-2", title: "Integrate Web Speech Ramble modal", isCompleted: false },
      { id: "sub-3-3", title: "Time-blocked calendar timeline", isCompleted: false },
    ],
    createdAt: new Date().toISOString(),
  },
  {
    id: "task-4",
    userId: "user-default",
    projectId: "proj-health",
    title: "30-min HIIT cardio & mobility session",
    description: "Maintain peak energy and mental clarity.",
    isCompleted: false,
    priority: 3,
    dueDate: getFormattedDate(0), // Today
    dueTime: "17:30",
    durationMinutes: 30,
    actualMinutesSpent: 0,
    subtasks: [],
    createdAt: new Date().toISOString(),
  },
  {
    id: "task-5",
    userId: "user-default",
    projectId: "proj-finance",
    title: "Prepare Q4 strategy pitch & key metrics",
    description: "Consolidate active KPI dashboards and customer growth velocity.",
    isCompleted: false,
    priority: 1,
    dueDate: getFormattedDate(1), // Tomorrow
    dueTime: "09:00",
    durationMinutes: 60,
    actualMinutesSpent: 0,
    subtasks: [],
    createdAt: new Date().toISOString(),
  },
  {
    id: "task-6",
    userId: "user-default",
    projectId: "proj-deepwork",
    title: "Refactor core UI components to Tailwind glassmorphism",
    description: "Ensure pixel-perfect alignment with iOS dark mode guidelines.",
    isCompleted: false,
    priority: 2,
    dueDate: getFormattedDate(3),
    dueTime: "15:00",
    durationMinutes: 40,
    actualMinutesSpent: 0,
    subtasks: [],
    createdAt: new Date().toISOString(),
  },
];

export const DEFAULT_LOGS: ActivityLog[] = [
  {
    id: "log-1",
    userId: "user-default",
    taskId: "task-0",
    taskTitle: "Initialize FlowState iOS Dark Shell",
    actionType: "COMPLETED",
    createdAt: new Date(Date.now() - 3600000 * 4).toISOString(),
  },
  {
    id: "log-2",
    userId: "user-default",
    taskId: "task-2",
    taskTitle: "Review quarterly budget & projections",
    actionType: "FOCUS_SESSION",
    metadata: { minutesSpent: 15, note: "Initial audit of SaaS expenses" },
    createdAt: new Date(Date.now() - 3600000 * 2).toISOString(),
  },
];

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
        t.dueTime || "",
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
}

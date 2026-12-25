"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useReducer, useRef } from "react";
import {
  Task,
  Project,
  ActivityLog,
  FocusSessionState,
  NavTab,
  ViewMode,
  SmartFilterType,
  Subtask,
  Priority,
  Page,
  PropertyDef,
  PropertyValue,
  TaskStatus,
  Recurrence,
} from "@/types/flowstate";
import {
  StorageService,
  DEFAULT_PROJECTS,
  DEFAULT_LOGS,
  DEFAULT_PAGES,
  DEFAULT_PROPERTIES,
  newId,
  newBlock,
  getFormattedDate,
  isDateOverdue,
} from "@/lib/storage";
import { nextOccurrence, normalizeRecurrence, firstMatchingDate, nextOccurrenceId, withMonthDay } from "@/lib/recurrence";
import type { UndoToastItem } from "@/components/UndoToast";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { useAccess } from "@/context/AccessContext";
import { useAuth, type AuthResult } from "@/context/AuthContext";
import {
  pullTable,
  pushTable,
  markPulled,
  readCloudBase,
  resetCloudSnapshots,
  serializeAll,
  type CloudTable,
} from "@/lib/cloudSync";
import { recentLogs } from "@/lib/activityLog";
import { isNewer, mergeWithBase, stampEdits } from "@/lib/syncBase";
import { extendSession, liveSession, pauseSession, resumeSession, startSession } from "@/lib/focusTimer";
import { isOnlineNow, useOnline, useReconnectTick } from "@/lib/useOnline";

export type { AuthResult } from "@/context/AuthContext";

export type SyncStatus = "off" | "syncing" | "synced" | "error" | "offline";

/** A failed request because there's no connection (not a server or permission error). */
function isConnectionError(e: unknown): boolean {
  if (!isOnlineNow()) return true;
  const message = (e instanceof Error ? e.message : (e as { message?: string })?.message || "").toLowerCase();
  return message.includes("failed to fetch") || message.includes("load failed") || message.includes("network");
}

interface FlowStateContextType {
  tasks: Task[];
  projects: Project[];
  activityLogs: ActivityLog[];
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  activeFilter: SmartFilterType;
  setActiveFilter: (filter: SmartFilterType) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  addTaskOpen: boolean;
  setAddTaskOpen: (open: boolean) => void;
  addTaskPrefill: { dueDate?: string; dueTime?: string } | null;
  openAddTaskWithPrefill: (prefill: { dueDate?: string; dueTime?: string }) => void;
  rambleOpen: boolean;
  setRambleOpen: (open: boolean) => void;
  rescheduleModalOpen: boolean;
  setRescheduleModalOpen: (open: boolean) => void;
  selectedTaskIdForDetail: string | null;
  openTaskDetail: (id: string) => void;
  closeTaskDetail: () => void;
  focusSession: FocusSessionState | null;
  focusMinimized: boolean;
  setFocusMinimized: (minimized: boolean) => void;
  startFocusSession: (taskId: string) => void;
  pauseFocusSession: () => void;
  resumeFocusSession: () => void;
  extendFocusSession: (minutes: number) => void;
  startBreakSession: (minutes?: number) => void;
  stopFocusSession: (markTaskComplete?: boolean) => void;
  undoToast: UndoToastItem | null;
  dismissUndoToast: () => void;
  activeReminderTask: Task | null;
  snoozeReminder: (taskId: string, minutes: number) => void;
  dismissReminder: (taskId: string) => void;
  // Cloud sync (Supabase)
  cloudConfigured: boolean;
  user: User | null;
  authReady: boolean;
  syncStatus: SyncStatus;
  syncError: string | null;
  authOpen: boolean;
  setAuthOpen: (open: boolean) => void;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (email: string, password: string) => Promise<AuthResult>;
  signOut: () => Promise<void>;
  syncNow: () => Promise<void>;
  // Notion-style workspace
  pages: Page[];
  propertyDefs: PropertyDef[];
  activePageId: string | null;
  openPage: (id: string) => void;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  addPage: (parentId?: string) => Page;
  updatePage: (id: string, updates: Partial<Page>) => void;
  deletePage: (id: string) => void;
  togglePageFavorite: (id: string) => void;
  toggleProjectFavorite: (id: string) => void;
  addPropertyDef: (name: string, type: PropertyDef["type"], options?: string[]) => PropertyDef;
  deletePropertyDef: (id: string) => void;
  setTaskProperty: (taskId: string, propId: string, value: PropertyValue) => void;
  setTaskStatus: (taskId: string, status: TaskStatus) => void;
  // CRUD
  addTask: (data: {
    title: string;
    description?: string;
    projectId?: string;
    priority?: Priority;
    dueDate?: string;
    dueTime?: string;
    wholeDay?: boolean;
    durationMinutes?: number;
    subtasks?: Subtask[];
    recurrence?: Recurrence;
    reminderAt?: string;
  }) => Task;
  batchAddTasks: (newTasks: Array<{
    title: string;
    durationMinutes?: number;
    dueDate?: string;
    priority?: Priority;
    projectId?: string;
  }>) => void;
  updateTask: (id: string, updates: Partial<Task>) => void;
  deleteTask: (id: string) => void;
  toggleTaskComplete: (id: string) => void;
  skipOccurrence: (id: string) => void;
  rescheduleOverdueTasks: (targetDate: string) => void;
  addSubtask: (taskId: string, title: string) => void;
  toggleSubtask: (taskId: string, subtaskId: string) => void;
  deleteSubtask: (taskId: string, subtaskId: string) => void;
  addProject: (name: string, color: string, targetWeeklyHours: number, extra?: Partial<Project>) => Project;
  updateProject: (id: string, updates: Partial<Project>) => void;
  deleteProject: (id: string) => void;
  resetAllData: () => void;
  exportBackup: () => string;
  exportCsvBackup: () => string;
  importBackup: (json: string) => boolean;
}

/**
 * How a synced list changes: a new list or an updater is an edit made here, so the rows it touches
 * get the time of the edit. `{ synced }` is data loaded from the device or the cloud, kept as it is.
 */
type RowsAction<T> = T[] | ((prev: T[]) => T[]) | { synced: T[] | ((prev: T[]) => T[]) };

function rowsReducer<T extends { id: string; updatedAt?: string }>(prev: T[], action: RowsAction<T>): T[] {
  if (typeof action === "function") return stampEdits(prev, action(prev));
  if (Array.isArray(action)) return stampEdits(prev, action);
  return typeof action.synced === "function" ? action.synced(prev) : action.synced;
}

/** Swap in rows that another device edited more recently. */
function takeNewer<T extends { id: string }>(rows: T[], newer: T[]): T[] {
  const byId = new Map(newer.map((row) => [row.id, row]));
  return rows.map((row) => {
    const other = byId.get(row.id);
    return other && isNewer(other, row) ? other : row;
  });
}

const FlowStateContext = createContext<FlowStateContextType | null>(null);

export function FlowStateProvider({ children }: { children: React.ReactNode }) {
  const [tasks, setTasks] = useReducer(rowsReducer<Task>, []);
  const [projects, setProjects] = useReducer(rowsReducer<Project>, DEFAULT_PROJECTS);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>(DEFAULT_LOGS);
  const [isLoaded, setIsLoaded] = useState(false);
  const [pages, setPages] = useReducer(rowsReducer<Page>, DEFAULT_PAGES);
  const [propertyDefs, setPropertyDefs] = useState<PropertyDef[]>(DEFAULT_PROPERTIES);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Cloud sync state
  const auth = useAuth();
  const { user, sessionLive, authReady, cloudConfigured, registerSignOutHandler } = auth;
  // Goes up when the connection comes back (or the app returns to the front), to retry syncing.
  const reconnectTick = useReconnectTick();
  const online = useOnline();
  const [cloudUserId, setCloudUserId] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("off");
  const syncStatusRef = useRef<SyncStatus>("off");
  const [syncError, setSyncError] = useState<string | null>(null);
  const pushTimer = useRef<number | null>(null);
  const dirtyRef = useRef(false);
  const userRef = useRef<User | null>(null);
  // Tasks sync only while this account has the Tasks app (the database refuses it otherwise).
  const { ready: accessReady, canUse } = useAccess();
  const tasksAllowed = accessReady && canUse("tasks");
  const tasksAllowedRef = useRef(tasksAllowed);
  const latest = useRef({
    tasks: [] as Task[],
    projects: DEFAULT_PROJECTS as Project[],
    pages: DEFAULT_PAGES as Page[],
    propertyDefs: DEFAULT_PROPERTIES as PropertyDef[],
    activityLogs: DEFAULT_LOGS as ActivityLog[],
  });

  const [activeTab, setActiveTab] = useState<NavTab>("today");
  const [viewMode, setViewMode] = useState<ViewMode>("calendar"); // Today opens on the Calendar; the top switch goes to the list
  const [activeFilter, setActiveFilter] = useState<SmartFilterType>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [addTaskOpen, setAddTaskOpenState] = useState(false);
  const [addTaskPrefill, setAddTaskPrefill] = useState<{ dueDate?: string; dueTime?: string } | null>(null);
  const [rambleOpen, setRambleOpen] = useState(false);
  const [rescheduleModalOpen, setRescheduleModalOpen] = useState(false);
  const [selectedTaskIdForDetail, setSelectedTaskIdForDetail] = useState<string | null>(null);

  // Focus Timer state
  const [focusSession, setFocusSession] = useState<FocusSessionState | null>(null);
  const [focusMinimized, setFocusMinimized] = useState(false);

  // Undo Toast state
  const [undoToast, setUndoToast] = useState<UndoToastItem | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  // Reminder Banner state
  const [activeReminderTask, setActiveReminderTask] = useState<Task | null>(null);
  const notifiedRemindersRef = useRef<Set<string>>(new Set());

  const dismissUndoToast = useCallback(() => {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoToast(null);
  }, []);

  const showUndoToast = useCallback((message: string, onUndo: () => void) => {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
    }
    const id = `undo-${Date.now()}`;
    setUndoToast({ id, message, onUndo });
    undoTimerRef.current = window.setTimeout(() => {
      setUndoToast((cur) => (cur?.id === id ? null : cur));
      undoTimerRef.current = null;
    }, 4500);
  }, []);

  const setAddTaskOpen = useCallback((open: boolean) => {
    if (!open) setAddTaskPrefill(null);
    setAddTaskOpenState(open);
  }, []);

  const openAddTaskWithPrefill = useCallback((prefill: { dueDate?: string; dueTime?: string }) => {
    setAddTaskPrefill(prefill);
    setAddTaskOpenState(true);
  }, []);

  // Initialize from storage on mount
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setProjects({ synced: StorageService.getProjects() });
      setTasks({ synced: StorageService.getTasks() });
      setActivityLogs(StorageService.getActivityLogs());
      setPages({ synced: StorageService.getPages() });
      setPropertyDefs(StorageService.getProperties());
      const savedFocus = StorageService.getFocusSession();
      if (savedFocus) {
        setFocusSession(savedFocus);
        setFocusMinimized(true);
      }
      setIsLoaded(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (isLoaded) StorageService.saveFocusSession(focusSession);
  }, [focusSession, isLoaded]);

  // Sync tasks changes to storage (debounced to keep typing/drag silky smooth)
  useEffect(() => {
    if (!isLoaded) return;
    const t = window.setTimeout(() => StorageService.saveTasks(tasks), 150);
    return () => window.clearTimeout(t);
  }, [tasks, isLoaded]);

  // Sync projects changes to storage
  useEffect(() => {
    if (!isLoaded) return;
    const t = window.setTimeout(() => StorageService.saveProjects(projects), 150);
    return () => window.clearTimeout(t);
  }, [projects, isLoaded]);

  // Sync logs changes to storage
  useEffect(() => {
    if (!isLoaded) return;
    const t = window.setTimeout(() => StorageService.saveActivityLogs(activityLogs), 150);
    return () => window.clearTimeout(t);
  }, [activityLogs, isLoaded]);

  useEffect(() => {
    if (!isLoaded) return;
    const t = window.setTimeout(() => StorageService.savePages(pages), 150);
    return () => window.clearTimeout(t);
  }, [pages, isLoaded]);

  useEffect(() => {
    if (!isLoaded) return;
    const t = window.setTimeout(() => StorageService.saveProperties(propertyDefs), 150);
    return () => window.clearTimeout(t);
  }, [propertyDefs, isLoaded]);

  // ---------------------------------------------------------------------------
  // Cloud sync (Supabase). Local storage stays the instant cache; the cloud is the source of truth.
  // ---------------------------------------------------------------------------
  const cloudReady = !!user && sessionLive && cloudUserId === user.id && tasksAllowed;
  const cloudReadyRef = useRef(cloudReady);

  // Keep refs in sync (used by async callbacks / timers)
  useEffect(() => {
    userRef.current = sessionLive ? user : null;
    tasksAllowedRef.current = tasksAllowed;
    cloudReadyRef.current = cloudReady;
    syncStatusRef.current = syncStatus;
    latest.current = { tasks, projects, pages, propertyDefs, activityLogs };
  });

  // Download from the cloud and join it with this device's data. Changes made here while offline
  // (found by comparing with what the server had at the last sync) are kept and uploaded next; with
  // no earlier sync on this device, an account that already has data wins. Returns how many rows
  // this device changed while out of sync.
  const loadFromCloud = useCallback(async (): Promise<number> => {
    const uid = userRef.current?.id;
    if (!uid) return 0;
    // Read before markPulled() replaces them.
    const tableNames: CloudTable[] = ["tasks", "projects", "pages", "property_defs", "activity_logs"];
    const bases = Object.fromEntries(tableNames.map((t) => [t, readCloudBase(t, uid)])) as Record<
      CloudTable,
      ReturnType<typeof readCloudBase>
    >;
    const [t, p, pg, pr, lg] = await Promise.all([
      pullTable<Task>("tasks", uid),
      pullTable<Project>("projects", uid),
      pullTable<Page>("pages", uid),
      pullTable<PropertyDef>("property_defs", uid),
      pullTable<ActivityLog>("activity_logs", uid),
    ]);
    markPulled("tasks", t, uid);
    markPulled("projects", p, uid);
    markPulled("pages", pg, uid);
    markPulled("property_defs", pr, uid);
    markPulled("activity_logs", lg, uid);

    const hasRemote = t.length + p.length + pg.length + pr.length + lg.length > 0;
    if (!hasRemote) return 0;

    const cur = latest.current;
    let keptLocal = 0;
    const join = <T extends { id: string }>(table: CloudTable, local: T[], remote: T[]): T[] => {
      const base = bases[table];
      if (!base) return remote;
      const merged = mergeWithBase(base, local, remote);
      keptLocal += merged.keptLocalChanges;
      return merged.rows;
    };
    const mt = join("tasks", cur.tasks, t);
    const mp = join("projects", cur.projects, p);
    const mpg = join("pages", cur.pages, pg);
    const mpr = join("property_defs", cur.propertyDefs, pr);
    // Entries older than a year or so are dropped here, and from the cloud with the next upload.
    const mlg = recentLogs(join("activity_logs", cur.activityLogs, lg));

    const byNewest = <T extends { createdAt: string }>(a: T[]) =>
      [...a].sort((x, y) => y.createdAt.localeCompare(x.createdAt));
    const projectsSorted = (mp.length ? mp : DEFAULT_PROJECTS)
      .slice()
      .sort((a, b) => Number(b.isInbox) - Number(a.isInbox) || a.createdAt.localeCompare(b.createdAt));
    const pagesSorted = [...mpg].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const props = mpr.length ? mpr : DEFAULT_PROPERTIES;

    const next = { ...cur };
    if (serializeAll(mt) !== serializeAll(cur.tasks)) setTasks({ synced: (next.tasks = byNewest(mt)) });
    if (serializeAll(projectsSorted) !== serializeAll(cur.projects)) setProjects({ synced: (next.projects = projectsSorted) });
    if (serializeAll(mpg) !== serializeAll(cur.pages)) setPages({ synced: (next.pages = pagesSorted) });
    if (serializeAll(props) !== serializeAll(cur.propertyDefs)) setPropertyDefs((next.propertyDefs = props));
    if (serializeAll(mlg) !== serializeAll(cur.activityLogs)) setActivityLogs((next.activityLogs = byNewest(mlg)));
    // An upload may start before React has drawn the new lists. It must see them, or it would take
    // rows that just arrived for rows deleted here.
    latest.current = next;
    return keptLocal;
  }, []);

  /** Shows why a sync failed; changes stay on this device and are uploaded later. */
  const reportSyncError = useCallback((e: unknown) => {
    if (isConnectionError(e)) {
      setSyncStatus("offline");
      setSyncError(null);
      return;
    }
    setSyncStatus("error");
    setSyncError(e instanceof Error ? e.message : (e as { message?: string })?.message || "Cloud sync failed");
  }, []);

  // Initial sync right after sign-in. Offline it waits, and tries again when the connection is back.
  useEffect(() => {
    if (!isLoaded || !user || !sessionLive || !tasksAllowed) return;
    if (cloudReadyRef.current) return; // already synced; reconnects are handled below
    if (!isOnlineNow()) return; // shown as "offline" below; retried on reconnect
    let cancelled = false;
    (async () => {
      try {
        await loadFromCloud();
        if (!cancelled) {
          setSyncError(null);
          setSyncStatus("synced");
          setCloudUserId(user.id);
        }
      } catch (e) {
        console.error("Cloud load failed:", e);
        if (!cancelled) {
          reportSyncError(e);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoaded, user, sessionLive, tasksAllowed, loadFromCloud, reportSyncError, reconnectTick]);

  const flushToCloud = useCallback(async () => {
    const uid = userRef.current?.id;
    if (!uid || !supabase || !tasksAllowedRef.current) return;
    const s = latest.current;
    dirtyRef.current = false;
    if (!isOnlineNow()) {
      dirtyRef.current = true;
      setSyncStatus("offline");
      return;
    }
    setSyncStatus("syncing");
    try {
      // Going to the background there may only be time for one request, so skip the look first.
      const checkNewer = document.visibilityState !== "hidden";
      const [newTasks, newProjects, newPages] = await Promise.all([
        pushTable("tasks", s.tasks, uid, checkNewer),
        pushTable("projects", s.projects, uid, checkNewer),
        pushTable("pages", s.pages, uid, checkNewer),
        pushTable("property_defs", s.propertyDefs, uid),
        pushTable("activity_logs", s.activityLogs, uid),
      ]);
      if (newTasks.length) setTasks({ synced: (prev) => takeNewer(prev, newTasks) });
      if (newProjects.length) setProjects({ synced: (prev) => takeNewer(prev, newProjects) });
      if (newPages.length) setPages({ synced: (prev) => takeNewer(prev, newPages) });
      setSyncError(null);
      setSyncStatus("synced");
    } catch (e) {
      console.error("Cloud push failed:", e);
      dirtyRef.current = true;
      reportSyncError(e);
    }
  }, [reportSyncError]);

  /** Join with the cloud first, then upload, so an older edit here never replaces a newer one there. */
  const syncBothWays = useCallback(async () => {
    try {
      await loadFromCloud();
    } catch (e) {
      console.error("Cloud refresh failed:", e);
      reportSyncError(e);
      return;
    }
    await flushToCloud();
  }, [loadFromCloud, flushToCloud, reportSyncError]);

  // Debounced push whenever local data changes
  useEffect(() => {
    if (!cloudReady) return;
    dirtyRef.current = true;
    pushTimer.current = window.setTimeout(() => {
      void flushToCloud();
    }, 1200);
    return () => {
      if (pushTimer.current) window.clearTimeout(pushTimer.current);
    };
  }, [tasks, projects, pages, propertyDefs, activityLogs, cloudReady, flushToCloud]);

  // Flush when the app goes to the background, refresh when it comes back
  useEffect(() => {
    if (!cloudReady) return;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (dirtyRef.current) void flushToCloud();
        return;
      }
      if (dirtyRef.current) return; // local edits waiting to upload win
      if (!isOnlineNow()) return;
      loadFromCloud()
        .then((keptLocal) => {
          if (keptLocal > 0) void flushToCloud();
        })
        .catch((e) => console.error("Cloud refresh failed:", e));
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [cloudReady, flushToCloud, loadFromCloud]);

  // Back online after editing offline: pick up changes from elsewhere, then upload what's waiting.
  const handledReconnect = useRef(reconnectTick);
  useEffect(() => {
    if (reconnectTick === handledReconnect.current) return;
    handledReconnect.current = reconnectTick;
    if (!cloudReady || !isOnlineNow()) return;
    if (!dirtyRef.current && syncStatusRef.current !== "offline") return; // nothing waiting
    if (pushTimer.current) window.clearTimeout(pushTimer.current);
    void syncBothWays();
  }, [reconnectTick, cloudReady, syncBothWays]);

  // Show "offline" as soon as the connection drops, and clear it once it's back and synced.
  useEffect(() => {
    if (!cloudReady) return;
    const onOffline = () => setSyncStatus("offline");
    window.addEventListener("offline", onOffline);
    return () => window.removeEventListener("offline", onOffline);
  }, [cloudReady]);

  const syncNow = useCallback(async () => {
    if (!userRef.current || !tasksAllowedRef.current) return;
    await syncBothWays();
  }, [syncBothWays]);

  // Activity logger helper
  const logActivity = useCallback(
    (
      actionType: ActivityLog["actionType"],
      taskTitle: string,
      taskId?: string,
      metadata?: ActivityLog["metadata"]
    ) => {
      const newLog: ActivityLog = {
        id: "log-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7),
        userId: "user-default",
        taskId,
        taskTitle,
        actionType,
        metadata,
        createdAt: new Date().toISOString(),
      };
      setActivityLogs((prev) => [newLog, ...prev]);
    },
    []
  );

  const addTask = useCallback(
    (data: {
      title: string;
      description?: string;
      projectId?: string;
      priority?: Priority;
      dueDate?: string;
      dueTime?: string;
      wholeDay?: boolean;
      durationMinutes?: number;
      subtasks?: Subtask[];
      recurrence?: Recurrence;
      reminderAt?: string;
    }): Task => {
      const requestedDate = data.dueDate || getFormattedDate(0);
      const recurrence = normalizeRecurrence(data.recurrence, requestedDate);
      const newTask: Task = {
        id: "task-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7),
        userId: "user-default",
        projectId: data.projectId || "proj-inbox",
        title: data.title.trim(),
        description: data.description || "",
        isCompleted: false,
        priority: data.priority ?? 4,
        dueDate: firstMatchingDate(recurrence, requestedDate),
        dueTime: data.wholeDay ? undefined : data.dueTime,
        wholeDay: data.wholeDay || undefined,
        durationMinutes: data.durationMinutes || 25,
        actualMinutesSpent: 0,
        subtasks: data.subtasks || [],
        reminderAt: data.reminderAt,
        recurrence,
        createdAt: new Date().toISOString(),
      };

      setTasks((prev) => [newTask, ...prev]);
      logActivity("CREATED", newTask.title, newTask.id);
      return newTask;
    },
    [logActivity]
  );

  const batchAddTasks = useCallback(
    (
      newTasks: Array<{
        title: string;
        durationMinutes?: number;
        dueDate?: string;
        priority?: Priority;
        projectId?: string;
      }>
    ) => {
      const createdList: Task[] = newTasks.map((t) => ({
        id: "task-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7),
        userId: "user-default",
        projectId: t.projectId || "proj-inbox",
        title: t.title.trim(),
        description: "Generated from Ramble Voice Brain Dump",
        isCompleted: false,
        priority: t.priority ?? 3,
        dueDate: t.dueDate || getFormattedDate(0),
        durationMinutes: t.durationMinutes || 25,
        actualMinutesSpent: 0,
        subtasks: [],
        createdAt: new Date().toISOString(),
      }));

      setTasks((prev) => [...createdList, ...prev]);
      createdList.forEach((t) => logActivity("CREATED", t.title, t.id));
    },
    [logActivity]
  );

  const updateTask = useCallback((id: string, updates: Partial<Task>) => {
    setTasks((prev) =>
      prev.map((task) => (task.id === id ? { ...task, ...updates } : task))
    );
  }, []);

  const deleteTask = useCallback(
    (id: string) => {
      const target = latest.current.tasks.find((t) => t.id === id);
      setTasks((prev) => prev.filter((t) => t.id !== id));
      if (target) {
        logActivity("DELETED", target.title, id);
        showUndoToast(`Deleted "${target.title}"`, () => {
          setTasks((prev) => (prev.some((t) => t.id === target.id) ? prev : [target, ...prev]));
        });
      }
    },
    [logActivity, showUndoToast]
  );

  /**
   * Shared completion logic. Completing a recurring task spawns its next occurrence;
   * un-completing it removes that occurrence again (if it is still untouched).
   */
  const applyCompletion = useCallback(
    (id: string, done: boolean, status: TaskStatus) => {
      const task = latest.current.tasks.find((t) => t.id === id);
      if (!task) return;
      const changed = done !== task.isCompleted;

      let spawned: Task | undefined;
      let removeId: string | undefined;

      let linkId: string | undefined;
      if (changed && done && task.recurrence) {
        const today = getFormattedDate(0);
        // Older tasks get the series' day of the month now, so the 31st stays the 31st.
        const rule = withMonthDay(task.recurrence, task.dueDate);
        let next = nextOccurrence(rule, task.dueDate || today);
        // Completed late? Skip occurrences that are already in the past.
        for (let i = 0; next && next < today && i < 1000; i++) {
          next = nextOccurrence(rule, next);
        }
        // The next one's id comes from the series and its date, so completing the same task on two
        // devices before they sync makes one next task, not two.
        const nextId = next ? nextOccurrenceId(task.id, next) : undefined;
        if (nextId && latest.current.tasks.some((t) => t.id === nextId)) {
          linkId = nextId;
        } else if (next && nextId) {
          spawned = {
            ...task,
            id: nextId,
            recurrence: rule,
            isCompleted: false,
            status: "todo",
            completedAt: undefined,
            actualMinutesSpent: 0,
            dueDate: next,
            reminderAt: undefined,
            recurrenceNextId: undefined,
            subtasks: task.subtasks.map((s) => ({ ...s, id: newId("sub"), isCompleted: false })),
            createdAt: new Date().toISOString(),
          };
        }
      }

      if (changed && !done && task.recurrenceNextId) {
        const nextTask = latest.current.tasks.find((t) => t.id === task.recurrenceNextId);
        if (nextTask && !nextTask.isCompleted && nextTask.actualMinutesSpent === 0) removeId = nextTask.id;
      }

      setTasks((prev) => {
        let list = prev.map((t) =>
          t.id === id
            ? {
                ...t,
                status,
                isCompleted: done,
                completedAt: done ? t.completedAt || new Date().toISOString() : undefined,
                recurrenceNextId: spawned ? spawned.id : linkId ? linkId : removeId ? undefined : t.recurrenceNextId,
              }
            : t
        );
        if (removeId) list = list.filter((t) => t.id !== removeId);
        if (spawned) list = [spawned, ...list];
        return list;
      });

      if (changed) logActivity(done ? "COMPLETED" : "UNCOMPLETED", task.title, task.id);
    },
    [logActivity]
  );

  const toggleTaskComplete = useCallback(
    (id: string) => {
      const task = latest.current.tasks.find((t) => t.id === id);
      if (!task) return;
      const done = !task.isCompleted;
      applyCompletion(id, done, done ? "done" : "todo");
      if (done) {
        showUndoToast(`Completed "${task.title}"`, () => {
          applyCompletion(id, false, "todo");
        });
      }
    },
    [applyCompletion, showUndoToast]
  );

  /** Skip this occurrence of a recurring task: move it to its next date without completing it. */
  const skipOccurrence = useCallback(
    (id: string) => {
      const task = latest.current.tasks.find((t) => t.id === id);
      if (!task || !task.recurrence) return;
      const next = nextOccurrence(task.recurrence, task.dueDate || getFormattedDate(0));
      if (!next) {
        // Series has ended: nothing left to skip to
        return;
      }
      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, dueDate: next } : t)));
      logActivity("RESCHEDULED", task.title, id, { prevDueDate: task.dueDate, newDueDate: next, note: "Skipped occurrence" });
    },
    [logActivity]
  );

  const rescheduleOverdueTasks = useCallback(
    (targetDate: string) => {
      const overdue = latest.current.tasks.filter((t) => !t.isCompleted && isDateOverdue(t.dueDate));
      const ids = new Set(overdue.map((t) => t.id));
      setTasks((prev) => prev.map((t) => (ids.has(t.id) ? { ...t, dueDate: targetDate } : t)));
      overdue.forEach((t) =>
        logActivity("RESCHEDULED", t.title, t.id, { prevDueDate: t.dueDate, newDueDate: targetDate })
      );
    },
    [logActivity]
  );

  const addSubtask = useCallback((taskId: string, title: string) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id === taskId) {
          const newSub: Subtask = {
            id: "sub-" + Date.now(),
            title: title.trim(),
            isCompleted: false,
          };
          return { ...t, subtasks: [...t.subtasks, newSub] };
        }
        return t;
      })
    );
  }, []);

  const toggleSubtask = useCallback((taskId: string, subtaskId: string) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id === taskId) {
          return {
            ...t,
            subtasks: t.subtasks.map((s) =>
              s.id === subtaskId ? { ...s, isCompleted: !s.isCompleted } : s
            ),
          };
        }
        return t;
      })
    );
  }, []);

  const deleteSubtask = useCallback((taskId: string, subtaskId: string) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id === taskId) {
          return {
            ...t,
            subtasks: t.subtasks.filter((s) => s.id !== subtaskId),
          };
        }
        return t;
      })
    );
  }, []);

  const setTaskStatus = useCallback(
    (taskId: string, status: TaskStatus) => {
      applyCompletion(taskId, status === "done", status);
    },
    [applyCompletion]
  );

  const setTaskProperty = useCallback((taskId: string, propId: string, value: PropertyValue) => {
    setTasks((prev) =>
      prev.map((task) =>
        task.id === taskId
          ? { ...task, properties: { ...(task.properties || {}), [propId]: value } }
          : task
      )
    );
  }, []);

  const addPage = useCallback((parentId?: string): Page => {
    const now = new Date().toISOString();
    const page: Page = {
      id: newId("page"),
      title: "",
      icon: "\u{1F4C4}",
      parentId,
      isFavorite: false,
      blocks: [newBlock("paragraph")],
      createdAt: now,
      updatedAt: now,
    };
    setPages((prev) => [...prev, page]);
    setActivePageId(page.id);
    setActiveTab("page");
    setSidebarOpen(false);
    return page;
  }, []);

  const updatePage = useCallback((id: string, updates: Partial<Page>) => {
    setPages((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, ...updates, updatedAt: new Date().toISOString() } : p
      )
    );
  }, []);

  const deletePage = useCallback((id: string) => {
    setPages((prev) => {
      const doomed = new Set<string>([id]);
      let grew = true;
      while (grew) {
        grew = false;
        prev.forEach((p) => {
          if (p.parentId && doomed.has(p.parentId) && !doomed.has(p.id)) {
            doomed.add(p.id);
            grew = true;
          }
        });
      }
      return prev.filter((p) => !doomed.has(p.id));
    });
    setActivePageId((cur) => (cur === id ? null : cur));
    setActiveTab((cur) => (cur === "page" ? "today" : cur));
  }, []);

  const openPage = useCallback((id: string) => {
    setActivePageId(id);
    setActiveTab("page");
    setSidebarOpen(false);
  }, []);

  const togglePageFavorite = useCallback((id: string) => {
    setPages((prev) => prev.map((p) => (p.id === id ? { ...p, isFavorite: !p.isFavorite } : p)));
  }, []);

  const toggleProjectFavorite = useCallback((id: string) => {
    setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, isFavorite: !p.isFavorite } : p)));
  }, []);

  const addPropertyDef = useCallback(
    (name: string, type: PropertyDef["type"], options?: string[]): PropertyDef => {
      const def: PropertyDef = { id: newId("prop"), name: name.trim(), type, options };
      setPropertyDefs((prev) => [...prev, def]);
      return def;
    },
    []
  );

  const deletePropertyDef = useCallback((id: string) => {
    setPropertyDefs((prev) => prev.filter((d) => d.id !== id));
    setTasks((prev) =>
      prev.map((t) => {
        if (!t.properties || !(id in t.properties)) return t;
        const rest = { ...t.properties };
        delete rest[id];
        return { ...t, properties: rest };
      })
    );
  }, []);

  const addProject = useCallback(
    (name: string, color: string, targetWeeklyHours: number, extra?: Partial<Project>): Project => {
      const newProj: Project = {
        ...extra,
        id: "proj-" + Date.now(),
        userId: "user-default",
        name: name.trim(),
        color,
        isInbox: false,
        targetWeeklyHours,
        createdAt: new Date().toISOString(),
      };
      setProjects((prev) => [...prev, newProj]);
      return newProj;
    },
    []
  );

  const updateProject = useCallback((id: string, updates: Partial<Project>) => {
    setProjects((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...updates } : p))
    );
  }, []);

  const deleteProject = useCallback((id: string) => {
    setProjects((prev) => prev.filter((p) => p.id !== id || p.isInbox));
    // move tasks from deleted project to inbox
    setTasks((prev) =>
      prev.map((t) => (t.projectId === id ? { ...t, projectId: "proj-inbox" } : t))
    );
  }, []);

  // Focus Session management
  const startFocusSession = useCallback(
    (taskId: string) => {
      const task = tasks.find((t) => t.id === taskId);
      if (!task) return;
      setFocusMinimized(false);
      setFocusSession(
        startSession(
          { taskId: task.id, taskTitle: task.title, projectId: task.projectId },
          task.durationMinutes || 25,
          Date.now()
        )
      );
    },
    [tasks]
  );

  const pauseFocusSession = useCallback(() => {
    const now = Date.now();
    setFocusSession((prev) => prev && pauseSession(prev, now));
  }, []);

  const resumeFocusSession = useCallback(() => {
    const now = Date.now();
    setFocusSession((prev) => prev && resumeSession(prev, now));
  }, []);

  const extendFocusSession = useCallback((minutes: number) => {
    const now = Date.now();
    setFocusSession((prev) => prev && extendSession(prev, minutes, now));
  }, []);

  const startBreakSession = useCallback((minutes = 5) => {
    setFocusSession(
      startSession(
        { taskId: "break-session", taskTitle: "Recharge Break", projectId: "proj-inbox" },
        minutes,
        Date.now()
      )
    );
  }, []);

  const stopFocusSession = useCallback(
    (markTaskComplete = false) => {
      if (!focusSession) return;
      const { taskId, taskTitle } = focusSession;
      const { elapsedSeconds } = liveSession(focusSession, Date.now());
      const minutesSpent = Math.max(1, Math.round(elapsedSeconds / 60));

      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId ? { ...t, actualMinutesSpent: (t.actualMinutesSpent || 0) + minutesSpent } : t
        )
      );
      logActivity("FOCUS_SESSION", taskTitle, taskId, {
        minutesSpent,
        note: markTaskComplete ? "Task completed during focus" : "Focus sprint completed",
      });
      // The same path as the checkbox, so a repeating task gets its next occurrence.
      if (markTaskComplete) applyCompletion(taskId, true, "done");

      setFocusSession(null);
      setFocusMinimized(false);
    },
    [focusSession, logActivity, applyCompletion]
  );

  const resetAllData = useCallback(() => {
    const res = StorageService.resetAll();
    setTasks({ synced: res.tasks });
    setProjects({ synced: res.projects });
    setActivityLogs(res.logs);
    setPages({ synced: res.pages });
    setFocusSession(null);
    setPropertyDefs(res.properties);
    setActivePageId(null);
  }, []);

  const exportBackup = useCallback(() => {
    return StorageService.exportBackup();
  }, []);

  const exportCsvBackup = useCallback(() => {
    return StorageService.exportTasksCsv();
  }, []);

  const dismissReminder = useCallback((taskId: string) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, reminderAt: undefined } : t))
    );
    setActiveReminderTask((cur) => (cur?.id === taskId ? null : cur));
  }, []);

  const snoozeReminder = useCallback((taskId: string, minutes: number) => {
    const nextIso = new Date(Date.now() + minutes * 60_000).toISOString();
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, reminderAt: nextIso } : t))
    );
    setActiveReminderTask((cur) => (cur?.id === taskId ? null : cur));
  }, []);

  // Poll for due task reminders every 15s
  useEffect(() => {
    if (!isLoaded) return;
    const checkReminders = () => {
      const nowMs = Date.now();
      const due = latest.current.tasks.find((t) => {
        if (t.isCompleted || !t.reminderAt) return false;
        const ms = new Date(t.reminderAt).getTime();
        return !Number.isNaN(ms) && ms <= nowMs;
      });
      setActiveReminderTask(due || null);

      if (due && typeof window !== "undefined" && "Notification" in window) {
        const key = `${due.id}:${due.reminderAt}`;
        if (Notification.permission === "granted" && !notifiedRemindersRef.current.has(key)) {
          notifiedRemindersRef.current.add(key);
          try {
            new Notification("FlowState Reminder", { body: due.title });
          } catch {
            // ignore notification errors in restricted contexts
          }
        }
      }
    };

    const frame = window.requestAnimationFrame(checkReminders);
    const timer = window.setInterval(checkReminders, 15_000);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(timer);
    };
  }, [isLoaded, tasks]);

  const importBackup = useCallback((json: string) => {
    const ok = StorageService.importBackup(json);
    if (ok) {
      setTasks(StorageService.getTasks());
      setProjects(StorageService.getProjects());
      setActivityLogs(StorageService.getActivityLogs());
      setPages(StorageService.getPages());
      setPropertyDefs(StorageService.getProperties());
      return true;
    }
    return false;
  }, []);

  const signIn = auth.signIn;
  const signUp = auth.signUp;
  const signOut = auth.signOut;
  const authOpen = !user && !auth.offlineMode;
  const { requestSignIn } = auth;
  const setAuthOpen = useCallback(
    (open: boolean) => {
      if (open) requestSignIn();
    },
    [requestSignIn]
  );

  // Before sign-out: upload pending edits, then clear this account's tasks from the device.
  useEffect(
    () =>
      registerSignOutHandler({
        upload: async () => {
          if (pushTimer.current) window.clearTimeout(pushTimer.current);
          // Saving to the device waits a moment after each edit; the unsynced check reads it now.
          const s = latest.current;
          StorageService.saveTasks(s.tasks);
          StorageService.saveProjects(s.projects);
          StorageService.savePages(s.pages);
          StorageService.saveProperties(s.propertyDefs);
          StorageService.saveActivityLogs(s.activityLogs);
          if (!dirtyRef.current) return;
          await flushToCloud();
          if (dirtyRef.current) throw new Error("Tasks are not uploaded yet");
        },
        clear: () => {
          setCloudUserId(null);
          resetCloudSnapshots();
          dirtyRef.current = false;
          resetAllData();
          setSyncStatus("off");
        },
      }),
    [registerSignOutHandler, flushToCloud, resetAllData]
  );

  const openTaskDetail = useCallback((id: string) => {
    setSelectedTaskIdForDetail(id);
  }, []);

  const closeTaskDetail = useCallback(() => {
    setSelectedTaskIdForDetail(null);
  }, []);

  const value = useMemo(
    () => ({
      tasks,
      projects,
      activityLogs,
      pages,
      propertyDefs,
      activePageId,
      openPage,
      sidebarOpen,
      setSidebarOpen,
      cloudConfigured,
      user,
      authReady,
      syncStatus: !user
        ? "off"
        : !sessionLive || (!cloudReady && !online)
          ? "offline"
          : !cloudReady && syncStatus !== "error" && syncStatus !== "offline"
            ? "syncing"
            : syncStatus,
      syncError,
      authOpen,
      setAuthOpen,
      signIn,
      signUp,
      signOut,
      syncNow,
      addPage,
      updatePage,
      deletePage,
      togglePageFavorite,
      toggleProjectFavorite,
      addPropertyDef,
      deletePropertyDef,
      setTaskProperty,
      setTaskStatus,
      activeTab,
      setActiveTab,
      viewMode,
      setViewMode,
      activeFilter,
      setActiveFilter,
      searchOpen,
      setSearchOpen,
      settingsOpen,
      setSettingsOpen,
      addTaskOpen,
      setAddTaskOpen,
      addTaskPrefill,
      openAddTaskWithPrefill,
      rambleOpen,
      setRambleOpen,
      rescheduleModalOpen,
      setRescheduleModalOpen,
      selectedTaskIdForDetail,
      openTaskDetail,
      closeTaskDetail,
      focusSession,
      focusMinimized,
      setFocusMinimized,
      startFocusSession,
      pauseFocusSession,
      resumeFocusSession,
      extendFocusSession,
      startBreakSession,
      stopFocusSession,
      undoToast,
      dismissUndoToast,
      activeReminderTask,
      snoozeReminder,
      dismissReminder,
      addTask,
      batchAddTasks,
      updateTask,
      deleteTask,
      toggleTaskComplete,
      skipOccurrence,
      rescheduleOverdueTasks,
      addSubtask,
      toggleSubtask,
      deleteSubtask,
      addProject,
      updateProject,
      deleteProject,
      resetAllData,
      exportBackup,
      exportCsvBackup,
      importBackup,
    }),
    [
      tasks,
      projects,
      activityLogs,
      pages,
      propertyDefs,
      activePageId,
      openPage,
      sidebarOpen,
      cloudConfigured,
      user,
      sessionLive,
      online,
      authReady,
      cloudReady,
      syncStatus,
      syncError,
      authOpen,
      setAuthOpen,
      signIn,
      signUp,
      signOut,
      syncNow,
      addPage,
      updatePage,
      deletePage,
      togglePageFavorite,
      toggleProjectFavorite,
      addPropertyDef,
      deletePropertyDef,
      setTaskProperty,
      setTaskStatus,
      activeTab,
      viewMode,
      activeFilter,
      searchOpen,
      settingsOpen,
      addTaskOpen,
      setAddTaskOpen,
      addTaskPrefill,
      openAddTaskWithPrefill,
      rambleOpen,
      rescheduleModalOpen,
      selectedTaskIdForDetail,
      focusSession,
      focusMinimized,
      openTaskDetail,
      closeTaskDetail,
      startFocusSession,
      pauseFocusSession,
      resumeFocusSession,
      extendFocusSession,
      startBreakSession,
      stopFocusSession,
      undoToast,
      dismissUndoToast,
      activeReminderTask,
      snoozeReminder,
      dismissReminder,
      addTask,
      batchAddTasks,
      updateTask,
      deleteTask,
      toggleTaskComplete,
      skipOccurrence,
      rescheduleOverdueTasks,
      addSubtask,
      toggleSubtask,
      deleteSubtask,
      addProject,
      updateProject,
      deleteProject,
      resetAllData,
      exportBackup,
      exportCsvBackup,
      importBackup,
    ]
  );

  return (
    <FlowStateContext.Provider value={value}>{children}</FlowStateContext.Provider>
  );
}

export function useFlowState() {
  const context = useContext(FlowStateContext);
  if (!context) {
    throw new Error("useFlowState must be used within a FlowStateProvider");
  }
  return context;
}

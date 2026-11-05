"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from "react";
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
} from "@/types/flowstate";
import {
  StorageService,
  DEFAULT_PROJECTS,
  DEFAULT_TASKS,
  DEFAULT_LOGS,
  getFormattedDate,
  isDateOverdue,
  isDateToday,
} from "@/lib/storage";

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
  addTaskOpen: boolean;
  setAddTaskOpen: (open: boolean) => void;
  rambleOpen: boolean;
  setRambleOpen: (open: boolean) => void;
  rescheduleModalOpen: boolean;
  setRescheduleModalOpen: (open: boolean) => void;
  selectedTaskIdForDetail: string | null;
  openTaskDetail: (id: string) => void;
  closeTaskDetail: () => void;
  focusSession: FocusSessionState | null;
  startFocusSession: (taskId: string) => void;
  pauseFocusSession: () => void;
  resumeFocusSession: () => void;
  stopFocusSession: (markTaskComplete?: boolean) => void;
  // CRUD
  addTask: (data: {
    title: string;
    description?: string;
    projectId?: string;
    priority?: Priority;
    dueDate?: string;
    dueTime?: string;
    durationMinutes?: number;
    subtasks?: Subtask[];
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
  rescheduleOverdueTasks: (targetDate: string) => void;
  addSubtask: (taskId: string, title: string) => void;
  toggleSubtask: (taskId: string, subtaskId: string) => void;
  deleteSubtask: (taskId: string, subtaskId: string) => void;
  addProject: (name: string, color: string, targetWeeklyHours: number) => Project;
  updateProject: (id: string, updates: Partial<Project>) => void;
  deleteProject: (id: string) => void;
  resetAllData: () => void;
  exportBackup: () => string;
  importBackup: (json: string) => boolean;
}

const FlowStateContext = createContext<FlowStateContextType | null>(null);

export function FlowStateProvider({ children }: { children: React.ReactNode }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>(DEFAULT_PROJECTS);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>(DEFAULT_LOGS);
  const [isLoaded, setIsLoaded] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>("today");
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [activeFilter, setActiveFilter] = useState<SmartFilterType>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [addTaskOpen, setAddTaskOpen] = useState(false);
  const [rambleOpen, setRambleOpen] = useState(false);
  const [rescheduleModalOpen, setRescheduleModalOpen] = useState(false);
  const [selectedTaskIdForDetail, setSelectedTaskIdForDetail] = useState<string | null>(null);

  // Focus Timer state
  const [focusSession, setFocusSession] = useState<FocusSessionState | null>(null);

  // Initialize from storage on mount
  useEffect(() => {
    const loadedProjects = StorageService.getProjects();
    const loadedTasks = StorageService.getTasks();
    const loadedLogs = StorageService.getActivityLogs();

    setProjects(loadedProjects);
    setTasks(loadedTasks);
    setActivityLogs(loadedLogs);
    setIsLoaded(true);
  }, []);

  // Sync tasks changes to storage
  useEffect(() => {
    if (isLoaded) {
      StorageService.saveTasks(tasks);
    }
  }, [tasks, isLoaded]);

  // Sync projects changes to storage
  useEffect(() => {
    if (isLoaded) {
      StorageService.saveProjects(projects);
    }
  }, [projects, isLoaded]);

  // Sync logs changes to storage
  useEffect(() => {
    if (isLoaded) {
      StorageService.saveActivityLogs(activityLogs);
    }
  }, [activityLogs, isLoaded]);

  // Focus countdown timer interval
  useEffect(() => {
    if (!focusSession || !focusSession.isRunning || focusSession.isPaused) return;

    const interval = setInterval(() => {
      setFocusSession((prev) => {
        if (!prev) return null;
        if (prev.remainingSeconds <= 1) {
          // Timer finished
          clearInterval(interval);
          return {
            ...prev,
            remainingSeconds: 0,
            elapsedSeconds: prev.elapsedSeconds + 1,
            isRunning: false,
            isPaused: false,
          };
        }
        return {
          ...prev,
          remainingSeconds: prev.remainingSeconds - 1,
          elapsedSeconds: prev.elapsedSeconds + 1,
        };
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [focusSession?.isRunning, focusSession?.isPaused]);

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
      durationMinutes?: number;
      subtasks?: Subtask[];
    }): Task => {
      const newTask: Task = {
        id: "task-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7),
        userId: "user-default",
        projectId: data.projectId || "proj-inbox",
        title: data.title.trim(),
        description: data.description || "",
        isCompleted: false,
        priority: data.priority ?? 4,
        dueDate: data.dueDate || getFormattedDate(0),
        dueTime: data.dueTime,
        durationMinutes: data.durationMinutes || 25,
        actualMinutesSpent: 0,
        subtasks: data.subtasks || [],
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
      const target = tasks.find((t) => t.id === id);
      setTasks((prev) => prev.filter((t) => t.id !== id));
      if (target) {
        logActivity("DELETED", target.title, id);
      }
    },
    [tasks, logActivity]
  );

  const toggleTaskComplete = useCallback(
    (id: string) => {
      setTasks((prev) =>
        prev.map((task) => {
          if (task.id === id) {
            const willBeCompleted = !task.isCompleted;
            logActivity(
              willBeCompleted ? "COMPLETED" : "UNCOMPLETED",
              task.title,
              task.id
            );
            return {
              ...task,
              isCompleted: willBeCompleted,
              completedAt: willBeCompleted ? new Date().toISOString() : undefined,
            };
          }
          return task;
        })
      );
    },
    [logActivity]
  );

  const rescheduleOverdueTasks = useCallback(
    (targetDate: string) => {
      setTasks((prev) =>
        prev.map((task) => {
          if (!task.isCompleted && isDateOverdue(task.dueDate)) {
            logActivity("RESCHEDULED", task.title, task.id, {
              prevDueDate: task.dueDate,
              newDueDate: targetDate,
            });
            return {
              ...task,
              dueDate: targetDate,
            };
          }
          return task;
        })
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

  const addProject = useCallback(
    (name: string, color: string, targetWeeklyHours: number): Project => {
      const newProj: Project = {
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
      const duration = task.durationMinutes || 25;
      setFocusSession({
        taskId: task.id,
        taskTitle: task.title,
        projectId: task.projectId,
        targetDurationMinutes: duration,
        remainingSeconds: duration * 60,
        isRunning: true,
        isPaused: false,
        elapsedSeconds: 0,
      });
    },
    [tasks]
  );

  const pauseFocusSession = useCallback(() => {
    setFocusSession((prev) => (prev ? { ...prev, isPaused: true } : null));
  }, []);

  const resumeFocusSession = useCallback(() => {
    setFocusSession((prev) => (prev ? { ...prev, isPaused: false } : null));
  }, []);

  const stopFocusSession = useCallback(
    (markTaskComplete = false) => {
      if (!focusSession) return;
      const minutesSpent = Math.max(1, Math.round(focusSession.elapsedSeconds / 60));

      // update task
      setTasks((prev) =>
        prev.map((t) => {
          if (t.id === focusSession.taskId) {
            return {
              ...t,
              actualMinutesSpent: (t.actualMinutesSpent || 0) + minutesSpent,
              isCompleted: markTaskComplete ? true : t.isCompleted,
              completedAt: markTaskComplete ? new Date().toISOString() : t.completedAt,
            };
          }
          return t;
        })
      );

      logActivity("FOCUS_SESSION", focusSession.taskTitle, focusSession.taskId, {
        minutesSpent,
        note: markTaskComplete ? "Task completed during focus" : "Focus sprint completed",
      });

      if (markTaskComplete) {
        logActivity("COMPLETED", focusSession.taskTitle, focusSession.taskId);
      }

      setFocusSession(null);
    },
    [focusSession, logActivity]
  );

  const resetAllData = useCallback(() => {
    const res = StorageService.resetAll();
    setTasks(res.tasks);
    setProjects(res.projects);
    setActivityLogs(res.logs);
  }, []);

  const exportBackup = useCallback(() => {
    return StorageService.exportBackup();
  }, []);

  const importBackup = useCallback((json: string) => {
    const ok = StorageService.importBackup(json);
    if (ok) {
      setTasks(StorageService.getTasks());
      setProjects(StorageService.getProjects());
      setActivityLogs(StorageService.getActivityLogs());
      return true;
    }
    return false;
  }, []);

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
      activeTab,
      setActiveTab,
      viewMode,
      setViewMode,
      activeFilter,
      setActiveFilter,
      searchOpen,
      setSearchOpen,
      addTaskOpen,
      setAddTaskOpen,
      rambleOpen,
      setRambleOpen,
      rescheduleModalOpen,
      setRescheduleModalOpen,
      selectedTaskIdForDetail,
      openTaskDetail,
      closeTaskDetail,
      focusSession,
      startFocusSession,
      pauseFocusSession,
      resumeFocusSession,
      stopFocusSession,
      addTask,
      batchAddTasks,
      updateTask,
      deleteTask,
      toggleTaskComplete,
      rescheduleOverdueTasks,
      addSubtask,
      toggleSubtask,
      deleteSubtask,
      addProject,
      updateProject,
      deleteProject,
      resetAllData,
      exportBackup,
      importBackup,
    }),
    [
      tasks,
      projects,
      activityLogs,
      activeTab,
      viewMode,
      activeFilter,
      searchOpen,
      addTaskOpen,
      rambleOpen,
      rescheduleModalOpen,
      selectedTaskIdForDetail,
      focusSession,
      openTaskDetail,
      closeTaskDetail,
      startFocusSession,
      pauseFocusSession,
      resumeFocusSession,
      stopFocusSession,
      addTask,
      batchAddTasks,
      updateTask,
      deleteTask,
      toggleTaskComplete,
      rescheduleOverdueTasks,
      addSubtask,
      toggleSubtask,
      deleteSubtask,
      addProject,
      updateProject,
      deleteProject,
      resetAllData,
      exportBackup,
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

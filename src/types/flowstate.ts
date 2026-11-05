export type Priority = 1 | 2 | 3 | 4; // 1: Highest (Red), 2: High (Amber), 3: Medium (Blue), 4: Normal (Gray)

export interface Subtask {
  id: string;
  title: string;
  isCompleted: boolean;
}

export interface Task {
  id: string;
  userId: string;
  projectId: string;
  title: string;
  description?: string;
  isCompleted: boolean;
  priority: Priority;
  dueDate?: string; // YYYY-MM-DD
  dueTime?: string; // HH:mm
  durationMinutes: number; // default 25
  actualMinutesSpent: number; // accumulated time
  subtasks: Subtask[];
  reminderAt?: string; // ISO string
  createdAt: string; // ISO string
  completedAt?: string; // ISO string
}

export interface Project {
  id: string;
  userId: string;
  name: string;
  color: string; // Hex code, e.g. #E44332, #3B82F6, etc.
  isInbox: boolean;
  targetWeeklyHours: number;
  createdAt: string;
}

export type ActivityActionType =
  | "CREATED"
  | "COMPLETED"
  | "UNCOMPLETED"
  | "RESCHEDULED"
  | "FOCUS_SESSION"
  | "DELETED";

export interface ActivityLog {
  id: string;
  userId: string;
  taskId?: string;
  taskTitle: string;
  actionType: ActivityActionType;
  metadata?: {
    minutesSpent?: number;
    prevDueDate?: string;
    newDueDate?: string;
    note?: string;
  };
  createdAt: string;
}

export interface RambleSession {
  id: string;
  userId: string;
  rawTranscript: string;
  extractedTasks: Array<{
    title: string;
    durationMinutes: number;
    dueDate?: string;
    priority?: Priority;
  }>;
  createdAt: string;
}

export interface FocusSessionState {
  taskId: string;
  taskTitle: string;
  projectId: string;
  targetDurationMinutes: number;
  remainingSeconds: number;
  isRunning: boolean;
  isPaused: boolean;
  elapsedSeconds: number;
}

export type ViewMode = "list" | "calendar";
export type NavTab = "today" | "upcoming" | "browse";

export type SmartFilterType =
  | "all"
  | "p1"
  | "quick-wins"
  | "deep-work"
  | "completed";

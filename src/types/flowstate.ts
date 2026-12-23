export type Priority = 1 | 2 | 3 | 4; // 1: Highest (Red), 2: High (Amber), 3: Medium (Blue), 4: Normal (Gray)

export interface Subtask {
  id: string;
  title: string;
  isCompleted: boolean;
}

export type TaskStatus = "todo" | "in-progress" | "done";

export type PropertyType = "text" | "number" | "select" | "date" | "checkbox";

export interface PropertyDef {
  id: string;
  name: string;
  type: PropertyType;
  options?: string[]; // for "select"
}

export type PropertyValue = string | number | boolean | null;

export type BlockType =
  | "paragraph"
  | "h1"
  | "h2"
  | "h3"
  | "bullet"
  | "numbered"
  | "todo"
  | "quote"
  | "code"
  | "callout"
  | "divider";

export interface Block {
  id: string;
  type: BlockType;
  text: string;
  checked?: boolean; // for "todo"
}

export interface Page {
  id: string;
  title: string;
  icon: string; // emoji
  parentId?: string; // nested pages
  isFavorite: boolean;
  blocks: Block[];
  createdAt: string;
  updatedAt: string;
}

export type RecurrenceFreq = "daily" | "weekly" | "monthly" | "yearly";

export interface Recurrence {
  freq: RecurrenceFreq;
  interval: number; // every N days/weeks/months/years (>= 1)
  weekdays?: number[]; // weekly only: 0 = Sunday ... 6 = Saturday
  endDate?: string; // YYYY-MM-DD, last date an occurrence may fall on
  monthDay?: number; // monthly/yearly: the day of the month the series is on (31 stays 31 after a short month)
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
  wholeDay?: boolean; // fills its due date (e.g. support duty 8 AM to 10 PM); such a task has no dueTime
  durationMinutes: number; // default 25
  actualMinutesSpent: number; // accumulated time
  subtasks: Subtask[];
  reminderAt?: string; // ISO string
  status?: TaskStatus; // Notion-style status (derived from isCompleted when missing)
  tags?: string[];
  properties?: Record<string, PropertyValue>; // keyed by PropertyDef.id
  blocks?: Block[]; // rich notes
  recurrence?: Recurrence; // repeat rule; completing the task spawns the next occurrence
  recurrenceNextId?: string; // id of the occurrence spawned when this one was completed
  createdAt: string; // ISO string
  updatedAt?: string; // ISO string; last edit, so the newer of two devices' edits wins
  completedAt?: string; // ISO string
  telegramReminders?: boolean; // Telegram due-date reminders for this one task, outside a Telegram project
  telegramMuted?: boolean; // "Turn off reminders" for this task (Telegram bot); the project's reminders stay on
  telegramSnoozedUntil?: string; // YYYY-MM-DD; Telegram bot "Snooze 1 day": no digest mention before this date
}

export interface Project {
  id: string;
  userId: string;
  name: string;
  color: string; // Hex code, e.g. #E44332, #3B82F6, etc.
  isInbox: boolean;
  targetWeeklyHours: number;
  icon?: string; // emoji
  isFavorite?: boolean;
  telegramReminders?: boolean; // send Telegram reminders for this project's due dates (see supabase/telegram_reminders.sql)
  createdAt: string;
  updatedAt?: string; // last edit, like Task.updatedAt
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
  endsAt?: number; // while running: when it reaches zero (ms since 1970), see lib/focusTimer.ts
}

export type ViewMode = "list" | "calendar";
export type NavTab = "today" | "upcoming" | "browse" | "database" | "page";

export type SmartFilterType =
  | "all"
  | "p1"
  | "quick-wins"
  | "deep-work"
  | "completed";


export type DatabaseViewType = "list" | "board" | "table" | "calendar";

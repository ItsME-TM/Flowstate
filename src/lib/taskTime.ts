import type { Task } from "@/types/flowstate";

/** Length choices offered when a task gets a time (minutes). */
export const TASK_LENGTHS = [15, 25, 45, 60] as const;

/** "HH:mm" -> minutes after midnight, or null when there is no valid time. */
export function timeToMinutes(time?: string): number | null {
  if (!time) return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(time);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Minutes after midnight -> "HH:mm" (clamped to the same day). */
export function minutesToTime(total: number): string {
  const t = Math.max(0, Math.min(23 * 60 + 59, Math.round(total)));
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/** "HH:mm" -> "9:30 AM". */
export function formatTime12(time?: string): string {
  const mins = timeToMinutes(time);
  if (mins === null) return "";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const suffix = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** 25 -> "25m", 60 -> "1h", 95 -> "1h 35m". */
export function formatLength(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
}

export function taskLength(task: Pick<Task, "durationMinutes">): number {
  return task.durationMinutes && task.durationMinutes > 0 ? task.durationMinutes : 25;
}

/** "Whole day" for a task that fills its day, else its time ("9:30 AM"), else "". */
export function taskTimeLabel(task: Pick<Task, "wholeDay" | "dueTime">): string {
  return task.wholeDay ? "Whole day" : formatTime12(task.dueTime);
}

/** Short tasks. A whole-day task never counts, whatever its focus length is. */
export function isQuickTask(task: Pick<Task, "wholeDay" | "durationMinutes">): boolean {
  return !task.wholeDay && taskLength(task) <= 15;
}

const WHOLE_DAY_PHRASE = /(?:\bfor\s+)?(?:\b(?:the|a)\s+)?\b(?:whole|full|all)[\s-]day(?![\w-])/i;
const CLOCK_RANGE =
  /(?:\bfrom\s+)?\b\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\b\.?)?\s*(?:to|until|till|-|–)\s*\d{1,2}(?::\d{2}(?:\s*[ap]\.?m\b\.?)?|\s*[ap]\.?m\b\.?)/i;
const CLOCK_TIME = /(?:\b(?:from|at)\s+)?\b(?:\d{1,2}(?::\d{2})?\s*[ap]\.?m\b\.?|(?:[01]?\d|2[0-3]):[0-5]\d\b)/i;

/**
 * Finds "whole day", "all day" or "full day" in typed text and takes it out. A whole-day task has
 * no time, so typed hours ("8am to 10pm") are taken out too. `forced` is for when the Whole day
 * switch is on and the words need not be there.
 */
export function takeWholeDay(text: string, forced = false): { text: string; wholeDay: boolean } {
  const wholeDay = forced || WHOLE_DAY_PHRASE.test(text);
  if (!wholeDay) return { text, wholeDay };
  const rest = text.replace(WHOLE_DAY_PHRASE, " ").replace(CLOCK_RANGE, " ").replace(CLOCK_TIME, " ");
  return { text: rest.replace(/\s{2,}/g, " ").trim(), wholeDay };
}

/**
 * Order for task lists: whole-day tasks first, then tasks with a time, earliest first; then tasks
 * with no time. Ties keep priority order (1 = highest).
 */
export function compareByTime(a: Task, b: Task): number {
  if (!!a.wholeDay !== !!b.wholeDay) return a.wholeDay ? -1 : 1;
  const ta = timeToMinutes(a.dueTime);
  const tb = timeToMinutes(b.dueTime);
  if (ta !== null && tb !== null && ta !== tb) return ta - tb;
  if (ta !== null && tb === null) return -1;
  if (ta === null && tb !== null) return 1;
  return (a.priority || 4) - (b.priority || 4);
}

/** Order across days: by date, then by time within the day. */
export function compareByDateAndTime(a: Task, b: Task): number {
  const da = a.dueDate || "9999-99-99";
  const db = b.dueDate || "9999-99-99";
  if (da !== db) return da < db ? -1 : 1;
  return compareByTime(a, b);
}

export interface TimedBlock {
  task: Task;
  start: number; // minutes after midnight
  end: number; // minutes after midnight
  lane: number; // 0-based column within its group of overlapping tasks
  lanes: number; // columns in that group
}

/**
 * Lays timed tasks out for a day view: tasks that overlap sit side by side.
 * `minLength` is the shortest block drawn, so very short tasks stay tappable.
 */
export function layoutTimedTasks(tasks: Task[], minLength = 20): TimedBlock[] {
  const items = tasks
    .map((task) => {
      const start = timeToMinutes(task.dueTime);
      if (start === null) return null;
      const end = Math.min(24 * 60, start + Math.max(taskLength(task), minLength));
      return { task, start, end, lane: 0, lanes: 1 };
    })
    .filter((x): x is TimedBlock => x !== null)
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const result: TimedBlock[] = [];
  let group: TimedBlock[] = [];
  let groupEnd = -1;
  let laneEnds: number[] = [];

  const closeGroup = () => {
    const lanes = Math.max(1, laneEnds.length);
    group.forEach((b) => result.push({ ...b, lanes }));
    group = [];
    laneEnds = [];
    groupEnd = -1;
  };

  for (const item of items) {
    if (group.length > 0 && item.start >= groupEnd) closeGroup();
    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(item.end);
    } else {
      laneEnds[lane] = item.end;
    }
    group.push({ ...item, lane });
    groupEnd = Math.max(groupEnd, item.end);
  }
  if (group.length > 0) closeGroup();
  return result;
}

/** yyyy-mm-dd for a local Date. */
export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** yyyy-mm-dd -> local Date at midnight. */
export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDays(key: string, days: number): string {
  const d = parseDateKey(key);
  d.setDate(d.getDate() + days);
  return dateKey(d);
}

/** The Monday of the week that holds `key`. */
export function weekStart(key: string): string {
  const d = parseDateKey(key);
  const offset = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - offset);
  return dateKey(d);
}

// Dates and placement for the Upcoming calendar (Month, Week, Day). Dates are YYYY-MM-DD in this
// device's time, like every due date in Flow State. Weeks start on Monday.
import type { Task } from "@/types/flowstate";
import { addDays, dateKey, parseDateKey, weekStart } from "./taskTime.ts";
import { nextOccurrence } from "./recurrence.ts";

export type CalendarMode = "list" | "month" | "week" | "day";

export const CALENDAR_MODES: CalendarMode[] = ["list", "month", "week", "day"];

export function isCalendarMode(value: unknown): value is CalendarMode {
  return value === "list" || value === "month" || value === "week" || value === "day";
}

/** The 42 days (6 weeks, Monday first) shown for the month that holds `key`. */
export function monthGrid(key: string): string[] {
  const d = parseDateKey(key);
  const first = dateKey(new Date(d.getFullYear(), d.getMonth(), 1));
  const start = weekStart(first);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** The first day shown by a view of `days` days that holds `key` (7 = its Monday, else `key`). */
export function rangeStart(key: string, days: number): string {
  return days === 7 ? weekStart(key) : key;
}

/** `days` dates from `start`. */
export function dayRange(start: string, days: number): string[] {
  return Array.from({ length: days }, (_, i) => addDays(start, i));
}

/** The date the arrows move to: a month, or `days` days, back (-1) or forward (+1). */
export function stepDate(key: string, mode: CalendarMode, days: number, direction: 1 | -1): string {
  if (mode === "month") {
    const d = parseDateKey(key);
    const target = new Date(d.getFullYear(), d.getMonth() + direction, 1);
    return dateKey(target);
  }
  return addDays(key, direction * Math.max(1, days));
}

/** "December 2026" or "Dec 21 – 27" style title for what the view shows. */
export function rangeTitle(dates: string[], mode: CalendarMode, focus: string): string {
  const fmt = (key: string, opts: Intl.DateTimeFormatOptions) => parseDateKey(key).toLocaleDateString("en-US", opts);
  if (mode === "month") return fmt(focus, { month: "long", year: "numeric" });
  if (dates.length <= 1) return fmt(dates[0] ?? focus, { weekday: "long", month: "short", day: "numeric" });
  const first = dates[0];
  const last = dates[dates.length - 1];
  const sameMonth = first.slice(0, 7) === last.slice(0, 7);
  return sameMonth
    ? `${fmt(first, { month: "short", day: "numeric" })} – ${parseDateKey(last).getDate()}`
    : `${fmt(first, { month: "short", day: "numeric" })} – ${fmt(last, { month: "short", day: "numeric" })}`;
}

/** A task as the calendar shows it: the task itself, or a coming repeat of it (read-only). */
export interface CalendarItem {
  task: Task;
  date: string;
  /** True for a future repeat that doesn't exist yet (it appears when the one before is done). */
  preview: boolean;
}

/**
 * The tasks on each date from `from` to `to` (inclusive), plus the coming repeats of open repeating
 * tasks inside that range (at most `maxRepeats` per task), so a weekly task shows every week.
 */
export function itemsByDate(tasks: Task[], from: string, to: string, maxRepeats = 60): Map<string, CalendarItem[]> {
  const map = new Map<string, CalendarItem[]>();
  const add = (item: CalendarItem) => {
    const list = map.get(item.date);
    if (list) list.push(item);
    else map.set(item.date, [item]);
  };
  for (const task of tasks) {
    if (!task.dueDate) continue;
    if (task.dueDate >= from && task.dueDate <= to) add({ task, date: task.dueDate, preview: false });
    // Repeats: only from an open task that hasn't spawned its next one yet.
    if (!task.recurrence || task.isCompleted || task.recurrenceNextId) continue;
    let next = nextOccurrence(task.recurrence, task.dueDate);
    for (let i = 0; next && next <= to && i < maxRepeats; i++) {
      if (next >= from) add({ task, date: next, preview: true });
      next = nextOccurrence(task.recurrence, next);
    }
  }
  return map;
}

/** Minutes after midnight for a point `offsetPx` down a day column, rounded to `step` minutes. */
export function minutesAt(offsetPx: number, hourPx: number, step = 15): number {
  const raw = (offsetPx / hourPx) * 60;
  const rounded = Math.round(raw / step) * step;
  return Math.max(0, Math.min(24 * 60 - step, rounded));
}

/** Keeps a moved task inside the day: it can't start later than its length allows. */
export function clampStart(start: number, length: number): number {
  return Math.max(0, Math.min(start, 24 * 60 - Math.max(15, Math.min(length, 24 * 60))));
}

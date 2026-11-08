import { Recurrence } from "@/types/flowstate";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const DAY_LABELS_SHORT = ["S", "M", "T", "W", "T", "F", "S"];
export const DAY_NAMES_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const WEEKDAYS = [1, 2, 3, 4, 5];

function parseDate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function fmt(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function sameDays(a: number[] | undefined, b: number[]): boolean {
  if (!a || a.length !== b.length) return false;
  const sa = [...a].sort();
  return [...b].sort().every((v, i) => v === sa[i]);
}

/** Add months, clamping to the last day of the target month (Jan 31 + 1 month = Feb 28/29). */
function addMonths(d: Date, months: number): Date {
  const day = d.getDate();
  const r = new Date(d.getFullYear(), d.getMonth() + months, 1);
  const last = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate();
  r.setDate(Math.min(day, last));
  return r;
}

/**
 * The next occurrence strictly after `fromDate` (YYYY-MM-DD).
 * Returns null when the rule has ended (past endDate).
 */
export function nextOccurrence(rule: Recurrence, fromDate: string): string | null {
  const from = parseDate(fromDate);
  const interval = Math.max(1, rule.interval || 1);
  let next: Date;

  switch (rule.freq) {
    case "daily":
      next = new Date(from.getFullYear(), from.getMonth(), from.getDate() + interval);
      break;
    case "weekly": {
      const days = rule.weekdays && rule.weekdays.length ? [...rule.weekdays].sort((a, b) => a - b) : [from.getDay()];
      const later = days.find((d) => d > from.getDay());
      if (later !== undefined) {
        // Another selected day still left in the current week
        next = new Date(from.getFullYear(), from.getMonth(), from.getDate() + (later - from.getDay()));
      } else {
        // Jump to the first selected day of the week `interval` weeks ahead (weeks start on Sunday)
        const startOfWeek = new Date(from.getFullYear(), from.getMonth(), from.getDate() - from.getDay());
        next = new Date(startOfWeek.getFullYear(), startOfWeek.getMonth(), startOfWeek.getDate() + interval * 7 + days[0]);
      }
      break;
    }
    case "monthly":
      next = addMonths(from, interval);
      break;
    default:
      next = addMonths(from, interval * 12);
  }

  const result = fmt(next);
  if (rule.endDate && result > rule.endDate) return null;
  return result;
}

/** Human readable summary, e.g. "Every Mon, Tue", "Every 2 weeks", "Every weekday". */
export function describeRecurrence(rule?: Recurrence): string {
  if (!rule) return "";
  const n = Math.max(1, rule.interval || 1);
  let text: string;
  switch (rule.freq) {
    case "daily":
      text = n === 1 ? "Every day" : `Every ${n} days`;
      break;
    case "weekly": {
      const days = rule.weekdays || [];
      if (n === 1 && sameDays(days, WEEKDAYS)) {
        text = "Every weekday";
      } else if (n === 1 && sameDays(days, [0, 6])) {
        text = "Every weekend";
      } else if (n === 1 && days.length === 7) {
        text = "Every day";
      } else if (days.length === 0) {
        text = n === 1 ? "Every week" : `Every ${n} weeks`;
      } else {
        const names = [...days].sort((a, b) => a - b).map((d) => (days.length === 1 ? DAY_NAMES[d] : DAY_NAMES_SHORT[d]));
        text = (n === 1 ? "Every " : `Every ${n} weeks on `) + names.join(", ");
      }
      break;
    }
    case "monthly":
      text = n === 1 ? "Every month" : `Every ${n} months`;
      break;
    default:
      text = n === 1 ? "Every year" : `Every ${n} years`;
  }
  return text;
}

export interface RecurrencePreset {
  id: string;
  label: string;
  rule: Recurrence | null;
}

export const RECURRENCE_PRESETS: RecurrencePreset[] = [
  { id: "none", label: "Never", rule: null },
  { id: "daily", label: "Daily", rule: { freq: "daily", interval: 1 } },
  { id: "weekdays", label: "Weekdays", rule: { freq: "weekly", interval: 1, weekdays: WEEKDAYS } },
  { id: "weekly", label: "Weekly", rule: { freq: "weekly", interval: 1 } },
  { id: "monthly", label: "Monthly", rule: { freq: "monthly", interval: 1 } },
  { id: "yearly", label: "Yearly", rule: { freq: "yearly", interval: 1 } },
];

/**
 * Make a rule consistent with the task's due date: a weekly rule with no days
 * repeats on the weekday of the due date.
 */
export function normalizeRecurrence(rule: Recurrence | undefined, dueDate: string): Recurrence | undefined {
  if (!rule) return undefined;
  const clean: Recurrence = { freq: rule.freq, interval: Math.max(1, Math.floor(rule.interval || 1)) };
  if (rule.freq === "weekly") {
    clean.weekdays = rule.weekdays && rule.weekdays.length ? [...rule.weekdays].sort((a, b) => a - b) : [parseDate(dueDate).getDay()];
  }
  if (rule.endDate) clean.endDate = rule.endDate;
  return clean;
}

/** First date on/after `from` that matches the rule (so "every Monday" created on Wednesday starts next Monday). */
export function firstMatchingDate(rule: Recurrence | undefined, from: string): string {
  if (!rule || rule.freq !== "weekly" || !rule.weekdays?.length) return from;
  const d = parseDate(from);
  for (let i = 0; i < 7; i++) {
    const c = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i);
    if (rule.weekdays.includes(c.getDay())) return fmt(c);
  }
  return from;
}

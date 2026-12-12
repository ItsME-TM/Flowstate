import type { WorkoutKind, WorkoutLogEntry } from "@/types/kickboxing";
import { getEntryCalories } from "@/lib/calories";

/** Pure helpers that turn the workout log into dashboard numbers. Days are local YYYY-MM-DD. */

export interface DayTotals {
  calories: number;
  minutes: number;
  /** Finished workouts (daily sessions + round-timer workouts). Lessons are counted separately. */
  workouts: number;
  lessons: number;
  xp: number;
}

export interface PeriodSummary extends DayTotals {
  trainingDays: number;
}

export interface WeekPoint extends DayTotals {
  weekStart: string;
}

export interface KindBreakdown {
  kind: WorkoutKind;
  count: number;
  calories: number;
  minutes: number;
}

const MS_PER_DAY = 86_400_000;

export function parseDay(day: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
}

export function formatDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function addDays(day: string, amount: number): string {
  const date = parseDay(day);
  date.setDate(date.getDate() + amount);
  return formatDay(date);
}

/** Monday of the week that contains `day`. */
export function getWeekStart(day: string): string {
  const date = parseDay(day);
  const mondayOffset = (date.getDay() + 6) % 7;
  return addDays(day, -mondayOffset);
}

function emptyTotals(): DayTotals {
  return { calories: 0, minutes: 0, workouts: 0, lessons: 0, xp: 0 };
}

function addEntry(totals: DayTotals, entry: WorkoutLogEntry, weightKg: number | undefined) {
  totals.calories += getEntryCalories(entry, weightKg);
  totals.minutes += entry.minutes;
  totals.xp += entry.xp;
  if (entry.kind === "lesson") totals.lessons += 1;
  else totals.workouts += 1;
}

export function getDailyTotals(log: WorkoutLogEntry[], weightKg: number | undefined): Map<string, DayTotals> {
  const byDay = new Map<string, DayTotals>();
  for (const entry of log) {
    const totals = byDay.get(entry.performedOn) ?? emptyTotals();
    addEntry(totals, entry, weightKg);
    byDay.set(entry.performedOn, totals);
  }
  return byDay;
}

/** Totals for the inclusive range [startDay, endDay]. `startDay` null = since the first entry. */
export function summarizePeriod(
  log: WorkoutLogEntry[],
  weightKg: number | undefined,
  startDay: string | null,
  endDay: string
): PeriodSummary {
  const totals = emptyTotals();
  const days = new Set<string>();
  for (const entry of log) {
    if ((startDay && entry.performedOn < startDay) || entry.performedOn > endDay) continue;
    addEntry(totals, entry, weightKg);
    days.add(entry.performedOn);
  }
  return { ...totals, trainingDays: days.size };
}

/** One point per week (Monday start), oldest first, ending with the current week. */
export function getWeeklySeries(
  log: WorkoutLogEntry[],
  weightKg: number | undefined,
  today: string,
  weeks: number
): WeekPoint[] {
  const currentWeek = getWeekStart(today);
  const points: WeekPoint[] = [];
  const byWeek = new Map<string, WeekPoint>();
  for (let index = weeks - 1; index >= 0; index--) {
    const weekStart = addDays(currentWeek, -7 * index);
    const point = { weekStart, ...emptyTotals() };
    points.push(point);
    byWeek.set(weekStart, point);
  }
  for (const entry of log) {
    const point = byWeek.get(getWeekStart(entry.performedOn));
    if (point) addEntry(point, entry, weightKg);
  }
  return points;
}

export function getKindBreakdown(
  log: WorkoutLogEntry[],
  weightKg: number | undefined,
  startDay: string | null,
  endDay: string
): KindBreakdown[] {
  const kinds: WorkoutKind[] = ["daily-session", "timer", "lesson"];
  return kinds.map((kind) => {
    const entries = log.filter(
      (entry) => entry.kind === kind && (!startDay || entry.performedOn >= startDay) && entry.performedOn <= endDay
    );
    return {
      kind,
      count: entries.length,
      calories: entries.reduce((total, entry) => total + getEntryCalories(entry, weightKg), 0),
      minutes: entries.reduce((total, entry) => total + entry.minutes, 0),
    };
  });
}

/** Longest run of consecutive training days ever, and the current run ending today or yesterday. */
export function getStreaks(log: WorkoutLogEntry[], today: string): { current: number; longest: number } {
  const days = [...new Set(log.map((entry) => entry.performedOn))].sort();
  let longest = 0;
  let run = 0;
  let previous: string | null = null;
  for (const day of days) {
    run = previous && Math.round((parseDay(day).getTime() - parseDay(previous).getTime()) / MS_PER_DAY) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = day;
  }
  const daySet = new Set(days);
  let current = 0;
  let cursor = daySet.has(today) ? today : addDays(today, -1);
  while (daySet.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }
  return { current, longest };
}

export interface PersonalRecords {
  longestWorkoutMinutes: number;
  mostCaloriesInADay: number;
  bestWeekCalories: number;
}

export function getPersonalRecords(
  log: WorkoutLogEntry[],
  weightKg: number | undefined,
  today: string
): PersonalRecords {
  const daily = getDailyTotals(log, weightKg);
  const firstDay = log.reduce<string>((first, entry) => (entry.performedOn < first ? entry.performedOn : first), today);
  const weeksSpan = Math.max(1, Math.ceil((parseDay(today).getTime() - parseDay(firstDay).getTime()) / MS_PER_DAY / 7) + 1);
  const weekly = getWeeklySeries(log, weightKg, today, weeksSpan);
  return {
    longestWorkoutMinutes: log.reduce((best, entry) => Math.max(best, entry.minutes), 0),
    mostCaloriesInADay: [...daily.values()].reduce((best, totals) => Math.max(best, totals.calories), 0),
    bestWeekCalories: weekly.reduce((best, week) => Math.max(best, week.calories), 0),
  };
}

/** Percent change, or null when there is nothing to compare against. */
export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

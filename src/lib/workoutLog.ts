import type { KickboxingProgress, WorkoutKind, WorkoutLogEntry } from "@/types/kickboxing";
import { getFormattedDate, newId } from "@/lib/storage";

const WORKOUT_LOG_ID_PREFIX = "workout";
// Fixed ids so two devices that backfill the same old day create the same row instead of a duplicate.
const BACKFILL_ID_PREFIX = "backfill-daily-session-";
const MONTH_PREFIX_LENGTH = "YYYY-MM".length;

interface NewWorkoutLogInput {
  kind: WorkoutKind;
  minutes: number;
  rounds: number;
  xp: number;
  calories?: number;
  details?: WorkoutLogEntry["details"];
}

export function createWorkoutLogEntry(input: NewWorkoutLogInput): WorkoutLogEntry {
  return {
    id: newId(WORKOUT_LOG_ID_PREFIX),
    performedOn: getFormattedDate(0),
    kind: input.kind,
    minutes: input.minutes,
    rounds: input.rounds,
    xp: input.xp,
    calories: input.calories,
    createdAt: new Date().toISOString(),
    details: input.details ?? {},
  };
}

/**
 * Saves from before the workout log existed only have `sessionDates`.
 * Turn each of those days into a log entry so they still count as trained days.
 */
export function backfillWorkoutLog(progress: KickboxingProgress): WorkoutLogEntry[] {
  const loggedDays = new Set(progress.workoutLog.map((entry) => entry.performedOn));
  const missingDays = progress.sessionDates.filter((date) => !loggedDays.has(date));
  if (missingDays.length === 0) return progress.workoutLog;

  const backfilled: WorkoutLogEntry[] = missingDays.map((date) => ({
    id: BACKFILL_ID_PREFIX + date,
    performedOn: date,
    kind: "daily-session",
    minutes: 0,
    rounds: 0,
    xp: 0,
    createdAt: `${date}T12:00:00.000Z`,
    details: { backfilled: true },
  }));
  return sortOldestFirst([...progress.workoutLog, ...backfilled]);
}

/** Combine two logs without duplicates (same id = same workout). */
export function mergeWorkoutLogs(first: WorkoutLogEntry[], second: WorkoutLogEntry[]): WorkoutLogEntry[] {
  const byId = new Map<string, WorkoutLogEntry>();
  first.forEach((entry) => byId.set(entry.id, entry));
  second.forEach((entry) => byId.set(entry.id, entry));
  return sortOldestFirst([...byId.values()]);
}

export interface TrainingDayStats {
  totalDays: number;
  daysThisMonth: number;
}

/** Count distinct calendar days with at least one finished activity. */
export function getTrainingDayStats(workoutLog: WorkoutLogEntry[]): TrainingDayStats {
  const trainedDays = new Set(workoutLog.map((entry) => entry.performedOn));
  const currentMonth = getFormattedDate(0).slice(0, MONTH_PREFIX_LENGTH);
  let daysThisMonth = 0;
  trainedDays.forEach((day) => {
    if (day.startsWith(currentMonth)) daysThisMonth += 1;
  });
  return { totalDays: trainedDays.size, daysThisMonth };
}

function sortOldestFirst(entries: WorkoutLogEntry[]): WorkoutLogEntry[] {
  return [...entries].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

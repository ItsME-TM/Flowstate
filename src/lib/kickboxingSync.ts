import { supabase } from "@/lib/supabase";
import { stableStringify, writeSyncBase } from "@/lib/syncBase";
import { mergeWorkoutLogs } from "@/lib/workoutLog";
import type { KickboxingProgress, WorkoutKind, WorkoutLogEntry } from "@/types/kickboxing";

// Cloud sync for the Kickboxing Dojo. Two tables (see supabase/schema.sql):
// - kickboxing_progress: one row per user with the progress summary (no log inside).
// - workout_logs: one row per finished activity, append-only.

const PROGRESS_TABLE = "kickboxing_progress";
const LOG_TABLE = "workout_logs";
const LOG_PAGE_SIZE = 1000; // Supabase returns at most 1000 rows per request
const LOG_UPLOAD_CHUNK = 200;
const LOG_COLUMNS = "id,performed_on,kind,minutes,rounds,xp,calories,details,created_at";
const LOG_COLUMNS_WITHOUT_CALORIES = "id,performed_on,kind,minutes,rounds,xp,details,created_at";
const UNDEFINED_COLUMN = "42703";

// Until supabase/schema.sql's calories column is added, keep syncing without it instead of failing.
let hasCaloriesColumn = true;

function isMissingCaloriesColumn(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === UNDEFINED_COLUMN || /calories/i.test(error.message ?? ""));
}

type ProgressSummary = Omit<KickboxingProgress, "workoutLog">;

interface WorkoutLogRow {
  id: string;
  performed_on: string;
  kind: WorkoutKind;
  minutes: number;
  rounds: number;
  xp: number;
  calories?: number | null;
  details: WorkoutLogEntry["details"] | null;
  created_at: string;
}

// What the server already has, so each push only sends real changes.
let lastPushedSummary: string | null = null;
const pushedLogIds = new Set<string>();

export function resetKickboxingSyncState() {
  lastPushedSummary = null;
  pushedLogIds.clear();
}

/** Download the account's kickboxing data. Returns null when the account has none yet. */
export async function pullKickboxingProgress(): Promise<KickboxingProgress | null> {
  if (!supabase) return null;

  const { data: progressRow, error } = await supabase
    .from(PROGRESS_TABLE)
    .select("data")
    .maybeSingle();
  if (error) throw error;

  const workoutLog = await pullWorkoutLog();
  workoutLog.forEach((entry) => pushedLogIds.add(entry.id));

  if (!progressRow) return null;
  const summary = progressRow.data as ProgressSummary;
  lastPushedSummary = JSON.stringify(summary);
  return { ...summary, workoutLog };
}

async function pullWorkoutLog(): Promise<WorkoutLogEntry[]> {
  if (!supabase) return [];
  const entries: WorkoutLogEntry[] = [];
  for (let from = 0; ; from += LOG_PAGE_SIZE) {
    const { data, error } = await supabase
      .from(LOG_TABLE)
      .select<string>(hasCaloriesColumn ? LOG_COLUMNS : LOG_COLUMNS_WITHOUT_CALORIES)
      .order("created_at", { ascending: true })
      .range(from, from + LOG_PAGE_SIZE - 1);
    if (error && hasCaloriesColumn && isMissingCaloriesColumn(error)) {
      hasCaloriesColumn = false;
      return pullWorkoutLog();
    }
    if (error) throw error;

    const rows = (data ?? []) as unknown as WorkoutLogRow[];
    rows.forEach((row) => entries.push(rowToEntry(row)));
    if (rows.length < LOG_PAGE_SIZE) break;
  }
  return entries;
}

/** Upload the summary if it changed, plus any workouts the server doesn't have yet. */
export async function pushKickboxingProgress(progress: KickboxingProgress, userId: string) {
  if (!supabase) return;

  const { workoutLog, ...summary } = progress;
  const serializedSummary = JSON.stringify(summary);
  if (serializedSummary !== lastPushedSummary) {
    const { error } = await supabase.from(PROGRESS_TABLE).upsert(
      { user_id: userId, data: summary, updated_at: new Date().toISOString() },
      { onConflict: "user_id" }
    );
    if (error) throw error;
    lastPushedSummary = serializedSummary;
  }

  const newEntries = workoutLog.filter((entry) => !pushedLogIds.has(entry.id));
  for (let start = 0; start < newEntries.length; start += LOG_UPLOAD_CHUNK) {
    const chunk = newEntries.slice(start, start + LOG_UPLOAD_CHUNK);
    const upload = () =>
      supabase!
        .from(LOG_TABLE)
        .upsert(chunk.map((entry) => entryToRow(entry, userId)), { onConflict: "user_id,id" });
    let { error } = await upload();
    if (error && hasCaloriesColumn && isMissingCaloriesColumn(error)) {
      hasCaloriesColumn = false;
      ({ error } = await upload());
    }
    if (error) throw error;
    chunk.forEach((entry) => pushedLogIds.add(entry.id));
  }

  // Remember what was uploaded, so signing out can tell whether anything is still only on this device.
  writeSyncBase("kickboxing", userId, new Map([["progress", stableStringify({ id: "progress", ...progress })]]));
}

/**
 * Combine this device's progress with the account's, losing nothing:
 * lists are joined, counters keep the higher value, and today's streak/XP come from whichever was active last.
 * Settings (stance, session length, goal) follow the account.
 */
export function mergeKickboxingProgress(
  local: KickboxingProgress,
  remote: KickboxingProgress
): KickboxingProgress {
  const latest = remote.lastActiveDate >= local.lastActiveDate ? remote : local;
  const sameDay = remote.lastActiveDate === local.lastActiveDate;

  return {
    ...remote,
    xp: Math.max(local.xp, remote.xp),
    workoutsCompleted: Math.max(local.workoutsCompleted, remote.workoutsCompleted),
    roundsLogged: Math.max(local.roundsLogged, remote.roundsLogged),
    minutesTrained: Math.max(local.minutesTrained, remote.minutesTrained),
    lastActiveDate: latest.lastActiveDate,
    streakDays: sameDay ? Math.max(local.streakDays, remote.streakDays) : latest.streakDays,
    dailyXp: sameDay ? Math.max(local.dailyXp, remote.dailyXp) : latest.dailyXp,
    // Settings follow the account, but don't lose a weight/goal only this device has set.
    bodyWeightKg: remote.bodyWeightKg ?? local.bodyWeightKg,
    weeklyGoalSessions: remote.weeklyGoalSessions ?? local.weeklyGoalSessions,
    completedLessonIds: joinUnique(remote.completedLessonIds, local.completedLessonIds),
    sessionDates: joinUnique(remote.sessionDates, local.sessionDates).sort(),
    workoutLog: mergeWorkoutLogs(remote.workoutLog, local.workoutLog),
  };
}

function joinUnique(first: string[], second: string[]): string[] {
  return [...new Set([...first, ...second])];
}

function rowToEntry(row: WorkoutLogRow): WorkoutLogEntry {
  return {
    id: row.id,
    performedOn: row.performed_on,
    kind: row.kind,
    minutes: row.minutes,
    rounds: row.rounds,
    xp: row.xp,
    calories: row.calories ?? (typeof row.details?.calories === "number" ? row.details.calories : undefined),
    createdAt: row.created_at,
    details: row.details ?? {},
  };
}

function entryToRow(entry: WorkoutLogEntry, userId: string) {
  const row = {
    user_id: userId,
    id: entry.id,
    performed_on: entry.performedOn,
    kind: entry.kind,
    minutes: entry.minutes,
    rounds: entry.rounds,
    xp: entry.xp,
    calories: entry.calories ?? null,
    details: entry.details,
    created_at: entry.createdAt,
  };
  if (hasCaloriesColumn) return row;
  // Old schema: keep the estimate in details so it isn't lost.
  const { calories, ...withoutCalories } = row;
  return calories === null ? withoutCalories : { ...withoutCalories, details: { ...row.details, calories } };
}

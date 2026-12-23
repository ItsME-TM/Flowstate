// Combining kickboxing progress from this device and the account (no app imports, so it can be
// tested on its own). Used by src/lib/kickboxingSync.ts.
import type { KickboxingProgress, WorkoutLogEntry } from "@/types/kickboxing";

export function sortOldestFirst(entries: WorkoutLogEntry[]): WorkoutLogEntry[] {
  return [...entries].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Combine two logs without duplicates (same id = same workout). */
export function mergeWorkoutLogs(first: WorkoutLogEntry[], second: WorkoutLogEntry[]): WorkoutLogEntry[] {
  const byId = new Map<string, WorkoutLogEntry>();
  first.forEach((entry) => byId.set(entry.id, entry));
  second.forEach((entry) => byId.set(entry.id, entry));
  return sortOldestFirst([...byId.values()]);
}

/**
 * Entries in `log` that `other` doesn't have (backfilled placeholders don't count: they hold no
 * training and have the same id everywhere).
 */
function entriesMissingFrom(log: WorkoutLogEntry[], other: WorkoutLogEntry[]): WorkoutLogEntry[] {
  const ids = new Set(other.map((entry) => entry.id));
  return log.filter((entry) => !ids.has(entry.id) && !entry.details?.backfilled);
}

/**
 * A counter after a merge: the higher side's value, plus what the other side did that the higher
 * side doesn't know about yet (training on two devices before they sync adds up, not just the larger).
 */
function mergedCount(
  local: KickboxingProgress,
  remote: KickboxingProgress,
  value: (p: KickboxingProgress) => number,
  perEntry: (entry: WorkoutLogEntry) => number
): number {
  const [high, low] = value(remote) >= value(local) ? [remote, local] : [local, remote];
  const extra = entriesMissingFrom(low.workoutLog, high.workoutLog).reduce((total, entry) => total + perEntry(entry), 0);
  return value(high) + extra;
}

/**
 * Combine this device's progress with the account's, losing nothing:
 * lists are joined, counters add up what each side did that the other hasn't seen (each workout is
 * a log entry), and today's streak/XP come from whichever was active last.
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
    xp: mergedCount(local, remote, (p) => p.xp, (e) => e.xp),
    workoutsCompleted: mergedCount(local, remote, (p) => p.workoutsCompleted, (e) => (e.kind === "lesson" ? 0 : 1)),
    roundsLogged: mergedCount(local, remote, (p) => p.roundsLogged, (e) => e.rounds),
    minutesTrained: mergedCount(local, remote, (p) => p.minutesTrained, (e) => (e.kind === "lesson" ? 0 : e.minutes)),
    lastActiveDate: latest.lastActiveDate,
    streakDays: sameDay ? Math.max(local.streakDays, remote.streakDays) : latest.streakDays,
    dailyXp: sameDay
      ? mergedCount(local, remote, (p) => p.dailyXp, (e) => (e.performedOn === latest.lastActiveDate ? e.xp : 0))
      : latest.dailyXp,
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

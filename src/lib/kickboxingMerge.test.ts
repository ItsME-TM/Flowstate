import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeKickboxingProgress } from "./kickboxingMerge.ts";
import type { KickboxingProgress, WorkoutLogEntry } from "../types/kickboxing.ts";

function entry(id: string, kind: WorkoutLogEntry["kind"], xp: number, minutes: number, rounds: number, day = "2026-12-23"): WorkoutLogEntry {
  return { id, performedOn: day, kind, minutes, rounds, xp, createdAt: `${day}T10:00:00.000Z`, details: {} };
}

function progress(over: Partial<KickboxingProgress>): KickboxingProgress {
  return {
    xp: 0, dailyXp: 0, dailyGoalXp: 60, lastActiveDate: "2026-12-23", streakDays: 1, completedLessonIds: [],
    workoutsCompleted: 0, roundsLogged: 0, minutesTrained: 0, stance: "orthodox", sessionDates: [],
    sessionLengthMinutes: 30, workoutLog: [], ...over,
  };
}

const shared = entry("w-shared", "timer", 100, 10, 5, "2026-12-20");

test("training on two devices before they sync adds up", () => {
  const phone = progress({
    xp: 160, dailyXp: 60, workoutsCompleted: 2, roundsLogged: 8, minutesTrained: 20,
    workoutLog: [shared, entry("w-phone", "timer", 60, 10, 3)],
  });
  const account = progress({
    xp: 140, dailyXp: 40, workoutsCompleted: 2, roundsLogged: 7, minutesTrained: 18,
    workoutLog: [shared, entry("w-pc", "daily-session", 40, 8, 2)],
  });
  const merged = mergeKickboxingProgress(phone, account);
  assert.equal(merged.xp, 200);
  assert.equal(merged.dailyXp, 100);
  assert.equal(merged.workoutsCompleted, 3);
  assert.equal(merged.roundsLogged, 10);
  assert.equal(merged.minutesTrained, 28);
  assert.equal(merged.workoutLog.length, 3);
});

test("merging again changes nothing", () => {
  const local = progress({ xp: 200, workoutsCompleted: 3, workoutLog: [shared, entry("a", "timer", 60, 10, 3), entry("b", "timer", 40, 8, 2)] });
  const remote = progress({ xp: 140, workoutsCompleted: 2, workoutLog: [shared, entry("b", "timer", 40, 8, 2)] });
  assert.equal(mergeKickboxingProgress(local, remote).xp, 200);
  assert.equal(mergeKickboxingProgress(local, local).xp, 200);
});

test("lessons add XP but don't count as workouts or minutes", () => {
  const local = progress({ xp: 125, workoutLog: [shared, entry("lesson-1", "lesson", 25, 0, 0)] });
  const remote = progress({ xp: 100, workoutsCompleted: 1, minutesTrained: 10, workoutLog: [shared] });
  const merged = mergeKickboxingProgress(local, remote);
  assert.equal(merged.xp, 125);
  assert.equal(merged.workoutsCompleted, 1);
  assert.equal(merged.minutesTrained, 10);
});

test("backfilled days don't add anything", () => {
  const backfill: WorkoutLogEntry = { ...entry("backfill-daily-session-2026-12-01", "daily-session", 0, 0, 0), details: { backfilled: true } };
  const local = progress({ xp: 100, workoutsCompleted: 1, workoutLog: [shared, backfill] });
  const remote = progress({ xp: 100, workoutsCompleted: 1, workoutLog: [shared] });
  assert.equal(mergeKickboxingProgress(local, remote).workoutsCompleted, 1);
});

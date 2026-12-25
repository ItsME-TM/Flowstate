import { test } from "node:test";
import assert from "node:assert/strict";
import "../../scripts/test-app-modules.mjs";

// The Today plan over eight weeks of daily training, at every level and length.

type Exercise = import("@/lib/fighterExercises").FighterExercise;
const { buildDailySession, getBlockSeconds } = (await import("@/lib/dailySession" as string)) as typeof import("@/lib/dailySession");
const { BUNDLED_EXERCISES, isBackExercise } = (await import("@/lib/fighterExercises" as string)) as typeof import("@/lib/fighterExercises");
const { getSessionBodyParts } = (await import("@/lib/sessionMuscles" as string)) as typeof import("@/lib/sessionMuscles");

const LESSONS = ["u1-stance", "u1-guard", "u2-jab", "u2-cross", "u2-hooks", "u2-uppercuts", "u3-slip", "u4-teep"];
const DAYS = 56;
const byName = new Map(BUNDLED_EXERCISES.map((exercise) => [exercise.name, exercise]));

function simulate(lengthMinutes: number, sessionsCompleted: number) {
  const dates: string[] = [];
  return Array.from({ length: DAYS }, (_, index) => {
    const date = new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10);
    const session = buildDailySession(date, LESSONS, lengthMinutes, sessionsCompleted, BUNDLED_EXERCISES, dates);
    dates.push(date);
    const circuit = session.blocks.find((block) => block.kind === "conditioning")!;
    const exercises = circuit.intervals
      .map((interval) => byName.get(interval.label.replace(/ · round \d+$/, "")))
      .filter((exercise): exercise is Exercise => exercise !== undefined);
    return { session, exercises };
  });
}

for (const sessionsCompleted of [0, 5, 15]) {
  for (const minutes of [15, 30, 45]) {
    test(`${minutes} min plan after ${sessionsCompleted} sessions: balanced, with back work`, () => {
      const days = simulate(minutes, sessionsCompleted);
      const rounds = minutes / 15;
      for (const { session, exercises } of days) {
        assert.deepEqual(session.blocks.map((block) => block.kind), ["warmup", "technique", "conditioning", "combos", "cooldown"]);
        const total = session.blocks.reduce((sum, block) => sum + getBlockSeconds(block), 0);
        assert.ok(Math.abs(total - minutes * 60) <= 120, `${session.date} lasts ${total} s`);
        for (const focus of ["upper", "legs", "core", "cardio"]) {
          assert.ok(exercises.filter((exercise) => exercise.focus === focus).length >= rounds, `${session.date}: not enough ${focus}`);
        }
        assert.ok(exercises.some((exercise) => exercise.focus === "upper" && !isBackExercise(exercise)) || minutes === 15);
        if (minutes > 15) assert.ok(exercises.some(isBackExercise), `${session.date}: no back exercise`);
        assert.equal(new Set(exercises).size, exercises.length, `${session.date} repeats an exercise`);
      }
      const daysWithBack = days.filter(({ exercises }) => exercises.some(isBackExercise)).length;
      assert.ok(daysWithBack >= DAYS / 2);
      const backShare = days.reduce((sum, { session }) => sum + (getSessionBodyParts(session).find((share) => share.part === "back")?.percent ?? 0), 0) / DAYS;
      assert.ok(backShare >= 3, `back is only ${backShare.toFixed(1)}%`);
    });
  }
}

test("beginner exercises stay in the mix at the top level, without taking over", () => {
  const picks = simulate(30, 15).flatMap(({ exercises }) => exercises);
  const beginner = picks.filter((exercise) => exercise.level === 1);
  const share = beginner.length / picks.length;
  assert.ok(share > 0.15 && share < 0.45, `beginner share ${share.toFixed(2)}`);
  const all = BUNDLED_EXERCISES.filter((exercise) => exercise.level === 1).length;
  assert.ok(new Set(beginner).size > all * 0.75, `only ${new Set(beginner).size} of ${all} beginner exercises used`);
});

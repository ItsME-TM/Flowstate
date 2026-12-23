import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeWorkout, encodeWorkout, RESUME_MAX_AGE_MS, wholeSeconds } from "./workoutResume.ts";

const NOW = Date.UTC(2026, 11, 23, 10, 0, 0);

test("a workout saved today comes back as it was", () => {
  const raw = encodeWorkout({ phase: "running", intervalIndex: 4, remainingSec: 37 }, "2026-12-23", NOW - 60_000);
  assert.deepEqual(decodeWorkout(raw, "2026-12-23", NOW), { phase: "running", intervalIndex: 4, remainingSec: 37 });
});

test("a workout from another day, or too old, is dropped", () => {
  const raw = encodeWorkout({ phase: "running" }, "2026-12-22", NOW - 60_000);
  assert.equal(decodeWorkout(raw, "2026-12-23", NOW), null);
  const old = encodeWorkout({ phase: "running" }, "2026-12-23", NOW - RESUME_MAX_AGE_MS - 1);
  assert.equal(decodeWorkout(old, "2026-12-23", NOW), null);
});

test("nothing saved, or broken text, gives nothing", () => {
  assert.equal(decodeWorkout(null, "2026-12-23", NOW), null);
  assert.equal(decodeWorkout("{not json", "2026-12-23", NOW), null);
  assert.equal(decodeWorkout(JSON.stringify({ date: "2026-12-23", savedAt: NOW }), "2026-12-23", NOW), null);
  assert.equal(decodeWorkout(JSON.stringify({ date: "2026-12-23", savedAt: NOW + 3_600_000, state: {} }), "2026-12-23", NOW), null);
});

test("whole seconds are read safely", () => {
  assert.equal(wholeSeconds(12.7), 12);
  assert.equal(wholeSeconds(-3), 0);
  assert.equal(wholeSeconds(0, 1), 1);
  assert.equal(wholeSeconds("5"), null);
  assert.equal(wholeSeconds(Number.NaN), null);
});

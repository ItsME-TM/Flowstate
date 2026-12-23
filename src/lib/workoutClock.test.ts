import { test } from "node:test";
import assert from "node:assert/strict";
import {
  advanceClock,
  clockPosition,
  creditCurrent,
  pauseClock,
  readClock,
  resumeClock,
  skipTo,
  startClock,
  type ClockInterval,
} from "./workoutClock.ts";

const PREP = 5;
const intervals: ClockInterval[] = [
  { seconds: 60, met: 8 }, // work
  { seconds: 30, isRest: true, met: 2 },
  { seconds: 60, met: 8 },
];
const T0 = 1_000_000;

test("counts down the get-ready seconds, then the first interval", () => {
  let s = startClock(T0, PREP);
  assert.deepEqual(clockPosition(s, intervals, T0, PREP), { index: -1, remaining: 5, elapsed: 0, finished: false });
  const r = advanceClock(s, intervals, T0 + 5_000, PREP);
  s = r.state;
  assert.equal(r.advanced, 1);
  assert.equal(s.index, 0);
  assert.equal(clockPosition(s, intervals, T0 + 5_000, PREP).remaining, 60);
  assert.equal(clockPosition(s, intervals, T0 + 15_500, PREP).remaining, 50);
});

test("keeps going in the background: catches up on intervals that ended meanwhile", () => {
  const s = startClock(T0, PREP);
  // Away for 100 s: prep (5) + work (60) + 35 s of... rest is only 30, so 5 s into the second work.
  const r = advanceClock(s, intervals, T0 + 100_000, PREP);
  assert.equal(r.advanced, 3);
  assert.equal(r.state.index, 2);
  assert.equal(clockPosition(r.state, intervals, T0 + 100_000, PREP).remaining, 55);
  assert.equal(r.state.workSeconds, 60);
  assert.equal(r.state.metSeconds, 60 * 8 + 30 * 2);
});

test("finishes when the last interval ends, even while away", () => {
  const r = advanceClock(startClock(T0, PREP), intervals, T0 + 10 * 60_000, PREP);
  assert.equal(r.state.index, intervals.length);
  assert.equal(r.state.workSeconds, 120);
  assert.equal(clockPosition(r.state, intervals, T0 + 10 * 60_000, PREP).finished, true);
});

test("pausing stops the clock; resuming carries on from the same second", () => {
  let s = advanceClock(startClock(T0, PREP), intervals, T0 + 5_000, PREP).state;
  s = pauseClock(s, T0 + 25_000); // 40 s left
  assert.equal(clockPosition(s, intervals, T0 + 999_000, PREP).remaining, 40);
  assert.equal(advanceClock(s, intervals, T0 + 999_000, PREP).advanced, 0);
  s = resumeClock(s, T0 + 999_000);
  assert.equal(clockPosition(s, intervals, T0 + 1_009_000, PREP).remaining, 30);
});

test("skipping and ending early count what was played", () => {
  let s = advanceClock(startClock(T0, PREP), intervals, T0 + 5_000, PREP).state;
  s = skipTo(s, intervals, 2, T0 + 25_000, PREP); // 20 s of work played
  assert.equal(s.index, 2);
  assert.equal(s.workSeconds, 20);
  assert.equal(clockPosition(s, intervals, T0 + 25_000, PREP).remaining, 60);
  const ended = creditCurrent(s, intervals, T0 + 35_000, PREP);
  assert.equal(ended.workSeconds, 30);
  const past = skipTo(s, intervals, 3, T0 + 35_000, PREP);
  assert.equal(clockPosition(past, intervals, T0 + 35_000, PREP).finished, true);
});

test("a saved clock is checked before use", () => {
  const s = startClock(T0, PREP);
  assert.deepEqual(readClock(JSON.parse(JSON.stringify(s)), intervals.length), s);
  assert.equal(readClock({ ...s, index: 9 }, intervals.length), null);
  assert.equal(readClock({ ...s, endsAt: null }, intervals.length), null);
  assert.equal(readClock("x", intervals.length), null);
  assert.equal(readClock({ ...s, workSeconds: "1" }, intervals.length), null);
});

test("the round timer has no rest after the last round", async () => {
  const { timerIntervals } = await import("./workoutClock.ts");
  const list = timerIntervals(3, 120, 30);
  assert.deepEqual(list.map((i) => (i.isRest ? "rest" : "work")), ["work", "rest", "work", "rest", "work"]);
  assert.equal(timerIntervals(1, 60, 30).length, 1);
});

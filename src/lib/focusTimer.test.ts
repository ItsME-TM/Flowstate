import { test } from "node:test";
import assert from "node:assert/strict";
import { extendSession, liveSession, msToNextSecond, parseSession, pauseSession, resumeSession, startSession } from "./focusTimer.ts";

const T0 = 1_800_000_000_000;
const min = 60_000;
const task = { taskId: "t1", taskTitle: "Write", projectId: "p1" };

test("the countdown follows the clock, however long the phone was locked", () => {
  const s = startSession(task, 25, T0);
  const live = liveSession(s, T0 + 10 * min);
  assert.equal(live.remainingSeconds, 15 * 60);
  assert.equal(live.elapsedSeconds, 10 * 60);
  assert.equal(live.isRunning, true);
});

test("time after the end isn't counted as focus", () => {
  const live = liveSession(startSession(task, 25, T0), T0 + 180 * min);
  assert.equal(live.remainingSeconds, 0);
  assert.equal(live.elapsedSeconds, 25 * 60);
  assert.equal(live.isRunning, false);
});

test("paused time doesn't count, and resuming carries on from there", () => {
  const paused = pauseSession(startSession(task, 25, T0), T0 + 5 * min);
  assert.equal(liveSession(paused, T0 + 60 * min).remainingSeconds, 20 * 60);
  const resumed = resumeSession(paused, T0 + 60 * min);
  const live = liveSession(resumed, T0 + 70 * min);
  assert.equal(live.remainingSeconds, 10 * 60);
  assert.equal(live.elapsedSeconds, 15 * 60);
});

test("adding time works while running, paused and finished", () => {
  const s = startSession(task, 25, T0);
  assert.equal(liveSession(extendSession(s, 5, T0 + 10 * min), T0 + 10 * min).remainingSeconds, 20 * 60);
  const finished = extendSession(s, 5, T0 + 60 * min);
  assert.equal(finished.targetDurationMinutes, 30);
  const live = liveSession(finished, T0 + 62 * min);
  assert.equal(live.remainingSeconds, 3 * 60);
  assert.equal(live.elapsedSeconds, 27 * 60);
});

test("pausing a finished session leaves it finished", () => {
  const s = startSession(task, 1, T0);
  assert.equal(liveSession(pauseSession(s, T0 + 5 * min), T0 + 5 * min).remainingSeconds, 0);
});

test("a clock moved back never adds time", () => {
  assert.equal(liveSession(startSession(task, 25, T0), T0 - 60 * min).remainingSeconds, 25 * 60);
});

test("ticks line up with the second, and stop when paused or done", () => {
  const s = startSession(task, 1, T0);
  assert.equal(msToNextSecond(s, T0 + 300), 700);
  assert.equal(msToNextSecond(s, T0 + 2 * min), null);
  assert.equal(msToNextSecond(pauseSession(s, T0 + 300), T0 + 400), null);
});

test("a saved session is read back, broken ones are ignored", () => {
  const s = startSession(task, 25, T0);
  assert.deepEqual(parseSession(JSON.stringify(s)), s);
  assert.equal(parseSession("{"), null);
  assert.equal(parseSession('{"taskId":"x"}'), null);
  assert.equal(parseSession(null), null);
});

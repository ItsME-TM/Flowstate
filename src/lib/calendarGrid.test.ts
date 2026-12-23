import { test } from "node:test";
import assert from "node:assert/strict";
import { clampStart, dayRange, itemsByDate, minutesAt, monthGrid, rangeStart, rangeTitle, stepDate } from "./calendarGrid.ts";
import type { Task } from "../types/flowstate.ts";

function task(over: Partial<Task>): Task {
  return {
    id: "t1", userId: "u", projectId: "inbox", title: "Support", description: "", priority: 3,
    isCompleted: false, durationMinutes: 60, subtasks: [], createdAt: "2026-12-01T00:00:00.000Z", ...over,
  } as Task;
}

test("the month grid is 6 weeks from the Monday before the 1st", () => {
  const grid = monthGrid("2026-12-23");
  assert.equal(grid.length, 42);
  assert.equal(grid[0], "2026-11-30"); // Dec 1 2026 is a Tuesday
  assert.equal(grid[1], "2026-12-01");
  assert.equal(grid[41], "2027-01-10");
});

test("week views start on Monday; 3-day and day views start on the day", () => {
  assert.equal(rangeStart("2026-12-23", 7), "2026-12-21");
  assert.equal(rangeStart("2026-12-23", 3), "2026-12-23");
  assert.deepEqual(dayRange("2026-12-30", 3), ["2026-12-30", "2026-12-31", "2027-01-01"]);
});

test("the arrows move a month or a page of days", () => {
  assert.equal(stepDate("2027-01-31", "month", 7, 1), "2027-02-01");
  assert.equal(stepDate("2027-01-01", "month", 7, -1), "2026-12-01");
  assert.equal(stepDate("2026-12-23", "week", 7, 1), "2026-12-30");
  assert.equal(stepDate("2026-12-23", "day", 1, -1), "2026-12-22");
});

test("titles read like a calendar", () => {
  assert.equal(rangeTitle([], "month", "2026-12-23"), "December 2026");
  assert.equal(rangeTitle(dayRange("2026-12-21", 7), "week", "2026-12-23"), "Dec 21 – 27");
  assert.equal(rangeTitle(dayRange("2026-12-28", 7), "week", "2026-12-28"), "Dec 28 – Jan 3");
});

test("tasks land on their date, and coming repeats show as previews", () => {
  const weekly = task({ id: "w", dueDate: "2026-12-24", recurrence: { freq: "weekly", interval: 1, weekdays: [4] } });
  const once = task({ id: "o", dueDate: "2026-12-26" });
  const outside = task({ id: "x", dueDate: "2027-03-01" });
  const map = itemsByDate([weekly, once, outside], "2026-12-21", "2027-01-10");
  assert.deepEqual(map.get("2026-12-24")?.map((i) => [i.task.id, i.preview]), [["w", false]]);
  assert.deepEqual(map.get("2026-12-31")?.map((i) => [i.task.id, i.preview]), [["w", true]]);
  assert.deepEqual(map.get("2027-01-07")?.map((i) => [i.task.id, i.preview]), [["w", true]]);
  assert.deepEqual(map.get("2026-12-26")?.map((i) => i.task.id), ["o"]);
  assert.equal(map.has("2027-03-01"), false);
});

test("a done or already-repeated task shows no previews", () => {
  const done = task({ id: "d", dueDate: "2026-12-24", isCompleted: true, recurrence: { freq: "daily", interval: 1 } });
  const spawned = task({ id: "s", dueDate: "2026-12-24", recurrenceNextId: "s~2026-12-25", recurrence: { freq: "daily", interval: 1 } });
  const map = itemsByDate([done, spawned], "2026-12-21", "2026-12-27");
  assert.equal(map.get("2026-12-25"), undefined);
});

test("a point down a day column turns into a time", () => {
  assert.equal(minutesAt(0, 48), 0);
  assert.equal(minutesAt(48 * 9.5, 48), 570); // 9:30
  assert.equal(minutesAt(48 * 9.1, 48), 540); // rounds to 9:00
  assert.equal(minutesAt(48 * 30, 48), 24 * 60 - 15);
  assert.equal(clampStart(23 * 60 + 30, 60), 23 * 60);
  assert.equal(clampStart(-20, 30), 0);
});

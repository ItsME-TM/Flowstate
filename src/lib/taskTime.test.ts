import { test } from "node:test";
import assert from "node:assert/strict";
import { compareByTime, isQuickTask, takeWholeDay, taskTimeLabel } from "./taskTime.ts";
import type { Task } from "../types/flowstate.ts";

const task = (over: Partial<Task>): Task => ({
  id: "t",
  userId: "u",
  projectId: "p",
  title: "t",
  isCompleted: false,
  priority: 3,
  durationMinutes: 25,
  actualMinutesSpent: 0,
  subtasks: [],
  createdAt: "",
  ...over,
});

test("typed whole-day words are found and taken out with their hours", () => {
  const cases: [string, string][] = [
    ["Support duty whole day", "Support duty"],
    ["Support duty all day tomorrow", "Support duty tomorrow"],
    ["Support for the whole day", "Support"],
    ["Company support full-day 8am to 10pm", "Company support"],
    ["Support 8 a.m. to 10 p.m. whole day", "Support"],
    ["Support from 08:00-22:00 all day p1", "Support p1"],
    ["Support whole day from 8am", "Support"],
    ["Read chapters 3 to 5 all day", "Read chapters 3 to 5"],
  ];
  for (const [typed, text] of cases) assert.deepEqual(takeWholeDay(typed), { text, wholeDay: true }, typed);
});

test("other text is left alone", () => {
  for (const typed of ["Call Alex 3pm", "Visit all day-care centres", "Plan the day", "Install daylight lamp"]) {
    assert.deepEqual(takeWholeDay(typed), { text: typed, wholeDay: false }, typed);
  }
});

test("the switch takes typed hours out of the title", () => {
  assert.deepEqual(takeWholeDay("Support 8am to 10pm", true), { text: "Support", wholeDay: true });
  assert.deepEqual(takeWholeDay("Support", true), { text: "Support", wholeDay: true });
});

test("whole-day tasks come first, then timed, then untimed", () => {
  const list = [
    task({ id: "any", priority: 1 }),
    task({ id: "nine", dueTime: "09:00" }),
    task({ id: "whole", wholeDay: true, priority: 4 }),
  ];
  assert.deepEqual(list.sort(compareByTime).map((t) => t.id), ["whole", "nine", "any"]);
});

test("label and quick filter", () => {
  assert.equal(taskTimeLabel(task({ wholeDay: true })), "Whole day");
  assert.equal(taskTimeLabel(task({ dueTime: "14:30" })), "2:30 PM");
  assert.equal(isQuickTask(task({ durationMinutes: 15 })), true);
  assert.equal(isQuickTask(task({ durationMinutes: 15, wholeDay: true })), false);
});

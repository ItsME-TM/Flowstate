import { test } from "node:test";
import assert from "node:assert/strict";
import { nextOccurrence, nextOccurrenceId, normalizeRecurrence, withMonthDay } from "./recurrence.ts";

test("a monthly task on the 31st goes back to the 31st after a short month", () => {
  const rule = normalizeRecurrence({ freq: "monthly", interval: 1 }, "2027-01-31")!;
  assert.equal(rule.monthDay, 31);
  const feb = nextOccurrence(rule, "2027-01-31");
  assert.equal(feb, "2027-02-28");
  const mar = nextOccurrence(rule, feb!);
  assert.equal(mar, "2027-03-31");
  assert.equal(nextOccurrence(rule, mar!), "2027-04-30");
  assert.equal(nextOccurrence(rule, "2027-04-30"), "2027-05-31");
});

test("a due date moved by hand starts the series on the new day", () => {
  const rule = { freq: "monthly" as const, interval: 1, monthDay: 31 };
  assert.equal(nextOccurrence(rule, "2027-03-15"), "2027-04-15");
});

test("older monthly tasks get their day from the due date", () => {
  assert.equal(withMonthDay({ freq: "monthly", interval: 1 }, "2027-01-30").monthDay, 30);
  assert.equal(withMonthDay({ freq: "weekly", interval: 1 }, "2027-01-30").monthDay, undefined);
  assert.equal(withMonthDay({ freq: "monthly", interval: 1, monthDay: 5 }, "2027-01-30").monthDay, 5);
});

test("a yearly task on Feb 29 comes back on Feb 29 in leap years", () => {
  const rule = normalizeRecurrence({ freq: "yearly", interval: 1 }, "2028-02-29")!;
  const y2029 = nextOccurrence(rule, "2028-02-29");
  assert.equal(y2029, "2029-02-28");
  assert.equal(nextOccurrence(rule, "2031-02-28"), "2032-02-29");
});

test("the next occurrence has the same id on every device", () => {
  assert.equal(nextOccurrenceId("task-abc", "2027-01-05"), "task-abc~2027-01-05");
  assert.equal(nextOccurrenceId("task-abc~2027-01-05", "2027-01-12"), "task-abc~2027-01-12");
});

test("weekly and daily rules are unchanged", () => {
  assert.equal(nextOccurrence({ freq: "daily", interval: 2 }, "2027-01-30"), "2027-02-01");
  assert.equal(nextOccurrence({ freq: "weekly", interval: 1, weekdays: [1, 3] }, "2027-01-04"), "2027-01-06");
});

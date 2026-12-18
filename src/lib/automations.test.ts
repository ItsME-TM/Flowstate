// Run: node --experimental-strip-types --test src/lib/automations.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { describeRun, filterRuns, isTestRun, jobStates, needsLook, scheduleMinutes, summarizeTest, timeAgo } from "./automations.ts";
import type { AutomationOverview, CronJobInfo, LoggedJobInfo } from "./automations.ts";

const NOW = "2026-12-17T12:00:00Z";
const ago = (minutes: number) => new Date(Date.parse(NOW) - minutes * 60_000).toISOString();

function cron(name: string, schedule: string, extra: Partial<CronJobInfo> = {}): CronJobInfo {
  return { name, schedule, active: true, job: null, lastRunAt: ago(0.2), lastStatus: "succeeded", runs24h: 10, failed24h: 0, lastFailureAt: null, lastFailure: null, ...extra };
}
function overview({ cronJobs, jobs = [], runs = [] }: Partial<{ cronJobs: CronJobInfo[]; jobs: LoggedJobInfo[]; runs: AutomationOverview["runs"] }> = {}): AutomationOverview {
  return {
    now: NOW,
    cron: cronJobs ?? [
      cron("flowstate-telegram-reminders", "*/5 * * * *"),
      cron("flowstate-ufc-reminders", "* * * * *"),
      cron("flowstate-telegram-poll", "10 seconds"),
      cron("flowstate-automation-housekeeping", "*/30 * * * *"),
    ],
    jobs,
    runs,
  };
}
function logged(job: string, extra: Partial<LoggedJobInfo> = {}): LoggedJobInfo {
  return { job, lastOkAt: null, lastProblemAt: null, lastProblem: null, lastProblemStatus: null, problems24h: 0, items24h: 0, ...extra };
}
const stateOf = (o: AutomationOverview, id: string) => jobStates(o).find((s) => s.definition.id === id)!;

test("pg_cron schedules become minutes", () => {
  assert.equal(scheduleMinutes("10 seconds"), 1 / 6);
  assert.equal(scheduleMinutes("* * * * *"), 1);
  assert.equal(scheduleMinutes("*/5 * * * *"), 5);
  assert.equal(scheduleMinutes("*/30 * * * *"), 30);
  assert.equal(scheduleMinutes("0 3 * * 1,4"), null);
});

test("everything quiet and on time is ok", () => {
  const states = jobStates(overview());
  assert.deepEqual(needsLook(states), []);
  assert.equal(stateOf(overview(), "telegram-reminders").summary, "Running normally");
  // The GitHub job has logged nothing yet: unknown, not a problem.
  assert.equal(stateOf(overview(), "ufc-refresh").health, "unknown");
});

test("a timer that stopped running is late", () => {
  const o = overview({ cronJobs: [cron("flowstate-ufc-reminders", "* * * * *", { lastRunAt: ago(6) })] });
  assert.equal(stateOf(o, "ufc-reminders").health, "late");
  // Every 5 minutes: 12 minutes is still fine, 16 is three missed runs.
  const ok = overview({ cronJobs: [cron("flowstate-telegram-reminders", "*/5 * * * *", { lastRunAt: ago(12) })] });
  assert.equal(stateOf(ok, "telegram-reminders").health, "ok");
  const late = overview({ cronJobs: [cron("flowstate-telegram-reminders", "*/5 * * * *", { lastRunAt: ago(16) })] });
  assert.equal(stateOf(late, "telegram-reminders").health, "late");
});

test("a timer missing from the database or switched off says so", () => {
  const o = overview({ cronJobs: [cron("flowstate-ufc-reminders", "* * * * *", { active: false })] });
  assert.equal(stateOf(o, "ufc-reminders").health, "off");
  assert.equal(stateOf(o, "telegram-reminders").health, "unknown");
});

test("pg_cron's own failure shows as failing", () => {
  const o = overview({ cronJobs: [cron("flowstate-ufc-reminders", "* * * * *", { lastStatus: "failed", failed24h: 3 })] });
  assert.equal(stateOf(o, "ufc-reminders").health, "failing");
});

test("a whole-run error in the log shows as failing while it keeps happening, then as a warning", () => {
  const now = overview({ jobs: [logged("ufc-reminders", { lastProblemAt: ago(0.5), lastProblem: "relation missing", lastProblemStatus: "error", problems24h: 40 })] });
  assert.equal(stateOf(now, "ufc-reminders").health, "failing");
  const earlier = overview({ jobs: [logged("ufc-reminders", { lastProblemAt: ago(90), lastProblem: "relation missing", lastProblemStatus: "error", problems24h: 40 })] });
  const s = stateOf(earlier, "ufc-reminders");
  assert.equal(s.health, "warning");
  assert.equal(s.summary, "40 problems in the last day");
});

test("one account's problem is a warning, not a failure", () => {
  const o = overview({ jobs: [logged("telegram-reminders", { lastProblemAt: ago(1), lastProblem: "Account a@b.c: bad zone", lastProblemStatus: "warning", problems24h: 1 })] });
  const s = stateOf(o, "telegram-reminders");
  assert.equal(s.health, "warning");
  assert.equal(s.summary, "1 problem in the last day");
});

test("the GitHub refresh: worked, failed, or late", () => {
  const ok = overview({ jobs: [logged("ufc-refresh", { lastOkAt: ago(60 * 24) })] });
  assert.equal(stateOf(ok, "ufc-refresh").health, "ok");
  const failed = overview({ jobs: [logged("ufc-refresh", { lastOkAt: ago(60 * 24 * 3), lastProblemAt: ago(60), lastProblemStatus: "error", problems24h: 1 })] });
  assert.equal(stateOf(failed, "ufc-refresh").health, "failing");
  const late = overview({ jobs: [logged("ufc-refresh", { lastOkAt: ago(60 * 24 * 5) })] });
  assert.equal(stateOf(late, "ufc-refresh").health, "late");
  // Three runs a week: Friday to Monday (3 days) is fine, 4 days without a run is late.
  const weekend = overview({ jobs: [logged("ufc-refresh", { lastOkAt: ago(60 * 24 * 3) })] });
  assert.equal(stateOf(weekend, "ufc-refresh").health, "ok");
  const missedOne = overview({ jobs: [logged("ufc-refresh", { lastOkAt: ago(60 * 24 * 4) })] });
  assert.equal(stateOf(missedOne, "ufc-refresh").health, "late");
});

test("problem-only jobs warn when something went wrong", () => {
  const o = overview({ jobs: [logged("telegram-send", { lastProblemAt: ago(30), lastProblem: "Telegram answered 403", lastProblemStatus: "error", problems24h: 2 })] });
  assert.equal(stateOf(o, "telegram-send").health, "warning");
  assert.equal(stateOf(o, "telegram-webhook").health, "ok");
  assert.equal(needsLook(jobStates(o)).length, 1);
});

test("log rows read as one line and filter", () => {
  const runs: AutomationOverview["runs"] = [
    { id: 1, job: "telegram-reminders", status: "ok", started_at: NOW, finished_at: NOW, items: 2, note: "Sent 2 Telegram message(s)", error: null, repeats: 1 },
    { id: 2, job: "ufc-reminders", status: "error", started_at: NOW, finished_at: NOW, items: null, note: null, error: "boom", repeats: 12 },
    { id: 3, job: "ufc-refresh", status: "ok", started_at: NOW, finished_at: NOW, items: 8, note: null, error: null, repeats: 1 },
  ];
  assert.equal(describeRun(runs[0]), "Sent 2 Telegram message(s)");
  assert.equal(describeRun(runs[1]), "boom (12 times)");
  assert.equal(describeRun(runs[2]), "Done (8)");
  assert.deepEqual(filterRuns(runs, "problems").map((r) => r.id), [2]);
  assert.deepEqual(filterRuns(runs, "ufc-refresh").map((r) => r.id), [3]);
  assert.equal(filterRuns(runs, "all").length, 3);
});

test("times read as how long ago", () => {
  const now = new Date(NOW);
  assert.equal(timeAgo(null, now), "never");
  assert.equal(timeAgo(ago(0.5), now), "just now");
  assert.equal(timeAgo(ago(5), now), "5 min ago");
  assert.equal(timeAgo(ago(180), now), "3 h ago");
  assert.equal(timeAgo(ago(60 * 24), now), "1 day ago");
  assert.equal(timeAgo(ago(60 * 24 * 3), now), "3 days ago");
});

test("Test all results read plainly", () => {
  const all = summarizeTest([
    { job: "telegram-reminders", status: "ok", items: 0, error: null },
    { job: "ufc-reminders", status: "ok", items: 2, error: null },
  ]);
  assert.equal(all.allOk, true);
  assert.equal(all.headline, "All 2 jobs worked.");
  assert.equal(all.lines[0].text, "Worked, nothing was due");
  assert.equal(all.lines[1].text, "Worked, 2 done");

  const some = summarizeTest([
    { job: "telegram-reminders", status: "error", items: null, error: "boom" },
    { job: "housekeeping", status: "busy", items: null, error: null },
    { job: "telegram-poll", status: "ok", items: 0, error: null },
  ]);
  assert.equal(some.allOk, false);
  assert.equal(some.headline, "2 of 3 jobs didn't work.");
  assert.equal(some.lines[0].text, "Failed: boom");
  assert.equal(some.lines[1].text, "Was already running, try again in a moment");

  const base = { id: 1, job: "telegram-poll", status: "ok" as const, started_at: NOW, finished_at: NOW, items: 0, error: null, repeats: 1 };
  assert.equal(isTestRun({ ...base, note: "Test run: worked, nothing was due" }), true);
  assert.equal(isTestRun({ ...base, note: "Sent 1 Telegram message(s)" }), false);
});

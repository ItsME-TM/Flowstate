// The admin's Automations screen: what each automated job is, and whether it's healthy.
// The data comes from public.automation_overview() (supabase/automation_runs.sql).
// Kept free of app imports so src/lib/automations.test.ts can run it with plain Node (npm test).

/** One pg_cron job and its history over the last day (cron.job + cron.job_run_details). */
export interface CronJobInfo {
  name: string;
  schedule: string;
  active: boolean;
  /** The automation_run() key in the job's command, when it runs through the logger. */
  job: string | null;
  lastRunAt: string | null;
  lastStatus: string | null;
  runs24h: number;
  failed24h: number;
  lastFailureAt: string | null;
  lastFailure: string | null;
}

/** One job's summary from public.automation_runs. */
export interface LoggedJobInfo {
  job: string;
  lastOkAt: string | null;
  /** When the newest problem was last seen (a repeated problem updates this). */
  lastProblemAt: string | null;
  lastProblem: string | null;
  lastProblemStatus: RunStatus | null;
  /** Problems in the last day, repeats counted. */
  problems24h: number;
  items24h: number;
}

export type RunStatus = "ok" | "warning" | "error";

/** One row of public.automation_runs. */
export interface AutomationRun {
  id: number;
  job: string;
  status: RunStatus;
  started_at: string;
  finished_at: string | null;
  items: number | null;
  note: string | null;
  error: string | null;
  repeats: number;
}

export interface AutomationOverview {
  now: string;
  cron: CronJobInfo[];
  jobs: LoggedJobInfo[];
  runs: AutomationRun[];
}

/** How a job is doing. */
export type Health = "ok" | "warning" | "failing" | "late" | "off" | "unknown";

export interface JobDefinition {
  id: string;
  label: string;
  description: string;
  /** Where it runs, in plain words. */
  source: string;
  /** How often, in plain words. */
  cadence: string;
  /** The pg_cron job name, for jobs the database runs. */
  cronName?: string;
  /**
   * The longest normal gap between good runs, in minutes, for jobs that report every run
   * (the GitHub refresh). Past it the job counts as late.
   */
  expectedGapMinutes?: number;
}

/** Every automation in Flow State, in the order the screen lists them. */
export const AUTOMATIONS: JobDefinition[] = [
  {
    id: "telegram-reminders",
    label: "Task reminders",
    description: "Sends the daily due-date list and each task's reminder ping to Telegram.",
    source: "Database timer",
    cadence: "Every 5 minutes",
    cronName: "flowstate-telegram-reminders",
  },
  {
    id: "ufc-reminders",
    label: "UFC reminders",
    description: "Sends the day-before and 10-minutes-before messages for UFC events.",
    source: "Database timer",
    cadence: "Every minute",
    cronName: "flowstate-ufc-reminders",
  },
  {
    id: "push-reminders",
    label: "Phone notifications",
    description: "Picks the phone notifications that are due (tasks, training, UFC) and wakes the sender.",
    source: "Database timer",
    cadence: "Every minute",
    cronName: "flowstate-push-reminders",
  },
  {
    id: "push-send",
    label: "Phone notification sends",
    description: "The app sending queued notifications to phones, and phones that refused them.",
    source: "Flow State app",
    cadence: "When something is due",
  },
  {
    id: "ufc-refresh",
    label: "UFC events refresh",
    description: "Reads UFC's upcoming events and fight cards and saves them for the reminders.",
    source: "GitHub Actions",
    cadence: "Mon, Wed and Fri, 8:30 AM Sri Lanka time",
    // Friday to Monday is 3 days, the longest gap; allow half a day more (GitHub can start a
    // scheduled run hours late) before calling it late.
    expectedGapMinutes: 3.5 * 24 * 60,
  },
  {
    id: "free-games",
    label: "Free games check",
    description: "Finds games that went free on Epic, Steam, GOG and others, and sends each new one to Telegram once.",
    source: "GitHub Actions",
    cadence: "Daily, 10 AM and 10 PM Sri Lanka time",
    // Runs every 12 hours; allow a missed run plus GitHub's late starts.
    expectedGapMinutes: 26 * 60,
  },
  {
    id: "tech-news",
    label: "Tech news",
    description: "Sends the day's top 3 tech stories to Telegram, one message a day.",
    source: "GitHub Actions",
    cadence: "Daily, about 8 AM Sri Lanka time",
    // Once a day; allow for GitHub's late starts.
    expectedGapMinutes: 30 * 60,
  },
  {
    id: "telegram-webhook",
    label: "Telegram bot messages",
    description: "Answers commands and button taps sent to the bot. Only problems are logged.",
    source: "Telegram webhook",
    cadence: "When someone writes to the bot",
  },
  {
    id: "telegram-send",
    label: "Telegram sends",
    description: "Messages Telegram refused or didn't answer, e.g. when someone blocked the bot.",
    source: "Telegram",
    cadence: "Checked every 30 minutes",
  },
  {
    id: "telegram-poll",
    label: "Telegram bot check",
    description: "Reads new bot messages when the webhook is off. Does nothing while the webhook is on.",
    source: "Database timer",
    cadence: "Every 10 seconds",
    cronName: "flowstate-telegram-poll",
  },
  {
    id: "housekeeping",
    label: "Housekeeping",
    description: "Copies refused Telegram and notification calls into this log and trims old history.",
    source: "Database timer",
    cadence: "Every 30 minutes",
    cronName: "flowstate-automation-housekeeping",
  },
];

/** A pg_cron schedule as an interval in minutes ("10 seconds", "* * * * *", "*\/5 * * * *"), when simple. */
export function scheduleMinutes(schedule: string): number | null {
  const seconds = schedule.trim().match(/^(\d+)\s+seconds?$/i);
  if (seconds) return Number(seconds[1]) / 60;
  const parts = schedule.trim().split(/\s+/);
  if (parts.length !== 5 || parts.slice(2).some((p) => p !== "*")) return null;
  const [minute, hour] = parts;
  if (hour !== "*") return null;
  if (minute === "*") return 1;
  const every = minute.match(/^\*\/(\d+)$/);
  return every ? Number(every[1]) : null;
}

export interface JobState {
  definition: JobDefinition;
  cron: CronJobInfo | null;
  logged: LoggedJobInfo | null;
  health: Health;
  /** One plain line on how it's doing. */
  summary: string;
  /** When it last ran or last worked, whichever the screen should show. */
  lastActivityAt: string | null;
}

function minutesBetween(fromIso: string | null, now: Date): number | null {
  if (!fromIso) return null;
  const t = new Date(fromIso).getTime();
  return Number.isNaN(t) ? null : (now.getTime() - t) / 60_000;
}

function isAfter(a: string | null, b: string | null): boolean {
  if (!a) return false;
  if (!b) return true;
  return new Date(a).getTime() > new Date(b).getTime();
}

/** Works out each job's health from the overview. */
export function jobStates(overview: AutomationOverview, nowIso?: string): JobState[] {
  const now = new Date(nowIso ?? overview.now);
  return AUTOMATIONS.map((definition) => {
    const cron = definition.cronName ? overview.cron.find((c) => c.name === definition.cronName) ?? null : null;
    const logged = overview.jobs.find((j) => j.job === definition.id) ?? null;
    const problems = logged?.problems24h ?? 0;
    const problemText = problems === 1 ? "1 problem in the last day" : `${problems} problems in the last day`;
    const state = (health: Health, summary: string, lastActivityAt: string | null): JobState => ({
      definition,
      cron,
      logged,
      health,
      summary,
      lastActivityAt,
    });

    if (definition.cronName) {
      if (!cron) return state("unknown", "Not set up in the database", null);
      if (!cron.active) return state("off", "Switched off", cron.lastRunAt);
      const interval = scheduleMinutes(cron.schedule);
      const since = minutesBetween(cron.lastRunAt, now);
      if (since === null) return state("unknown", "Hasn't run yet", null);
      // Three missed runs (and at least 5 minutes) means the timer has stopped.
      if (interval !== null && since > Math.max(interval * 3, 5)) return state("late", "Hasn't run when expected", cron.lastRunAt);
      if (cron.lastStatus === "failed") return state("failing", "The last run failed", cron.lastRunAt);
      // The logger catches a failing job, so pg_cron calls the run a success: a whole-run error in the
      // log seen within the last two runs means the job is failing now. (Per-account errors are warnings.)
      if (logged?.lastProblemStatus === "error") {
        const recent = minutesBetween(logged.lastProblemAt, now);
        if (recent !== null && recent <= Math.max((interval ?? 1) * 2, 2) && !isAfter(logged.lastOkAt, logged.lastProblemAt)) {
          return state("failing", "The last run failed", logged.lastProblemAt);
        }
      }
      if (cron.failed24h > 0 || problems > 0) {
        const count = cron.failed24h + problems;
        return state("warning", count === 1 ? "1 problem in the last day" : `${count} problems in the last day`, cron.lastRunAt);
      }
      return state("ok", "Running normally", cron.lastRunAt);
    }

    if (definition.expectedGapMinutes) {
      if (!logged) return state("unknown", "No run logged yet", null);
      if (isAfter(logged.lastProblemAt, logged.lastOkAt)) return state("failing", "The last run failed", logged.lastProblemAt);
      const since = minutesBetween(logged.lastOkAt, now);
      if (since !== null && since > definition.expectedGapMinutes) return state("late", "Hasn't run when expected", logged.lastOkAt);
      return state("ok", "Last run worked", logged.lastOkAt);
    }

    // Jobs that only log problems.
    if (problems > 0) return state("warning", problemText, logged?.lastProblemAt ?? null);
    return state("ok", "No problems in the last day", logged?.lastProblemAt ?? null);
  });
}

/** Problems across all jobs that need a look: failing, late or with problems in the last day. */
export function needsLook(states: JobState[]): JobState[] {
  return states.filter((s) => s.health === "failing" || s.health === "late" || s.health === "warning");
}

/** What a log row says, in one line. */
export function describeRun(run: AutomationRun): string {
  const text = run.status === "ok" ? run.note ?? (run.items !== null ? `Done (${run.items})` : "Done") : run.error ?? run.note ?? "Failed";
  return run.repeats > 1 ? `${text} (${run.repeats} times)` : text;
}

/** The label of a job id, for log rows. */
export function jobLabel(id: string): string {
  return AUTOMATIONS.find((a) => a.id === id)?.label ?? id;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function timeAgo(iso: string | null, now: Date = new Date()): string {
  const minutes = minutesBetween(iso, now);
  if (minutes === null) return "never";
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${Math.floor(minutes)} min ago`;
  const hours = minutes / 60;
  if (hours < 24) return `${Math.floor(hours)} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

/** Log filter on the screen: every row, problems only, or one job. */
export type RunFilter = "all" | "problems" | string;

export function filterRuns(runs: AutomationRun[], filter: RunFilter): AutomationRun[] {
  if (filter === "all") return runs;
  if (filter === "problems") return runs.filter((r) => r.status !== "ok");
  return runs.filter((r) => r.job === filter);
}

/** One job's result from the "Test all" button (public.automation_test_all). */
export type TestResult = {
  job: string;
  status: "ok" | "error" | "busy";
  items: number | null;
  error: string | null;
};

/** A log row written by the "Test all" button. */
export function isTestRun(run: AutomationRun): boolean {
  return (run.note ?? "").startsWith("Test run");
}

/** The headline and one line per job for the "Test all" results. */
export function summarizeTest(results: TestResult[]): { allOk: boolean; headline: string; lines: { job: string; ok: boolean; text: string }[] } {
  const lines = results.map((r) => ({
    job: jobLabel(r.job),
    ok: r.status === "ok",
    text:
      r.status === "ok"
        ? r.items && r.items > 0
          ? `Worked, ${r.items} done`
          : "Worked, nothing was due"
        : r.status === "busy"
          ? "Was already running, try again in a moment"
          : `Failed: ${r.error ?? "unknown error"}`,
  }));
  const failed = results.filter((r) => r.status !== "ok").length;
  return {
    allOk: failed === 0,
    headline:
      failed === 0
        ? `All ${results.length} jobs worked.`
        : `${failed} of ${results.length} ${results.length === 1 ? "job" : "jobs"} didn't work.`,
    lines,
  };
}

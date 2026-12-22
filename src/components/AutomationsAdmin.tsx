"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, ArrowLeft, CheckCircle2, CircleSlash, Clock, FlaskConical, HelpCircle, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { AppView } from "@/lib/subApps";
import {
  AUTOMATIONS,
  describeRun,
  filterRuns,
  isTestRun,
  jobLabel,
  jobStates,
  needsLook,
  summarizeTest,
  timeAgo,
  type AutomationOverview,
  type Health,
  type JobState,
  type RunFilter,
  type RunStatus,
  type TestResult,
} from "@/lib/automations";
import { cn } from "@/lib/utils";

/**
 * The admin's screen: how each automated job ran and where it broke. Reads public.automation_overview()
 * (supabase/automation_runs.sql), which only answers for the admin.
 */

const HEALTH_STYLE: Record<Health, { label: string; dot: string; text: string; icon: React.ElementType }> = {
  ok: { label: "OK", dot: "bg-emerald-400", text: "text-emerald-300", icon: CheckCircle2 },
  warning: { label: "Problems", dot: "bg-amber-400", text: "text-amber-300", icon: AlertTriangle },
  failing: { label: "Failing", dot: "bg-red-500", text: "text-red-300", icon: XCircle },
  late: { label: "Late", dot: "bg-orange-400", text: "text-orange-300", icon: Clock },
  off: { label: "Off", dot: "bg-neutral-500", text: "text-neutral-400", icon: CircleSlash },
  unknown: { label: "No data", dot: "bg-neutral-600", text: "text-neutral-400", icon: HelpCircle },
};

const RUN_STYLE: Record<RunStatus, string> = {
  ok: "bg-emerald-500/15 border-emerald-500/30 text-emerald-300",
  warning: "bg-amber-500/15 border-amber-500/30 text-amber-300",
  error: "bg-red-500/15 border-red-500/30 text-red-300",
};

const RUN_LABEL: Record<RunStatus, string> = { ok: "OK", warning: "Warning", error: "Error" };

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return (error as { message?: string } | null)?.message || "Something went wrong";
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function JobCard({ state, now }: { state: JobState; now: Date }) {
  const style = HEALTH_STYLE[state.health];
  const Icon = style.icon;
  const { definition, cron, logged } = state;
  const problem =
    state.health === "failing" && cron?.lastStatus === "failed" ? cron.lastFailure : logged?.lastProblem ?? cron?.lastFailure ?? null;
  const showProblem = state.health !== "ok" && state.health !== "off" && problem;

  return (
    <div className="p-4 rounded-2xl bg-neutral-900/75 border border-neutral-800">
      <div className="flex items-start gap-3">
        <span className={cn("mt-1.5 w-2.5 h-2.5 rounded-full flex-shrink-0", style.dot)} aria-hidden />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white truncate">{definition.label}</h3>
            <span className={cn("flex items-center gap-1 text-[11px] font-semibold flex-shrink-0", style.text)}>
              <Icon className="w-3.5 h-3.5" />
              {style.label}
            </span>
          </div>
          <p className="text-[11px] text-neutral-400 mt-0.5">
            {definition.source} · {definition.cadence}
          </p>
          <p className="text-xs text-neutral-200 mt-2">{state.summary}</p>
          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5 text-[11px] text-neutral-400">
            {cron && <span>Last ran {timeAgo(cron.lastRunAt, now)}</span>}
            {cron && <span>{cron.runs24h.toLocaleString()} runs today</span>}
            {cron && cron.failed24h > 0 && <span className="text-red-300">{cron.failed24h} failed</span>}
            {logged?.lastOkAt && definition.expectedGapMinutes && <span>Last worked {timeAgo(logged.lastOkAt, now)}</span>}
            {logged && logged.items24h > 0 && <span>{logged.items24h} sent or saved in the last day</span>}
          </div>
          {showProblem && (
            <p className="mt-2 px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/20 text-[11px] text-red-200 break-words">
              {problem}
              {logged?.lastProblemAt && <span className="text-red-300/70"> · {timeAgo(logged.lastProblemAt, now)}</span>}
            </p>
          )}
          <p className="text-[11px] text-neutral-500 mt-2">{definition.description}</p>
        </div>
      </div>
    </div>
  );
}

export function AutomationsAdmin({ onSwitchApp, tabs }: { onSwitchApp: (view: AppView) => void; tabs?: React.ReactNode }) {
  const [overview, setOverview] = useState<AutomationOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<RunFilter>("all");
  const [testing, setTesting] = useState(false);
  const [testResults, setTestResults] = useState<TestResult[] | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase) {
      setLoading(false);
      setError("Cloud sync isn't set up, so there's nothing to show.");
      return;
    }
    setLoading(true);
    const { data, error: loadError } = await supabase.rpc("automation_overview", { p_limit: 200 });
    setLoading(false);
    if (loadError) {
      const missing = loadError.code === "PGRST202" || loadError.code === "42883";
      setError(
        missing
          ? "The run log isn't set up in the database yet (supabase/automation_runs.sql)."
          : `Couldn't load the run log: ${getErrorMessage(loadError)}`
      );
      return;
    }
    setError(null);
    setOverview(data as AutomationOverview);
  }, []);

  // "Test all": runs each database job once now and logs every result, then reloads the screen.
  const testAll = useCallback(async () => {
    if (!supabase || testing) return;
    setTesting(true);
    setTestError(null);
    setTestResults(null);
    const { data, error: testFailed } = await supabase.rpc("automation_test_all");
    setTesting(false);
    if (testFailed) {
      const missing = testFailed.code === "PGRST202" || testFailed.code === "42883";
      setTestError(
        missing
          ? "The Test all button needs the latest database update (supabase/automation_runs.sql)."
          : `Couldn't run the test: ${getErrorMessage(testFailed)}`
      );
      return;
    }
    setTestResults(data as TestResult[]);
    await load();
  }, [load, testing]);

  const testSummary = useMemo(() => (testResults ? summarizeTest(testResults) : null), [testResults]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const now = useMemo(() => (overview ? new Date(overview.now) : new Date()), [overview]);
  const states = useMemo(() => (overview ? jobStates(overview) : []), [overview]);
  const attention = useMemo(() => needsLook(states), [states]);
  const runs = useMemo(() => (overview ? filterRuns(overview.runs, filter) : []), [overview, filter]);

  const filters: { id: RunFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "problems", label: "Problems" },
    ...AUTOMATIONS.map((a) => ({ id: a.id, label: a.label })),
  ];

  return (
    <div className="fixed inset-0 w-full bg-neutral-950 text-white flex flex-col overflow-y-auto overscroll-y-contain">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.10),transparent_55%)]" />
      <div className="relative w-full max-w-2xl mx-auto px-4 sm:px-6 pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-[calc(env(safe-area-inset-bottom,0px)+2rem)]">
        <header className="flex items-center gap-3 mb-5">
          <button
            type="button"
            onClick={() => onSwitchApp("home")}
            aria-label="Back to all apps"
            className="w-9 h-9 rounded-full bg-neutral-900 border border-neutral-800 flex items-center justify-center text-neutral-300 hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 via-teal-500 to-cyan-600 flex items-center justify-center">
            {tabs ? <ShieldCheck className="w-4.5 h-4.5 text-white" /> : <Activity className="w-4.5 h-4.5 text-white" />}
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-extrabold tracking-tight">{tabs ? "Admin" : "Automations"}</h1>
            <p className="text-[11px] text-neutral-400">How each automated job ran, and where it broke</p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Refresh"
            className="w-9 h-9 rounded-full bg-neutral-900 border border-neutral-800 flex items-center justify-center text-neutral-300 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} />
          </button>
        </header>
        {tabs}

        <div className="mb-4 flex items-center gap-3">
          <button
            type="button"
            onClick={() => void testAll()}
            disabled={testing || !supabase}
            className="h-10 px-4 rounded-full bg-emerald-500 text-neutral-950 text-sm font-bold flex items-center gap-2 hover:bg-emerald-400 disabled:opacity-60"
          >
            <FlaskConical className={cn("w-4 h-4", testing && "animate-pulse")} />
            {testing ? "Testing…" : "Test all"}
          </button>
          <p className="flex-1 text-[11px] text-neutral-400 leading-snug">
            Runs each database job once now. Reminders only go out if they&apos;re due, never twice.
          </p>
        </div>

        {testError && (
          <p className="mb-4 px-4 py-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">{testError}</p>
        )}

        {testSummary && (
          <div
            className={cn(
              "mb-4 px-4 py-3 rounded-2xl border",
              testSummary.allOk ? "bg-emerald-500/10 border-emerald-500/30" : "bg-red-500/10 border-red-500/30"
            )}
          >
            <p className={cn("text-sm font-semibold", testSummary.allOk ? "text-emerald-200" : "text-red-200")}>
              {testSummary.headline}
            </p>
            <ul className="mt-2 space-y-1">
              {testSummary.lines.map((line) => (
                <li key={line.job} className="flex items-start gap-2 text-xs">
                  {line.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 text-emerald-400 flex-shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 mt-0.5 text-red-400 flex-shrink-0" />
                  )}
                  <span className="text-neutral-200">
                    <span className="font-semibold">{line.job}:</span> {line.text}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] text-neutral-400">
              The UFC refresh runs from GitHub (Actions tab, UFC refresh, Run workflow). The Telegram bot is tested by
              sending it a message.
            </p>
          </div>
        )}

        {error && (
          <p className="mb-4 px-4 py-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">{error}</p>
        )}

        {overview && (
          <>
            <div
              className={cn(
                "mb-4 px-4 py-3 rounded-2xl border text-sm font-semibold",
                attention.length === 0
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
                  : "bg-amber-500/10 border-amber-500/30 text-amber-100"
              )}
            >
              {attention.length === 0
                ? "Everything is running normally."
                : `${attention.length} ${attention.length === 1 ? "job needs" : "jobs need"} a look: ${attention
                    .map((s) => s.definition.label)
                    .join(", ")}.`}
            </div>

            <section className="space-y-2.5 mb-6">
              {states.map((state) => (
                <JobCard key={state.definition.id} state={state} now={now} />
              ))}
            </section>

            <section>
              <div className="flex items-baseline justify-between mb-2">
                <h2 className="text-sm font-bold text-white">Run log</h2>
                <span className="text-[11px] text-neutral-500">Runs that did something or went wrong · kept 30 days</span>
              </div>
              <div className="flex gap-1.5 overflow-x-auto pb-2 mb-2 -mx-1 px-1" role="tablist" aria-label="Filter the run log">
                {filters.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="tab"
                    aria-selected={filter === f.id}
                    onClick={() => setFilter(f.id)}
                    className={cn(
                      "px-3 h-8 rounded-full border text-[11px] font-semibold whitespace-nowrap transition-colors",
                      filter === f.id
                        ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-200"
                        : "bg-neutral-900 border-neutral-800 text-neutral-300 hover:text-white"
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {runs.length === 0 ? (
                <p className="px-4 py-6 rounded-2xl bg-neutral-900/60 border border-neutral-800 text-center text-xs text-neutral-400">
                  {filter === "problems" ? "No problems logged." : "Nothing logged yet."}
                </p>
              ) : (
                <ul className="rounded-2xl bg-neutral-900/60 border border-neutral-800 divide-y divide-neutral-800">
                  {runs.map((run) => (
                    <li key={run.id} className="px-4 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white truncate">{jobLabel(run.job)}</span>
                        <span className="flex items-center gap-1.5 flex-shrink-0">
                          {isTestRun(run) && (
                            <span className="px-2 py-0.5 rounded-full border border-sky-500/40 bg-sky-500/10 text-sky-200 text-[10px] font-bold">
                              Test
                            </span>
                          )}
                          <span className={cn("px-2 py-0.5 rounded-full border text-[10px] font-bold", RUN_STYLE[run.status])}>
                            {RUN_LABEL[run.status]}
                          </span>
                        </span>
                      </div>
                      <p className={cn("text-xs mt-1 break-words", run.status === "ok" ? "text-neutral-300" : "text-red-200")}>
                        {describeRun(run)}
                      </p>
                      <p className="text-[10px] text-neutral-500 mt-1">
                        {formatTime(run.started_at)}
                        {run.repeats > 1 && run.finished_at && ` · last ${formatTime(run.finished_at)}`}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

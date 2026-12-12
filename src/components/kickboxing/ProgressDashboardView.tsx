"use client";

import React, { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  Clock,
  Flame,
  Minus,
  Plus,
  Scale,
  Target,
  Trophy,
} from "lucide-react";
import type { KickboxingProgress, WorkoutKind } from "@/types/kickboxing";
import { getFormattedDate } from "@/lib/storage";
import {
  DEFAULT_BODY_WEIGHT_KG,
  MAX_BODY_WEIGHT_KG,
  MIN_BODY_WEIGHT_KG,
  getEntryCalories,
} from "@/lib/calories";
import {
  addDays,
  getDailyTotals,
  getKindBreakdown,
  getPersonalRecords,
  getStreaks,
  getWeekStart,
  getWeeklySeries,
  parseDay,
  percentChange,
  summarizePeriod,
} from "@/lib/progressStats";
import { IOS_EASE } from "@/lib/animations";
import { cn } from "@/lib/utils";
import type { CloudSyncNote } from "./DailySessionView";

type RangeId = "7d" | "30d" | "90d" | "all";
type ChartMetric = "calories" | "minutes";

const RANGES: Array<{ id: RangeId; label: string; days: number | null }> = [
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
  { id: "all", label: "All time", days: null },
];

const KIND_LABELS: Record<WorkoutKind, string> = {
  "daily-session": "Daily sessions",
  timer: "Round-timer workouts",
  lesson: "Skill lessons",
};

const CHART_WEEKS = 12;
const HEATMAP_WEEKS = 18;
const DEFAULT_WEEKLY_GOAL = 4;
const RECENT_ENTRIES = 8;
// Sequential single-hue ramp (amber), dim -> bright on the dark surface. Index 0 = no training.
const HEAT_STEPS = ["#262626", "#78350f", "#b45309", "#f59e0b", "#fcd34d"];
const WEEKDAY_LABELS = ["Mon", "", "Wed", "", "Fri", "", "Sun"];

interface ProgressDashboardViewProps {
  progress: KickboxingProgress;
  cloudSyncNote: CloudSyncNote;
  onBodyWeightChange: (weightKg: number) => void;
  onWeeklyGoalChange: (sessions: number) => void;
  onStartTraining: () => void;
}

function formatShortDate(day: string): string {
  return parseDay(day).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatNumber(value: number): string {
  return value.toLocaleString();
}

export function ProgressDashboardView({
  progress,
  cloudSyncNote,
  onBodyWeightChange,
  onWeeklyGoalChange,
  onStartTraining,
}: ProgressDashboardViewProps) {
  const [rangeId, setRangeId] = useState<RangeId>("30d");
  const [metric, setMetric] = useState<ChartMetric>("calories");
  const today = getFormattedDate(0);
  const log = progress.workoutLog;
  const weight = progress.bodyWeightKg;
  const range = RANGES.find((option) => option.id === rangeId) ?? RANGES[1];

  const stats = useMemo(() => {
    const start = range.days ? addDays(today, -(range.days - 1)) : null;
    const current = summarizePeriod(log, weight, start, today);
    const previous =
      range.days && start
        ? summarizePeriod(log, weight, addDays(start, -range.days), addDays(start, -1))
        : null;
    const weekStart = getWeekStart(today);
    const thisWeek = summarizePeriod(log, weight, weekStart, today);
    return {
      current,
      previous,
      thisWeek,
      weekly: getWeeklySeries(log, weight, today, CHART_WEEKS),
      daily: getDailyTotals(log, weight),
      breakdown: getKindBreakdown(log, weight, start, today),
      streaks: getStreaks(log, today),
      records: getPersonalRecords(log, weight, today),
    };
  }, [log, weight, today, range.days]);

  const weeklyGoal = progress.weeklyGoalSessions ?? DEFAULT_WEEKLY_GOAL;
  const goalPct = Math.min(100, Math.round((stats.thisWeek.trainingDays / weeklyGoal) * 100));
  const hasData = log.length > 0;

  return (
    <div className="space-y-4 lg:space-y-5">
      {/* Filters: one row above the charts */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex p-1 rounded-full bg-neutral-900 border border-neutral-800" role="tablist" aria-label="Time range">
          {RANGES.map((option) => (
            <button
              key={option.id}
              type="button"
              role="tab"
              aria-selected={rangeId === option.id}
              onClick={() => setRangeId(option.id)}
              className={cn(
                "px-3 py-1.5 rounded-full text-[11px] font-bold transition-colors",
                rangeId === option.id ? "bg-neutral-800 text-white" : "text-neutral-400 hover:text-white"
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className={cn("text-[11px]", cloudSyncNote.isError ? "text-red-400" : "text-neutral-500")}>
          {cloudSyncNote.text}
        </p>
      </div>

      {!hasData && (
        <div className="p-6 rounded-3xl bg-neutral-900/60 border border-dashed border-neutral-700 text-center space-y-3">
          <Activity className="w-8 h-8 text-amber-400 mx-auto" />
          <div>
            <p className="text-sm font-bold text-white">No workouts logged yet</p>
            <p className="text-xs text-neutral-400 mt-1">
              Finish a session and your calories, minutes and streaks show up here.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartTraining}
            className="px-4 py-2.5 rounded-2xl bg-red-500 hover:bg-red-400 text-white text-xs font-bold"
          >
            Start today&apos;s session
          </button>
        </div>
      )}

      {/* KPI tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <StatTile
          icon={Flame}
          label="Calories burned"
          value={formatNumber(stats.current.calories)}
          unit="kcal"
          change={stats.previous ? percentChange(stats.current.calories, stats.previous.calories) : null}
        />
        <StatTile
          icon={Activity}
          label="Workouts"
          value={formatNumber(stats.current.workouts)}
          unit={stats.current.lessons ? `+ ${stats.current.lessons} lessons` : ""}
          change={stats.previous ? percentChange(stats.current.workouts, stats.previous.workouts) : null}
        />
        <StatTile
          icon={Clock}
          label="Active minutes"
          value={formatNumber(stats.current.minutes)}
          unit="min"
          change={stats.previous ? percentChange(stats.current.minutes, stats.previous.minutes) : null}
        />
        <StatTile
          icon={CalendarDays}
          label="Training days"
          value={formatNumber(stats.current.trainingDays)}
          unit={range.days ? `of ${range.days}` : "total"}
          change={stats.previous ? percentChange(stats.current.trainingDays, stats.previous.trainingDays) : null}
        />
      </div>
      {range.days && (
        <p className="-mt-2 text-[10px] text-neutral-500">Change compared with the {range.days} days before.</p>
      )}

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-5 space-y-4 lg:space-y-0">
        <div className="space-y-4">
          <WeeklyChart weeks={stats.weekly} metric={metric} onMetricChange={setMetric} />
          <ActivityHeatmap daily={stats.daily} today={today} />
        </div>

        <div className="space-y-4">
          {/* Weekly goal */}
          <section className="p-4 rounded-3xl bg-neutral-900/60 border border-neutral-800 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-400 flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-amber-400" /> This week
              </h2>
              <span className="text-[11px] text-neutral-500">
                {stats.thisWeek.calories} kcal · {stats.thisWeek.minutes} min
              </span>
            </div>
            <div className="flex items-end justify-between">
              <p className="text-3xl font-extrabold font-mono text-white">
                {stats.thisWeek.trainingDays}
                <span className="text-base text-neutral-500">/{weeklyGoal} days</span>
              </p>
              <div className="flex items-center gap-1">
                <IconButton
                  label="Lower weekly goal"
                  onClick={() => onWeeklyGoalChange(Math.max(1, weeklyGoal - 1))}
                  icon={Minus}
                />
                <IconButton
                  label="Raise weekly goal"
                  onClick={() => onWeeklyGoalChange(Math.min(7, weeklyGoal + 1))}
                  icon={Plus}
                />
              </div>
            </div>
            <div
              className="h-2 w-full rounded-full bg-neutral-800 overflow-hidden"
              role="progressbar"
              aria-valuenow={goalPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Weekly goal progress"
            >
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${goalPct}%` }}
                transition={{ duration: 0.6, ease: IOS_EASE }}
                className="h-full rounded-full bg-amber-400"
              />
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <MiniStat label="Current streak" value={`${stats.streaks.current} d`} />
              <MiniStat label="Longest streak" value={`${stats.streaks.longest} d`} />
            </div>
          </section>

          {/* Breakdown by activity */}
          <section className="p-4 rounded-3xl bg-neutral-900/60 border border-neutral-800 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-400">Where the calories came from</h2>
            <KindBars breakdown={stats.breakdown} />
          </section>

          {/* Personal records */}
          <section className="p-4 rounded-3xl bg-neutral-900/60 border border-neutral-800 space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-400 flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5 text-amber-400" /> Personal records
            </h2>
            <RecordRow label="Longest workout" value={`${stats.records.longestWorkoutMinutes} min`} />
            <RecordRow label="Most calories in a day" value={`${formatNumber(stats.records.mostCaloriesInADay)} kcal`} />
            <RecordRow label="Best week" value={`${formatNumber(stats.records.bestWeekCalories)} kcal`} />
            <RecordRow label="Total XP" value={formatNumber(progress.xp)} />
          </section>

          <BodyWeightCard weightKg={progress.bodyWeightKg} onChange={onBodyWeightChange} />
        </div>
      </div>

      {hasData && (
        <section className="p-4 rounded-3xl bg-neutral-900/60 border border-neutral-800">
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-400 mb-2">Recent activity</h2>
          <ul className="divide-y divide-neutral-800/80">
            {[...log]
              .reverse()
              .slice(0, RECENT_ENTRIES)
              .map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-white truncate">{KIND_LABELS[entry.kind]}</p>
                    <p className="text-neutral-500">{formatShortDate(entry.performedOn)}</p>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-neutral-300 flex-shrink-0">
                    <span>{entry.minutes} min</span>
                    <span>{getEntryCalories(entry, weight)} kcal</span>
                    <span className="text-amber-300">+{entry.xp} XP</span>
                  </div>
                </li>
              ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function StatTile({
  icon: Icon,
  label,
  value,
  unit,
  change,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  unit: string;
  change: number | null;
}) {
  return (
    <div className="p-3.5 rounded-2xl bg-neutral-900/60 border border-neutral-800">
      <p className="text-[11px] font-semibold text-neutral-400 flex items-center gap-1.5">
        <Icon className="w-3.5 h-3.5 text-amber-400" />
        {label}
      </p>
      <p className="mt-1.5 text-2xl font-extrabold font-mono text-white leading-none">
        {value}
        {unit && <span className="ml-1 text-[11px] font-semibold text-neutral-500">{unit}</span>}
      </p>
      {change !== null && (
        <p
          className={cn(
            "mt-1.5 text-[11px] font-semibold flex items-center gap-0.5",
            change >= 0 ? "text-emerald-400" : "text-neutral-400"
          )}
        >
          {change >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
          {change >= 0 ? "+" : ""}
          {change}%
        </p>
      )}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-2.5 rounded-xl bg-neutral-950/60 border border-neutral-800">
      <p className="text-[10px] text-neutral-500">{label}</p>
      <p className="text-sm font-bold font-mono text-white">{value}</p>
    </div>
  );
}

function RecordRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-neutral-400">{label}</span>
      <span className="font-mono font-bold text-white">{value}</span>
    </div>
  );
}

function IconButton({
  label,
  onClick,
  icon: Icon,
}: {
  label: string;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="w-8 h-8 rounded-full bg-neutral-800 hover:bg-neutral-700 text-neutral-200 flex items-center justify-center"
    >
      <Icon className="w-3.5 h-3.5" />
    </button>
  );
}

function WeeklyChart({
  weeks,
  metric,
  onMetricChange,
}: {
  weeks: ReturnType<typeof getWeeklySeries>;
  metric: ChartMetric;
  onMetricChange: (metric: ChartMetric) => void;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const values = weeks.map((week) => (metric === "calories" ? week.calories : week.minutes));
  const max = Math.max(0, ...values);
  const niceMax = max > 0 ? niceCeil(max) : 10;
  const unit = metric === "calories" ? "kcal" : "min";
  const active = hovered !== null ? weeks[hovered] : weeks[weeks.length - 1];
  const activeIndex = hovered ?? weeks.length - 1;

  return (
    <section className="p-4 rounded-3xl bg-neutral-900/60 border border-neutral-800">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-400">Weekly trend</h2>
          <p className="mt-1 text-sm text-white">
            <span className="font-mono font-extrabold text-lg">{formatNumber(values[activeIndex])}</span>{" "}
            <span className="text-neutral-400 text-xs">
              {unit} · week of {formatShortDate(active.weekStart)} · {active.workouts} workouts
            </span>
          </p>
        </div>
        <div className="flex p-0.5 rounded-full bg-neutral-950 border border-neutral-800 flex-shrink-0">
          {(["calories", "minutes"] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => onMetricChange(option)}
              aria-pressed={metric === option}
              className={cn(
                "px-2.5 py-1 rounded-full text-[10px] font-bold",
                metric === option ? "bg-neutral-800 text-white" : "text-neutral-500 hover:text-white"
              )}
            >
              {option === "calories" ? "Calories" : "Minutes"}
            </button>
          ))}
        </div>
      </div>

      <div className="relative h-40 flex">
        {/* Recessive grid: 0, half, max */}
        <div className="absolute inset-0 bottom-5 flex flex-col justify-between pointer-events-none">
          {[niceMax, niceMax / 2, 0].map((tick) => (
            <div key={tick} className="flex items-center gap-2">
              <span className="w-8 text-right text-[9px] font-mono text-neutral-600">{formatNumber(Math.round(tick))}</span>
              <div className="flex-1 border-t border-neutral-800/80" />
            </div>
          ))}
        </div>
        <div className="relative flex-1 ml-10 flex items-end gap-[2px] pb-5" onMouseLeave={() => setHovered(null)}>
          {weeks.map((week, index) => {
            const value = values[index];
            const heightPct = (value / niceMax) * 100;
            const isActive = index === activeIndex;
            return (
              <button
                key={week.weekStart}
                type="button"
                onMouseEnter={() => setHovered(index)}
                onFocus={() => setHovered(index)}
                onClick={() => setHovered(index)}
                aria-label={`Week of ${formatShortDate(week.weekStart)}: ${value} ${unit}, ${week.workouts} workouts`}
                className="relative flex-1 h-full flex items-end group"
              >
                <motion.div
                  initial={false}
                  animate={{ height: `${Math.max(value > 0 ? 3 : 0, heightPct)}%` }}
                  transition={{ duration: 0.4, ease: IOS_EASE }}
                  className={cn(
                    "w-full rounded-t-[4px] transition-colors",
                    isActive ? "bg-amber-300" : "bg-amber-500/80 group-hover:bg-amber-400"
                  )}
                />
                {(index === 0 || index === weeks.length - 1 || index % 4 === 0) && (
                  <span className="absolute -bottom-5 left-1/2 -translate-x-1/2 text-[9px] text-neutral-500 whitespace-nowrap">
                    {formatShortDate(week.weekStart)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function niceCeil(value: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const steps = [1, 2, 2.5, 5, 10];
  const step = steps.find((candidate) => candidate * magnitude >= value) ?? 10;
  return step * magnitude;
}

function heatLevel(calories: number, max: number): number {
  if (calories <= 0) return 0;
  const ratio = calories / max;
  if (ratio > 0.75) return 4;
  if (ratio > 0.5) return 3;
  if (ratio > 0.25) return 2;
  return 1;
}

function ActivityHeatmap({ daily, today }: { daily: Map<string, { calories: number; minutes: number }>; today: string }) {
  const [hovered, setHovered] = useState<string | null>(null);
  const firstMonday = addDays(getWeekStart(today), -7 * (HEATMAP_WEEKS - 1));
  const columns = Array.from({ length: HEATMAP_WEEKS }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => addDays(firstMonday, week * 7 + weekday))
  );
  const max = Math.max(1, ...columns.flat().map((day) => daily.get(day)?.calories ?? 0));
  const hoveredTotals = hovered ? daily.get(hovered) : undefined;

  return (
    <section className="p-4 rounded-3xl bg-neutral-900/60 border border-neutral-800">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-400">Training calendar</h2>
        <p className="text-[11px] text-neutral-400 font-mono min-h-[1em]">
          {hovered
            ? `${formatShortDate(hovered)} · ${hoveredTotals?.calories ?? 0} kcal · ${hoveredTotals?.minutes ?? 0} min`
            : `Last ${HEATMAP_WEEKS} weeks`}
        </p>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1" onMouseLeave={() => setHovered(null)}>
        <div className="flex flex-col gap-[3px] flex-shrink-0">
          {WEEKDAY_LABELS.map((label, index) => (
            <span key={index} className="h-3 sm:h-3.5 text-[9px] leading-3 sm:leading-[14px] text-neutral-600">
              {label}
            </span>
          ))}
        </div>
        {columns.map((days) => (
          <div key={days[0]} className="flex flex-col gap-[3px] flex-shrink-0">
            {days.map((day) => {
              const totals = daily.get(day);
              const future = day > today;
              return (
                <button
                  key={day}
                  type="button"
                  disabled={future}
                  onMouseEnter={() => setHovered(day)}
                  onFocus={() => setHovered(day)}
                  onClick={() => setHovered(day)}
                  aria-label={`${formatShortDate(day)}: ${totals?.calories ?? 0} kcal`}
                  className={cn(
                    "w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-[3px]",
                    future && "opacity-0",
                    day === today && "ring-1 ring-neutral-400",
                    hovered === day && "ring-1 ring-white"
                  )}
                  style={{ backgroundColor: HEAT_STEPS[heatLevel(totals?.calories ?? 0, max)] }}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="flex items-center justify-end gap-1 mt-2 text-[9px] text-neutral-500">
        <span>Less</span>
        {HEAT_STEPS.map((color) => (
          <span key={color} className="w-2.5 h-2.5 rounded-[2px]" style={{ backgroundColor: color }} />
        ))}
        <span>More kcal</span>
      </div>
    </section>
  );
}

function KindBars({ breakdown }: { breakdown: ReturnType<typeof getKindBreakdown> }) {
  const total = breakdown.reduce((sum, item) => sum + item.calories, 0);
  if (total === 0) return <p className="text-xs text-neutral-500">Nothing logged in this range yet.</p>;
  return (
    <ul className="space-y-2.5">
      {breakdown.map((item) => {
        const pct = Math.round((item.calories / total) * 100);
        return (
          <li key={item.kind} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-neutral-300">
                {KIND_LABELS[item.kind]} <span className="text-neutral-500">× {item.count}</span>
              </span>
              <span className="font-mono text-white">
                {formatNumber(item.calories)} kcal <span className="text-neutral-500">({pct}%)</span>
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-neutral-800 overflow-hidden">
              <div className="h-full rounded-full bg-amber-500" style={{ width: `${pct}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function BodyWeightCard({ weightKg, onChange }: { weightKg?: number; onChange: (weightKg: number) => void }) {
  const [draft, setDraft] = useState(weightKg ? String(weightKg) : "");
  const parsed = Number(draft);
  const valid = draft !== "" && parsed >= MIN_BODY_WEIGHT_KG && parsed <= MAX_BODY_WEIGHT_KG;
  const changed = valid && parsed !== weightKg;

  return (
    <section className="p-4 rounded-3xl bg-neutral-900/60 border border-neutral-800 space-y-2.5">
      <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-400 flex items-center gap-1.5">
        <Scale className="w-3.5 h-3.5 text-amber-400" /> Body weight
      </h2>
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (changed) onChange(Math.round(parsed * 10) / 10);
        }}
      >
        <input
          type="number"
          inputMode="decimal"
          step="0.1"
          min={MIN_BODY_WEIGHT_KG}
          max={MAX_BODY_WEIGHT_KG}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={String(DEFAULT_BODY_WEIGHT_KG)}
          aria-label="Body weight in kilograms"
          className="w-24 bg-neutral-950/70 border border-neutral-800 rounded-xl px-3 py-2 text-sm text-white font-mono outline-none focus:border-amber-500 select-text"
        />
        <span className="text-xs text-neutral-500">kg</span>
        <button
          type="submit"
          disabled={!changed}
          className="ml-auto px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-neutral-950 text-xs font-bold"
        >
          Save
        </button>
      </form>
      <p className="text-[11px] text-neutral-500 leading-relaxed">
        {weightKg ? "" : `Using ${DEFAULT_BODY_WEIGHT_KG} kg until you set yours. `}
        Calories are estimates from exercise intensity (MET) and your weight, and older workouts are
        estimated from their minutes.
      </p>
    </section>
  );
}

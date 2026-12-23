"use client";

import React, { useState, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  CheckCircle2,
  ChevronDown,
  Sparkles,
  Clock,
  Mic,
  Plus,
} from "lucide-react";
import { Task, Project, Priority } from "@/types/flowstate";
import { compareByTime, isQuickTask } from "@/lib/taskTime";
import { TaskItem } from "./TaskItem";
import { RevealText } from "@/components/shared/Effects";
import { fireConfetti } from "@/lib/effects";
import { OverdueSection } from "./OverdueSection";
import { isDateOverdue, isDateToday, getFormattedDate, formatFriendlyDate } from "@/lib/storage";
import { useTodayKey } from "@/lib/useTodayKey";
import { IOS_EASE, SPRING_BOUNCE } from "@/lib/animations";
import { parseQuickTaskInput } from "@/lib/taskParser";

interface TodayViewProps {
  tasks: Task[];
  projects: Project[];
  onTaskToggle: (id: string) => void;
  onTaskPress: (id: string) => void;
  onStartFocus: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onRescheduleOverdue: (targetDate: string) => void;
  onAddTask: () => void;
  onQuickAddTask?: (data: {
    title: string;
    projectId?: string;
    priority?: Priority;
    dueDate?: string;
    dueTime?: string;
    wholeDay?: boolean;
    durationMinutes?: number;
  }) => void;
  onOpenRamble: () => void;
}

export const TodayView = React.memo(function TodayView({
  tasks,
  projects,
  onTaskToggle,
  onTaskPress,
  onStartFocus,
  onDeleteTask,
  onRescheduleOverdue,
  onAddTask,
  onQuickAddTask,
  onOpenRamble,
}: TodayViewProps) {
  const [isOverdueExpanded, setIsOverdueExpanded] = useState(true);
  const [showCompleted, setShowCompleted] = useState(false);
  const [quickTitle, setQuickTitle] = useState("");
  const [quickFilter, setQuickFilter] = useState<"all" | "p1" | "quick" | "deep" | string>("all");

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  // Categorize tasks. The lists are worked out again when the day changes (midnight with the
  // app open), since "today" and "overdue" read the clock.
  const todayKey = useTodayKey();
  const overdueTasks = useMemo(
    () => tasks.filter((t) => !t.isCompleted && isDateOverdue(t.dueDate)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, todayKey]
  );
  const todayActiveTasks = useMemo(
    () =>
      tasks
        .filter(
          (t) =>
            !t.isCompleted &&
            (isDateToday(t.dueDate) || (!t.dueDate && !isDateOverdue(t.dueDate)))
        )
        .sort(compareByTime),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, todayKey]
  );
  const filteredTodayActiveTasks = useMemo(() => {
    if (quickFilter === "all") return todayActiveTasks;
    if (quickFilter === "p1") return todayActiveTasks.filter((t) => t.priority === 1);
    if (quickFilter === "quick") return todayActiveTasks.filter(isQuickTask);
    if (quickFilter === "deep") return todayActiveTasks.filter((t) => (t.durationMinutes || 25) >= 45);
    return todayActiveTasks.filter((t) => t.projectId === quickFilter);
  }, [todayActiveTasks, quickFilter]);
  const todayActiveProjectIds = useMemo(
    () => Array.from(new Set(todayActiveTasks.map((t) => t.projectId))),
    [todayActiveTasks]
  );
  const todayCompletedTasks = useMemo(
    () => tasks.filter((t) => t.isCompleted && (isDateToday(t.dueDate) || !t.dueDate)),
    [tasks]
  );

  // Statistics
  const totalTodayTasks = todayActiveTasks.length + todayCompletedTasks.length;
  const completionPercentage =
    totalTodayTasks > 0
      ? Math.round((todayCompletedTasks.length / totalTodayTasks) * 100)
      : 0;

  const totalFocusMinutesPlanned = todayActiveTasks.reduce(
    (sum, t) => (t.wholeDay ? sum : sum + (t.durationMinutes || 25)),
    0
  );

  const [todayDateString, setTodayDateString] = useState("");

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setTodayDateString(
        new Date().toLocaleDateString("en-US", {
          weekday: "long",
          month: "short",
          day: "numeric",
        })
      );
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return (
    <div className="flex-1 min-h-0 w-full overflow-y-auto overscroll-y-contain">
      <div className="pb-36 lg:pb-12 px-4 lg:px-8 pt-1 max-w-2xl lg:max-w-5xl mx-auto w-full">
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-8 lg:items-start">
      <div className="min-w-0">
      {/* Today Main Header */}
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: IOS_EASE }}
        className="mb-5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-3xl font-extrabold tracking-tight text-white">
              Today
            </h1>
            <p className="text-xs text-neutral-400 font-medium mt-0.5">
              {todayDateString}
            </p>
          </div>

          {/* Quick Ramble / Voice Brain Dump shortcut */}
          <motion.button
            type="button"
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.94 }}
            transition={SPRING_BOUNCE}
            onClick={onOpenRamble}
            className="lg:hidden flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-semibold hover:bg-red-500/20 transition-all shadow-sm"
            title="Voice Brain Dump"
          >
            <Mic className="w-3.5 h-3.5" />
            <span>Ramble</span>
          </motion.button>
        </div>

        {/* Mobile Daily Progress & Goal Card (on desktop moved to right rail) */}
        {totalTodayTasks > 0 && (
          <div
            className={`lg:hidden mt-4 p-3.5 rounded-2xl border glass transition-colors duration-500 ${
              completionPercentage === 100
                ? "bg-emerald-950/30 border-emerald-500/40 shadow-lg shadow-emerald-500/10"
                : "bg-neutral-900/60 border-neutral-800"
            }`}
          >
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="text-neutral-400 font-medium flex items-center gap-1.5">
                <span>Daily Focus Progress</span>
                {completionPercentage === 100 && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                    All caught up!
                  </span>
                )}
              </span>
              <span className="text-white font-mono font-semibold">
                {todayCompletedTasks.length}/{totalTodayTasks} done ({completionPercentage}%)
              </span>
            </div>

            {/* Progress bar with smooth ease */}
            <div className="w-full h-2 rounded-full bg-neutral-800 overflow-hidden">
              <motion.div
                className={`h-full rounded-full ${
                  completionPercentage === 100
                    ? "bg-gradient-to-r from-emerald-500 to-teal-400"
                    : "bg-gradient-to-r from-red-500 to-amber-500"
                }`}
                initial={{ width: 0 }}
                animate={{ width: `${completionPercentage}%` }}
                transition={{ duration: 0.75, ease: IOS_EASE }}
              />
            </div>

            <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-neutral-800/60 text-[11px] text-neutral-400">
              <span className="flex items-center gap-1">
                <Clock className="w-3 h-3 text-neutral-400" />
                <span>{totalFocusMinutesPlanned}m focus planned</span>
              </span>
              <span className="text-neutral-400">
                {todayActiveTasks.length} task{todayActiveTasks.length !== 1 ? "s" : ""} remaining
              </span>
            </div>
          </div>
        )}
      </motion.div>

      {/* Overdue Tasks Section */}
      <OverdueSection
        tasks={overdueTasks}
        projects={projects}
        isExpanded={isOverdueExpanded}
        onToggle={() => setIsOverdueExpanded(!isOverdueExpanded)}
        onRescheduleAll={onRescheduleOverdue}
        onTaskToggle={onTaskToggle}
        onTaskPress={onTaskPress}
        onStartFocus={onStartFocus}
        onDeleteTask={onDeleteTask}
      />

        {/* Active Today Tasks */}
      <div className="mb-6">
        <div className="flex items-center justify-between py-2 px-1 mb-1">
          <h2 className="font-semibold text-white text-[15px] tracking-tight">
            Today&apos;s Focus
          </h2>
          <span className="text-xs text-neutral-500">
            {filteredTodayActiveTasks.length}
            {quickFilter !== "all" ? ` of ${todayActiveTasks.length}` : ""} active
          </span>
        </div>

        {/* Quick Filter Strip */}
        {todayActiveTasks.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2.5">
            {(
              [
                { key: "all", label: "All" },
                { key: "p1", label: "P1 Urgent" },
                { key: "quick", label: "Quick <=15m" },
                { key: "deep", label: "Deep >=45m" },
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setQuickFilter(f.key)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border whitespace-nowrap flex-shrink-0 transition-colors ${
                  quickFilter === f.key
                    ? "bg-red-500/15 border-red-500/50 text-red-300"
                    : "bg-neutral-900/70 border-neutral-800 text-neutral-400 hover:text-white"
                }`}
              >
                {f.label}
              </button>
            ))}
            {todayActiveProjectIds.map((pid) => {
              const proj = projectMap.get(pid);
              if (!proj) return null;
              return (
                <button
                  key={pid}
                  type="button"
                  onClick={() => setQuickFilter(quickFilter === pid ? "all" : pid)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border whitespace-nowrap flex-shrink-0 transition-colors ${
                    quickFilter === pid
                      ? "bg-neutral-800 border-neutral-600 text-white"
                      : "bg-neutral-900/70 border-neutral-800 text-neutral-400 hover:text-white"
                  }`}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                    style={{ backgroundColor: proj.color }}
                  />
                  <span>{proj.name}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Inline Quick-Add with Smart Parsing */}
        {onQuickAddTask && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!quickTitle.trim()) return;
              const parsed = parseQuickTaskInput(quickTitle, projects);
              onQuickAddTask({
                title: parsed.title,
                dueDate: parsed.dueDate || getFormattedDate(0),
                dueTime: parsed.dueTime,
                wholeDay: parsed.wholeDay,
                priority: parsed.priority || 3,
                durationMinutes: parsed.durationMinutes || 25,
                projectId: parsed.projectId || "proj-inbox",
              });
              setQuickTitle("");
            }}
            className="mb-3"
          >
            <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-neutral-900/50 border border-neutral-800/80 focus-within:border-red-500/60 transition-colors">
              <Plus className="w-4 h-4 text-red-400 flex-shrink-0" />
              <input
                type="text"
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="Quick add... (try 'Review PR tomorrow 2pm p1 30m')"
                className="flex-1 min-w-0 bg-transparent text-sm text-white placeholder-neutral-500 outline-none select-text"
              />
              {quickTitle.trim() && (
                <button
                  type="submit"
                  className="px-2.5 py-1 rounded-full bg-red-500 hover:bg-red-400 text-white text-[11px] font-semibold transition-colors flex-shrink-0"
                >
                  Add
                </button>
              )}
            </div>
            {quickTitle.trim() && (() => {
              const p = parseQuickTaskInput(quickTitle, projects);
              const hasAny = p.dueDate || p.dueTime || p.wholeDay || p.priority || p.durationMinutes || p.projectId;
              if (!hasAny) return null;
              return (
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5 px-1 text-[10px] text-neutral-400">
                  {p.dueDate && (
                    <span className="px-2 py-0.5 rounded-full bg-red-500/15 text-red-300">
                      {formatFriendlyDate(p.dueDate)}
                    </span>
                  )}
                  {p.wholeDay && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300">Whole day</span>
                  )}
                  {p.dueTime && (
                    <span className="px-2 py-0.5 rounded-full bg-neutral-800 font-mono text-neutral-300">
                      {p.dueTime}
                    </span>
                  )}
                  {p.priority && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 font-bold">
                      P{p.priority}
                    </span>
                  )}
                  {p.durationMinutes && (
                    <span className="px-2 py-0.5 rounded-full bg-neutral-800 font-mono text-neutral-300">
                      {p.durationMinutes}m
                    </span>
                  )}
                  {p.projectId && (
                    <span className="px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300">
                      #{projects.find((pr) => pr.id === p.projectId)?.name}
                    </span>
                  )}
                </div>
              );
            })()}
          </form>
        )}

        {filteredTodayActiveTasks.length > 0 ? (
          <div className="bg-neutral-900/30 rounded-2xl border border-neutral-800/80 overflow-hidden">
            <AnimatePresence initial={false}>
              {filteredTodayActiveTasks.map((task) => (
                <TaskItem
                  key={task.id}
                  task={task}
                  project={projectMap.get(task.projectId)}
                  onToggle={() => {
                    // Confetti burst when this ticks off the last task left for today.
                    if (todayActiveTasks.length === 1 && todayActiveTasks[0].id === task.id) fireConfetti();
                    onTaskToggle(task.id);
                  }}
                  onPress={() => onTaskPress(task.id)}
                  onStartFocus={() => onStartFocus(task.id)}
                  onDelete={() => onDeleteTask(task.id)}
                />
              ))}
            </AnimatePresence>
          </div>
        ) : todayActiveTasks.length > 0 ? (
          <div className="p-6 rounded-2xl bg-neutral-900/20 border border-neutral-800/60 text-center">
            <p className="text-xs text-neutral-400">No active tasks match this filter.</p>
            <button
              type="button"
              onClick={() => setQuickFilter("all")}
              className="mt-2.5 px-3 py-1 rounded-full bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-medium transition-colors"
            >
              Show all today
            </button>
          </div>
        ) : (
          <div className="p-8 rounded-2xl bg-neutral-900/20 border border-neutral-800/60 text-center">
            <div className="w-12 h-12 rounded-full bg-neutral-800/60 border border-neutral-700/60 flex items-center justify-center mx-auto mb-3 text-neutral-400">
              <Sparkles className="w-5 h-5 text-amber-400" />
            </div>
            <p className="text-sm font-semibold text-white">
              <RevealText text="All clear for today" />
            </p>
            <p className="text-xs text-neutral-400 mt-1 max-w-xs mx-auto">
              You have completed all scheduled tasks. Take a deep breath or plan your next move.
            </p>
            <div className="flex items-center justify-center gap-2 mt-4">
              <button
                onClick={onAddTask}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-medium transition-all"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Task</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Completed Tasks Accordion */}
      {todayCompletedTasks.length > 0 && (
        <div className="mt-6 border-t border-neutral-800/80 pt-4">
          <button
            type="button"
            onClick={() => setShowCompleted(!showCompleted)}
            className="w-full flex items-center justify-between py-2 text-xs text-neutral-400 hover:text-neutral-300 font-medium transition-colors"
          >
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-neutral-500" />
              <span>Completed ({todayCompletedTasks.length})</span>
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-200 ${
                showCompleted ? "rotate-180" : ""
              }`}
            />
          </button>

          <AnimatePresence>
            {showCompleted && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden bg-neutral-950/40 rounded-xl border border-neutral-900 mt-2"
              >
                {todayCompletedTasks.map((task) => (
                  <TaskItem
                    key={task.id}
                    task={task}
                    project={projectMap.get(task.projectId)}
                    onToggle={() => onTaskToggle(task.id)}
                    onPress={() => onTaskPress(task.id)}
                    onDelete={() => onDeleteTask(task.id)}
                  />
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
      </div>

      {/* Desktop Right Summary & Quick Actions Rail */}
      <aside className="hidden lg:flex flex-col gap-4 sticky top-2">
        <div
          className={`p-4 rounded-2xl border glass transition-colors duration-500 ${
            completionPercentage === 100 && totalTodayTasks > 0
              ? "bg-emerald-950/30 border-emerald-500/40 shadow-lg shadow-emerald-500/10"
              : "bg-neutral-900/60 border-neutral-800"
          }`}
        >
          <div className="flex items-center justify-between text-xs mb-2">
            <span className="text-neutral-400 font-semibold">Daily Focus Progress</span>
            <span className="text-white font-mono font-bold">{completionPercentage}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-neutral-800 overflow-hidden">
            <motion.div
              className={`h-full rounded-full ${
                completionPercentage === 100 && totalTodayTasks > 0
                  ? "bg-gradient-to-r from-emerald-500 to-teal-400"
                  : "bg-gradient-to-r from-red-500 to-amber-500"
              }`}
              initial={{ width: 0 }}
              animate={{ width: `${completionPercentage}%` }}
              transition={{ duration: 0.75, ease: IOS_EASE }}
            />
          </div>
          <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-neutral-800/70 text-xs">
            <div>
              <p className="text-[11px] text-neutral-500">Remaining</p>
              <p className="font-mono font-bold text-white mt-0.5">
                {todayActiveTasks.length} task{todayActiveTasks.length !== 1 ? "s" : ""}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-neutral-500">Focus Planned</p>
              <p className="font-mono font-bold text-white mt-0.5">{totalFocusMinutesPlanned}m</p>
            </div>
          </div>
          {overdueTasks.length > 0 && (
            <p className="mt-3 text-[11px] text-red-400 font-medium">
              {overdueTasks.length} overdue item{overdueTasks.length !== 1 ? "s" : ""} need attention
            </p>
          )}
        </div>

        <div className="p-4 rounded-2xl bg-neutral-900/40 border border-neutral-800/80 space-y-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
            Quick Capture
          </p>
          <button
            type="button"
            onClick={onAddTask}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-red-500 hover:bg-red-400 text-white text-xs font-bold transition-colors"
          >
            <span className="flex items-center gap-2">
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Create Detailed Task</span>
            </span>
            <kbd className="px-1.5 py-0.5 rounded bg-red-600/70 text-[10px] font-mono">N</kbd>
          </button>
          <button
            type="button"
            onClick={onOpenRamble}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-neutral-900 border border-neutral-800 hover:border-neutral-700 text-neutral-200 text-xs font-semibold transition-colors"
          >
            <span className="flex items-center gap-2">
              <Mic className="w-4 h-4 text-red-400" />
              <span>Voice Ramble Dump</span>
            </span>
          </button>
        </div>

        <div className="px-2 text-[11px] text-neutral-500 space-y-1">
          <p className="font-semibold text-neutral-400">Shortcuts</p>
          <div className="flex items-center justify-between">
            <span>Search &amp; Commands</span>
            <kbd className="px-1.5 py-0.5 rounded bg-neutral-900 border border-neutral-800 font-mono text-[10px]">Ctrl+K</kbd>
          </div>
          <div className="flex items-center justify-between">
            <span>Switch Views</span>
            <kbd className="px-1.5 py-0.5 rounded bg-neutral-900 border border-neutral-800 font-mono text-[10px]">1 – 4</kbd>
          </div>
        </div>
      </aside>
      </div>
      </div>
    </div>
  );
});

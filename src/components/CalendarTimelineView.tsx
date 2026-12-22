"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Check, ChevronLeft, ChevronRight, Clock, Play, Plus, Sun } from "lucide-react";
import { Task, Project } from "@/types/flowstate";
import { getFormattedDate, formatFriendlyDate } from "@/lib/storage";
import { cn } from "@/lib/utils";
import {
  addDays,
  compareByDateAndTime,
  formatLength,
  formatTime12,
  layoutTimedTasks,
  minutesToTime,
  parseDateKey,
  taskLength,
  taskTimeLabel,
  timeToMinutes,
  weekStart,
} from "@/lib/taskTime";

interface CalendarTimelineViewProps {
  tasks: Task[];
  projects: Project[];
  onTaskPress: (id: string) => void;
  onStartFocus: (id: string) => void;
  onTaskToggle: (id: string) => void;
  /** Give a task a time on the day shown (yyyy-mm-dd, HH:mm). */
  onSetTime?: (id: string, dueDate: string, dueTime: string) => void;
  /** Tap on an empty spot: add a task on that day at that time. */
  onQuickSchedule?: (dueDate: string, dueTime: string) => void;
  /** Move every open overdue task to the given day (yyyy-mm-dd). */
  onMoveOverdue?: (targetDate: string) => void;
}

/** Height of one hour on the day grid, in px. */
const HOUR_PX = 64;
/** First hour shown, unless a task starts earlier. */
const DEFAULT_START_HOUR = 6;
const WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

function hourLabel(hour: number): string {
  if (hour === 0 || hour === 24) return "12 AM";
  if (hour === 12) return "12 PM";
  return hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
}

/** The next half hour after `mins`, kept inside the day. */
function nextHalfHour(mins: number): string {
  return minutesToTime(Math.min(23 * 60 + 30, Math.ceil((mins + 1) / 30) * 30));
}

export function CalendarTimelineView({
  tasks,
  projects,
  onTaskPress,
  onStartFocus,
  onTaskToggle,
  onSetTime,
  onQuickSchedule,
  onMoveOverdue,
}: CalendarTimelineViewProps) {
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const [today, setToday] = useState(() => getFormattedDate(0));
  const [selected, setSelected] = useState(() => getFormattedDate(0));
  const [nowMinutes, setNowMinutes] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTime, setDraftTime] = useState("09:00");

  // Keep "now" and "today" current while the screen stays open.
  useEffect(() => {
    const sync = () => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
      setToday(getFormattedDate(0));
    };
    const timer = window.setInterval(sync, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const isToday = selected === today;

  // Tasks on the selected day. On today, tasks with no date also count, as in the Today list.
  const dayTasks = useMemo(
    () => tasks.filter((t) => t.dueDate === selected || (selected === today && !t.dueDate)),
    [tasks, selected, today]
  );
  // Tasks that fill the day sit above the hours; open ones first.
  const wholeDayTasks = useMemo(
    () => dayTasks.filter((t) => t.wholeDay).sort((a, b) => Number(a.isCompleted) - Number(b.isCompleted)),
    [dayTasks]
  );
  const openWholeDay = wholeDayTasks.filter((t) => !t.isCompleted);
  const timedTasks = useMemo(
    () => dayTasks.filter((t) => !t.wholeDay && timeToMinutes(t.dueTime) !== null),
    [dayTasks]
  );
  const anyTimeTasks = useMemo(
    () =>
      dayTasks
        .filter((t) => !t.isCompleted && !t.wholeDay && timeToMinutes(t.dueTime) === null)
        .sort((a, b) => (a.priority || 4) - (b.priority || 4)),
    [dayTasks]
  );
  const blocks = useMemo(() => layoutTimedTasks(timedTasks), [timedTasks]);

  // Open tasks from earlier days, shown on today only (as the Today list does).
  const overdueTasks = useMemo(
    () =>
      isToday
        ? tasks
            .filter((t) => !t.isCompleted && !!t.dueDate && t.dueDate < today)
            .sort(compareByDateAndTime)
        : [],
    [tasks, isToday, today]
  );

  const openTimed = timedTasks.filter((t) => !t.isCompleted);
  const plannedMinutes = openTimed.reduce((sum, t) => sum + taskLength(t), 0);

  const startHour = useMemo(() => {
    const earliest = blocks.reduce((min, b) => Math.min(min, Math.floor(b.start / 60)), DEFAULT_START_HOUR);
    return Math.max(0, earliest);
  }, [blocks]);
  const hours = Array.from({ length: 24 - startHour }, (_, i) => startHour + i);
  const gridHeight = (24 - startHour) * HOUR_PX;
  const minutesToY = (mins: number) => ((mins - startHour * 60) / 60) * HOUR_PX;

  // Week strip: Monday to Sunday of the week holding the selected day.
  const monday = weekStart(selected);
  const week = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const key = addDays(monday, i);
        const open = tasks.filter((t) => !t.isCompleted && t.dueDate === key);
        const wholeDay = open.some((t) => t.wholeDay);
        return { key, day: parseDateKey(key).getDate(), count: open.length, wholeDay };
      }),
    [monday, tasks]
  );
  const monthLabel = parseDateKey(selected).toLocaleDateString("en-US", { month: "long", year: "numeric" });

  // Scroll the day to "now" (today), the first task, or 8 AM.
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const firstStart = blocks.length > 0 ? Math.min(...blocks.map((b) => b.start)) : null;
  useEffect(() => {
    const scroller = scrollRef.current;
    const grid = gridRef.current;
    if (!scroller || !grid) return;
    const target = isToday ? nowMinutes - 60 : firstStart !== null ? firstStart - 30 : 8 * 60;
    const y = grid.offsetTop + Math.max(0, minutesToY(Math.max(startHour * 60, target)));
    scroller.scrollTo({ top: Math.max(0, y - 140), behavior: "auto" });
    // Only when the day changes, not every 30 seconds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const handleGridTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onQuickSchedule) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const mins = startHour * 60 + Math.floor(((y / HOUR_PX) * 60) / 30) * 30;
    onQuickSchedule(selected, minutesToTime(Math.min(mins, 23 * 60 + 30)));
  };

  const startEditing = (task: Task) => {
    setEditingId(task.id);
    // Suggest the next half hour on today, 9 AM on other days.
    setDraftTime(isToday ? nextHalfHour(nowMinutes) : "09:00");
  };

  const isTomorrow = selected === addDays(today, 1);
  const dayTitle = isToday
    ? "Today"
    : isTomorrow
      ? "Tomorrow"
      : parseDateKey(selected).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });

  return (
    <div ref={scrollRef} className="flex-1 min-h-0 w-full overflow-y-auto overscroll-y-contain">
      <div className="pb-36 lg:pb-12 px-4 lg:px-8 pt-1 max-w-2xl lg:max-w-4xl mx-auto w-full">
        {/* Week strip (stays on top while the day scrolls) */}
        <div className="sticky top-0 z-20 -mx-4 lg:-mx-8 px-4 lg:px-8 pt-1 pb-3 bg-neutral-950/95 backdrop-blur-md">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-neutral-400">{monthLabel}</span>
            <div className="flex items-center gap-1">
              {!isToday && (
                <button
                  type="button"
                  onClick={() => setSelected(today)}
                  className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-red-500/15 text-red-300 border border-red-500/30"
                >
                  Today
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelected(addDays(selected, -7))}
                className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800"
                aria-label="Previous week"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setSelected(addDays(selected, 7))}
                className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800"
                aria-label="Next week"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1">
            {week.map((d, i) => {
              const active = d.key === selected;
              const isTodayCell = d.key === today;
              return (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setSelected(d.key)}
                  aria-label={formatFriendlyDate(d.key) + (d.wholeDay ? ", whole day taken" : "")}
                  aria-pressed={active}
                  className={cn(
                    "flex flex-col items-center gap-0.5 py-1.5 rounded-2xl transition-colors",
                    active ? "bg-red-500 text-white" : "text-neutral-300 hover:bg-neutral-800/70"
                  )}
                >
                  <span className={cn("text-[10px] font-semibold", active ? "text-white/80" : "text-neutral-500")}>
                    {WEEKDAY_LETTERS[i]}
                  </span>
                  <span className={cn("text-sm font-bold leading-none", !active && isTodayCell && "text-red-400")}>
                    {d.day}
                  </span>
                  <span className="flex items-center gap-0.5 h-1.5">
                    {/* A bar means a whole-day task fills that day */}
                    {d.wholeDay ? (
                      <span className={cn("w-5 h-1 rounded-full", active ? "bg-white" : "bg-amber-400")} />
                    ) : Array.from({ length: Math.min(d.count, 3) }, (_, k) => (
                      <span key={k} className={cn("w-1 h-1 rounded-full", active ? "bg-white" : "bg-neutral-500")} />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Day header */}
        <div className="mb-3">
          <h2 className="text-xl font-bold text-white tracking-tight">{dayTitle}</h2>
          <p className="text-xs text-neutral-400">
            {openTimed.length === 0 && anyTimeTasks.length === 0 && openWholeDay.length === 0
              ? "Nothing planned yet. Tap an hour to add a task."
              : [
                  openWholeDay.length > 0 && `${openWholeDay.length} whole day`,
                  openTimed.length > 0 && `${openTimed.length} at set times (${formatLength(plannedMinutes)})`,
                  anyTimeTasks.length > 0 && `${anyTimeTasks.length} any time`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </p>
        </div>

        {/* Overdue: open tasks from earlier days (today only) */}
        {overdueTasks.length > 0 && (
          <div className="mb-4 p-3 rounded-2xl bg-red-500/5 border border-red-500/30">
            <div className="flex items-center justify-between gap-2 mb-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-red-300">
                Overdue ({overdueTasks.length})
              </p>
              {onMoveOverdue && (
                <button
                  type="button"
                  onClick={() => onMoveOverdue(today)}
                  className="px-2.5 py-1.5 rounded-full bg-red-500 text-white text-[11px] font-semibold flex-shrink-0"
                >
                  Move all to today
                </button>
              )}
            </div>
            <div className="space-y-1.5">
              {overdueTasks.map((t) => {
                const proj = projectMap.get(t.projectId);
                return (
                  <div key={t.id} className="flex items-center gap-2 p-2 rounded-xl bg-neutral-800/60 border border-neutral-700/60">
                    <button
                      type="button"
                      onClick={() => onTaskToggle(t.id)}
                      className="w-5 h-5 rounded-full border-2 border-neutral-500 flex-shrink-0 hover:border-red-400"
                      aria-label={`Complete ${t.title}`}
                    />
                    <button type="button" onClick={() => onTaskPress(t.id)} className="min-w-0 flex-1 text-left">
                      <p className="text-sm text-white truncate">{t.title}</p>
                      <p className="flex items-center gap-1.5 text-[10px] text-neutral-400">
                        <span className="text-red-300">
                          {formatFriendlyDate(t.dueDate)}
                          {taskTimeLabel(t) ? ` ${taskTimeLabel(t)}` : ""}
                        </span>
                        {proj && (
                          <>
                            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: proj.color }} />
                            <span className="truncate">{proj.name}</span>
                          </>
                        )}
                      </p>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Whole-day tasks */}
        {wholeDayTasks.length > 0 && (
          <div className="mb-4 space-y-1.5">
            {wholeDayTasks.map((t) => {
              const proj = projectMap.get(t.projectId);
              return (
                <div
                  key={t.id}
                  className={cn(
                    "flex items-center gap-2.5 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/40",
                    t.isCompleted && "opacity-45"
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onTaskToggle(t.id)}
                    className={cn(
                      "w-5 h-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center",
                      t.isCompleted ? "bg-neutral-400 border-neutral-400" : "border-amber-400/70 hover:border-amber-300"
                    )}
                    aria-label={t.isCompleted ? `Mark ${t.title} not done` : `Complete ${t.title}`}
                  >
                    {t.isCompleted && <Check className="w-3 h-3 text-neutral-900" strokeWidth={3} />}
                  </button>
                  <button type="button" onClick={() => onTaskPress(t.id)} className="min-w-0 flex-1 text-left">
                    <p className={cn("text-sm font-semibold text-white truncate", t.isCompleted && "line-through")}>
                      {t.title}
                    </p>
                    <p className="flex items-center gap-1.5 text-[11px] text-amber-300">
                      <Sun className="w-3 h-3 flex-shrink-0" />
                      <span className="flex-shrink-0">Whole day</span>
                      {proj && (
                        <>
                          <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: proj.color }} />
                          <span className="truncate text-neutral-400">{proj.name}</span>
                        </>
                      )}
                    </p>
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Tasks with no time yet */}
        {anyTimeTasks.length > 0 && (
          <div className="mb-4 p-3 rounded-2xl bg-neutral-900/60 border border-neutral-800">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 mb-2">
              Any time ({anyTimeTasks.length})
            </p>
            <div className="space-y-1.5">
              {anyTimeTasks.map((t) => {
                const proj = projectMap.get(t.projectId);
                const editing = editingId === t.id;
                return (
                  <div key={t.id} className="rounded-xl bg-neutral-800/60 border border-neutral-700/60">
                    <div className="flex items-center gap-2 p-2">
                      <button
                        type="button"
                        onClick={() => onTaskToggle(t.id)}
                        className="w-5 h-5 rounded-full border-2 border-neutral-500 flex-shrink-0 hover:border-red-400"
                        aria-label={`Complete ${t.title}`}
                      />
                      <button type="button" onClick={() => onTaskPress(t.id)} className="min-w-0 flex-1 text-left">
                        <p className="text-sm text-white truncate">{t.title}</p>
                        <p className="flex items-center gap-1.5 text-[10px] text-neutral-400">
                          <span className="font-mono">{formatLength(taskLength(t))}</span>
                          {proj && (
                            <>
                              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: proj.color }} />
                              <span className="truncate">{proj.name}</span>
                            </>
                          )}
                        </p>
                      </button>
                      {onSetTime && !editing && (
                        <button
                          type="button"
                          onClick={() => startEditing(t)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-neutral-900 border border-neutral-700 text-[11px] font-semibold text-neutral-300 hover:text-white flex-shrink-0"
                        >
                          <Clock className="w-3 h-3" />
                          Set time
                        </button>
                      )}
                    </div>
                    {editing && onSetTime && (
                      <div className="flex items-center gap-2 px-2 pb-2">
                        <input
                          type="time"
                          value={draftTime}
                          onChange={(e) => setDraftTime(e.target.value)}
                          className="flex-1 min-w-0 appearance-none bg-neutral-900 border border-neutral-700 rounded-xl px-3 py-2 text-base sm:text-xs text-white font-mono outline-none focus:border-red-500"
                          aria-label={`Time for ${t.title}`}
                        />
                        <button
                          type="button"
                          disabled={!draftTime}
                          onClick={() => {
                            if (!draftTime) return;
                            onSetTime(t.id, selected, draftTime);
                            setEditingId(null);
                          }}
                          className="px-3.5 py-2 rounded-full bg-red-500 disabled:opacity-40 text-white text-xs font-semibold"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-2.5 py-2 rounded-full text-neutral-400 hover:text-white text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Day grid */}
        <div ref={gridRef} className="relative flex mt-2" style={{ height: gridHeight }}>
          {/* Hour labels */}
          <div className="relative w-12 flex-shrink-0">
            {hours.map((h) => (
              <span
                key={h}
                className="absolute right-2 -translate-y-1/2 text-[10px] font-medium text-neutral-500 whitespace-nowrap"
                style={{ top: (h - startHour) * HOUR_PX }}
              >
                {hourLabel(h)}
              </span>
            ))}
          </div>

          {/* Lines, blocks and the "now" line */}
          <div
            className={cn("relative flex-1 min-w-0 border-l border-neutral-800", onQuickSchedule && "cursor-pointer")}
            onClick={handleGridTap}
            aria-label={onQuickSchedule ? "Tap a time to add a task" : undefined}
          >
            {hours.map((h) => (
              <div
                key={h}
                className="absolute left-0 right-0 border-t border-neutral-800/80"
                style={{ top: (h - startHour) * HOUR_PX }}
              >
                <div
                  className="absolute left-0 right-0 border-t border-dashed border-neutral-900"
                  style={{ top: HOUR_PX / 2 }}
                />
              </div>
            ))}

            {blocks.map((b) => {
              const task = b.task;
              const proj = projectMap.get(task.projectId);
              const color = proj?.color || "#E44332";
              const top = minutesToY(b.start);
              const height = Math.max(24, minutesToY(b.end) - top - 2);
              const roomy = height >= 46;
              const wide = b.lanes === 1;
              return (
                <motion.div
                  key={task.id}
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onTaskPress(task.id);
                  }}
                  className={cn(
                    "absolute rounded-xl border overflow-hidden px-2 py-1 flex gap-1.5 cursor-pointer shadow-md bg-neutral-900",
                    roomy ? "items-start" : "items-center",
                    task.isCompleted && "opacity-45"
                  )}
                  style={{
                    top,
                    height,
                    left: `calc(${(b.lane / b.lanes) * 100}% + 4px)`,
                    width: `calc(${100 / b.lanes}% - 6px)`,
                    backgroundImage: `linear-gradient(${color}33, ${color}33)`,
                    borderColor: `${color}66`,
                    borderLeftWidth: 4,
                    borderLeftColor: color,
                  }}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onTaskToggle(task.id);
                    }}
                    className={cn(
                      "w-4 h-4 mt-0.5 rounded-full border-2 flex-shrink-0 flex items-center justify-center",
                      task.isCompleted ? "bg-neutral-400 border-neutral-400" : "border-neutral-300/70 hover:border-white"
                    )}
                    aria-label={task.isCompleted ? `Mark ${task.title} not done` : `Complete ${task.title}`}
                  >
                    {task.isCompleted && <Check className="w-2.5 h-2.5 text-neutral-900" strokeWidth={3} />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-xs font-semibold text-white truncate", task.isCompleted && "line-through")}>
                      {task.title}
                    </p>
                    {roomy && (
                      <p className="text-[10px] text-neutral-300 truncate">
                        {formatTime12(task.dueTime)} · {formatLength(taskLength(task))}
                        {wide && proj ? ` · ${proj.name}` : ""}
                      </p>
                    )}
                  </div>
                  {roomy && wide && !task.isCompleted && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onStartFocus(task.id);
                      }}
                      className="p-1.5 rounded-full bg-red-500/80 text-white hover:bg-red-500 flex-shrink-0"
                      aria-label={`Focus on ${task.title}`}
                    >
                      <Play className="w-3 h-3 fill-current" />
                    </button>
                  )}
                </motion.div>
              );
            })}

            {isToday && nowMinutes >= startHour * 60 && (
              <div
                className="absolute left-0 right-0 h-[2px] bg-red-500 z-10 pointer-events-none"
                style={{ top: minutesToY(nowMinutes) }}
              >
                <span className="absolute -left-[5px] -top-[4px] w-2.5 h-2.5 rounded-full bg-red-500" />
              </div>
            )}
          </div>
        </div>

        {onQuickSchedule && (
          <button
            type="button"
            onClick={() => onQuickSchedule(selected, isToday ? nextHalfHour(nowMinutes) : "09:00")}
            className="mt-4 w-full flex items-center justify-center gap-1.5 py-2.5 rounded-2xl border border-dashed border-neutral-700 text-xs font-semibold text-neutral-400 hover:text-white"
          >
            <Plus className="w-3.5 h-3.5" />
            Add a task for {isToday || isTomorrow ? dayTitle.toLowerCase() : dayTitle}
          </button>
        )}
      </div>
    </div>
  );
}

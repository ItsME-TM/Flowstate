"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Check, Plus, Repeat } from "lucide-react";
import type { Project, Task } from "@/types/flowstate";
import { cn } from "@/lib/utils";
import {
  formatTime12,
  layoutTimedTasks,
  minutesToTime,
  parseDateKey,
  taskLength,
  timeToMinutes,
} from "@/lib/taskTime";
import {
  clampStart,
  dayRange,
  itemsByDate,
  minutesAt,
  monthGrid,
  rangeStart,
  type CalendarItem,
  type CalendarMode,
} from "@/lib/calendarGrid";

// The Upcoming calendar: Month, Week (3 days on a phone) and Day, like Google Calendar.
// Tap a task to open it, tap an empty time or day to add one there, and hold a task (or drag it
// with the mouse) to move it to another day or time. Repeating tasks also show their coming
// repeats, faded; those open the task but can't be moved.

const HOUR_PX = 48;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const LONG_PRESS_MS = 350;

export interface TaskMove {
  dueDate: string;
  dueTime?: string;
  wholeDay?: boolean;
}

interface UpcomingCalendarProps {
  mode: Exclude<CalendarMode, "list">;
  focusDate: string;
  todayKey: string;
  tasks: Task[];
  projects: Project[];
  onFocusDate: (date: string) => void;
  onOpenDay: (date: string) => void;
  onTaskPress: (id: string) => void;
  onTaskToggle: (id: string) => void;
  onMoveTask: (id: string, move: TaskMove) => void;
  onQuickSchedule: (dueDate: string, dueTime?: string) => void;
}

/** Wide screens show a 7-day week; phones show 3 days, like Google Calendar's app. */
function subscribeWide(onChange: () => void) {
  const query = window.matchMedia("(min-width: 640px)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
export function useWideScreen(): boolean {
  return useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia("(min-width: 640px)").matches,
    () => true
  );
}

/** How many days a Week or Day view shows on this screen. */
export function useViewDays(mode: CalendarMode): number {
  const wide = useWideScreen();
  if (mode === "day") return 1;
  return wide ? 7 : 3;
}

interface DropTarget {
  date: string;
  /** Minutes after midnight when dropped on the time grid; null on a day cell or the all-day row. */
  start: number | null;
}

interface DragState {
  task: Task;
  /** Minutes between the task's start and where it was grabbed (time grid only). */
  grabMinutes: number;
  target: DropTarget | null;
  x: number;
  y: number;
}

/** Finds the day (and time) under a point on the screen. */
function targetAt(x: number, y: number, drag: Pick<DragState, "task" | "grabMinutes">): DropTarget | null {
  const el = document.elementFromPoint(x, y) as HTMLElement | null;
  const cell = el?.closest<HTMLElement>("[data-cal-day]");
  if (!cell) return null;
  const date = cell.dataset.calDay!;
  if (cell.dataset.calKind !== "grid") return { date, start: null };
  const rect = cell.getBoundingClientRect();
  const start = clampStart(minutesAt(y - rect.top, HOUR_PX) - drag.grabMinutes, taskLength(drag.task));
  return { date, start: Math.round(start / 15) * 15 };
}

/**
 * Holding a task (touch) or dragging it (mouse) moves it. The page doesn't scroll while a task is
 * held, and a tap still opens it.
 */
function useTaskDrag(onDrop: (task: Task, target: DropTarget) => void, scrollRef: React.RefObject<HTMLDivElement | null>) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const pending = useRef<{ timer: number | null; x: number; y: number; pointerType: string; start: () => void } | null>(null);
  const justDragged = useRef(false);
  const onDropRef = useRef(onDrop);
  useEffect(() => {
    onDropRef.current = onDrop;
  }, [onDrop]);

  const update = (next: DragState | null) => {
    dragRef.current = next;
    setDrag(next);
  };

  useEffect(() => {
    const cancelPending = () => {
      if (pending.current?.timer) window.clearTimeout(pending.current.timer);
      pending.current = null;
    };
    const onMove = (e: PointerEvent) => {
      const p = pending.current;
      if (p && !dragRef.current) {
        const moved = Math.hypot(e.clientX - p.x, e.clientY - p.y);
        if (p.pointerType === "mouse" && moved > 4) {
          p.start();
          cancelPending();
        } else if (p.pointerType !== "mouse" && moved > 8) {
          cancelPending(); // it's a scroll, not a hold
        }
      }
      const d = dragRef.current;
      if (!d) return;
      // Scroll the time grid when dragging near its top or bottom edge.
      const scroller = scrollRef.current;
      if (scroller) {
        const r = scroller.getBoundingClientRect();
        if (e.clientY < r.top + 40) scroller.scrollTop -= 10;
        else if (e.clientY > r.bottom - 40) scroller.scrollTop += 10;
      }
      update({ ...d, x: e.clientX, y: e.clientY, target: targetAt(e.clientX, e.clientY, d) });
    };
    const onUp = () => {
      cancelPending();
      const d = dragRef.current;
      if (!d) return;
      update(null);
      justDragged.current = true;
      window.setTimeout(() => (justDragged.current = false), 50);
      if (d.target) onDropRef.current(d.task, d.target);
    };
    // While a task is held, stop the page from scrolling under the finger (iPhone needs this).
    const onTouchMove = (e: TouchEvent) => {
      if (dragRef.current) e.preventDefault();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("touchmove", onTouchMove);
      cancelPending();
    };
  }, [scrollRef]);

  /** Pointer-down on a movable task. `grabMinutes`: how far into the task it was grabbed. */
  const begin = useCallback((e: React.PointerEvent, task: Task, grabMinutes: number) => {
    if (e.button !== 0) return;
    const x = e.clientX;
    const y = e.clientY;
    const start = () => {
      const state: DragState = { task, grabMinutes, x, y, target: null };
      state.target = targetAt(x, y, state);
      update(state);
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        try {
          navigator.vibrate?.(10);
        } catch {
          /* ignore */
        }
      }
    };
    const timer = e.pointerType === "mouse" ? null : window.setTimeout(() => {
      if (pending.current) {
        pending.current = null;
        start();
      }
    }, LONG_PRESS_MS);
    pending.current = { timer, x, y, pointerType: e.pointerType, start };
  }, []);

  return { drag, begin, wasDragged: () => justDragged.current };
}

export function UpcomingCalendar(props: UpcomingCalendarProps) {
  const { mode, projects, onTaskPress, onMoveTask } = props;
  const projectColor = useMemo(() => {
    const map = new Map(projects.map((p) => [p.id, p.color]));
    return (task: Task) => map.get(task.projectId) || "#E44332";
  }, [projects]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const handleDrop = useCallback(
    (task: Task, target: DropTarget) => {
      if (target.start === null) {
        if (target.date !== task.dueDate) onMoveTask(task.id, { dueDate: target.date });
        return;
      }
      const dueTime = minutesToTime(target.start);
      if (target.date !== task.dueDate || dueTime !== task.dueTime || task.wholeDay) {
        onMoveTask(task.id, { dueDate: target.date, dueTime, wholeDay: false });
      }
    },
    [onMoveTask]
  );
  const { drag, begin, wasDragged } = useTaskDrag(handleDrop, scrollRef);

  const open = (task: Task) => {
    if (!wasDragged()) onTaskPress(task.id);
  };

  return (
    <div className={cn("flex-1 min-h-0 flex flex-col select-none [-webkit-touch-callout:none]", drag && "cursor-grabbing")}>
      {mode === "month" ? (
        <MonthView {...props} projectColor={projectColor} drag={drag} begin={begin} open={open} wasDragged={wasDragged} />
      ) : (
        <TimeGridView
          {...props}
          projectColor={projectColor}
          drag={drag}
          begin={begin}
          open={open}
          wasDragged={wasDragged}
          scrollRef={scrollRef}
        />
      )}
      {drag && (
        <div
          className="fixed z-[80] pointer-events-none px-2 py-1 rounded-lg bg-neutral-100 text-neutral-900 text-[11px] font-semibold shadow-xl max-w-[180px] truncate"
          style={{ left: drag.x + 12, top: drag.y - 32 }}
        >
          {drag.target
            ? `${parseDateKey(drag.target.date).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}${
                drag.target.start !== null ? ` · ${formatTime12(minutesToTime(drag.target.start))}` : ""
              }`
            : drag.task.title}
        </div>
      )}
    </div>
  );
}

interface ViewProps extends UpcomingCalendarProps {
  projectColor: (task: Task) => string;
  drag: DragState | null;
  begin: (e: React.PointerEvent, task: Task, grabMinutes: number) => void;
  open: (task: Task) => void;
  /** True just after a drag ended, so the click that follows it is ignored. */
  wasDragged: () => boolean;
}

// ---------------------------------------------------------------------------------------------
// Month
// ---------------------------------------------------------------------------------------------

function MonthView({ focusDate, todayKey, tasks, projectColor, drag, begin, open, wasDragged, onFocusDate, onOpenDay, onQuickSchedule, onTaskToggle }: ViewProps) {
  const wide = useWideScreen();
  const grid = useMemo(() => monthGrid(focusDate), [focusDate]);
  const items = useMemo(() => itemsByDate(tasks, grid[0], grid[grid.length - 1]), [tasks, grid]);
  const month = focusDate.slice(0, 7);
  const chipsPerDay = wide ? 3 : 2;
  const selectedItems = sortItems(items.get(focusDate) ?? []);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain">
      <div className="grid grid-cols-7 border-b border-neutral-800 sticky top-0 bg-[#121212] z-10">
        {WEEKDAYS.map((d) => (
          <div key={d} className="py-1.5 text-center text-[10px] font-bold uppercase tracking-wider text-neutral-500">
            {wide ? d : d.charAt(0)}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 border-l border-neutral-900">
        {grid.map((date) => {
          const dayItems = sortItems(items.get(date) ?? []);
          const inMonth = date.slice(0, 7) === month;
          const isToday = date === todayKey;
          const isSelected = date === focusDate;
          const isDropTarget = drag?.target?.date === date;
          return (
            <div
              key={date}
              data-cal-day={date}
              data-cal-kind="month"
              role="button"
              tabIndex={0}
              aria-label={parseDateKey(date).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
              onClick={() => {
                if (wasDragged()) return;
                if (wide && isSelected) onOpenDay(date);
                else onFocusDate(date);
              }}
              onDoubleClick={() => onOpenDay(date)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onOpenDay(date);
              }}
              className={cn(
                "relative min-h-[64px] sm:min-h-[104px] border-r border-b border-neutral-900 p-1 text-left cursor-pointer transition-colors",
                !inMonth && "bg-neutral-950/60",
                isSelected && "bg-neutral-900",
                isDropTarget && "bg-red-500/15 ring-1 ring-inset ring-red-500/60"
              )}
            >
              <div className="flex justify-center sm:justify-start">
                <span
                  className={cn(
                    "w-6 h-6 flex items-center justify-center rounded-full text-[11px] font-bold",
                    isToday ? "bg-red-500 text-white" : inMonth ? "text-neutral-200" : "text-neutral-600"
                  )}
                >
                  {parseDateKey(date).getDate()}
                </span>
              </div>
              <div className="mt-0.5 space-y-0.5">
                {dayItems.slice(0, chipsPerDay).map((item) => (
                  <TaskChip
                    key={item.task.id + (item.preview ? `@${item.date}` : "")}
                    item={item}
                    color={projectColor(item.task)}
                    compact={!wide}
                    dragging={drag?.task.id === item.task.id && !item.preview}
                    onPointerDown={item.preview ? undefined : (e) => begin(e, item.task, 0)}
                    onClick={(e) => {
                      if (!wide) return; // on a phone a tap picks the day; the list below opens tasks
                      e.stopPropagation();
                      open(item.task);
                    }}
                  />
                ))}
                {dayItems.length > chipsPerDay && (
                  <p className="text-[9px] sm:text-[10px] font-semibold text-neutral-500 px-0.5">+{dayItems.length - chipsPerDay} more</p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* The chosen day's tasks, under the month (the way Google Calendar's app does it). */}
      <div className="px-1 pt-4 pb-36 lg:pb-12 space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-sm font-bold text-white">
            {focusDate === todayKey
              ? "Today"
              : parseDateKey(focusDate).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenDay(focusDate)}
              className="px-2.5 py-1 rounded-full bg-neutral-900 border border-neutral-800 text-[11px] font-semibold text-neutral-300 hover:text-white"
            >
              Open day
            </button>
            <button
              type="button"
              onClick={() => onQuickSchedule(focusDate)}
              className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-500 hover:bg-red-400 text-[11px] font-semibold text-white"
            >
              <Plus className="w-3 h-3" /> Add
            </button>
          </div>
        </div>
        {selectedItems.length === 0 ? (
          <p className="text-xs text-neutral-500">Nothing on this day.</p>
        ) : (
          selectedItems.map((item) => (
            <AgendaRow
              key={item.task.id + (item.preview ? `@${item.date}` : "")}
              item={item}
              color={projectColor(item.task)}
              onOpen={() => open(item.task)}
              onToggle={item.preview ? undefined : () => onTaskToggle(item.task.id)}
            />
          ))
        )}
      </div>
    </div>
  );
}

function sortItems(items: CalendarItem[]): CalendarItem[] {
  return [...items].sort((a, b) => {
    if (a.task.isCompleted !== b.task.isCompleted) return a.task.isCompleted ? 1 : -1;
    const aw = a.task.wholeDay || !a.task.dueTime ? -1 : timeToMinutes(a.task.dueTime) ?? 0;
    const bw = b.task.wholeDay || !b.task.dueTime ? -1 : timeToMinutes(b.task.dueTime) ?? 0;
    return aw - bw || a.task.title.localeCompare(b.task.title);
  });
}

function TaskChip({
  item,
  color,
  compact,
  dragging,
  onPointerDown,
  onClick,
}: {
  item: CalendarItem;
  color: string;
  compact: boolean;
  dragging: boolean;
  onPointerDown?: (e: React.PointerEvent) => void;
  onClick: (e: React.MouseEvent) => void;
}) {
  const { task, preview } = item;
  const time = !task.wholeDay && task.dueTime ? formatTime12(task.dueTime).replace(":00", "").replace(" ", "").toLowerCase() : "";
  return (
    <div
      onPointerDown={onPointerDown}
      onClick={onClick}
      title={task.title}
      className={cn(
        "flex items-center gap-1 rounded px-1 leading-tight truncate",
        compact ? "text-[9px] py-px" : "text-[11px] py-0.5 cursor-pointer hover:brightness-125",
        task.isCompleted && "line-through opacity-50",
        preview && "opacity-55 border border-dashed",
        dragging && "opacity-30"
      )}
      style={{ backgroundColor: preview ? "transparent" : `${color}33`, borderColor: preview ? `${color}88` : undefined, color: "#e5e5e5" }}
    >
      {!compact && time && <span className="font-mono text-[10px] text-neutral-400 flex-shrink-0">{time}</span>}
      <span className="truncate">{task.title}</span>
    </div>
  );
}

function AgendaRow({
  item,
  color,
  onOpen,
  onToggle,
}: {
  item: CalendarItem;
  color: string;
  onOpen: () => void;
  onToggle?: () => void;
}) {
  const { task, preview } = item;
  const when = task.wholeDay ? "Whole day" : task.dueTime ? formatTime12(task.dueTime) : "Any time";
  return (
    <div
      className={cn(
        "flex items-center gap-3 p-3 rounded-2xl bg-neutral-900/70 border border-neutral-800",
        preview && "border-dashed opacity-70"
      )}
    >
      {onToggle ? (
        <button
          type="button"
          onClick={onToggle}
          aria-label={task.isCompleted ? "Mark as not done" : "Mark as done"}
          className="w-6 h-6 rounded-full border-2 flex items-center justify-center flex-shrink-0"
          style={{ borderColor: color, backgroundColor: task.isCompleted ? color : "transparent" }}
        >
          {task.isCompleted && <Check className="w-3.5 h-3.5 text-white" />}
        </button>
      ) : (
        <Repeat className="w-5 h-5 flex-shrink-0 text-neutral-500" aria-label="Coming repeat" />
      )}
      <button type="button" onClick={onOpen} className="flex-1 min-w-0 text-left">
        <p className={cn("text-sm font-semibold text-white truncate", task.isCompleted && "line-through text-neutral-500")}>{task.title}</p>
        <p className="text-[11px] text-neutral-400">
          {when}
          {!task.wholeDay && task.dueTime ? ` · ${taskLength(task)} min` : ""}
          {preview ? " · repeat" : ""}
        </p>
      </button>
      <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Week and Day
// ---------------------------------------------------------------------------------------------

function TimeGridView({
  mode,
  focusDate,
  todayKey,
  tasks,
  projectColor,
  drag,
  begin,
  open,
  wasDragged,
  onOpenDay,
  onQuickSchedule,
  scrollRef,
}: ViewProps & { scrollRef: React.RefObject<HTMLDivElement | null> }) {
  const days = useViewDays(mode);
  const dates = useMemo(() => dayRange(rangeStart(focusDate, days), days), [focusDate, days]);
  const items = useMemo(() => itemsByDate(tasks, dates[0], dates[dates.length - 1]), [tasks, dates]);

  // Open at the current hour (or 7 AM), the first time this view shows.
  const scrolled = useRef(false);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || scrolled.current) return;
    scrolled.current = true;
    const now = new Date();
    const hour = dates.includes(todayKey) ? Math.max(0, now.getHours() - 1) : 7;
    el.scrollTop = hour * HOUR_PX;
  }, [dates, todayKey, scrollRef]);

  const [nowMinutes, setNowMinutes] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });
  useEffect(() => {
    const t = window.setInterval(() => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    }, 30_000);
    return () => window.clearInterval(t);
  }, []);

  const columns = `3rem repeat(${days}, minmax(0, 1fr))`;
  const allDay = dates.map((date) =>
    sortItems((items.get(date) ?? []).filter((i) => i.task.wholeDay || !i.task.dueTime))
  );
  const hasAllDay = allDay.some((list) => list.length > 0) || drag !== null;

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Day headers */}
      <div className="grid border-b border-neutral-800" style={{ gridTemplateColumns: columns }}>
        <div />
        {dates.map((date) => {
          const d = parseDateKey(date);
          const isToday = date === todayKey;
          return (
            <button
              key={date}
              type="button"
              onClick={() => (days > 1 ? onOpenDay(date) : onQuickSchedule(date))}
              className="py-1.5 flex flex-col items-center gap-0.5"
            >
              <span className={cn("text-[10px] font-bold uppercase", isToday ? "text-red-400" : "text-neutral-500")}>
                {d.toLocaleDateString("en-US", { weekday: "short" })}
              </span>
              <span
                className={cn(
                  "w-7 h-7 flex items-center justify-center rounded-full text-sm font-bold",
                  isToday ? "bg-red-500 text-white" : "text-neutral-200"
                )}
              >
                {d.getDate()}
              </span>
            </button>
          );
        })}
      </div>

      {/* Whole-day tasks and tasks with no time */}
      {hasAllDay && (
        <div className="grid border-b border-neutral-800" style={{ gridTemplateColumns: columns }}>
          <div className="text-[9px] font-semibold text-neutral-500 pt-1.5 pr-1 text-right leading-tight">All day</div>
          {dates.map((date, i) => (
            <div
              key={date}
              data-cal-day={date}
              data-cal-kind="allday"
              onClick={() => {
                if (!wasDragged()) onQuickSchedule(date);
              }}
              className={cn(
                "min-h-[28px] p-0.5 space-y-0.5 border-l border-neutral-900 cursor-pointer",
                drag?.target?.date === date && drag.target.start === null && "bg-red-500/15"
              )}
            >
              {allDay[i].slice(0, 3).map((item) => (
                <TaskChip
                  key={item.task.id + (item.preview ? `@${item.date}` : "")}
                  item={item}
                  color={projectColor(item.task)}
                  compact={days > 3}
                  dragging={drag?.task.id === item.task.id && !item.preview}
                  onPointerDown={item.preview ? undefined : (e) => begin(e, item.task, 0)}
                  onClick={(e) => {
                    e.stopPropagation();
                    open(item.task);
                  }}
                />
              ))}
              {allDay[i].length > 3 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenDay(date);
                  }}
                  className="text-[9px] font-semibold text-neutral-500 px-0.5"
                >
                  +{allDay[i].length - 3} more
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Hours */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain">
        <div className="grid relative" style={{ gridTemplateColumns: columns, height: 24 * HOUR_PX }}>
          <div className="relative">
            {Array.from({ length: 24 }, (_, h) => (
              <div
                key={h}
                className="absolute right-1.5 -translate-y-1/2 text-[9px] font-medium text-neutral-500"
                style={{ top: h * HOUR_PX }}
              >
                {h === 0 ? "" : formatTime12(minutesToTime(h * 60)).replace(":00", "")}
              </div>
            ))}
          </div>
          {dates.map((date) => {
            const timed = (items.get(date) ?? []).filter((i) => !i.task.wholeDay && i.task.dueTime);
            const blocks = layoutTimedTasks(timed.map((i) => i.task));
            const previewIds = new Set(timed.filter((i) => i.preview).map((i) => i.task.id));
            const isToday = date === todayKey;
            const ghost = drag?.target?.date === date && drag.target.start !== null ? drag.target.start : null;
            return (
              <div
                key={date}
                data-cal-day={date}
                data-cal-kind="grid"
                className="relative border-l border-neutral-900"
                onClick={(e) => {
                  if (drag || wasDragged()) return;
                  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  const start = Math.floor(minutesAt(e.clientY - rect.top, HOUR_PX, 30) / 30) * 30;
                  onQuickSchedule(date, minutesToTime(start));
                }}
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h} className="absolute left-0 right-0 border-t border-neutral-900" style={{ top: h * HOUR_PX }} />
                ))}
                {isToday && (
                  <div className="absolute left-0 right-0 z-20 pointer-events-none" style={{ top: (nowMinutes / 60) * HOUR_PX }}>
                    <div className="h-px bg-red-500" />
                    <div className="absolute -left-1 -top-1 w-2 h-2 rounded-full bg-red-500" />
                  </div>
                )}
                {blocks.map((block) => {
                  const task = block.task;
                  const preview = previewIds.has(task.id) && task.dueDate !== date;
                  const color = projectColor(task);
                  const height = ((block.end - block.start) / 60) * HOUR_PX;
                  return (
                    <div
                      key={task.id + (preview ? `@${date}` : "")}
                      onPointerDown={
                        preview
                          ? undefined
                          : (e) => {
                              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                              begin(e, task, Math.max(0, Math.floor(((e.clientY - rect.top) / HOUR_PX) * 60)));
                            }
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        open(task);
                      }}
                      className={cn(
                        "absolute rounded-md px-1 py-0.5 overflow-hidden text-[10px] leading-tight cursor-pointer border-l-2",
                        task.isCompleted && "opacity-50 line-through",
                        preview && "opacity-55 border border-dashed",
                        drag?.task.id === task.id && !preview && "opacity-30"
                      )}
                      style={{
                        top: (block.start / 60) * HOUR_PX + 1,
                        height: Math.max(16, height - 2),
                        left: `calc(${(block.lane / block.lanes) * 100}% + 1px)`,
                        width: `calc(${100 / block.lanes}% - 3px)`,
                        backgroundColor: preview ? "transparent" : `${color}40`,
                        borderColor: color,
                        color: "#f5f5f5",
                      }}
                    >
                      <p className="font-semibold truncate">{task.title}</p>
                      {height >= 30 && (
                        <p className="text-[9px] text-neutral-300 truncate">{formatTime12(task.dueTime)}</p>
                      )}
                    </div>
                  );
                })}
                {ghost !== null && drag && (
                  <div
                    className="absolute left-0.5 right-0.5 rounded-md border-2 border-dashed border-red-400 bg-red-500/20 pointer-events-none z-30"
                    style={{
                      top: (ghost / 60) * HOUR_PX,
                      height: (Math.max(20, taskLength(drag.task)) / 60) * HOUR_PX,
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

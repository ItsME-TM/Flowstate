"use client";

import React, { useState } from "react";
import { motion, AnimatePresence, useDragControls } from "framer-motion";
import {
  X,
  Plus,
  Mic,
  CalendarDays,
  ChevronDown,
  Flag,
  Repeat,
  Bell,
  Clock,
  Sun,
} from "lucide-react";
import { Project, Priority, Task, Recurrence } from "@/types/flowstate";
import { getFormattedDate, formatFriendlyDate } from "@/lib/storage";
import { describeRecurrence, firstMatchingDate, normalizeRecurrence } from "@/lib/recurrence";
import { RecurrencePicker } from "@/components/RecurrencePicker";
import { IOS_EASE, SPRING_SHEET, SPRING_BOUNCE } from "@/lib/animations";
import { cn } from "@/lib/utils";
import { useVisualViewportStyle, scrollFocusedIntoView } from "@/lib/useVisualViewport";
import { parseQuickTaskInput } from "@/lib/taskParser";
import { TASK_LENGTHS, formatLength, formatTime12 } from "@/lib/taskTime";

interface AddTaskSheetProps {
  isOpen: boolean;
  projects: Project[];
  prefill?: { dueDate?: string; dueTime?: string } | null;
  onClose: () => void;
  onAddTask: (data: {
    title: string;
    description?: string;
    projectId?: string;
    priority?: Priority;
    dueDate?: string;
    dueTime?: string;
    wholeDay?: boolean;
    durationMinutes?: number;
    recurrence?: Recurrence;
    reminderAt?: string;
  }) => Task;
  onOpenRamble?: () => void;
  /** Create a project from inside the sheet; returns the new project. */
  onAddProject?: (name: string, color: string, targetWeeklyHours: number) => Project;
}

const NEW_PROJECT_COLORS = ["#E44332", "#F59E0B", "#10B981", "#3B82F6", "#8B5CF6", "#EC4899"];

const PRIORITY_ACTIVE: Record<Priority, string> = {
  1: "bg-red-500 text-white border-red-500",
  2: "bg-amber-500 text-white border-amber-500",
  3: "bg-blue-500 text-white border-blue-500",
  4: "bg-neutral-600 text-white border-neutral-600",
};

function AddTaskSheetContent({
  projects,
  prefill,
  onClose,
  onAddTask,
  onOpenRamble,
  onAddProject,
}: Omit<AddTaskSheetProps, "isOpen">) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [projectId, setProjectId] = useState("proj-inbox");
  const [newProjectName, setNewProjectName] = useState<string | null>(null);
  const [priority, setPriority] = useState<Priority>(3);
  const [durationMinutes, setDurationMinutes] = useState(25);
  const [dueDate, setDueDate] = useState(prefill?.dueDate || getFormattedDate(0));
  const [dueTime, setDueTime] = useState(prefill?.dueTime || "");
  const [wholeDay, setWholeDay] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [recurrence, setRecurrence] = useState<Recurrence | undefined>(undefined);
  const [showRepeat, setShowRepeat] = useState(false);
  const [reminderLocal, setReminderLocal] = useState("");
  const dragControls = useDragControls();

  // Keep the sheet inside the visible area when the keyboard opens (iOS & Android)
  const vvStyle = useVisualViewportStyle(true);

  const today = getFormattedDate(0);
  const tomorrow = getFormattedDate(1);
  const nextWeek = getFormattedDate(7);
  const isCustomDate = dueDate !== today && dueDate !== tomorrow && dueDate !== nextWeek;

  const parsed = parseQuickTaskInput(title, projects, wholeDay);
  // On from the switch, or because the title says "whole day"
  const isWholeDay = wholeDay || !!parsed.wholeDay;
  const hasParsedTokens =
    !!title.trim() &&
    (parsed.dueDate !== undefined ||
      parsed.dueTime !== undefined ||
      (parsed.wholeDay && !wholeDay) ||
      parsed.priority !== undefined ||
      parsed.durationMinutes !== undefined ||
      parsed.projectId !== undefined);

  const createProjectInline = () => {
    const name = newProjectName?.trim();
    if (!name || !onAddProject) {
      setNewProjectName(null);
      return;
    }
    const color = NEW_PROJECT_COLORS[projects.length % NEW_PROJECT_COLORS.length];
    const proj = onAddProject(name, color, 0);
    setProjectId(proj.id);
    setNewProjectName(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const finalTitle = hasParsedTokens || wholeDay ? parsed.title : title;
    const finalDate = parsed.dueDate ?? dueDate;
    const finalTime = isWholeDay ? undefined : parsed.dueTime ?? (dueTime || undefined);
    const finalPriority = parsed.priority ?? priority;
    const finalDuration = parsed.durationMinutes ?? durationMinutes;
    const finalProject = parsed.projectId ?? projectId;

    const reminderIso = reminderLocal ? new Date(reminderLocal).toISOString() : undefined;

    onAddTask({
      title: finalTitle,
      description,
      projectId: finalProject,
      priority: finalPriority,
      dueDate: finalDate,
      dueTime: finalTime,
      wholeDay: isWholeDay || undefined,
      durationMinutes: finalDuration,
      recurrence,
      reminderAt: reminderIso && !Number.isNaN(new Date(reminderIso).getTime()) ? reminderIso : undefined,
    });

    // Reset fields & close
    setTitle("");
    setDescription("");
    setDueTime("");
    setWholeDay(false);
    setReminderLocal("");
    setShowMore(false);
    setRecurrence(undefined);
    onClose();
  };

  const chip = (active: boolean, activeCls: string) =>
    cn(
      "px-3.5 py-2 rounded-full text-xs font-semibold whitespace-nowrap flex-shrink-0 border transition-colors",
      active ? activeCls : "bg-neutral-800 border-neutral-800 text-neutral-400 hover:text-white"
    );

  return (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3, ease: IOS_EASE }}
          className="fixed inset-0 z-50 bg-black/65 flex items-end sm:items-center justify-center pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] sm:pt-0 backdrop-blur-md"
          style={vvStyle}
          onClick={onClose}
        >
          <motion.form
            onSubmit={handleSubmit}
            initial={{ y: "100%", opacity: 0.8 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0 }}
            transition={SPRING_SHEET}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.45 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 100 || info.velocity.y > 500) {
                onClose();
              }
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg flex flex-col rounded-t-3xl sm:rounded-3xl bg-neutral-900 border border-neutral-800 shadow-2xl max-h-full min-w-0 overflow-hidden"
          >
            {/* Grab handle + Header drag zone (does not block inner scrolling) */}
            <div
              onPointerDown={(e) => dragControls.start(e)}
              className="touch-none flex-shrink-0"
            >
              {/* Grab handle (mobile) */}
              <div className="sm:hidden flex justify-center pt-2">
                <span className="w-10 h-1 rounded-full bg-neutral-700" />
              </div>

              {/* Header (fixed) */}
              <div className="flex items-center justify-between gap-2 px-4 sm:px-6 pt-3 pb-2">
              <h2 className="text-base font-bold text-white tracking-tight truncate">New task</h2>

              <div className="flex items-center gap-1.5 flex-shrink-0">
                {onOpenRamble && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenRamble();
                    }}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-semibold"
                    aria-label="Voice ramble"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span className="hidden min-[380px]:inline">Ramble</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 text-neutral-400 hover:text-white rounded-full hover:bg-neutral-800"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              </div>
            </div>

            {/* Body (scrolls only if content really doesn't fit) */}
            <div
              onFocusCapture={scrollFocusedIntoView}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 pb-3 space-y-3.5"
            >
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                name="task-title"
                autoComplete="off"
                enterKeyHint="done"
                data-1p-ignore
                data-lpignore="true"
                placeholder="What do you want to accomplish? (e.g. Call Alex tomorrow 3pm p1)"
                className="w-full bg-neutral-950/70 border border-neutral-800 rounded-2xl px-4 py-3 text-base text-white placeholder-neutral-500 outline-none focus:border-red-500 font-medium transition-colors select-text"
                autoFocus
              />

              {hasParsedTokens && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-neutral-300 px-1">
                  <span className="text-neutral-500 font-medium">Smart:</span>
                  {parsed.dueDate && (
                    <span className="px-2 py-0.5 rounded-full bg-red-500/15 border border-red-500/30 text-red-300">
                      {formatFriendlyDate(parsed.dueDate)}
                    </span>
                  )}
                  {parsed.wholeDay && !wholeDay && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300">
                      Whole day
                    </span>
                  )}
                  {parsed.dueTime && (
                    <span className="px-2 py-0.5 rounded-full bg-neutral-800 border border-neutral-700 font-mono">
                      {parsed.dueTime}
                    </span>
                  )}
                  {parsed.priority && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 font-bold">
                      P{parsed.priority}
                    </span>
                  )}
                  {parsed.durationMinutes && (
                    <span className="px-2 py-0.5 rounded-full bg-neutral-800 border border-neutral-700 font-mono">
                      {parsed.durationMinutes}m
                    </span>
                  )}
                  {parsed.projectId && (
                    <span className="px-2 py-0.5 rounded-full bg-blue-500/15 border border-blue-500/30 text-blue-300">
                      #{projects.find((p) => p.id === parsed.projectId)?.name}
                    </span>
                  )}
                </div>
              )}

              {/* Date chips: one swipeable row */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
                <button type="button" onClick={() => setDueDate(today)} className={chip(dueDate === today, "bg-red-500 border-red-500 text-white")}>
                  Today
                </button>
                <button type="button" onClick={() => setDueDate(tomorrow)} className={chip(dueDate === tomorrow, "bg-amber-500 border-amber-500 text-white")}>
                  Tomorrow
                </button>
                <button type="button" onClick={() => setDueDate(nextWeek)} className={chip(dueDate === nextWeek, "bg-blue-500 border-blue-500 text-white")}>
                  Next week
                </button>
                <label
                  className={cn(
                    chip(isCustomDate, "bg-neutral-700 border-neutral-500 text-white"),
                    "relative flex items-center gap-1.5 cursor-pointer"
                  )}
                >
                  <CalendarDays className="w-3.5 h-3.5" />
                  <span>{isCustomDate ? formatFriendlyDate(dueDate) : "Pick date"}</span>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => e.target.value && setDueDate(e.target.value)}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    aria-label="Pick due date"
                  />
                </label>
              </div>

              {/* Whole day, or a time (optional) and, once a time is set, how long the task takes.
                  Two fixed rows with no sideways scrolling, so the time chip never slides off screen. */}
              <div className="space-y-2">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isWholeDay}
                    onClick={() => setWholeDay((v) => !v)}
                    className={cn(
                      chip(isWholeDay, "bg-amber-500 border-amber-500 text-neutral-950"),
                      "flex items-center gap-1.5"
                    )}
                  >
                    <Sun className="w-3.5 h-3.5" />
                    Whole day
                  </button>
                  {isWholeDay ? (
                    <span className="min-w-0 truncate text-[11px] text-neutral-500">Fills the day, no time needed</span>
                  ) : (
                  <>
                  <label
                    className={cn(
                      chip(!!dueTime, "bg-neutral-700 border-neutral-500 text-white"),
                      "relative flex items-center gap-1.5 cursor-pointer"
                    )}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>{dueTime ? formatTime12(dueTime) : "Add time"}</span>
                    <input
                      type="time"
                      value={dueTime}
                      onChange={(e) => setDueTime(e.target.value)}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-base"
                      aria-label="Pick a time"
                    />
                  </label>
                  {dueTime ? (
                    <button
                      type="button"
                      onClick={() => setDueTime("")}
                      className="p-2 rounded-full text-neutral-400 hover:text-white bg-neutral-800 flex-shrink-0"
                      aria-label="Remove time"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <span className="min-w-0 truncate text-[11px] text-neutral-500">No time: any time that day</span>
                  )}
                  </>
                  )}
                </div>
                {dueTime && !isWholeDay && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-neutral-500 font-semibold flex-shrink-0 pr-0.5">Takes</span>
                    {TASK_LENGTHS.map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setDurationMinutes(mins)}
                        className={cn(
                          "flex-1 min-w-0 py-2 rounded-full text-xs font-semibold border transition-colors",
                          durationMinutes === mins
                            ? "bg-neutral-700 border-neutral-500 text-white"
                            : "bg-neutral-800 border-neutral-800 text-neutral-400 hover:text-white"
                        )}
                        aria-label={`Takes ${formatLength(mins)}`}
                      >
                        {formatLength(mins)}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Priority */}
              <div className="flex items-center gap-1">
                {([1, 2, 3, 4] as Priority[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPriority(p)}
                    className={cn(
                      "flex items-center gap-1 px-2.5 py-2 rounded-full text-xs font-bold border transition-colors",
                      priority === p
                        ? PRIORITY_ACTIVE[p]
                        : "bg-neutral-800 border-neutral-800 text-neutral-500 hover:text-neutral-300"
                    )}
                    aria-label={"Priority " + p}
                  >
                    <Flag className="w-3 h-3" />
                    {p}
                  </button>
                ))}
              </div>

              {/* Project: in-sheet chips instead of a native <select>, whose iOS popup floats
                  away from the field and covers the page. */}
              <div
                role="radiogroup"
                aria-label="Project"
                className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0"
              >
                {projects.map((p) => {
                  const active = projectId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setProjectId(p.id)}
                      className={cn(
                        chip(active, "bg-neutral-700 border-neutral-500 text-white"),
                        "flex items-center gap-1.5 max-w-[12rem]"
                      )}
                    >
                      <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: p.color }} />
                      <span className="truncate">{p.name}</span>
                    </button>
                  );
                })}
                {onAddProject && newProjectName === null && (
                  <button
                    type="button"
                    onClick={() => setNewProjectName("")}
                    className={cn(chip(false, ""), "flex items-center gap-1 border-dashed border-neutral-600")}
                  >
                    <Plus className="w-3.5 h-3.5" /> New project
                  </button>
                )}
              </div>

              {newProjectName !== null && (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newProjectName}
                    onChange={(e) => setNewProjectName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        createProjectInline();
                      } else if (e.key === "Escape") {
                        setNewProjectName(null);
                      }
                    }}
                    name="new-project-name"
                    autoComplete="off"
                    autoCapitalize="words"
                    enterKeyHint="done"
                    data-1p-ignore
                    data-lpignore="true"
                    placeholder="Project name"
                    aria-label="New project name"
                    className="flex-1 min-w-0 bg-neutral-800 border border-neutral-700 rounded-full px-3.5 py-2 text-base sm:text-xs text-white placeholder-neutral-500 outline-none focus:border-red-500"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={createProjectInline}
                    disabled={!newProjectName.trim()}
                    className="px-3.5 py-2 rounded-full bg-red-500 disabled:opacity-40 text-white text-xs font-semibold"
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewProjectName(null)}
                    className="p-2 rounded-full text-neutral-400 hover:text-white"
                    aria-label="Cancel new project"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Repeat */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowRepeat((v) => !v)}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-semibold border transition-colors",
                    recurrence
                      ? "bg-red-500/10 border-red-500/40 text-red-300"
                      : "bg-neutral-800 border-neutral-800 text-neutral-400 hover:text-white"
                  )}
                  aria-expanded={showRepeat}
                >
                  <Repeat className="w-3.5 h-3.5" />
                  {recurrence ? describeRecurrence(recurrence) : "Repeat"}
                  <ChevronDown className={cn("w-3.5 h-3.5 transition-transform", showRepeat && "rotate-180")} />
                </button>
                {showRepeat && (
                  <div className="mt-2.5">
                    <RecurrencePicker value={recurrence} onChange={setRecurrence} dueDate={dueDate} />
                    {recurrence && firstMatchingDate(normalizeRecurrence(recurrence, dueDate), dueDate) !== dueDate && (
                      <p className="mt-1.5 text-[11px] text-amber-400">
                        First task will be on {formatFriendlyDate(firstMatchingDate(normalizeRecurrence(recurrence, dueDate), dueDate))}.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* More options (collapsed by default) */}
              <button
                type="button"
                onClick={() => setShowMore((v) => !v)}
                className="flex items-center gap-1 text-xs font-semibold text-neutral-400 hover:text-white"
                aria-expanded={showMore}
              >
                <ChevronDown className={cn("w-4 h-4 transition-transform", showMore && "rotate-180")} />
                {showMore ? "Fewer options" : "More options"}
              </button>

              <AnimatePresence initial={false}>
                {showMore && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.28, ease: IOS_EASE }}
                    className="overflow-hidden"
                  >
                    <div className="space-y-3 pb-1">
                      <input
                        type="text"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Notes (optional)"
                        className="w-full bg-neutral-950/40 border border-neutral-800/80 rounded-xl px-3.5 py-2.5 text-xs text-neutral-300 placeholder-neutral-500 outline-none focus:border-neutral-700 select-text"
                      />

                      {(!dueTime || isWholeDay) && (
                      <div>
                        <label className="text-[11px] font-semibold text-neutral-400 block mb-1.5 uppercase tracking-wider">
                          Sprint duration
                        </label>
                        <div className="flex items-center gap-1.5">
                          {[15, 25, 45, 60].map((mins) => (
                            <button
                              key={mins}
                              type="button"
                              onClick={() => setDurationMinutes(mins)}
                              className={cn(
                                "flex-1 py-2 rounded-xl text-xs font-mono transition-colors",
                                durationMinutes === mins
                                  ? "bg-neutral-700 text-white font-bold border border-neutral-500"
                                  : "bg-neutral-800 text-neutral-400 border border-transparent"
                              )}
                            >
                              {mins}m
                            </button>
                          ))}
                        </div>
                      </div>
                      )}

                      <div>
                        <label className="text-[11px] font-semibold text-neutral-400 flex items-center gap-1 mb-1.5 uppercase tracking-wider">
                          <Bell className="w-3 h-3" /> Reminder (optional)
                        </label>
                        <input
                          type="datetime-local"
                          value={reminderLocal}
                          onChange={(e) => {
                            setReminderLocal(e.target.value);
                            if (
                              e.target.value &&
                              typeof window !== "undefined" &&
                              "Notification" in window &&
                              Notification.permission === "default"
                            ) {
                              void Notification.requestPermission();
                            }
                          }}
                          className="block w-full min-w-0 max-w-full appearance-none bg-neutral-800 border border-neutral-700 rounded-xl px-3 py-2 text-xs text-white outline-none font-mono focus:border-red-500"
                        />
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Footer (always visible) */}
            <div className="flex-shrink-0 px-4 sm:px-6 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] border-t border-neutral-800/80 bg-neutral-900">
              <motion.button
                type="submit"
                whileTap={{ scale: 0.97 }}
                transition={SPRING_BOUNCE}
                disabled={!title.trim()}
                className="w-full py-3.5 rounded-2xl bg-red-500 hover:bg-red-400 disabled:opacity-50 text-white text-sm font-bold shadow-xl shadow-red-500/30 flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>Create task</span>
              </motion.button>
            </div>
          </motion.form>
        </motion.div>
  );
}

/**
 * The sheet content is mounted only while open, so every open starts fresh:
 * "More options" collapsed, empty fields and today's date.
 */
export function AddTaskSheet({ isOpen, ...rest }: AddTaskSheetProps) {
  return (
    <AnimatePresence>
      {isOpen && <AddTaskSheetContent key="add-task-sheet" {...rest} />}
    </AnimatePresence>
  );
}

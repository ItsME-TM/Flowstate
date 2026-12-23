"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  Play,
  Trash2,
  Sparkles,
  Plus,
  CheckSquare,
  Repeat,
  SkipForward,
  Bell,
  Sun,
} from "lucide-react";
import { Task, Project, Priority, Block, TaskStatus } from "@/types/flowstate";
import { getTaskStatus } from "@/lib/storage";
import { RecurrencePicker } from "@/components/RecurrencePicker";
import { describeRecurrence, normalizeRecurrence, nextOccurrence } from "@/lib/recurrence";
import { formatFriendlyDate } from "@/lib/storage";
import { toDateTimeLocalValue } from "@/lib/analytics";
import { BlockEditor } from "@/components/BlockEditor";
import { PropertyEditor, PropertyModal } from "@/components/DatabaseView";
import { useFlowState } from "@/context/FlowStateContext";
import { useVisualViewportStyle, scrollFocusedIntoView } from "@/lib/useVisualViewport";
import { IOS_EASE, modalVariants, SPRING_BOUNCE } from "@/lib/animations";
import { callAi } from "@/lib/aiClient";
import { cn } from "@/lib/utils";
import { DrawnCheck, Swap } from "@/components/shared/Effects";

interface TaskDetailModalProps {
  task: Task | null;
  projects: Project[];
  isOpen: boolean;
  onClose: () => void;
  onUpdate: (id: string, updates: Partial<Task>) => void;
  onDelete: (id: string) => void;
  onAddSubtask: (taskId: string, title: string) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onDeleteSubtask: (taskId: string, subtaskId: string) => void;
  onStartFocus: (taskId: string) => void;
}

export function TaskDetailModal({
  task,
  projects,
  isOpen,
  onClose,
  onUpdate,
  onDelete,
  onAddSubtask,
  onToggleSubtask,
  onDeleteSubtask,
  onStartFocus,
}: TaskDetailModalProps) {
  const vvStyle = useVisualViewportStyle(isOpen);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState("");
  const [isGeneratingAssist, setIsGeneratingAssist] = useState(false);
  // The AI limit message, for the task it was shown on.
  const [aiNote, setAiNote] = useState<{ taskId: string; message: string } | null>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const [newTag, setNewTag] = useState("");
  const [propModal, setPropModal] = useState(false);
  const { propertyDefs, setTaskProperty, setTaskStatus, addPropertyDef, skipOccurrence } = useFlowState();

  // Let long titles wrap instead of being cut off
  useEffect(() => {
    const el = titleRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = el.scrollHeight + "px";
    }
  }, [task?.title, isOpen]);

  // Rich notes: fall back to legacy plain description when no blocks exist yet.
  // Block ids are deterministic so the editor keeps focus while typing.
  const noteBlocks: Block[] = useMemo(() => {
    if (!task) return [];
    if (task.blocks && task.blocks.length) return task.blocks;
    const lines = (task.description || "").split("\n").filter((l) => l.length > 0);
    return lines.map((text, i) => ({ id: "blk-desc-" + task.id + "-" + i, type: "paragraph" as const, text }));
  }, [task]);

  const addTagFromInput = () => {
    if (!task) return;
    const tag = newTag.trim().replace(/^#/, "");
    if (!tag) return;
    const existing = task.tags || [];
    if (!existing.includes(tag)) onUpdate(task.id, { tags: [...existing, tag] });
    setNewTag("");
  };

  const currentProject = task ? projects.find((p) => p.id === task.projectId) : null;

  // AI Assist goal breaker with OpenRouter + local fallback
  const handleAIAssist = async () => {
    if (!task) return;
    setIsGeneratingAssist(true);

    setAiNote(null);
    const ai = await callAi<{ subtasks?: unknown }>(
      { action: "breakdown", title: task.title, notes: task.description },
      { onLimit: (message) => setAiNote({ taskId: task.id, message }) }
    );
    if (ai && Array.isArray(ai.subtasks) && ai.subtasks.length > 0) {
      ai.subtasks.forEach((subTitle) => {
        if (typeof subTitle === "string" && subTitle.trim()) {
          onAddSubtask(task.id, subTitle.trim());
        }
      });
      setIsGeneratingAssist(false);
      return;
    }

    // Local heuristic fallback generator
    const titleLower = task.title.toLowerCase();
    let generatedSubtasks: string[] = [];

    if (titleLower.includes("stock") || titleLower.includes("trade") || titleLower.includes("invest")) {
      generatedSubtasks = [
        "Export broker transaction logs & cost-basis reports",
        "Calculate unrealized gains & current portfolio weight",
        "Identify rebalancing triggers and stop-loss levels",
        "Document next quarter allocation strategy",
      ];
    } else if (titleLower.includes("budget") || titleLower.includes("finance") || titleLower.includes("expense")) {
      generatedSubtasks = [
        "Categorize recurring SaaS & operational costs",
        "Compare actual spend vs. projected forecast",
        "Highlight top 3 cost optimization opportunities",
        "Update executive financial summary sheet",
      ];
    } else if (titleLower.includes("code") || titleLower.includes("architect") || titleLower.includes("refactor") || titleLower.includes("build")) {
      generatedSubtasks = [
        "Define interfaces, data contracts & error states",
        "Scaffold core components and state management",
        "Write unit tests and verify edge cases",
        "Benchmark rendering performance and memory usage",
      ];
    } else {
      generatedSubtasks = [
        `Gather all research and context for ${task.title}`,
        "Outline the core structure and key deliverables",
        "Execute first iteration with zero distractions",
        "Conduct quality review and verify checklist",
      ];
    }

    generatedSubtasks.forEach((subTitle) => {
      onAddSubtask(task.id, subTitle);
    });

    setIsGeneratingAssist(false);
  };

  const handleAddSubtaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubtaskTitle.trim() || !task) return;
    onAddSubtask(task.id, newSubtaskTitle);
    setNewSubtaskTitle("");
  };

  return (
    <AnimatePresence>
      {isOpen && task && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35, ease: IOS_EASE }}
          className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-0 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] sm:p-4 backdrop-blur-md"
          style={vvStyle}
          onClick={onClose}
        >
          <motion.div
            variants={modalVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-neutral-900 border border-neutral-800 p-4 sm:p-6 glass shadow-2xl flex flex-col max-h-full sm:max-h-[85%] min-w-0 gpu-accelerated"
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
              <div className="flex items-center gap-2">
                {currentProject && (
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-neutral-800 text-xs text-neutral-300">
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: currentProject.color }}
                    />
                    <span>{currentProject.name}</span>
                  </div>
                )}
                {task.priority && (
                  <span className="text-xs text-neutral-400 font-medium">
                    Priority {task.priority}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.88 }}
                  transition={SPRING_BOUNCE}
                  onClick={() => {
                    if (confirm("Delete this task?")) {
                      onDelete(task.id);
                      onClose();
                    }
                  }}
                  className="p-1.5 rounded-full text-neutral-400 hover:text-red-400 hover:bg-neutral-800 transition-colors"
                  title="Delete task"
                >
                  <Trash2 className="w-4 h-4" />
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.88 }}
                  transition={SPRING_BOUNCE}
                  onClick={onClose}
                  className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
                >
                  <X className="w-4 h-4" />
                </motion.button>
              </div>
            </div>

            {/* Body */}
            <div
              onFocusCapture={scrollFocusedIntoView}
              className="py-4 flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 pr-1"
            >
              {/* Task Title */}
              <div>
                <textarea
                  ref={titleRef}
                  rows={1}
                  value={task.title}
                  onChange={(e) => onUpdate(task.id, { title: e.target.value.replace(/\n/g, " ") })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                  }}
                  className="w-full resize-none overflow-hidden bg-transparent text-xl font-bold leading-snug text-white outline-none border-b border-transparent focus:border-red-500 pb-1 transition-colors select-text break-words"
                  placeholder="Task title"
                />
              </div>

              {/* Status */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {(["todo", "in-progress", "done"] as TaskStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setTaskStatus(task.id, st)}
                    className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                      getTaskStatus(task) === st
                        ? st === "done"
                          ? "bg-emerald-500/20 border-emerald-500/60 text-emerald-300"
                          : st === "in-progress"
                          ? "bg-blue-500/20 border-blue-500/60 text-blue-300"
                          : "bg-neutral-700 border-neutral-600 text-white"
                        : "bg-neutral-900 border-neutral-800 text-neutral-500"
                    }`}
                  >
                    {st === "todo" ? "To do" : st === "in-progress" ? "In progress" : "Done"}
                  </button>
                ))}
              </div>

              {/* Tags */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {(task.tags || []).map((tag) => (
                  <span
                    key={tag}
                    className="flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-full bg-neutral-800 text-[11px] text-neutral-200"
                  >
                    #{tag}
                    <button
                      type="button"
                      onClick={() => onUpdate(task.id, { tags: (task.tags || []).filter((t) => t !== tag) })}
                      className="text-neutral-500 hover:text-red-400"
                      aria-label={"Remove tag " + tag}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                <input
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === ",") {
                      e.preventDefault();
                      addTagFromInput();
                    }
                  }}
                  onBlur={addTagFromInput}
                  placeholder="+ tag"
                  className="w-20 bg-transparent text-[11px] text-white placeholder-neutral-500 outline-none select-text"
                />
              </div>

              {/* Rich notes (Notion-style blocks) */}
              <div className="rounded-xl bg-neutral-950/60 border border-neutral-800 p-3 min-w-0">
                <BlockEditor
                  blocks={noteBlocks}
                  onChange={(blocks) => onUpdate(task.id, { blocks })}
                />
              </div>

              {/* Quick Settings Row */}
              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3 p-3 rounded-2xl bg-neutral-950/40 border border-neutral-800/80 [&>*]:min-w-0">
                {/* Due Date */}
                <div>
                  <label className="text-[11px] font-medium text-neutral-400 block mb-1">
                    Due Date
                  </label>
                  <input
                    type="date"
                    value={task.dueDate || ""}
                    onChange={(e) => onUpdate(task.id, { dueDate: e.target.value })}
                    className="block w-full min-w-0 max-w-full appearance-none bg-neutral-900 border border-neutral-700/80 rounded-xl px-2.5 py-1.5 text-xs text-white outline-none font-mono focus:border-red-500"
                  />
                </div>

                {/* Scheduled Time */}
                <div>
                  <label className="text-[11px] font-medium text-neutral-400 block mb-1">
                    Scheduled Time
                  </label>
                  <input
                    type="time"
                    value={task.dueTime || ""}
                    onChange={(e) => onUpdate(task.id, { dueTime: e.target.value || undefined, wholeDay: undefined })}
                    className="block w-full min-w-0 max-w-full appearance-none bg-neutral-900 border border-neutral-700/80 rounded-xl px-2.5 py-1.5 text-xs text-white outline-none font-mono focus:border-red-500"
                  />
                </div>

                {/* Whole day */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={!!task.wholeDay}
                  onClick={() =>
                    onUpdate(task.id, task.wholeDay ? { wholeDay: undefined } : { wholeDay: true, dueTime: undefined })
                  }
                  className={`min-[420px]:col-span-2 flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors ${
                    task.wholeDay
                      ? "bg-amber-500/15 border-amber-500/50 text-amber-300"
                      : "bg-neutral-900 border-neutral-700/80 text-neutral-400 hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Sun className="w-3.5 h-3.5" /> Whole day
                  </span>
                  <span>{task.wholeDay ? "On" : "Off"}</span>
                </button>

                {/* Duration Minutes */}
                <div>
                  <label className="text-[11px] font-medium text-neutral-400 block mb-1">
                    Duration (Minutes)
                  </label>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[15, 25, 45, 60].map((mins) => (
                      <motion.button
                        key={mins}
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        transition={SPRING_BOUNCE}
                        onClick={() => onUpdate(task.id, { durationMinutes: mins })}
                        className={`px-2 py-1 rounded-lg text-xs font-mono transition-colors ${
                          task.durationMinutes === mins
                            ? "bg-red-500 text-white font-bold"
                            : "bg-neutral-900 text-neutral-400 border border-neutral-700 hover:border-neutral-600"
                        }`}
                      >
                        {mins}m
                      </motion.button>
                    ))}
                  </div>
                </div>

                {/* Priority */}
                <div>
                  <label className="text-[11px] font-medium text-neutral-400 block mb-1">
                    Priority
                  </label>
                  <div className="flex items-center gap-1.5">
                    {([1, 2, 3, 4] as Priority[]).map((p) => (
                      <motion.button
                        key={p}
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        transition={SPRING_BOUNCE}
                        onClick={() => onUpdate(task.id, { priority: p })}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                          task.priority === p
                            ? p === 1
                              ? "bg-red-500 text-white"
                              : p === 2
                              ? "bg-amber-500 text-white"
                              : p === 3
                              ? "bg-blue-500 text-white"
                              : "bg-neutral-700 text-white"
                            : "bg-neutral-900 text-neutral-400 border border-neutral-700"
                        }`}
                      >
                        P{p}
                      </motion.button>
                    ))}
                  </div>
                </div>

                {/* Project */}
                <div>
                  <label className="text-[11px] font-medium text-neutral-400 block mb-1">
                    Project
                  </label>
                  <select
                    value={task.projectId}
                    onChange={(e) => onUpdate(task.id, { projectId: e.target.value })}
                    className="w-full bg-neutral-900 border border-neutral-700/80 rounded-xl px-2 py-1.5 text-xs text-white outline-none focus:border-red-500"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Reminder */}
              <div className="p-3 rounded-2xl bg-neutral-950/40 border border-neutral-800/80 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-400">
                    <Bell className="w-3.5 h-3.5" /> Reminder
                  </span>
                  <div className="flex items-center gap-1.5">
                    {[
                      { label: "+15m", mins: 15 },
                      { label: "+1h", mins: 60 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
                            void Notification.requestPermission();
                          }
                          onUpdate(task.id, {
                            reminderAt: new Date(Date.now() + preset.mins * 60_000).toISOString(),
                          });
                        }}
                        className="px-2 py-0.5 rounded-full bg-neutral-800 hover:bg-neutral-700 text-[10px] font-semibold text-neutral-300 transition-colors"
                      >
                        {preset.label}
                      </button>
                    ))}
                    {task.reminderAt && (
                      <button
                        type="button"
                        onClick={() => onUpdate(task.id, { reminderAt: undefined })}
                        className="px-2 py-0.5 rounded-full bg-neutral-800 hover:text-red-400 text-[10px] font-semibold text-neutral-400 transition-colors"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="datetime-local"
                  value={toDateTimeLocalValue(task.reminderAt)}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) {
                      onUpdate(task.id, { reminderAt: undefined });
                      return;
                    }
                    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
                      void Notification.requestPermission();
                    }
                    const d = new Date(val);
                    if (!Number.isNaN(d.getTime())) {
                      onUpdate(task.id, { reminderAt: d.toISOString() });
                    }
                  }}
                  className="block w-full min-w-0 max-w-full appearance-none bg-neutral-900 border border-neutral-700/80 rounded-xl px-2.5 py-1.5 text-xs text-white outline-none font-mono focus:border-red-500"
                />
                {(() => {
                  // On by default in a Telegram project (then the switch mutes it); otherwise opt-in per task.
                  const inTelegramProject = !!projects.find((p) => p.id === task.projectId)?.telegramReminders;
                  const on = !task.telegramMuted && (inTelegramProject || !!task.telegramReminders);
                  return (
                    <label className="flex items-center justify-between gap-2 pt-1 text-[11px] text-neutral-400">
                      <span>
                        Telegram reminders for this task
                        <span className="block text-[10px] text-neutral-500">
                          {inTelegramProject
                            ? "On for every task in this project."
                            : "Morning messages before its due date. A Reminder time is always sent."}
                        </span>
                      </span>
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={(e) =>
                          onUpdate(
                            task.id,
                            e.target.checked
                              ? { telegramMuted: undefined, telegramReminders: inTelegramProject ? undefined : true }
                              : inTelegramProject
                                ? { telegramMuted: true }
                                : { telegramReminders: undefined }
                          )
                        }
                        className="accent-red-500"
                      />
                    </label>
                  );
                })()}
              </div>

              {/* Repeat */}
              <div className="p-3 rounded-2xl bg-neutral-950/40 border border-neutral-800/80 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-400">
                    <Repeat className="w-3.5 h-3.5" /> Repeat
                  </span>
                  {task.recurrence && !task.isCompleted && nextOccurrence(task.recurrence, task.dueDate || "") && (
                    <button
                      type="button"
                      onClick={() => skipOccurrence(task.id)}
                      className="flex items-center gap-1 text-[11px] text-neutral-400 hover:text-white"
                      title="Skip this occurrence"
                    >
                      <SkipForward className="w-3 h-3" /> Skip to{" "}
                      {formatFriendlyDate(nextOccurrence(task.recurrence, task.dueDate || "") || undefined)}
                    </button>
                  )}
                </div>
                <RecurrencePicker
                  value={task.recurrence}
                  dueDate={task.dueDate || ""}
                  onChange={(rule) =>
                    onUpdate(task.id, { recurrence: normalizeRecurrence(rule, task.dueDate || ""), ...(rule ? {} : { recurrenceNextId: undefined }) })
                  }
                />
                {task.recurrence && (
                  <p className="text-[10px] text-neutral-600">
                    {describeRecurrence(task.recurrence)}. Completing this task creates the next one automatically.
                  </p>
                )}
              </div>

              {/* Custom properties */}
              <div className="p-3 rounded-2xl bg-neutral-950/40 border border-neutral-800/80">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-semibold text-neutral-400">Properties</span>
                  <button
                    type="button"
                    onClick={() => setPropModal(true)}
                    className="flex items-center gap-1 text-[11px] text-neutral-400 hover:text-white"
                  >
                    <Plus className="w-3 h-3" /> Add
                  </button>
                </div>
                {propertyDefs.length === 0 ? (
                  <p className="text-[11px] text-neutral-600">No custom properties yet.</p>
                ) : (
                  <div className="space-y-2">
                    {propertyDefs.map((d) => (
                      <div key={d.id} className="flex items-center justify-between gap-3 min-w-0">
                        <span className="text-[11px] text-neutral-400 truncate flex-shrink-0 max-w-[40%]">{d.name}</span>
                        <div className="min-w-0 flex-1 flex justify-end">
                          <PropertyEditor
                            def={d}
                            value={task.properties?.[d.id] ?? null}
                            onChange={(v) => setTaskProperty(task.id, d.id, v)}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {propModal && (
                <PropertyModal
                  onClose={() => setPropModal(false)}
                  onCreate={(name, type, options) => {
                    addPropertyDef(name, type, options);
                    setPropModal(false);
                  }}
                />
              )}

              {/* Subtasks Section */}
              <div className="pt-2">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <CheckSquare className="w-4 h-4 text-neutral-400" />
                    <span>Subtasks ({task.subtasks?.length || 0})</span>
                  </div>

                  {/* AI Assist goal breaker button */}
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.94 }}
                    transition={SPRING_BOUNCE}
                    onClick={handleAIAssist}
                    disabled={isGeneratingAssist}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-gradient-to-r from-red-500/20 to-amber-500/20 border border-red-500/30 text-red-400 text-xs font-semibold hover:bg-red-500/30 transition-all"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <Swap swapKey={isGeneratingAssist ? "busy" : "idle"}>
                      <span className={cn(isGeneratingAssist && "fs-shimmer-text")}>
                        {isGeneratingAssist ? "Splitting..." : "AI Assist"}
                      </span>
                    </Swap>
                  </motion.button>
                </div>

                {aiNote?.taskId === task.id && (
                  <p className="text-[11px] leading-snug text-amber-400/90">{aiNote.message}</p>
                )}

                {/* Subtasks List with layout animation */}
                <div className="space-y-1.5">
                  {task.subtasks?.map((sub) => (
                    <motion.div
                      key={sub.id}
                      layout
                      transition={{ duration: 0.35, ease: IOS_EASE }}
                      className="flex items-center justify-between p-2 rounded-xl bg-neutral-950/40 border border-neutral-800/80 group text-xs"
                    >
                      <div
                        className="flex items-center gap-2 flex-1 cursor-pointer select-none"
                        onClick={() => onToggleSubtask(task.id, sub.id)}
                      >
                        <motion.div
                          whileTap={{ scale: 0.8 }}
                          transition={SPRING_BOUNCE}
                          className={`w-4 h-4 rounded-md border flex items-center justify-center transition-colors ${
                            sub.isCompleted
                              ? "bg-neutral-700 border-neutral-700 text-white"
                              : "border-neutral-600"
                          }`}
                        >
                          <DrawnCheck checked={sub.isCompleted} className="w-3 h-3" />
                        </motion.div>
                        <span
                          className={`truncate transition-colors ${
                            sub.isCompleted ? "line-through text-neutral-500" : "text-white"
                          }`}
                        >
                          {sub.title}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => onDeleteSubtask(task.id, sub.id)}
                        className="sm:opacity-0 sm:group-hover:opacity-100 p-1 text-neutral-500 hover:text-red-400 transition-opacity"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </motion.div>
                  ))}

                  {/* Add Subtask Input */}
                  <form onSubmit={handleAddSubtaskSubmit} className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={newSubtaskTitle}
                      onChange={(e) => setNewSubtaskTitle(e.target.value)}
                      placeholder="Add step or subtask..."
                      className="flex-1 bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-xs text-white placeholder-neutral-500 outline-none focus:border-red-500"
                    />
                    <motion.button
                      type="submit"
                      whileTap={{ scale: 0.94 }}
                      transition={SPRING_BOUNCE}
                      className="px-3 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-semibold text-white transition-colors"
                    >
                      Add
                    </motion.button>
                  </form>
                </div>
              </div>
            </div>

            {/* Footer Action: Focus Button */}
            <div className="pt-3 border-t border-neutral-800 flex items-center gap-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)]">
              <motion.button
                type="button"
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.97 }}
                transition={SPRING_BOUNCE}
                onClick={() => {
                  onClose();
                  onStartFocus(task.id);
                }}
                className="flex-1 py-3 rounded-2xl bg-red-500 hover:bg-red-400 text-white text-xs font-bold shadow-lg shadow-red-500/25 flex items-center justify-center gap-2"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Start {task.durationMinutes || 25}-Min Focus Session</span>
              </motion.button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  Play,
  Trash2,
  Sparkles,
  Check,
  Plus,
  Clock,
  Calendar,
  Flag,
  FolderKanban,
  CheckSquare,
} from "lucide-react";
import { Task, Project, Priority, Subtask } from "@/types/flowstate";
import { getFormattedDate } from "@/lib/storage";
import { IOS_EASE, modalVariants, SPRING_BOUNCE } from "@/lib/animations";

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
  const [newSubtaskTitle, setNewSubtaskTitle] = useState("");
  const [isGeneratingAssist, setIsGeneratingAssist] = useState(false);

  const currentProject = task ? projects.find((p) => p.id === task.projectId) : null;

  // AI Assist goal breaker with OpenRouter + local fallback
  const handleAIAssist = async () => {
    if (!task) return;
    setIsGeneratingAssist(true);

    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "breakdown",
          title: task.title,
          notes: task.description,
        }),
      });

      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data?.subtasks && Array.isArray(json.data.subtasks) && json.data.subtasks.length > 0) {
          json.data.subtasks.forEach((subTitle: string) => {
            if (typeof subTitle === "string" && subTitle.trim()) {
              onAddSubtask(task.id, subTitle.trim());
            }
          });
          setIsGeneratingAssist(false);
          return;
        }
      }
    } catch (e) {
      console.info("OpenRouter endpoint unavailable or offline, running local heuristic breakdown:", e);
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
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4 backdrop-blur-md"
          onClick={onClose}
        >
          <motion.div
            variants={modalVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-3xl bg-neutral-900 border border-neutral-800 p-6 glass shadow-2xl flex flex-col max-h-[85vh] gpu-accelerated"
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
            <div className="py-4 flex-1 overflow-y-auto space-y-4 pr-1">
              {/* Task Title */}
              <div>
                <input
                  type="text"
                  value={task.title}
                  onChange={(e) => onUpdate(task.id, { title: e.target.value })}
                  className="w-full bg-transparent text-xl font-bold text-white outline-none border-b border-transparent focus:border-red-500 pb-1 transition-colors"
                  placeholder="Task title"
                />
              </div>

              {/* Description / Notes */}
              <div>
                <textarea
                  rows={2}
                  value={task.description || ""}
                  onChange={(e) => onUpdate(task.id, { description: e.target.value })}
                  placeholder="Add notes, context, or links..."
                  className="w-full bg-neutral-950/60 border border-neutral-800 rounded-xl p-3 text-xs text-neutral-300 placeholder-neutral-500 outline-none focus:border-red-500/60 resize-none transition-colors"
                />
              </div>

              {/* Quick Settings Row */}
              <div className="grid grid-cols-2 gap-3 p-3 rounded-2xl bg-neutral-950/40 border border-neutral-800/80">
                {/* Due Date */}
                <div>
                  <label className="text-[11px] font-medium text-neutral-400 block mb-1">
                    Due Date
                  </label>
                  <input
                    type="date"
                    value={task.dueDate || ""}
                    onChange={(e) => onUpdate(task.id, { dueDate: e.target.value })}
                    className="w-full bg-neutral-900 border border-neutral-700/80 rounded-xl px-2.5 py-1.5 text-xs text-white outline-none font-mono focus:border-red-500"
                  />
                </div>

                {/* Duration Minutes */}
                <div>
                  <label className="text-[11px] font-medium text-neutral-400 block mb-1">
                    Duration (Minutes)
                  </label>
                  <div className="flex items-center gap-1.5">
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
                    <span>{isGeneratingAssist ? "Splitting..." : "AI Assist"}</span>
                  </motion.button>
                </div>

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
                          {sub.isCompleted && <Check className="w-2.5 h-2.5 stroke-[3]" />}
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
                        className="opacity-0 group-hover:opacity-100 p-1 text-neutral-500 hover:text-red-400 transition-opacity"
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
            <div className="pt-3 border-t border-neutral-800 flex items-center gap-3">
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

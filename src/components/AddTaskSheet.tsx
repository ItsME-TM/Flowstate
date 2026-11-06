"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  Plus,
  Calendar,
  Clock,
  Flag,
  FolderKanban,
  Mic,
  Sparkles,
} from "lucide-react";
import { Project, Priority, Task } from "@/types/flowstate";
import { getFormattedDate } from "@/lib/storage";
import { IOS_EASE, SPRING_SHEET, SPRING_BOUNCE } from "@/lib/animations";

interface AddTaskSheetProps {
  isOpen: boolean;
  projects: Project[];
  onClose: () => void;
  onAddTask: (data: {
    title: string;
    description?: string;
    projectId?: string;
    priority?: Priority;
    dueDate?: string;
    dueTime?: string;
    durationMinutes?: number;
  }) => Task;
  onOpenRamble?: () => void;
}

export function AddTaskSheet({
  isOpen,
  projects,
  onClose,
  onAddTask,
  onOpenRamble,
}: AddTaskSheetProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [projectId, setProjectId] = useState("proj-inbox");
  const [priority, setPriority] = useState<Priority>(3);
  const [durationMinutes, setDurationMinutes] = useState(25);
  const [dueDate, setDueDate] = useState(getFormattedDate(0));
  const [dueTime, setDueTime] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    onAddTask({
      title,
      description,
      projectId,
      priority,
      dueDate,
      dueTime: dueTime || undefined,
      durationMinutes,
    });

    // Reset fields & close
    setTitle("");
    setDescription("");
    setDueTime("");
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35, ease: IOS_EASE }}
          className="fixed inset-0 z-50 bg-black/65 flex items-end sm:items-center justify-center backdrop-blur-md"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: "100%", opacity: 0.8 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0 }}
            transition={SPRING_SHEET}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-neutral-900 border border-neutral-800 p-4 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))] glass shadow-2xl max-h-[90dvh] overflow-y-auto gpu-accelerated"
          >
            {/* Header */}
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-red-500 shadow-sm shadow-red-500/50" />
                <h2 className="text-lg font-bold text-white tracking-tight">
                  New Action Item
                </h2>
              </div>

              <div className="flex items-center gap-2">
                {onOpenRamble && (
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.94 }}
                    transition={SPRING_BOUNCE}
                    onClick={() => {
                      onClose();
                      onOpenRamble();
                    }}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-semibold hover:bg-red-500/20"
                  >
                    <Mic className="w-3 h-3" />
                    <span>Voice Ramble</span>
                  </motion.button>
                )}

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.88 }}
                  transition={SPRING_BOUNCE}
                  onClick={onClose}
                  className="p-1.5 text-neutral-400 hover:text-white rounded-full hover:bg-neutral-800"
                >
                  <X className="w-4 h-4" />
                </motion.button>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Task Title Input */}
              <div>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="What do you want to accomplish?"
                  className="w-full bg-neutral-950/70 border border-neutral-800 rounded-2xl px-4 py-3 text-base text-white placeholder-neutral-500 outline-none focus:border-red-500 font-medium transition-colors"
                  autoFocus
                />
              </div>

              {/* Optional Note */}
              <div>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Description or notes (optional)"
                  className="w-full bg-neutral-950/40 border border-neutral-800/80 rounded-xl px-3.5 py-2 text-xs text-neutral-300 placeholder-neutral-500 outline-none focus:border-neutral-700 transition-colors"
                />
              </div>

              {/* Date Quick Presets */}
              <div>
                <label className="text-[11px] font-semibold text-neutral-400 block mb-1.5 uppercase tracking-wider">
                  Due Date
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    transition={SPRING_BOUNCE}
                    onClick={() => setDueDate(getFormattedDate(0))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                      dueDate === getFormattedDate(0)
                        ? "bg-red-500 text-white font-bold shadow-md shadow-red-500/20"
                        : "bg-neutral-800 text-neutral-400 hover:text-white"
                    }`}
                  >
                    Today
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    transition={SPRING_BOUNCE}
                    onClick={() => setDueDate(getFormattedDate(1))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                      dueDate === getFormattedDate(1)
                        ? "bg-amber-500 text-white font-bold shadow-md shadow-amber-500/20"
                        : "bg-neutral-800 text-neutral-400 hover:text-white"
                    }`}
                  >
                    Tomorrow
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    transition={SPRING_BOUNCE}
                    onClick={() => setDueDate(getFormattedDate(7))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                      dueDate === getFormattedDate(7)
                        ? "bg-blue-500 text-white font-bold"
                        : "bg-neutral-800 text-neutral-400 hover:text-white"
                    }`}
                  >
                    Next Week
                  </motion.button>

                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="bg-neutral-800 border border-neutral-700 rounded-xl px-2.5 py-1 text-xs text-white outline-none font-mono"
                  />
                </div>
              </div>

              {/* Duration & Time Slots */}
              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
                {/* Duration */}
                <div>
                  <label className="text-[11px] font-semibold text-neutral-400 block mb-1.5 uppercase tracking-wider">
                    Sprint Duration
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[15, 25, 45, 60].map((mins) => (
                      <motion.button
                        key={mins}
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        transition={SPRING_BOUNCE}
                        onClick={() => setDurationMinutes(mins)}
                        className={`flex-1 py-1.5 rounded-xl text-xs font-mono transition-colors ${
                          durationMinutes === mins
                            ? "bg-neutral-700 text-white font-bold border border-neutral-500"
                            : "bg-neutral-800 text-neutral-400 hover:text-neutral-200"
                        }`}
                      >
                        {mins}m
                      </motion.button>
                    ))}
                  </div>
                </div>

                {/* Time */}
                <div>
                  <label className="text-[11px] font-semibold text-neutral-400 block mb-1.5 uppercase tracking-wider">
                    Scheduled Time (Optional)
                  </label>
                  <input
                    type="time"
                    value={dueTime}
                    onChange={(e) => setDueTime(e.target.value)}
                    className="w-full bg-neutral-800 border border-neutral-700 rounded-xl px-3 py-1.5 text-xs text-white outline-none font-mono focus:border-red-500"
                  />
                </div>
              </div>

              {/* Priority & Project */}
              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3 pt-1">
                {/* Priority */}
                <div>
                  <label className="text-[11px] font-semibold text-neutral-400 block mb-1.5 uppercase tracking-wider">
                    Priority
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {([1, 2, 3, 4] as Priority[]).map((p) => (
                      <motion.button
                        key={p}
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        transition={SPRING_BOUNCE}
                        onClick={() => setPriority(p)}
                        className={`flex-1 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                          priority === p
                            ? p === 1
                              ? "bg-red-500 text-white shadow-md shadow-red-500/20"
                              : p === 2
                              ? "bg-amber-500 text-white shadow-md shadow-amber-500/20"
                              : p === 3
                              ? "bg-blue-500 text-white shadow-md shadow-blue-500/20"
                              : "bg-neutral-700 text-white"
                            : "bg-neutral-800 text-neutral-500 hover:text-neutral-300"
                        }`}
                      >
                        P{p}
                      </motion.button>
                    ))}
                  </div>
                </div>

                {/* Project */}
                <div>
                  <label className="text-[11px] font-semibold text-neutral-400 block mb-1.5 uppercase tracking-wider">
                    Project
                  </label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="w-full bg-neutral-800 border border-neutral-700 rounded-xl px-3 py-1.5 text-xs text-white outline-none focus:border-red-500"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Submit Button */}
              <div className="pt-2">
                <motion.button
                  type="submit"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.97 }}
                  transition={SPRING_BOUNCE}
                  disabled={!title.trim()}
                  className="w-full py-3.5 rounded-2xl bg-red-500 hover:bg-red-400 disabled:opacity-50 text-white text-sm font-bold shadow-xl shadow-red-500/30 flex items-center justify-center gap-2"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>Create Task</span>
                </motion.button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

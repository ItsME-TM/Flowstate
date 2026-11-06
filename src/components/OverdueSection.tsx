"use client";

import React, { useState } from "react";
import { ChevronDown, RotateCcw, Calendar } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Task, Project } from "@/types/flowstate";
import { TaskItem } from "./TaskItem";
import { cn } from "@/lib/utils";
import { getFormattedDate } from "@/lib/storage";
import { IOS_EASE, SPRING_BOUNCE } from "@/lib/animations";

interface OverdueSectionProps {
  tasks: Task[];
  projects: Project[];
  isExpanded: boolean;
  onToggle: () => void;
  onRescheduleAll: (targetDate: string) => void;
  onTaskToggle: (id: string) => void;
  onTaskPress: (id: string) => void;
  onStartFocus: (id: string) => void;
  onDeleteTask: (id: string) => void;
}

export function OverdueSection({
  tasks,
  projects,
  isExpanded,
  onToggle,
  onRescheduleAll,
  onTaskToggle,
  onTaskPress,
  onStartFocus,
  onDeleteTask,
}: OverdueSectionProps) {
  const [showReschedulePicker, setShowReschedulePicker] = useState(false);

  if (tasks.length === 0) return null;

  const projectMap = new Map(projects.map((p) => [p.id, p]));

  const handleReschedule = (targetDate: string) => {
    onRescheduleAll(targetDate);
    setShowReschedulePicker(false);
  };

  return (
    <motion.div layout className="relative mb-6">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 px-3 sm:px-4 bg-neutral-900/40 rounded-xl border border-red-500/10 backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-white text-[15px] tracking-tight">
            Overdue
          </span>
          <span className="bg-red-500/20 text-red-400 text-xs font-semibold px-2 py-0.5 rounded-full border border-red-500/30 font-mono">
            {tasks.length}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <motion.button
              type="button"
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.94 }}
              transition={SPRING_BOUNCE}
              onClick={() => setShowReschedulePicker(!showReschedulePicker)}
              className="flex items-center gap-1.5 text-red-400 text-xs font-medium bg-red-500/10 hover:bg-red-500/20 px-3 py-1 rounded-full border border-red-500/20 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reschedule</span>
            </motion.button>

            {/* Quick Reschedule Dropdown */}
            <AnimatePresence>
              {showReschedulePicker && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.94, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.94, y: 6 }}
                  transition={{ duration: 0.35, ease: IOS_EASE }}
                  className="absolute right-0 top-full mt-2 z-30 w-48 bg-neutral-900 border border-neutral-700/80 rounded-2xl shadow-2xl p-1.5 glass"
                >
                  <p className="text-[11px] font-medium text-neutral-400 px-3 py-1.5 uppercase tracking-wider">
                    Move all {tasks.length} overdue to
                  </p>
                  <button
                    onClick={() => handleReschedule(getFormattedDate(0))}
                    className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs text-white hover:bg-neutral-800 rounded-xl transition-colors"
                  >
                    <Calendar className="w-3.5 h-3.5 text-red-400" />
                    <span>Today</span>
                  </button>
                  <button
                    onClick={() => handleReschedule(getFormattedDate(1))}
                    className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs text-white hover:bg-neutral-800 rounded-xl transition-colors"
                  >
                    <Calendar className="w-3.5 h-3.5 text-amber-400" />
                    <span>Tomorrow</span>
                  </button>
                  <button
                    onClick={() => handleReschedule(getFormattedDate(7))}
                    className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs text-white hover:bg-neutral-800 rounded-xl transition-colors"
                  >
                    <Calendar className="w-3.5 h-3.5 text-blue-400" />
                    <span>Next Week</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.85 }}
            transition={SPRING_BOUNCE}
            onClick={onToggle}
            className="p-1 text-neutral-400 hover:text-white transition-colors"
            aria-label={isExpanded ? "Collapse Overdue" : "Expand Overdue"}
          >
            <ChevronDown
              className={cn(
                "w-4 h-4 transition-transform duration-300",
                isExpanded ? "rotate-180" : ""
              )}
            />
          </motion.button>
        </div>
      </div>

      {/* Overdue Task List with gentle fluid height */}
      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.45, ease: IOS_EASE }}
            className="overflow-hidden bg-neutral-950/40 rounded-b-xl border-x border-b border-neutral-900"
          >
            {tasks.map((task) => (
              <TaskItem
                key={task.id}
                task={task}
                project={projectMap.get(task.projectId)}
                onToggle={() => onTaskToggle(task.id)}
                onPress={() => onTaskPress(task.id)}
                onStartFocus={() => onStartFocus(task.id)}
                onDelete={() => onDeleteTask(task.id)}
              />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

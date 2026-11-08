"use client";

import React from "react";
import {
  Calendar,
  Clock,
  Play,
  Trash2,
  Check,
  CheckSquare,
  Flag,
  Repeat,
} from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { Task, Project } from "@/types/flowstate";
import { formatFriendlyDate, isDateOverdue } from "@/lib/storage";
import { describeRecurrence } from "@/lib/recurrence";
import { IOS_EASE, SPRING_BOUNCE } from "@/lib/animations";

interface TaskItemProps {
  task: Task;
  project?: Project;
  onToggle: () => void;
  onPress: () => void;
  onStartFocus?: () => void;
  onDelete?: () => void;
}

export function TaskItem({
  task,
  project,
  onToggle,
  onPress,
  onStartFocus,
  onDelete,
}: TaskItemProps) {
  const isOverdue = !task.isCompleted && isDateOverdue(task.dueDate);
  const completedSubtasks = task.subtasks?.filter((s) => s.isCompleted).length || 0;
  const totalSubtasks = task.subtasks?.length || 0;

  const priorityColor = {
    1: "text-red-500 fill-red-500/20",
    2: "text-amber-500 fill-amber-500/20",
    3: "text-blue-400 fill-blue-400/20",
    4: "text-neutral-500",
  }[task.priority || 4];

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.94, height: 0 }}
      whileTap={{ scale: 0.985 }}
      transition={{ duration: 0.42, ease: IOS_EASE }}
      onClick={onPress}
      className={cn(
        "group relative flex items-start gap-3 sm:gap-3.5 px-3 sm:px-4 py-3.5 border-b border-neutral-800/80 transition-colors duration-300 cursor-pointer select-none gpu-accelerated",
        "hover:bg-neutral-900/50 active:bg-neutral-900/80",
        task.isCompleted && "opacity-60 bg-neutral-950/40"
      )}
    >
      {/* Checkbox button with gentle bouncy spring */}
      <motion.button
        type="button"
        whileTap={{ scale: 0.8 }}
        transition={SPRING_BOUNCE}
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        className={cn(
          "w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-0.5 transition-all duration-300",
          task.isCompleted
            ? "bg-neutral-700 border-neutral-700 text-white"
            : isOverdue
            ? "border-red-500/80 hover:border-red-400 hover:bg-red-500/10"
            : task.priority === 1
            ? "border-red-500 hover:bg-red-500/10"
            : task.priority === 2
            ? "border-amber-500 hover:bg-amber-500/10"
            : "border-neutral-500 hover:border-neutral-300 hover:bg-neutral-500/10"
        )}
        aria-label={task.isCompleted ? "Mark incomplete" : "Mark complete"}
      >
        {task.isCompleted ? (
          <motion.div
            initial={{ scale: 0, rotate: -20 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: "spring", damping: 20, stiffness: 300 }}
          >
            <Check className="w-3 h-3 stroke-[3]" />
          </motion.div>
        ) : isOverdue ? (
          <div className="w-1.5 h-1.5 rounded-full bg-red-500" />
        ) : null}
      </motion.button>

      {/* Main Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <p
            className={cn(
              "text-[15px] font-normal leading-snug tracking-tight truncate text-white transition-all duration-300",
              task.isCompleted && "line-through text-neutral-500"
            )}
          >
            {task.title}
          </p>

          {/* Priority indicator if P1 or P2 */}
          {task.priority && task.priority <= 2 && (
            <Flag className={cn("w-3.5 h-3.5 flex-shrink-0", priorityColor)} />
          )}
        </div>

        {/* Metadata Row */}
        <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs">
          {/* Due date */}
          {task.dueDate && (
            <span
              className={cn(
                "flex items-center gap-1 font-medium transition-colors duration-200",
                isOverdue
                  ? "text-red-400"
                  : task.isCompleted
                  ? "text-neutral-500"
                  : "text-neutral-400"
              )}
            >
              <Calendar className="w-3 h-3" />
              <span>{formatFriendlyDate(task.dueDate)}</span>
              {task.dueTime && (
                <span className="opacity-75 font-mono text-[11px] ml-0.5">
                  {task.dueTime}
                </span>
              )}
            </span>
          )}

          {/* Repeat badge */}
          {task.recurrence && (
            <span
              className="flex items-center gap-1 text-red-300 bg-red-500/10 border border-red-500/20 px-2 py-0.5 rounded-full text-[11px]"
              title={describeRecurrence(task.recurrence)}
            >
              <Repeat className="w-3 h-3" />
              <span className="hidden min-[400px]:inline">{describeRecurrence(task.recurrence)}</span>
            </span>
          )}

          {/* Duration Badge */}
          {task.durationMinutes > 0 && (
            <span className="flex items-center gap-1 text-neutral-400 bg-neutral-900/90 border border-neutral-800 px-2 py-0.5 rounded-full font-mono text-[11px]">
              <Clock className="w-3 h-3 text-neutral-400" />
              <span>{task.durationMinutes}m</span>
              {task.actualMinutesSpent > 0 && (
                <span className="text-emerald-400 font-semibold ml-0.5">
                  ({task.actualMinutesSpent}m done)
                </span>
              )}
            </span>
          )}

          {/* Subtasks progress */}
          {totalSubtasks > 0 && (
            <span className="flex items-center gap-1 text-neutral-400 bg-neutral-900/90 border border-neutral-800 px-2 py-0.5 rounded-full text-[11px]">
              <CheckSquare className="w-3 h-3 text-neutral-400" />
              <span>
                {completedSubtasks}/{totalSubtasks}
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Project Pill & Quick Actions */}
      <div className="flex items-center gap-0.5 sm:gap-2 flex-shrink-0 ml-0 sm:ml-1">
        {project && (
          <div className="hidden sm:flex items-center gap-1.5 px-2 py-1 rounded-full bg-neutral-900/60 border border-neutral-800 text-[11px] text-neutral-400">
            <span
              className="w-2 h-2 rounded-full flex-shrink-0"
              style={{ backgroundColor: project.color }}
            />
            <span className="truncate max-w-[100px]">{project.name}</span>
          </div>
        )}

        {/* Quick Action buttons with micro spring feedback */}
        {!task.isCompleted && onStartFocus && (
          <motion.button
            type="button"
            whileHover={{ scale: 1.15 }}
            whileTap={{ scale: 0.9 }}
            transition={SPRING_BOUNCE}
            onClick={(e) => {
              e.stopPropagation();
              onStartFocus();
            }}
            className="p-1.5 rounded-full text-neutral-400 hover:text-red-400 hover:bg-neutral-800 transition-colors"
            title="Start Focus Session"
            aria-label="Start Focus Session"
          >
            <Play className="w-4 h-4 fill-current" />
          </motion.button>
        )}

        {onDelete && (
          <motion.button
            type="button"
            whileHover={{ scale: 1.15 }}
            whileTap={{ scale: 0.9 }}
            transition={SPRING_BOUNCE}
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 p-1.5 rounded-full text-neutral-500 hover:text-red-400 hover:bg-neutral-800 transition-all duration-200"
            title="Delete task"
            aria-label="Delete task"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </motion.button>
        )}
      </div>
    </motion.div>
  );
}

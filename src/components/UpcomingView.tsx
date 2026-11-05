"use client";

import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  CalendarDays,
  Clock,
  Plus,
  ChevronRight,
  Calendar,
  Sparkles,
} from "lucide-react";
import { Task, Project } from "@/types/flowstate";
import { TaskItem } from "./TaskItem";
import {
  getFormattedDate,
  formatFriendlyDate,
  isDateTomorrow,
  isDateToday,
} from "@/lib/storage";
import { IOS_EASE, SPRING_BOUNCE } from "@/lib/animations";

interface UpcomingViewProps {
  tasks: Task[];
  projects: Project[];
  onTaskToggle: (id: string) => void;
  onTaskPress: (id: string) => void;
  onStartFocus: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onAddTask: () => void;
}

export function UpcomingView({
  tasks,
  projects,
  onTaskToggle,
  onTaskPress,
  onStartFocus,
  onDeleteTask,
  onAddTask,
}: UpcomingViewProps) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [dateStrip, setDateStrip] = useState<Array<{
    dateKey: string;
    dayName: string;
    dayNumber: number;
    taskCount: number;
    isToday: boolean;
    isTomorrow: boolean;
  }>>([]);
  const [todayKey, setTodayKey] = useState("");
  const [tomorrowKey, setTomorrowKey] = useState("");
  const [oneWeekLaterKey, setOneWeekLaterKey] = useState("");

  const projectMap = new Map(projects.map((p) => [p.id, p]));

  useEffect(() => {
    const today = getFormattedDate(0);
    const tomorrow = getFormattedDate(1);
    const oneWeek = getFormattedDate(7);

    setTodayKey(today);
    setTomorrowKey(tomorrow);
    setOneWeekLaterKey(oneWeek);

    const strip = Array.from({ length: 14 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() + i);
      const dateKey = getFormattedDate(i);
      const dayName = d.toLocaleDateString("en-US", { weekday: "short" });
      const dayNumber = d.getDate();
      const taskCount = tasks.filter(
        (t) => !t.isCompleted && t.dueDate === dateKey
      ).length;

      return {
        dateKey,
        dayName,
        dayNumber,
        taskCount,
        isToday: i === 0,
        isTomorrow: i === 1,
      };
    });
    setDateStrip(strip);
  }, [tasks]);

  const futureTasks = tasks.filter(
    (t) => !t.isCompleted && t.dueDate && t.dueDate > todayKey
  );

  const displayedTasks = selectedDate
    ? tasks.filter((t) => !t.isCompleted && t.dueDate === selectedDate)
    : futureTasks;

  // Grouping for "All Upcoming" view
  const tomorrowTasks = futureTasks.filter((t) => t.dueDate === tomorrowKey);
  const thisWeekTasks = futureTasks.filter(
    (t) => t.dueDate && t.dueDate > tomorrowKey && t.dueDate <= oneWeekLaterKey
  );
  const laterTasks = futureTasks.filter(
    (t) => t.dueDate && t.dueDate > oneWeekLaterKey
  );

  return (
    <div className="flex-1 overflow-y-auto pb-32 px-4 pt-1 max-w-2xl mx-auto w-full">
      {/* Header */}
      <motion.div
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="mb-4"
      >
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight text-white">
              Upcoming
            </h1>
            <p className="text-xs text-neutral-400 font-medium mt-0.5">
              {futureTasks.length} task{futureTasks.length !== 1 ? "s" : ""} on your horizon
            </p>
          </div>

          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.94 }}
            transition={SPRING_BOUNCE}
            onClick={onAddTask}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-semibold transition-colors"
          >
            <Plus className="w-3.5 h-3.5 text-red-500" />
            <span>Add Scheduled</span>
          </motion.button>
        </div>

        {/* Horizontal Mini-Calendar Date Strip */}
        <div className="flex items-center gap-2 overflow-x-auto py-4 -mx-4 px-4 no-scrollbar">
          <motion.button
            whileTap={{ scale: 0.93 }}
            transition={SPRING_BOUNCE}
            onClick={() => setSelectedDate(null)}
            className={`flex-shrink-0 flex flex-col items-center justify-center w-14 h-16 rounded-2xl border transition-colors ${
              selectedDate === null
                ? "bg-red-500 text-white border-red-500 shadow-lg shadow-red-500/25"
                : "bg-neutral-900 border-neutral-800 text-neutral-400 hover:border-neutral-700"
            }`}
          >
            <span className="text-[10px] uppercase font-bold tracking-wider">
              All
            </span>
            <span className="text-sm font-bold mt-1">
              {futureTasks.length}
            </span>
          </motion.button>

          {dateStrip.map((item) => {
            const isSelected = selectedDate === item.dateKey;
            return (
              <motion.button
                key={item.dateKey}
                whileTap={{ scale: 0.93 }}
                transition={SPRING_BOUNCE}
                onClick={() => setSelectedDate(isSelected ? null : item.dateKey)}
                className={`flex-shrink-0 relative flex flex-col items-center justify-center w-14 h-16 rounded-2xl border transition-colors ${
                  isSelected
                    ? "bg-red-500 text-white border-red-500 shadow-lg shadow-red-500/25 scale-105"
                    : item.isToday
                    ? "bg-neutral-900 border-neutral-700 text-white"
                    : "bg-neutral-900/60 border-neutral-800 text-neutral-400 hover:border-neutral-700"
                }`}
              >
                <span className="text-[11px] font-medium opacity-80">
                  {item.dayName}
                </span>
                <span className="text-base font-bold mt-0.5">
                  {item.dayNumber}
                </span>

                {/* Indicator dot if tasks exist */}
                {item.taskCount > 0 && !isSelected && (
                  <span className="absolute bottom-1.5 w-1.5 h-1.5 rounded-full bg-red-500" />
                )}
              </motion.button>
            );
          })}
        </div>
      </motion.div>

      {/* Filtered View for a Specific Selected Date */}
      {selectedDate ? (
        <div>
          <div className="flex items-center justify-between py-2 px-1 mb-2">
            <h2 className="font-semibold text-white text-[15px] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-red-500" />
              <span>{formatFriendlyDate(selectedDate)}</span>
            </h2>
            <button
              onClick={() => setSelectedDate(null)}
              className="text-xs text-neutral-400 hover:text-white"
            >
              Show All
            </button>
          </div>

          {displayedTasks.length > 0 ? (
            <div className="bg-neutral-900/40 rounded-2xl border border-neutral-800 divide-y divide-neutral-800 overflow-hidden">
              {displayedTasks.map((task) => (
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
            </div>
          ) : (
            <div className="p-8 rounded-2xl bg-neutral-900/30 border border-neutral-800 text-center">
              <p className="text-sm text-neutral-400">No tasks scheduled for this day</p>
              <button
                onClick={onAddTask}
                className="mt-3 px-3.5 py-1.5 rounded-full bg-neutral-800 text-white text-xs font-medium hover:bg-neutral-700"
              >
                Schedule Task
              </button>
            </div>
          )}
        </div>
      ) : (
        /* Sectioned Grouping */
        <div className="space-y-6">
          {/* Tomorrow Section */}
          <div>
            <div className="flex items-center justify-between py-1.5 px-1 mb-1">
              <h2 className="font-semibold text-white text-[15px] flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-400" />
                <span>Tomorrow</span>
              </h2>
              <span className="text-xs text-neutral-500">
                {tomorrowTasks.length} task{tomorrowTasks.length !== 1 ? "s" : ""}
              </span>
            </div>

            {tomorrowTasks.length > 0 ? (
              <div className="bg-neutral-900/30 rounded-2xl border border-neutral-800/80 divide-y divide-neutral-800/80 overflow-hidden">
                {tomorrowTasks.map((task) => (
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
              </div>
            ) : (
              <div className="py-4 px-4 rounded-xl bg-neutral-900/20 border border-neutral-800/50 text-xs text-neutral-500 text-center">
                Nothing planned for tomorrow yet
              </div>
            )}
          </div>

          {/* This Week Section */}
          {thisWeekTasks.length > 0 && (
            <div>
              <div className="flex items-center justify-between py-1.5 px-1 mb-1">
                <h2 className="font-semibold text-white text-[15px] flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-blue-400" />
                  <span>This Week</span>
                </h2>
                <span className="text-xs text-neutral-500">
                  {thisWeekTasks.length} tasks
                </span>
              </div>

              <div className="bg-neutral-900/30 rounded-2xl border border-neutral-800/80 divide-y divide-neutral-800/80 overflow-hidden">
                {thisWeekTasks.map((task) => (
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
              </div>
            </div>
          )}

          {/* Later / Next Week */}
          {laterTasks.length > 0 && (
            <div>
              <div className="flex items-center justify-between py-1.5 px-1 mb-1">
                <h2 className="font-semibold text-white text-[15px] flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-neutral-500" />
                  <span>Later & Future</span>
                </h2>
                <span className="text-xs text-neutral-500">
                  {laterTasks.length} tasks
                </span>
              </div>

              <div className="bg-neutral-900/30 rounded-2xl border border-neutral-800/80 divide-y divide-neutral-800/80 overflow-hidden">
                {laterTasks.map((task) => (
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
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

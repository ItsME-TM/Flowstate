"use client";

import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { Clock, Play, Calendar as CalendarIcon, Plus } from "lucide-react";
import { Task, Project } from "@/types/flowstate";
import { isDateToday } from "@/lib/storage";
import { SPRING_BOUNCE } from "@/lib/animations";

interface CalendarTimelineViewProps {
  tasks: Task[];
  projects: Project[];
  onTaskPress: (id: string) => void;
  onStartFocus: (id: string) => void;
  onTaskToggle: (id: string) => void;
  onQuickScheduleHour?: (timeStr: string) => void;
}

export function CalendarTimelineView({
  tasks,
  projects,
  onTaskPress,
  onStartFocus,
  onQuickScheduleHour,
}: CalendarTimelineViewProps) {
  const projectMap = new Map(projects.map((p) => [p.id, p]));

  // Active today tasks
  const todayTasks = tasks.filter(
    (t) => !t.isCompleted && (isDateToday(t.dueDate) || !t.dueDate)
  );

  // Split into timed tasks vs unscheduled
  const timedTasks = todayTasks.filter((t) => !!t.dueTime);
  const unscheduledTasks = todayTasks.filter((t) => !t.dueTime);

  // Hours array from 7 AM to 10 PM
  const hours = Array.from({ length: 16 }, (_, i) => i + 7);

  const [currentHour, setCurrentHour] = useState(12);
  const [currentMinutes, setCurrentMinutes] = useState(0);

  useEffect(() => {
    const syncNow = () => {
      const d = new Date();
      setCurrentHour(d.getHours());
      setCurrentMinutes(d.getMinutes());
    };
    syncNow();
    const timer = window.setInterval(syncNow, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="flex-1 min-h-0 w-full overflow-y-auto overscroll-y-contain">
      <div className="pb-36 lg:pb-12 px-4 lg:px-8 pt-1 max-w-2xl lg:max-w-4xl mx-auto w-full">
      {/* Header */}
      <div className="mb-4">
        <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
          <CalendarIcon className="w-5 h-5 text-red-500" />
          <span>Timeline Flow</span>
        </h2>
        <p className="text-xs text-neutral-400">
          Time-blocked schedule and focus allocations for today
        </p>
      </div>

      {/* Unscheduled / Any time block */}
      {unscheduledTasks.length > 0 && (
        <div className="mb-6 p-3.5 rounded-2xl bg-neutral-900/60 border border-neutral-800 glass">
          <div className="flex items-center justify-between text-xs font-semibold text-neutral-300 mb-2">
            <span>Any Time Today ({unscheduledTasks.length})</span>
            <span className="text-[11px] text-neutral-500 font-normal">
              Tap to set specific time or start focus
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {unscheduledTasks.map((t) => {
              const proj = projectMap.get(t.projectId);
              return (
                <div
                  key={t.id}
                  onClick={() => onTaskPress(t.id)}
                  className="p-2.5 rounded-xl bg-neutral-800/60 border border-neutral-700/60 hover:border-neutral-600 transition-all cursor-pointer flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-white truncate">{t.title}</p>
                    <div className="flex items-center gap-2 mt-1 text-[10px] text-neutral-400 font-mono">
                      <span>{t.durationMinutes}m</span>
                      {proj && (
                        <span className="flex items-center gap-1">
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: proj.color }}
                          />
                          <span className="truncate max-w-[80px]">{proj.name}</span>
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onStartFocus(t.id);
                    }}
                    className="p-1.5 rounded-full bg-red-500/20 text-red-400 hover:bg-red-500 hover:text-white transition-all flex-shrink-0"
                    title="Focus now"
                  >
                    <Play className="w-3 h-3 fill-current" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Vertical Hour Timeline */}
      <div className="relative border-l border-neutral-800/80 ml-12 my-4 space-y-7">
        {hours.map((hour) => {
          const hourStr = `${String(hour).padStart(2, "0")}:00`;
          const isCurrentHour = currentHour === hour;

          // Find tasks that fall within this hour
          const hourTasks = timedTasks.filter((t) => {
            if (!t.dueTime) return false;
            const taskHour = parseInt(t.dueTime.split(":")[0], 10);
            return taskHour === hour;
          });

          return (
            <div key={hour} className="relative group">
              {/* Hour Label on Left */}
              <div className="absolute -left-12 -top-2.5 w-10 text-right font-mono text-[11px] text-neutral-500 font-medium">
                {hourStr}
              </div>

              {/* Timeline Node */}
              <div
                className={`absolute -left-[5px] -top-1 w-2.5 h-2.5 rounded-full border-2 bg-neutral-950 transition-colors ${
                  isCurrentHour ? "border-red-500 bg-red-500" : "border-neutral-700"
                }`}
              />

              {/* Current Time Indicator line */}
              {isCurrentHour && (
                <div
                  className="absolute left-0 right-0 h-[2px] bg-red-500/80 z-10 flex items-center"
                  style={{ top: `${(currentMinutes / 60) * 100}%` }}
                >
                  <span className="absolute -right-2 w-2 h-2 rounded-full bg-red-500 shadow-sm" />
                </div>
              )}

              {/* Tasks slotted in this hour */}
              <div className="pl-6 min-h-[44px]">
                {hourTasks.length > 0 ? (
                  <div className="space-y-2">
                    {hourTasks.map((task) => {
                      const proj = projectMap.get(task.projectId);
                      return (
                        <motion.div
                          key={task.id}
                          initial={{ opacity: 0, x: -8 }}
                          animate={{ opacity: 1, x: 0 }}
                          onClick={() => onTaskPress(task.id)}
                          className="p-3 rounded-2xl bg-neutral-900 border border-neutral-800 hover:border-neutral-700 glass transition-all cursor-pointer flex items-center justify-between gap-3 shadow-md"
                          style={{
                            borderLeftWidth: "4px",
                            borderLeftColor: proj?.color || "#E44332",
                          }}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-mono font-bold text-red-400">
                                {task.dueTime}
                              </span>
                              <p className="text-sm font-medium text-white truncate">
                                {task.title}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 mt-1 text-[11px] text-neutral-400">
                              <span className="flex items-center gap-1 font-mono">
                                <Clock className="w-3 h-3 text-neutral-500" />
                                {task.durationMinutes}m sprint
                              </span>
                              {proj && (
                                <span className="text-neutral-500 font-medium">
                                  • {proj.name}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 flex-shrink-0">
                            <motion.button
                              type="button"
                              whileHover={{ scale: 1.05 }}
                              whileTap={{ scale: 0.92 }}
                              transition={SPRING_BOUNCE}
                              onClick={(e) => {
                                e.stopPropagation();
                                onStartFocus(task.id);
                              }}
                              className="px-3.5 py-1.5 rounded-full bg-red-500 text-white text-xs font-semibold hover:bg-red-400 transition-colors flex items-center gap-1.5 shadow-sm shadow-red-500/20"
                            >
                              <Play className="w-3 h-3 fill-current" />
                              <span>Focus</span>
                            </motion.button>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                ) : onQuickScheduleHour ? (
                  <button
                    type="button"
                    onClick={() => onQuickScheduleHour(hourStr)}
                    className="w-full h-7 border-b border-neutral-900/60 flex items-center gap-1.5 text-[11px] text-neutral-600 hover:text-neutral-300 opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-60 transition-opacity text-left"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Schedule at {hourStr}</span>
                  </button>
                ) : (
                  <div className="h-6 border-b border-neutral-900/60" />
                )}
              </div>
            </div>
          );
        })}
      </div>
      </div>
    </div>
  );
}

"use client";

import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Bell, Clock, Play, X } from "lucide-react";
import { Task } from "@/types/flowstate";
import { IOS_EASE, SPRING_BOUNCE } from "@/lib/animations";

interface ReminderBannerProps {
  task: Task | null;
  onStartFocus: (taskId: string) => void;
  onSnooze: (taskId: string, minutes: number) => void;
  onDismiss: (taskId: string) => void;
}

export function ReminderBanner({
  task,
  onStartFocus,
  onSnooze,
  onDismiss,
}: ReminderBannerProps) {
  return (
    <AnimatePresence>
      {task && (
        <motion.div
          key={task.id}
          initial={{ opacity: 0, y: -24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -20, scale: 0.96 }}
          transition={{ duration: 0.24, ease: IOS_EASE }}
          className="fixed top-[calc(env(safe-area-inset-top,0px)+0.75rem)] left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-1.5rem)] max-w-md pointer-events-auto"
          role="alert"
        >
          <div className="p-3.5 rounded-2xl bg-neutral-900/95 border border-red-500/40 glass shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-full bg-red-500/15 border border-red-500/30 flex items-center justify-center flex-shrink-0 text-red-400">
                <Bell className="w-4 h-4" />
              </div>

              <div className="flex-1 min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-red-400">
                  Task Reminder
                </p>
                <p className="text-sm font-semibold text-white truncate mt-0.5">
                  {task.title}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.93 }}
                    transition={SPRING_BOUNCE}
                    onClick={() => {
                      onDismiss(task.id);
                      onStartFocus(task.id);
                    }}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-500 hover:bg-red-400 text-white text-[11px] font-semibold transition-colors"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    <span>Focus</span>
                  </motion.button>
                  <button
                    type="button"
                    onClick={() => onSnooze(task.id, 15)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-[11px] font-medium transition-colors"
                  >
                    <Clock className="w-3 h-3" />
                    <span>15m</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSnooze(task.id, 60)}
                    className="px-2.5 py-1 rounded-full bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-[11px] font-medium transition-colors"
                  >
                    1h
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onDismiss(task.id)}
                className="p-1 rounded-full text-neutral-500 hover:text-white hover:bg-neutral-800 transition-colors flex-shrink-0"
                aria-label="Dismiss reminder"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

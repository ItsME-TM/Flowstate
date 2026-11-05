"use client";

import React from "react";
import {
  CalendarDays,
  FolderKanban,
  Search,
  Plus,
  Calendar as CalendarIcon,
} from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { NavTab } from "@/types/flowstate";
import { IOS_EASE, SPRING_BOUNCE } from "@/lib/animations";

interface BottomNavProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  onSearch: () => void;
  onAddTask: () => void;
  currentDate: number;
  hasOverdue?: boolean;
}

export function BottomNav({
  activeTab,
  onTabChange,
  onSearch,
  onAddTask,
  currentDate,
  hasOverdue = false,
}: BottomNavProps) {
  return (
    <>
      {/* Floating Action Button (+) with gentle fluid spring */}
      <motion.button
        type="button"
        onClick={onAddTask}
        className="fixed bottom-24 right-4 sm:right-8 z-40 w-14 h-14 rounded-full bg-red-500 shadow-2xl flex items-center justify-center text-white focus:outline-none gpu-accelerated"
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.92 }}
        transition={SPRING_BOUNCE}
        aria-label="Add task"
        style={{
          boxShadow: "0 8px 28px rgba(228, 67, 50, 0.45)",
        }}
      >
        <Plus className="w-7 h-7 stroke-[2.5]" />
      </motion.button>

      {/* Floating Bottom Nav Container */}
      <div className="fixed bottom-5 left-0 right-0 z-30 px-4 max-w-lg mx-auto safe-bottom pointer-events-none">
        <div className="flex items-center justify-between gap-3 pointer-events-auto">
          {/* Main 3-Tab Pill */}
          <motion.nav
            initial={{ opacity: 0, y: 35 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: IOS_EASE }}
            className="flex-1 flex items-center justify-around bg-neutral-900/90 border border-neutral-800/90 rounded-full p-1.5 glass shadow-2xl backdrop-blur-2xl relative"
            role="tablist"
          >
            {/* Tab 1: Today */}
            <button
              type="button"
              onClick={() => onTabChange("today")}
              className={cn(
                "relative z-10 flex items-center gap-2 px-4 py-2 rounded-full transition-colors text-xs font-semibold select-none",
                activeTab === "today" ? "text-white" : "text-neutral-400 hover:text-neutral-200"
              )}
              role="tab"
              aria-selected={activeTab === "today"}
            >
              {activeTab === "today" && (
                <motion.div
                  layoutId="activeTabGlider"
                  className="absolute inset-0 bg-neutral-800 rounded-full shadow-md -z-10"
                  transition={{ type: "spring", damping: 28, stiffness: 220 }}
                />
              )}
              <div className="relative flex items-center justify-center">
                <CalendarIcon className="w-4 h-4 text-red-500" />
                <span className="absolute text-[8px] font-extrabold text-white mt-0.5">
                  {currentDate}
                </span>
              </div>
              <span>Today</span>
              {hasOverdue && (
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
              )}
            </button>

            {/* Tab 2: Upcoming */}
            <button
              type="button"
              onClick={() => onTabChange("upcoming")}
              className={cn(
                "relative z-10 flex items-center gap-2 px-4 py-2 rounded-full transition-colors text-xs font-semibold select-none",
                activeTab === "upcoming" ? "text-white" : "text-neutral-400 hover:text-neutral-200"
              )}
              role="tab"
              aria-selected={activeTab === "upcoming"}
            >
              {activeTab === "upcoming" && (
                <motion.div
                  layoutId="activeTabGlider"
                  className="absolute inset-0 bg-neutral-800 rounded-full shadow-md -z-10"
                  transition={{ type: "spring", damping: 28, stiffness: 220 }}
                />
              )}
              <CalendarDays className="w-4 h-4" />
              <span>Upcoming</span>
            </button>

            {/* Tab 3: Browse */}
            <button
              type="button"
              onClick={() => onTabChange("browse")}
              className={cn(
                "relative z-10 flex items-center gap-2 px-4 py-2 rounded-full transition-colors text-xs font-semibold select-none",
                activeTab === "browse" ? "text-white" : "text-neutral-400 hover:text-neutral-200"
              )}
              role="tab"
              aria-selected={activeTab === "browse"}
            >
              {activeTab === "browse" && (
                <motion.div
                  layoutId="activeTabGlider"
                  className="absolute inset-0 bg-neutral-800 rounded-full shadow-md -z-10"
                  transition={{ type: "spring", damping: 28, stiffness: 220 }}
                />
              )}
              <div className="relative">
                <FolderKanban className="w-4 h-4" />
                <span className="absolute -top-1 -right-1 w-1.5 h-1.5 bg-red-500 rounded-full" />
              </div>
              <span>Browse</span>
            </button>
          </motion.nav>

          {/* Circular Search Glassmorphic Button */}
          <motion.button
            type="button"
            onClick={onSearch}
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.45, ease: IOS_EASE }}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.92 }}
            className="w-13 h-13 sm:w-14 sm:h-14 rounded-full bg-neutral-900/90 border border-neutral-800/90 glass flex items-center justify-center flex-shrink-0 shadow-2xl hover:border-neutral-700 transition-colors gpu-accelerated"
            aria-label="Search tasks"
          >
            <Search className="w-5 h-5 text-neutral-300" />
          </motion.button>
        </div>
      </div>
    </>
  );
}

"use client";

import React from "react";
import { LayoutList, Calendar } from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { ViewMode } from "@/types/flowstate";
import { IOS_EASE } from "@/lib/animations";

interface TopBarProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  onOpenSettings?: () => void;
  showViewSwitch?: boolean;
}

export function TopBar({ viewMode, onViewModeChange, showViewSwitch = true }: TopBarProps) {
  return (
    <header className="flex-shrink-0 flex items-center justify-between gap-2 px-4 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-3 max-w-3xl mx-auto w-full min-w-0 z-20">
      {/* Brand logo / title */}
      <motion.div
        initial={{ opacity: 0, x: -10 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.45, ease: IOS_EASE }}
        className="flex items-center gap-2 min-w-0 lg:invisible"
      >
        <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-red-600 to-red-400 flex items-center justify-center shadow-lg shadow-red-500/20">
          <span className="text-white font-extrabold text-sm tracking-tighter">F</span>
        </div>
        <span className="font-bold text-white text-base tracking-tight truncate">FlowState</span>
      </motion.div>

      {/* Pill Actions Toggle with gliding background */}
      {showViewSwitch && (
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: IOS_EASE }}
        className="flex items-center gap-1 bg-neutral-900/90 border border-neutral-800/90 rounded-full p-1 glass relative flex-shrink-0"
      >
        <button
          type="button"
          onClick={() => onViewModeChange("list")}
          className={cn(
            "relative z-10 flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-colors select-none",
            viewMode === "list" ? "text-white" : "text-neutral-400 hover:text-white"
          )}
          aria-label="List view"
        >
          {viewMode === "list" && (
            <motion.div
              layoutId="activeViewGlider"
              className="absolute inset-0 bg-neutral-800 rounded-full shadow-sm -z-10"
              transition={{ type: "spring", damping: 26, stiffness: 220 }}
            />
          )}
          <LayoutList className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">List</span>
        </button>

        <button
          type="button"
          onClick={() => onViewModeChange("calendar")}
          className={cn(
            "relative z-10 flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-colors select-none",
            viewMode === "calendar" ? "text-white" : "text-neutral-400 hover:text-white"
          )}
          aria-label="Timeline Calendar view"
        >
          {viewMode === "calendar" && (
            <motion.div
              layoutId="activeViewGlider"
              className="absolute inset-0 bg-neutral-800 rounded-full shadow-sm -z-10"
              transition={{ type: "spring", damping: 26, stiffness: 220 }}
            />
          )}
          <Calendar className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Timeline</span>
        </button>
      </motion.div>
      )}
    </header>
  );
}

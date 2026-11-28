"use client";

import React from "react";
import {
  CalendarDays,
  FolderKanban,
  Plus,
  Menu,
  Table2,
  Calendar as CalendarIcon,
} from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { NavTab } from "@/types/flowstate";
import { IOS_EASE, SPRING_BOUNCE } from "@/lib/animations";

interface BottomNavProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  onAddTask: () => void;
  onOpenMenu: () => void;
  currentDate: number;
  hasOverdue?: boolean;
}

export function BottomNav({
  activeTab,
  onTabChange,
  onAddTask,
  onOpenMenu,
  currentDate,
  hasOverdue = false,
}: BottomNavProps) {
  const tabs: Array<{ tab: NavTab; label: string; icon: React.ReactNode }> = [
    {
      tab: "today",
      label: "Today",
      icon: (
        <div className="relative flex items-center justify-center">
          <CalendarIcon className="w-[18px] h-[18px]" />
          <span className="absolute text-[7px] font-extrabold mt-1">{currentDate}</span>
          {hasOverdue && <span className="absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full bg-red-500" />}
        </div>
      ),
    },
    { tab: "upcoming", label: "Upcoming", icon: <CalendarDays className="w-[18px] h-[18px]" /> },
    { tab: "database", label: "Tasks", icon: <Table2 className="w-[18px] h-[18px]" /> },
    { tab: "browse", label: "Browse", icon: <FolderKanban className="w-[18px] h-[18px]" /> },
  ];

  return (
    <>
      {/* Desktop Floating Action Button: sits in wide bottom-right margin on lg+ */}
      <motion.button
        type="button"
        onClick={onAddTask}
        className="hidden lg:flex fixed bottom-8 right-8 z-40 w-14 h-14 rounded-full bg-red-500 shadow-2xl items-center justify-center text-white focus:outline-none gpu-accelerated"
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.92 }}
        transition={SPRING_BOUNCE}
        aria-label="Add task"
        style={{ boxShadow: "0 8px 28px rgba(228, 67, 50, 0.45)" }}
      >
        <Plus className="w-7 h-7 stroke-[2.5]" />
      </motion.button>

      {/* Bottom nav + docked Add button: phones & tablets only (never overlaps list cards) */}
      <div
        style={{ bottom: "calc(-1 * var(--app-bottom-gap, 0px))" }}
        className="lg:hidden fixed inset-x-0 z-30 px-3 pt-6 pb-[max(0.5rem,calc(env(safe-area-inset-bottom,0px)-0.75rem))] bg-gradient-to-t from-neutral-950 via-neutral-950/85 to-transparent pointer-events-none">
        <div className="max-w-lg mx-auto flex items-center gap-2 pointer-events-auto">
          <motion.nav
            initial={{ opacity: 0, y: 35 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: IOS_EASE }}
            className="flex-1 min-w-0 flex items-center bg-neutral-900/95 border border-neutral-800/90 rounded-full p-1 glass shadow-2xl"
            role="tablist"
          >
            <button
              type="button"
              onClick={onOpenMenu}
              className="flex-1 min-w-0 flex flex-col items-center gap-0.5 py-1.5 rounded-full text-neutral-400 hover:text-white transition-colors"
              aria-label="Open workspace menu"
            >
              <Menu className="w-[18px] h-[18px]" />
              <span className="text-[9px] font-semibold leading-none truncate max-w-full">Menu</span>
            </button>

            {tabs.map((t) => {
              const active = activeTab === t.tab;
              return (
                <button
                  key={t.tab}
                  type="button"
                  onClick={() => onTabChange(t.tab)}
                  role="tab"
                  aria-selected={active}
                  className={cn(
                    "relative flex-1 min-w-0 flex flex-col items-center gap-0.5 py-1.5 rounded-full transition-colors select-none",
                    active ? "text-white" : "text-neutral-400 hover:text-neutral-200"
                  )}
                >
                  {active && (
                    <motion.div
                      layoutId="activeTabGlider"
                      className="absolute inset-0 bg-neutral-800 rounded-full shadow-md -z-0"
                      transition={{ type: "spring", damping: 28, stiffness: 220 }}
                    />
                  )}
                  <span className={cn("relative z-10", active && "text-red-500")}>{t.icon}</span>
                  <span className="relative z-10 text-[9px] font-semibold leading-none truncate max-w-full">
                    {t.label}
                  </span>
                </button>
              );
            })}
          </motion.nav>

          <motion.button
            type="button"
            onClick={onAddTask}
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.45, ease: IOS_EASE }}
            whileTap={{ scale: 0.92 }}
            className="w-12 h-12 rounded-full bg-red-500 flex items-center justify-center flex-shrink-0 text-white shadow-xl transition-colors gpu-accelerated"
            style={{ boxShadow: "0 6px 20px rgba(228, 67, 50, 0.4)" }}
            aria-label="Add task"
          >
            <Plus className="w-6 h-6 stroke-[2.5]" />
          </motion.button>
        </div>
      </div>
    </>
  );
}

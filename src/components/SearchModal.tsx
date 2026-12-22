"use client";

import React, { useState, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Search, X, Calendar, Check, Plus, Mic, Zap } from "lucide-react";
import { Task, Project, NavTab, ViewMode } from "@/types/flowstate";
import { formatFriendlyDate, isDateOverdue } from "@/lib/storage";
import { IOS_EASE, modalVariants, SPRING_BOUNCE } from "@/lib/animations";
import { useFlowState } from "@/context/FlowStateContext";
import { useVisualViewportStyle } from "@/lib/useVisualViewport";

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  tasks: Task[];
  projects: Project[];
  onTaskPress: (id: string) => void;
  onTaskToggle: (id: string) => void;
  onAddTask?: () => void;
  onOpenRamble?: () => void;
  onNavigateTab?: (tab: NavTab) => void;
  onSwitchViewMode?: (mode: ViewMode) => void;
}

export function SearchModal({
  isOpen,
  onClose,
  tasks,
  projects,
  onTaskPress,
  onTaskToggle,
  onAddTask,
  onOpenRamble,
  onNavigateTab,
  onSwitchViewMode,
}: SearchModalProps) {
  const [query, setQuery] = useState("");
  // Keep the results above the on-screen keyboard (iOS overlays it instead of resizing the page)
  const vvStyle = useVisualViewportStyle(isOpen);
  const [filterMode, setFilterMode] = useState<"all" | "active" | "completed">("all");
  const [activeIndex, setActiveIndex] = useState(0);

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const { pages, openPage } = useFlowState();

  const pageResults = useMemo(() => {
    const q = query.toLowerCase().trim();
    if (!q) return [];
    return pages
      .filter(
        (pg) =>
          pg.title.toLowerCase().includes(q) ||
          pg.blocks.some((b) => b.text.toLowerCase().includes(q))
      )
      .slice(0, 6);
  }, [pages, query]);

  const quickActions = useMemo(() => {
    const all = [
      onAddTask && { id: "act-new", label: "New Task", hint: "N", icon: Plus, run: onAddTask },
      onOpenRamble && { id: "act-ramble", label: "Voice Ramble Brain Dump", hint: "Mic", icon: Mic, run: onOpenRamble },
      onNavigateTab && onSwitchViewMode && {
        id: "act-timeline",
        label: "Switch to Timeline View",
        hint: "Today",
        icon: Calendar,
        run: () => {
          onNavigateTab("today");
          onSwitchViewMode("calendar");
        },
      },
      onNavigateTab && { id: "act-upcoming", label: "Go to Upcoming", hint: "2", icon: Zap, run: () => onNavigateTab("upcoming") },
      onNavigateTab && { id: "act-db", label: "Go to Tasks Database", hint: "3", icon: Zap, run: () => onNavigateTab("database") },
      onNavigateTab && { id: "act-browse", label: "Go to Browse & Projects", hint: "4", icon: Zap, run: () => onNavigateTab("browse") },
    ].filter(Boolean) as Array<{ id: string; label: string; hint: string; icon: React.ElementType; run: () => void }>;

    const raw = query.trim().toLowerCase();
    if (!raw) return all.slice(0, 3);
    const clean = raw.startsWith(">") || raw.startsWith("/") ? raw.slice(1).trim() : raw;
    if (!clean) return all;
    return all.filter((a) => a.label.toLowerCase().includes(clean));
  }, [query, onAddTask, onOpenRamble, onNavigateTab, onSwitchViewMode]);

  const filteredResults = useMemo(() => {
    if (!query.trim() && filterMode === "all") return tasks.slice(0, 10);

    const q = query.toLowerCase().trim();

    return tasks.filter((task) => {
      if (filterMode === "active" && task.isCompleted) return false;
      if (filterMode === "completed" && !task.isCompleted) return false;

      if (!q) return true;

      const proj = projectMap.get(task.projectId);
      const titleMatch = task.title.toLowerCase().includes(q);
      const descMatch =
        task.description?.toLowerCase().includes(q) ||
        (task.tags || []).some((g) => g.toLowerCase().includes(q)) ||
        (task.blocks || []).some((b) => b.text.toLowerCase().includes(q));
      const projMatch = proj?.name.toLowerCase().includes(q);
      const priorityMatch = q === `p${task.priority}` || (q === "urgent" && task.priority === 1);

      return titleMatch || descMatch || projMatch || priorityMatch;
    });
  }, [tasks, query, filterMode, projectMap]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35, ease: IOS_EASE }}
          className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center p-4 pt-[calc(env(safe-area-inset-top,0px)+1rem)] sm:pt-20 backdrop-blur-md"
          style={vvStyle}
          onClick={onClose}
        >
          <motion.div
            variants={modalVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-neutral-900 border border-neutral-800 p-4 sm:p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] glass shadow-2xl flex flex-col max-h-full sm:max-h-[80dvh] gpu-accelerated"
          >
            {/* Search Input Bar */}
            <div className="relative flex items-center mb-3">
              <Search className="absolute left-4 w-5 h-5 text-neutral-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActiveIndex((i) => Math.min(i + 1, Math.max(0, filteredResults.length - 1)));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActiveIndex((i) => Math.max(0, i - 1));
                  } else if (e.key === "Enter" && filteredResults[activeIndex]) {
                    e.preventDefault();
                    onTaskPress(filteredResults[activeIndex].id);
                    onClose();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    onClose();
                  }
                }}
                placeholder="Search tasks, projects, priorities (e.g. 'stocks', 'p1')..."
                name="task-search"
                autoComplete="off"
                enterKeyHint="search"
                className="w-full bg-neutral-950 border border-neutral-700/80 rounded-2xl pl-12 pr-10 py-3.5 text-base sm:text-sm text-white placeholder-neutral-500 outline-none focus:border-red-500 font-medium transition-colors"
                autoFocus
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="absolute right-3.5 p-1 text-neutral-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="absolute right-3.5 p-1 text-neutral-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Quick Filter Tabs */}
            <div className="flex items-center gap-1.5 pb-2 border-b border-neutral-800 text-xs">
              {(["all", "active", "completed"] as const).map((mode) => (
                <motion.button
                  key={mode}
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  transition={SPRING_BOUNCE}
                  onClick={() => setFilterMode(mode)}
                  className={`px-3 py-1 rounded-full font-medium transition-colors capitalize ${
                    filterMode === mode
                      ? "bg-red-500 text-white shadow-sm"
                      : "bg-neutral-800 text-neutral-400 hover:text-white"
                  }`}
                >
                  {mode === "active" ? "Pending" : mode}
                </motion.button>
              ))}

              <span className="ml-auto text-[11px] text-neutral-500 font-mono">
                {filteredResults.length} found
              </span>
            </div>

            {/* Results List */}
            <div className="flex-1 overflow-y-auto py-2 space-y-1">
              {quickActions.length > 0 && (
                <div className="pb-2 mb-1 border-b border-neutral-800 space-y-1">
                  <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                    Quick Actions
                  </p>
                  {quickActions.map((act) => {
                    const Icon = act.icon;
                    return (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          act.run();
                        }}
                        className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl hover:bg-neutral-800/70 text-left transition-colors"
                      >
                        <span className="flex items-center gap-2.5 text-xs font-medium text-neutral-200">
                          <Icon className="w-3.5 h-3.5 text-red-400" />
                          <span>{act.label}</span>
                        </span>
                        <span className="text-[10px] font-mono text-neutral-500 bg-neutral-800 px-1.5 py-0.5 rounded">
                          {act.hint}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {pageResults.length > 0 && (
                <div className="pb-2 mb-1 border-b border-neutral-800 space-y-1">
                  <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">Pages</p>
                  {pageResults.map((pg) => (
                    <button
                      key={pg.id}
                      type="button"
                      onClick={() => {
                        openPage(pg.id);
                        onClose();
                      }}
                      className="w-full flex items-center gap-3 p-3 rounded-2xl hover:bg-neutral-800/60 text-left min-w-0"
                    >
                      <span className="text-base flex-shrink-0">{pg.icon}</span>
                      <span className="text-xs font-medium text-white truncate">{pg.title || "Untitled"}</span>
                    </button>
                  ))}
                </div>
              )}
              {filteredResults.length > 0 ? (
                filteredResults.map((task, idx) => {
                  const proj = projectMap.get(task.projectId);
                  const isOverdue = !task.isCompleted && isDateOverdue(task.dueDate);
                  const isSelected = idx === activeIndex;

                  return (
                    <motion.div
                      key={task.id}
                      whileTap={{ scale: 0.985 }}
                      transition={{ duration: 0.2 }}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        onTaskPress(task.id);
                        onClose();
                      }}
                      className={`p-3 rounded-2xl transition-colors cursor-pointer flex items-center justify-between gap-3 border ${
                        isSelected
                          ? "bg-neutral-800/80 border-neutral-700"
                          : "border-transparent hover:bg-neutral-800/60 hover:border-neutral-700/60"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.82 }}
                          transition={SPRING_BOUNCE}
                          onClick={(e) => {
                            e.stopPropagation();
                            onTaskToggle(task.id);
                          }}
                          className={`w-4 h-4 rounded-full border flex items-center justify-center flex-shrink-0 transition-colors ${
                            task.isCompleted
                              ? "bg-neutral-700 border-neutral-700 text-white"
                              : isOverdue
                              ? "border-red-500"
                              : "border-neutral-600"
                          }`}
                        >
                          {task.isCompleted && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </motion.button>

                        <div className="min-w-0">
                          <p
                            className={`text-xs font-medium truncate ${
                              task.isCompleted
                                ? "line-through text-neutral-500"
                                : "text-white"
                            }`}
                          >
                            {task.title}
                          </p>
                          <div className="flex items-center gap-2 mt-0.5 text-[10px] text-neutral-400">
                            {task.dueDate && (
                              <span className="flex items-center gap-0.5">
                                <Calendar className="w-3 h-3 text-neutral-500" />
                                {formatFriendlyDate(task.dueDate)}
                              </span>
                            )}
                            {proj && (
                              <span className="flex items-center gap-1">
                                <span
                                  className="w-1.5 h-1.5 rounded-full"
                                  style={{ backgroundColor: proj.color }}
                                />
                                <span>{proj.name}</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {(task.wholeDay || task.durationMinutes > 0) && (
                        <span className="text-[10px] font-mono text-neutral-500 flex-shrink-0">
                          {task.wholeDay ? "Whole day" : `${task.durationMinutes}m`}
                        </span>
                      )}
                    </motion.div>
                  );
                })
              ) : (
                <div className="text-center py-8 text-neutral-500 text-xs">
                  No matching tasks found
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

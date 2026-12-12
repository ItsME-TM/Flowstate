"use client";

import React, { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Flame,
  Clock,
  CheckCircle2,
  Plus,
  Download,
  Upload,
  RotateCcw,
  Trash2,
  ChevronRight,
  TrendingUp,
  X,
  Pencil,
  FileSpreadsheet,
  History,
  Send,
} from "lucide-react";
import { Task, Project, ActivityLog, SmartFilterType, ActivityActionType } from "@/types/flowstate";
import { Star } from "lucide-react";
import { TaskItem } from "./TaskItem";
import { useFlowState } from "@/context/FlowStateContext";
import { IOS_EASE, modalVariants } from "@/lib/animations";
import { computeDailyStreak, computeWeeklyActivity } from "@/lib/analytics";
import { TelegramCard } from "@/components/TelegramCard";
import { useVisualViewportStyle, scrollFocusedIntoView, shouldAutoFocus } from "@/lib/useVisualViewport";

interface BrowseViewProps {
  projects: Project[];
  tasks: Task[];
  activityLogs: ActivityLog[];
  onAddProject: (name: string, color: string, targetWeeklyHours: number, extra?: Partial<Project>) => void;
  onUpdateProject?: (id: string, updates: Partial<Project>) => void;
  onDeleteProject: (id: string) => void;
  onTaskToggle: (id: string) => void;
  onTaskPress: (id: string) => void;
  onStartFocus: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onExportBackup: () => void;
  onExportCsv?: () => void;
  onImportBackup: (json: string) => boolean;
  onResetAll: () => void;
}

const PRESET_COLORS = [
  "#E44332", // Coral Red
  "#F59E0B", // Amber
  "#10B981", // Emerald
  "#3B82F6", // Blue
  "#8B5CF6", // Purple
  "#EC4899", // Pink
  "#8E8E93", // Gray
];

export function BrowseView({
  projects,
  tasks,
  activityLogs,
  onAddProject,
  onUpdateProject,
  onDeleteProject,
  onTaskToggle,
  onTaskPress,
  onStartFocus,
  onDeleteTask,
  onExportBackup,
  onExportCsv,
  onImportBackup,
  onResetAll,
}: BrowseViewProps) {
  const { toggleProjectFavorite } = useFlowState();
  const [activeFilterModal, setActiveFilterModal] = useState<{
    title: string;
    filterType: SmartFilterType | "project";
    projectId?: string;
  } | null>(null);

  const [newProjectModalOpen, setNewProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [newProjName, setNewProjName] = useState("");
  const [newProjColor, setNewProjColor] = useState(PRESET_COLORS[0]);
  const [newProjTargetHours, setNewProjTargetHours] = useState(10);
  const [newProjTelegram, setNewProjTelegram] = useState(false);

  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<"ALL" | ActivityActionType>("ALL");

  const [importJsonText, setImportJsonText] = useState("");
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Keep the bottom sheets above the on-screen keyboard (iOS Safari overlays it instead of resizing)
  const projectVvStyle = useVisualViewportStyle(newProjectModalOpen);
  const importVvStyle = useVisualViewportStyle(importModalOpen);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  // Stats calculation
  const totalCompleted = tasks.filter((t) => t.isCompleted).length;
  const totalTasks = tasks.length;
  const overallRate = totalTasks > 0 ? Math.round((totalCompleted / totalTasks) * 100) : 0;

  const totalMinutesSpent = tasks.reduce(
    (sum, t) => sum + (t.actualMinutesSpent || 0),
    0
  );
  const totalHoursSpent = (totalMinutesSpent / 60).toFixed(1);
  const streakDays = useMemo(() => computeDailyStreak(tasks, activityLogs), [tasks, activityLogs]);
  const weeklyActivity = useMemo(() => computeWeeklyActivity(tasks, activityLogs), [tasks, activityLogs]);
  const maxWeeklyScore = useMemo(
    () =>
      Math.max(
        1,
        ...weeklyActivity.map((d) => d.focusMinutes > 0 ? d.focusMinutes : d.completedCount * 15)
      ),
    [weeklyActivity]
  );

  // Handle project creation / editing
  const openCreateProject = () => {
    setEditingProject(null);
    setNewProjName("");
    setNewProjColor(PRESET_COLORS[0]);
    setNewProjTargetHours(10);
    setNewProjTelegram(false);
    setNewProjectModalOpen(true);
  };

  const openEditProject = (proj: Project) => {
    setEditingProject(proj);
    setNewProjName(proj.name);
    setNewProjColor(proj.color);
    setNewProjTargetHours(proj.targetWeeklyHours || 0);
    setNewProjTelegram(!!proj.telegramReminders);
    setNewProjectModalOpen(true);
  };

  const handleSaveProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjName.trim()) return;
    if (editingProject && onUpdateProject) {
      onUpdateProject(editingProject.id, {
        name: newProjName.trim(),
        color: newProjColor,
        targetWeeklyHours: Number(newProjTargetHours) || 0,
        telegramReminders: newProjTelegram,
      });
    } else {
      onAddProject(newProjName, newProjColor, Number(newProjTargetHours) || 0, {
        telegramReminders: newProjTelegram,
      });
    }
    setEditingProject(null);
    setNewProjName("");
    setNewProjTargetHours(10);
    setNewProjectModalOpen(false);
  };

  // Handle backup import
  const handleImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!importJsonText.trim()) return;
    const ok = onImportBackup(importJsonText);
    if (ok) {
      setImportFeedback("Backup restored successfully!");
      setTimeout(() => {
        setImportModalOpen(false);
        setImportFeedback(null);
        setImportJsonText("");
      }, 1000);
    } else {
      setImportFeedback("Invalid JSON format. Please verify and retry.");
    }
  };

  // Get filtered tasks for active filter modal
  const getFilteredTasks = (): Task[] => {
    if (!activeFilterModal) return [];
    if (activeFilterModal.filterType === "project" && activeFilterModal.projectId) {
      return tasks.filter((t) => t.projectId === activeFilterModal.projectId);
    }
    if (activeFilterModal.filterType === "p1") {
      return tasks.filter((t) => !t.isCompleted && t.priority === 1);
    }
    if (activeFilterModal.filterType === "quick-wins") {
      return tasks.filter(
        (t) => !t.isCompleted && (t.durationMinutes || 25) <= 15
      );
    }
    if (activeFilterModal.filterType === "deep-work") {
      return tasks.filter(
        (t) => !t.isCompleted && (t.durationMinutes || 25) >= 45
      );
    }
    if (activeFilterModal.filterType === "completed") {
      return tasks.filter((t) => t.isCompleted);
    }
    return tasks;
  };

  const projectMap = new Map(projects.map((p) => [p.id, p]));

  return (
    <div className="flex-1 min-h-0 w-full overflow-y-auto overscroll-y-contain">
      <div className="pb-36 lg:pb-12 px-4 lg:px-8 pt-1 max-w-2xl lg:max-w-4xl mx-auto w-full">
      {/* Header */}
      <motion.div
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="mb-6"
      >
        <h1 className="text-3xl font-extrabold tracking-tight text-white">
          Browse
        </h1>
        <p className="text-xs text-neutral-400 font-medium mt-0.5">
          Projects, productivity insights, and deep work tracking
        </p>
      </motion.div>

      {/* 1. Productivity Insights Cards */}
      <div className="mb-6">
        <h2 className="text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-2.5 px-1">
          Performance & Streaks
        </h2>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {/* Card 1: Focus Streak */}
          <div className="p-3.5 rounded-2xl bg-neutral-900/60 border border-neutral-800 glass">
            <div className="flex items-center gap-1.5 text-red-400 text-xs font-semibold mb-1">
              <Flame className="w-4 h-4 fill-current" />
              <span>Streak</span>
            </div>
            <p className="text-xl font-bold text-white font-mono">
              {streakDays} {streakDays === 1 ? "Day" : "Days"}
            </p>
            <p className="text-[10px] text-neutral-500 mt-0.5">Active daily streak</p>
          </div>

          {/* Card 2: Logged Hours */}
          <div className="p-3.5 rounded-2xl bg-neutral-900/60 border border-neutral-800 glass">
            <div className="flex items-center gap-1.5 text-blue-400 text-xs font-semibold mb-1">
              <Clock className="w-4 h-4" />
              <span>Focus</span>
            </div>
            <p className="text-xl font-bold text-white font-mono">{totalHoursSpent} hrs</p>
            <p className="text-[10px] text-neutral-500 mt-0.5">Time tracked</p>
          </div>

          {/* Card 3: Completion Rate */}
          <div className="p-3.5 rounded-2xl bg-neutral-900/60 border border-neutral-800 glass">
            <div className="flex items-center gap-1.5 text-emerald-400 text-xs font-semibold mb-1">
              <TrendingUp className="w-4 h-4" />
              <span>Velocity</span>
            </div>
            <p className="text-xl font-bold text-white font-mono">{overallRate}%</p>
            <p className="text-[10px] text-neutral-500 mt-0.5">Task completion</p>
          </div>

          {/* Card 4: Total Done */}
          <div className="p-3.5 rounded-2xl bg-neutral-900/60 border border-neutral-800 glass">
            <div className="flex items-center gap-1.5 text-amber-400 text-xs font-semibold mb-1">
              <CheckCircle2 className="w-4 h-4" />
              <span>Done</span>
            </div>
            <p className="text-xl font-bold text-white font-mono">{totalCompleted}</p>
            <p className="text-[10px] text-neutral-500 mt-0.5">Finished tasks</p>
          </div>
        </div>

        {/* 7-Day Activity Bar Chart */}
        <div className="mt-3 p-3.5 rounded-2xl bg-neutral-900/50 border border-neutral-800/80 glass">
          <div className="flex items-center justify-between text-[11px] mb-2.5">
            <span className="text-neutral-300 font-semibold">Last 7 Days Momentum</span>
            <span className="text-neutral-500 font-mono">
              {weeklyActivity.reduce((s, d) => s + d.completedCount, 0)} done •{" "}
              {weeklyActivity.reduce((s, d) => s + d.focusMinutes, 0)}m focus
            </span>
          </div>
          <div className="grid grid-cols-7 gap-2 items-end h-16">
            {weeklyActivity.map((day) => {
              const score = day.focusMinutes > 0 ? day.focusMinutes : day.completedCount * 15;
              const pct = score > 0 ? Math.max(14, Math.round((score / maxWeeklyScore) * 100)) : 6;
              return (
                <div key={day.dateKey} className="flex flex-col items-center gap-1 h-full justify-end">
                  <div className="w-full flex-1 flex items-end justify-center">
                    <div
                      title={`${day.label}: ${day.completedCount} tasks, ${day.focusMinutes}m focus`}
                      className={`w-full max-w-[22px] rounded-t-md transition-all ${
                        score > 0
                          ? "bg-gradient-to-t from-red-600 to-amber-400"
                          : "bg-neutral-800/70"
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-mono text-neutral-500">{day.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 2. Projects Section */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-2.5 px-1">
          <h2 className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">
            Projects & Goal Areas
          </h2>
          <button
            type="button"
            onClick={openCreateProject}
            className="flex items-center gap-1 text-xs text-red-400 hover:text-red-300 font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Project</span>
          </button>
        </div>

        <div className="space-y-2 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-2.5">
          {projects.map((proj) => {
            const projTasks = tasks.filter((t) => t.projectId === proj.id);
            const activeCount = projTasks.filter((t) => !t.isCompleted).length;
            const spentMins = projTasks.reduce(
              (sum, t) => sum + (t.actualMinutesSpent || 0),
              0
            );
            const spentHoursNum = spentMins / 60;
            const spentHours = spentHoursNum.toFixed(1);
            const goalPct =
              proj.targetWeeklyHours > 0
                ? Math.min(100, Math.round((spentHoursNum / proj.targetWeeklyHours) * 100))
                : 0;

            return (
              <div
                key={proj.id}
                onClick={() =>
                  setActiveFilterModal({
                    title: proj.name,
                    filterType: "project",
                    projectId: proj.id,
                  })
                }
                className="group p-3.5 rounded-2xl bg-neutral-900/40 border border-neutral-800/80 hover:border-neutral-700 transition-all cursor-pointer flex items-center justify-between gap-2 glass"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div
                    className="w-3.5 h-3.5 rounded-full flex-shrink-0 shadow-sm"
                    style={{ backgroundColor: proj.color }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white truncate">
                      {proj.name}
                    </p>
                    <p className="text-xs text-neutral-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                      <span>{activeCount} active tasks</span>
                      {proj.targetWeeklyHours > 0 && (
                        <span>• Goal: {spentHours}/{proj.targetWeeklyHours}h weekly</span>
                      )}
                      {proj.telegramReminders && (
                        <span className="inline-flex items-center gap-1 text-sky-400">
                          • <Send className="w-3 h-3" /> Telegram
                        </span>
                      )}
                    </p>
                    {proj.targetWeeklyHours > 0 && (
                      <div className="mt-1.5 h-1.5 w-full max-w-[200px] rounded-full bg-neutral-800 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${goalPct}%`, backgroundColor: proj.color }}
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 sm:gap-1.5 flex-shrink-0">
                  {onUpdateProject && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditProject(proj);
                      }}
                      className="sm:opacity-0 sm:group-hover:opacity-100 p-1.5 rounded-full text-neutral-500 hover:text-white hover:bg-neutral-800 transition-all"
                      title="Edit project"
                      aria-label="Edit project"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleProjectFavorite(proj.id);
                    }}
                    className={`p-1.5 rounded-full hover:bg-neutral-800 transition-colors ${
                      proj.isFavorite ? "text-amber-400" : "text-neutral-600 hover:text-neutral-300"
                    }`}
                    title="Toggle favorite"
                    aria-label="Toggle favorite project"
                  >
                    <Star className={`w-3.5 h-3.5 ${proj.isFavorite ? "fill-current" : ""}`} />
                  </button>
                  {!proj.isInbox && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (confirm(`Delete project "${proj.name}"? Tasks will move to Inbox.`)) {
                          onDeleteProject(proj.id);
                        }
                      }}
                      className="opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 p-1.5 rounded-full text-neutral-500 hover:text-red-400 hover:bg-neutral-800 transition-all"
                      title="Delete project"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <ChevronRight className="w-4 h-4 text-neutral-600 group-hover:text-neutral-400 transition-colors" />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. Smart Filters */}
      <div className="mb-6">
        <h2 className="text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-2.5 px-1">
          Smart Filters
        </h2>

        <div className="grid grid-cols-2 gap-2">
          {/* P1 Urgent */}
          <button
            onClick={() =>
              setActiveFilterModal({
                title: "Priority 1 (Urgent & Important)",
                filterType: "p1",
              })
            }
            className="p-3 rounded-2xl bg-neutral-900/40 border border-neutral-800/80 hover:border-red-500/30 text-left transition-all glass"
          >
            <span className="text-xs font-semibold text-red-400 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-red-500" />
              Priority 1
            </span>
            <p className="text-[11px] text-neutral-400 mt-1">
              {tasks.filter((t) => !t.isCompleted && t.priority === 1).length} urgent tasks
            </p>
          </button>

          {/* Quick Wins */}
          <button
            onClick={() =>
              setActiveFilterModal({
                title: "Quick Wins (<= 15 mins)",
                filterType: "quick-wins",
              })
            }
            className="p-3 rounded-2xl bg-neutral-900/40 border border-neutral-800/80 hover:border-amber-500/30 text-left transition-all glass"
          >
            <span className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              Quick Wins
            </span>
            <p className="text-[11px] text-neutral-400 mt-1">
              {tasks.filter((t) => !t.isCompleted && (t.durationMinutes || 25) <= 15).length} under 15m
            </p>
          </button>

          {/* Deep Work */}
          <button
            onClick={() =>
              setActiveFilterModal({
                title: "Deep Work (>= 45 mins)",
                filterType: "deep-work",
              })
            }
            className="p-3 rounded-2xl bg-neutral-900/40 border border-neutral-800/80 hover:border-blue-500/30 text-left transition-all glass"
          >
            <span className="text-xs font-semibold text-blue-400 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-blue-400" />
              Deep Work
            </span>
            <p className="text-[11px] text-neutral-400 mt-1">
              {tasks.filter((t) => !t.isCompleted && (t.durationMinutes || 25) >= 45).length} major sprints
            </p>
          </button>

          {/* Completed History */}
          <button
            onClick={() =>
              setActiveFilterModal({
                title: "Completed Archive",
                filterType: "completed",
              })
            }
            className="p-3 rounded-2xl bg-neutral-900/40 border border-neutral-800/80 hover:border-emerald-500/30 text-left transition-all glass"
          >
            <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              Completed
            </span>
            <p className="text-[11px] text-neutral-400 mt-1">
              {tasks.filter((t) => t.isCompleted).length} tasks completed
            </p>
          </button>
        </div>
      </div>

      {/* 4. Recent Activity Log */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-2.5 px-1">
          <h2 className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">
            Recent Activity Log
          </h2>
          {activityLogs.length > 0 && (
            <button
              type="button"
              onClick={() => setHistoryModalOpen(true)}
              className="flex items-center gap-1 text-xs text-red-400 hover:text-red-300 font-medium"
            >
              <History className="w-3.5 h-3.5" />
              <span>View all ({activityLogs.length})</span>
            </button>
          )}
        </div>

        <div className="bg-neutral-900/30 rounded-2xl border border-neutral-800 divide-y divide-neutral-800 overflow-hidden">
          {activityLogs.slice(0, 5).map((log) => (
            <div key={log.id} className="p-3 flex items-center justify-between text-xs">
              <div className="min-w-0 flex-1">
                <p className="text-white font-medium truncate">{log.taskTitle}</p>
                <p className="text-[11px] text-neutral-500 mt-0.5">
                  Action:{" "}
                  <span className="text-neutral-300 font-mono">
                    {log.actionType}
                  </span>
                  {log.metadata?.minutesSpent && (
                    <span className="text-emerald-400 ml-1">
                      ({log.metadata.minutesSpent}m logged)
                    </span>
                  )}
                </p>
              </div>
              <span className="text-[10px] text-neutral-500 flex-shrink-0 font-mono ml-2">
                {new Date(log.createdAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </div>
          ))}
        </div>
      </div>

      <TelegramCard />

      {/* 5. Data & Backup Management */}
      <div className="border-t border-neutral-800/80 pt-4">
        <h2 className="text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-2.5 px-1">
          Data & Local Storage
        </h2>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {/* Export JSON */}
          <button
            onClick={onExportBackup}
            className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-neutral-900 border border-neutral-800 hover:border-neutral-700 text-xs font-medium text-white transition-all"
          >
            <Download className="w-3.5 h-3.5 text-red-500" />
            <span>Export JSON</span>
          </button>

          {/* Export CSV */}
          {onExportCsv && (
            <button
              onClick={onExportCsv}
              className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-neutral-900 border border-neutral-800 hover:border-neutral-700 text-xs font-medium text-white transition-all"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
              <span>Export CSV</span>
            </button>
          )}

          {/* Import JSON */}
          <button
            onClick={() => setImportModalOpen(true)}
            className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-neutral-900 border border-neutral-800 hover:border-neutral-700 text-xs font-medium text-white transition-all"
          >
            <Upload className="w-3.5 h-3.5 text-blue-400" />
            <span>Import JSON</span>
          </button>

          {/* Reset Demo Data */}
          <button
            onClick={() => {
              if (confirm("Reset all tasks and projects to starter demo state?")) {
                onResetAll();
              }
            }}
            className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-neutral-900 border border-neutral-800 hover:border-red-500/40 text-xs font-medium text-neutral-400 hover:text-red-400 transition-all"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Demo</span>
          </button>
        </div>
      </div>

      {/* Modals */}
      {/* 1. Create / Edit Project Modal */}
      <AnimatePresence>
        {newProjectModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35, ease: IOS_EASE }}
            className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] sm:p-4 backdrop-blur-sm"
            style={projectVvStyle}
            onClick={() => setNewProjectModalOpen(false)}
          >
            <motion.div
              variants={modalVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              onFocusCapture={scrollFocusedIntoView}
              className="w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-neutral-900 border border-neutral-800 p-4 sm:p-6 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] glass shadow-2xl max-h-full overflow-y-auto overscroll-contain gpu-accelerated"
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-bold text-white">
                  {editingProject ? "Edit Project" : "Create Project"}
                </h3>
                <button
                  onClick={() => setNewProjectModalOpen(false)}
                  className="p-1 text-neutral-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveProject} className="space-y-4">
                <div>
                  <label htmlFor="project-title" className="text-xs text-neutral-400 font-medium block mb-1">
                    Project Name
                  </label>
                  <input
                    type="text"
                    id="project-title"
                    name="project-title"
                    autoComplete="off"
                    autoCapitalize="words"
                    enterKeyHint="done"
                    data-1p-ignore
                    data-lpignore="true"
                    value={newProjName}
                    onChange={(e) => setNewProjName(e.target.value)}
                    placeholder="e.g. Mobile App Redesign"
                    className="w-full bg-neutral-800 border border-neutral-700 rounded-xl px-3.5 py-2.5 text-white placeholder-neutral-500 text-base sm:text-sm outline-none focus:border-red-500"
                    autoFocus={shouldAutoFocus()}
                  />
                </div>

                <div>
                  <label className="text-xs text-neutral-400 font-medium block mb-1.5">
                    Accent Color
                  </label>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {PRESET_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewProjColor(c)}
                        aria-label={`Accent color ${c}`}
                        className={`w-8 h-8 rounded-full transition-transform ${
                          newProjColor === c ? "scale-110 ring-2 ring-white" : ""
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-xs text-neutral-400 font-medium block mb-1">
                    Target Weekly Hours (for Goals)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="80"
                    name="project-weekly-hours"
                    inputMode="numeric"
                    autoComplete="off"
                    value={newProjTargetHours}
                    onChange={(e) => setNewProjTargetHours(Number(e.target.value))}
                    className="w-full bg-neutral-800 border border-neutral-700 rounded-xl px-3.5 py-2.5 text-white text-base sm:text-sm outline-none focus:border-red-500 font-mono"
                  />
                </div>

                <label className="flex items-start gap-3 p-3 rounded-xl bg-neutral-800/60 border border-neutral-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newProjTelegram}
                    onChange={(e) => setNewProjTelegram(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-sky-500"
                  />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                      <Send className="w-3.5 h-3.5 text-sky-400" /> Telegram reminders
                    </span>
                    <span className="block text-[11px] text-neutral-400 mt-0.5">
                      Message me on Telegram before tasks here are due (30, 14, 7, 3, 1 days and on the day), and daily once overdue.
                    </span>
                  </span>
                </label>

                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setNewProjectModalOpen(false)}
                    className="flex-1 py-2.5 rounded-xl border border-neutral-700 text-neutral-300 text-xs font-semibold hover:bg-neutral-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 rounded-xl bg-red-500 hover:bg-red-400 text-white text-xs font-semibold transition-colors"
                  >
                    Save Project
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 2. Filter / Project Tasks Modal */}
      <AnimatePresence>
        {activeFilterModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35, ease: IOS_EASE }}
            className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4 backdrop-blur-sm"
            onClick={() => setActiveFilterModal(null)}
          >
            <motion.div
              variants={modalVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-neutral-900 border border-neutral-800 p-4 sm:p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] glass shadow-2xl max-h-[85dvh] flex flex-col gpu-accelerated"
            >
              <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
                <h3 className="text-base font-bold text-white">
                  {activeFilterModal.title}
                </h3>
                <button
                  onClick={() => setActiveFilterModal(null)}
                  className="p-1 text-neutral-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto py-3 space-y-1">
                {getFilteredTasks().length > 0 ? (
                  getFilteredTasks().map((task) => (
                    <TaskItem
                      key={task.id}
                      task={task}
                      project={projectMap.get(task.projectId)}
                      onToggle={() => onTaskToggle(task.id)}
                      onPress={() => onTaskPress(task.id)}
                      onStartFocus={() => onStartFocus(task.id)}
                      onDelete={() => onDeleteTask(task.id)}
                    />
                  ))
                ) : (
                  <p className="text-center text-xs text-neutral-500 py-8">
                    No matching tasks in this view
                  </p>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 3. Import JSON Modal */}
      <AnimatePresence>
        {importModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35, ease: IOS_EASE }}
            className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] sm:p-4 backdrop-blur-sm"
            style={importVvStyle}
            onClick={() => setImportModalOpen(false)}
          >
            <motion.div
              variants={modalVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              onFocusCapture={scrollFocusedIntoView}
              className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-neutral-900 border border-neutral-800 p-4 sm:p-6 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] glass shadow-2xl max-h-full overflow-y-auto overscroll-contain gpu-accelerated"
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold text-white">Import JSON Backup</h3>
                <button
                  onClick={() => setImportModalOpen(false)}
                  className="p-1 text-neutral-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleImportSubmit} className="space-y-4">
                <textarea
                  rows={6}
                  value={importJsonText}
                  onChange={(e) => setImportJsonText(e.target.value)}
                  placeholder="Paste your exported JSON data here..."
                  name="import-json"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  className="w-full bg-neutral-800 border border-neutral-700 rounded-xl p-3 text-base sm:text-xs text-white placeholder-neutral-500 font-mono outline-none focus:border-red-500"
                />

                {importFeedback && (
                  <p className="text-xs text-center font-medium text-amber-400">
                    {importFeedback}
                  </p>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setImportModalOpen(false)}
                    className="flex-1 py-2 rounded-xl border border-neutral-700 text-xs text-neutral-300 font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs text-white font-semibold transition-colors"
                  >
                    Restore
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 4. Full Activity History Modal */}
      <AnimatePresence>
        {historyModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25, ease: IOS_EASE }}
            className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4 backdrop-blur-sm"
            onClick={() => setHistoryModalOpen(false)}
          >
            <motion.div
              variants={modalVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-neutral-900 border border-neutral-800 p-4 sm:p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] glass shadow-2xl max-h-[85dvh] flex flex-col"
            >
              <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
                <h3 className="text-base font-bold text-white">Activity History</h3>
                <button
                  type="button"
                  onClick={() => setHistoryModalOpen(false)}
                  className="p-1 text-neutral-400 hover:text-white"
                  aria-label="Close history"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-2.5 border-b border-neutral-800/80">
                {(["ALL", "COMPLETED", "FOCUS_SESSION", "RESCHEDULED", "CREATED", "DELETED"] as const).map(
                  (action) => (
                    <button
                      key={action}
                      type="button"
                      onClick={() => setHistoryFilter(action)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors ${
                        historyFilter === action
                          ? "bg-red-500 text-white"
                          : "bg-neutral-800 text-neutral-400 hover:text-white"
                      }`}
                    >
                      {action === "ALL" ? "All" : action.replace("_", " ")}
                    </button>
                  )
                )}
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-neutral-800/70">
                {activityLogs
                  .filter((l) => historyFilter === "ALL" || l.actionType === historyFilter)
                  .map((log) => (
                    <div key={log.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0 flex-1">
                        <p className="text-white font-medium truncate">{log.taskTitle}</p>
                        <p className="text-[11px] text-neutral-500 mt-0.5">
                          <span className="font-mono text-neutral-300">{log.actionType}</span>
                          {log.metadata?.minutesSpent ? (
                            <span className="text-emerald-400 ml-1.5">
                              ({log.metadata.minutesSpent}m logged)
                            </span>
                          ) : null}
                          {log.metadata?.newDueDate ? (
                            <span className="text-amber-400 ml-1.5">
                              → {log.metadata.newDueDate}
                            </span>
                          ) : null}
                        </p>
                      </div>
                      <span className="text-[10px] text-neutral-500 font-mono flex-shrink-0">
                        {new Date(log.createdAt).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                        })}{" "}
                        {new Date(log.createdAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                  ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </div>
  );
}

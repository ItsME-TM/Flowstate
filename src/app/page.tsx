"use client";

import React, { Suspense, useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { motion, AnimatePresence, MotionConfig } from "framer-motion";
import { TopBar } from "@/components/TopBar";
import { TodayView } from "@/components/TodayView";
import { UpcomingView } from "@/components/UpcomingView";
import { BrowseView } from "@/components/BrowseView";
import { CalendarTimelineView } from "@/components/CalendarTimelineView";
import { BottomNav } from "@/components/BottomNav";
import { FocusTimerDrawer } from "@/components/FocusTimerDrawer";
import { AddTaskSheet } from "@/components/AddTaskSheet";
import { RambleModal } from "@/components/RambleModal";
import { TaskDetailModal } from "@/components/TaskDetailModal";
import { SearchModal } from "@/components/SearchModal";
import { DesktopSidebar, MobileSidebarDrawer } from "@/components/Sidebar";
import { DatabaseView } from "@/components/DatabaseView";
import { PageView } from "@/components/PageView";
import { AuthModal } from "@/components/AuthModal";
import { UndoToast } from "@/components/UndoToast";
import { ReminderBanner } from "@/components/ReminderBanner";
import { AppLauncher } from "@/components/AppLauncher";
import { KickboxingApp } from "@/components/kickboxing/KickboxingApp";
import { FlowStateProvider, useFlowState } from "@/context/FlowStateContext";
import { isDateOverdue, getFormattedDate } from "@/lib/storage";
import { useStandaloneViewportFix } from "@/lib/useStandaloneViewportFix";
import { TAB_TRANSITION } from "@/lib/animations";

function FlowStateApp() {
  const {
    tasks,
    projects,
    activityLogs,
    activeTab,
    setActiveTab,
    viewMode,
    setViewMode,
    searchOpen,
    setSearchOpen,
    setSidebarOpen,
    addTaskOpen,
    setAddTaskOpen,
    addTaskPrefill,
    openAddTaskWithPrefill,
    rambleOpen,
    setRambleOpen,
    selectedTaskIdForDetail,
    openTaskDetail,
    closeTaskDetail,
    focusSession,
    focusMinimized,
    setFocusMinimized,
    startFocusSession,
    pauseFocusSession,
    resumeFocusSession,
    extendFocusSession,
    startBreakSession,
    stopFocusSession,
    undoToast,
    dismissUndoToast,
    activeReminderTask,
    snoozeReminder,
    dismissReminder,
    addTask,
    batchAddTasks,
    updateTask,
    deleteTask,
    toggleTaskComplete,
    rescheduleOverdueTasks,
    addSubtask,
    toggleSubtask,
    deleteSubtask,
    addProject,
    updateProject,
    deleteProject,
    resetAllData,
    exportBackup,
    exportCsvBackup,
    importBackup,
  } = useFlowState();

  // Fix iOS home-screen apps reporting a too-short viewport (black bar at the bottom)
  useStandaloneViewportFix();

  const searchParams = useSearchParams();
  const initialModeParam = searchParams.get("mode");
  const [currentDate, setCurrentDate] = useState<number>(3);
  const [appMode, setAppMode] = useState<"launcher" | "tasks" | "kickboxing">(
    initialModeParam === "tasks" || initialModeParam === "kickboxing" ? initialModeParam : "launcher"
  );

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setCurrentDate(new Date().getDate());
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // Global keyboard shortcuts (Cmd/Ctrl+K, N, 1-4, Esc)
  useEffect(() => {
    if (appMode !== "tasks") return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(!searchOpen);
        return;
      }

      if (e.key === "Escape") {
        if (searchOpen) setSearchOpen(false);
        else if (addTaskOpen) setAddTaskOpen(false);
        else if (rambleOpen) setRambleOpen(false);
        else if (selectedTaskIdForDetail) closeTaskDetail();
        else if (focusSession && !focusMinimized) setFocusMinimized(true);
        return;
      }

      if (isTyping || searchOpen || addTaskOpen || rambleOpen || selectedTaskIdForDetail) {
        return;
      }

      if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        setAddTaskOpen(true);
      } else if (e.key === "1") {
        setActiveTab("today");
      } else if (e.key === "2") {
        setActiveTab("upcoming");
      } else if (e.key === "3") {
        setActiveTab("database");
      } else if (e.key === "4") {
        setActiveTab("browse");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    appMode,
    searchOpen,
    addTaskOpen,
    rambleOpen,
    selectedTaskIdForDetail,
    focusSession,
    focusMinimized,
    setSearchOpen,
    setAddTaskOpen,
    setRambleOpen,
    closeTaskDetail,
    setFocusMinimized,
    setActiveTab,
  ]);

  const hasOverdue = tasks.some((t) => !t.isCompleted && isDateOverdue(t.dueDate));
  const overdueCount = tasks.filter((t) => !t.isCompleted && isDateOverdue(t.dueDate)).length;
  const activeTasksCount = tasks.filter((t) => !t.isCompleted).length;

  const selectedTask = selectedTaskIdForDetail
    ? tasks.find((t) => t.id === selectedTaskIdForDetail) || null
    : null;

  // Trigger JSON download for export
  const handleExportDownload = () => {
    const jsonStr = exportBackup();
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `flowstate-backup-${new Date().toISOString().split("T")[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Trigger CSV download for export
  const handleExportCsvDownload = () => {
    const csvStr = exportCsvBackup();
    const blob = new Blob([csvStr], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `flowstate-tasks-${new Date().toISOString().split("T")[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (appMode === "launcher") {
    return (
      <AppLauncher
        activeTasksCount={activeTasksCount}
        overdueCount={overdueCount}
        onSelectTasks={() => setAppMode("tasks")}
        onSelectKickboxing={() => setAppMode("kickboxing")}
      />
    );
  }

  if (appMode === "kickboxing") {
    return (
      <KickboxingApp
        onOpenLauncher={() => setAppMode("launcher")}
        onSwitchToTasks={() => setAppMode("tasks")}
      />
    );
  }

  return (
    <div
      className="fixed inset-0 w-full flex bg-neutral-950 text-white selection:bg-red-500/30 selection:text-white overflow-hidden">
      {/* Desktop persistent sidebar + mobile drawer */}
      <DesktopSidebar
        onOpenLauncher={() => setAppMode("launcher")}
        onSwitchToKickboxing={() => setAppMode("kickboxing")}
      />
      <MobileSidebarDrawer
        onOpenLauncher={() => setAppMode("launcher")}
        onSwitchToKickboxing={() => setAppMode("kickboxing")}
      />

      <div className="flex-1 min-w-0 min-h-0 flex flex-col h-full">
      {/* Top Bar with View Mode Switcher */}
      <TopBar
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        onOpenSettings={() => setActiveTab("browse")}
        onSearch={() => setSearchOpen(true)}
        onAddTask={() => setAddTaskOpen(true)}
        onOpenLauncher={() => setAppMode("launcher")}
        showViewSwitch={activeTab === "today"}
      />

      {/* Main View Area with Smooth Non-Blocking Transitions */}
      <main className="flex-1 flex flex-col min-h-0 min-w-0 relative overflow-hidden">
        <AnimatePresence initial={false}>
          {activeTab === "today" && (
            <motion.div
              key={viewMode === "list" ? "today-list" : "today-calendar"}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={TAB_TRANSITION}
              className="flex-1 flex flex-col min-h-0 overflow-hidden"
            >
              {viewMode === "list" ? (
                <TodayView
                  tasks={tasks}
                  projects={projects}
                  onTaskToggle={toggleTaskComplete}
                  onTaskPress={openTaskDetail}
                  onStartFocus={startFocusSession}
                  onDeleteTask={deleteTask}
                  onRescheduleOverdue={rescheduleOverdueTasks}
                  onAddTask={() => setAddTaskOpen(true)}
                  onQuickAddTask={addTask}
                  onOpenRamble={() => setRambleOpen(true)}
                />
              ) : (
                <CalendarTimelineView
                  tasks={tasks}
                  projects={projects}
                  onTaskPress={openTaskDetail}
                  onStartFocus={startFocusSession}
                  onTaskToggle={toggleTaskComplete}
                  onQuickScheduleHour={(timeStr) =>
                    openAddTaskWithPrefill({ dueDate: getFormattedDate(0), dueTime: timeStr })
                  }
                />
              )}
            </motion.div>
          )}

          {activeTab === "upcoming" && (
            <motion.div
              key="upcoming-screen"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={TAB_TRANSITION}
              className="flex-1 flex flex-col min-h-0 overflow-hidden"
            >
              <UpcomingView
                tasks={tasks}
                projects={projects}
                onTaskToggle={toggleTaskComplete}
                onTaskPress={openTaskDetail}
                onStartFocus={startFocusSession}
                onDeleteTask={deleteTask}
                onAddTask={() => setAddTaskOpen(true)}
              />
            </motion.div>
          )}

          {(activeTab === "database" || activeTab === "page") && (
            <motion.div
              key={activeTab === "page" ? "page-screen" : "database-screen"}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={TAB_TRANSITION}
              className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden"
            >
              {activeTab === "database" ? <DatabaseView /> : <PageView />}
            </motion.div>
          )}

          {activeTab === "browse" && (
            <motion.div
              key="browse-screen"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={TAB_TRANSITION}
              className="flex-1 flex flex-col min-h-0 overflow-hidden"
            >
              <BrowseView
                projects={projects}
                tasks={tasks}
                activityLogs={activityLogs}
                onAddProject={addProject}
                onUpdateProject={updateProject}
                onDeleteProject={deleteProject}
                onTaskToggle={toggleTaskComplete}
                onTaskPress={openTaskDetail}
                onStartFocus={startFocusSession}
                onDeleteTask={deleteTask}
                onExportBackup={handleExportDownload}
                onExportCsv={handleExportCsvDownload}
                onImportBackup={importBackup}
                onResetAll={resetAllData}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Persistent Bottom Nav Pill + Docked Add Button */}
      <BottomNav
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onAddTask={() => setAddTaskOpen(true)}
        onOpenMenu={() => setSidebarOpen(true)}
        currentDate={currentDate}
        hasOverdue={hasOverdue}
      />

      <AuthModal />

      {/* Modals & Drawers */}
      {/* 1. Quick Add Task Sheet */}
      <AddTaskSheet
        isOpen={addTaskOpen}
        projects={projects}
        prefill={addTaskPrefill}
        onClose={() => setAddTaskOpen(false)}
        onAddTask={addTask}
        onOpenRamble={() => setRambleOpen(true)}
      />

      {/* 2. Voice Ramble Brain Dump Modal */}
      <RambleModal
        isOpen={rambleOpen}
        onClose={() => setRambleOpen(false)}
        projects={projects}
        onBatchAdd={batchAddTasks}
      />

      {/* 3. Task Details & Subtasks Assist Modal */}
      <TaskDetailModal
        task={selectedTask}
        projects={projects}
        isOpen={!!selectedTaskIdForDetail}
        onClose={closeTaskDetail}
        onUpdate={updateTask}
        onDelete={deleteTask}
        onAddSubtask={addSubtask}
        onToggleSubtask={toggleSubtask}
        onDeleteSubtask={deleteSubtask}
        onStartFocus={startFocusSession}
      />

      {/* 4. Universal Live Search Modal */}
      <SearchModal
        isOpen={searchOpen}
        onClose={() => setSearchOpen(false)}
        tasks={tasks}
        projects={projects}
        onTaskPress={openTaskDetail}
        onTaskToggle={toggleTaskComplete}
        onAddTask={() => setAddTaskOpen(true)}
        onOpenRamble={() => setRambleOpen(true)}
        onNavigateTab={setActiveTab}
        onSwitchViewMode={setViewMode}
      />

      {/* 5. Deep Focus / Pomodoro Timer Drawer */}
      <FocusTimerDrawer
        session={focusSession}
        isMinimized={focusMinimized}
        onMinimize={setFocusMinimized}
        onPause={pauseFocusSession}
        onResume={resumeFocusSession}
        onExtend={extendFocusSession}
        onStartBreak={startBreakSession}
        onStop={stopFocusSession}
      />

      {/* 6. Floating Undo Toast */}
      <UndoToast toast={undoToast} onDismiss={dismissUndoToast} />

      {/* 7. Live Task Reminder Banner */}
      <ReminderBanner
        task={activeReminderTask}
        onStartFocus={startFocusSession}
        onSnooze={snoozeReminder}
        onDismiss={dismissReminder}
      />
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-neutral-950 flex items-center justify-center text-neutral-500 font-mono text-xs">
          Loading FlowState...
        </div>
      }
    >
      <MotionConfig reducedMotion="user">
        <FlowStateProvider>
          <FlowStateApp />
        </FlowStateProvider>
      </MotionConfig>
    </Suspense>
  );
}

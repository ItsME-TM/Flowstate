"use client";

import React, { Suspense, useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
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
import { UndoToast } from "@/components/UndoToast";
import { ReminderBanner } from "@/components/ReminderBanner";
import { SettingsSheet } from "@/components/SettingsSheet";
import { AppLauncher } from "@/components/AppLauncher";
import { isAppView, type AppView } from "@/lib/subApps";
import { useAccess } from "@/context/AccessContext";
import { AccessSplash, NoAccessScreen } from "@/components/AccessScreens";
import { loadAdmin, loadBooks, loadGames, loadKickboxing, loadLinks, loadMasterDrive, loadTrending, preloadApps } from "@/lib/lazyApps";
import { adminHref, adminTabFromParams, type AdminTab } from "@/lib/adminRoute";
import { FlowStateProvider, useFlowState } from "@/context/FlowStateContext";
import { isDateOverdue } from "@/lib/storage";
import { TAB_TRANSITION } from "@/lib/animations";

// Each app is loaded only when opened, so it adds nothing to the start of Flow State.
const KickboxingApp = dynamic(() => loadKickboxing().then((m) => m.KickboxingApp), { ssr: false, loading: AccessSplash });
const GamesApp = dynamic(() => loadGames().then((m) => m.GamesApp), { ssr: false, loading: AccessSplash });
const BooksApp = dynamic(() => loadBooks().then((m) => m.BooksApp), { ssr: false, loading: AccessSplash });
const LinksApp = dynamic(() => loadLinks().then((m) => m.LinksApp), { ssr: false, loading: AccessSplash });
const TrendingApp = dynamic(() => loadTrending().then((m) => m.TrendingApp), { ssr: false, loading: AccessSplash });
const MasterDriveApp = dynamic(() => loadMasterDrive().then((m) => m.MasterDriveApp), { ssr: false, loading: AccessSplash });
const AdminApp = dynamic(() => loadAdmin().then((m) => m.AdminApp), { ssr: false, loading: AccessSplash });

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
    settingsOpen,
    setSettingsOpen,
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
  } = useFlowState();

  const searchParams = useSearchParams();
  const initialModeParam = searchParams.get("mode");
  const [currentDate, setCurrentDate] = useState<number>(3);
  // Opens on the home screen listing the apps; the menu in the top-right corner of each
  // app jumps to another app or back home.
  // Old ?mode=users and ?mode=automations links open those sections of Admin.
  const initialAdminTab = adminTabFromParams(initialModeParam, searchParams.get("tab"));
  const [appMode, setAppMode] = useState<AppView>(
    initialAdminTab ? "admin" : isAppView(initialModeParam) ? initialModeParam : "home"
  );
  const [adminTab, setAdminTab] = useState<AdminTab>(initialAdminTab ?? "users");
  // Which apps this account may use (the admin picks them in Admin > Users).
  const access = useAccess();
  const { ready: accessReady, apps: allowedApps } = access;
  useEffect(() => (accessReady ? preloadApps(allowedApps) : undefined), [accessReady, allowedApps]);

  // Keep the address on the open Admin section (this also turns an old ?mode=users link into
  // ?mode=admin&tab=users), and drop it again on leaving Admin so a reload doesn't reopen it.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (appMode === "admin") {
      const href = adminHref(adminTab);
      if (url.pathname + url.search !== href) window.history.replaceState(window.history.state, "", href);
    } else if (adminTabFromParams(url.searchParams.get("mode"), url.searchParams.get("tab"))) {
      window.history.replaceState(window.history.state, "", "/");
    }
  }, [appMode, adminTab]);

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
        if (settingsOpen) setSettingsOpen(false);
        else if (searchOpen) setSearchOpen(false);
        else if (addTaskOpen) setAddTaskOpen(false);
        else if (rambleOpen) setRambleOpen(false);
        else if (selectedTaskIdForDetail) closeTaskDetail();
        else if (focusSession && !focusMinimized) setFocusMinimized(true);
        return;
      }

      if (isTyping || settingsOpen || searchOpen || addTaskOpen || rambleOpen || selectedTaskIdForDetail) {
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
    settingsOpen,
    setSettingsOpen,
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

  if (!access.ready) return <AccessSplash />;

  // Admin: only the admin account sees it; the database refuses its data to everyone else too.
  if (appMode === "admin") {
    return access.isAdmin ? (
      <AdminApp tab={adminTab} onTab={setAdminTab} onSwitchApp={setAppMode} />
    ) : (
      <NoAccessScreen app="admin" onHome={() => setAppMode("home")} />
    );
  }

  // An app this account doesn't have (an old link, or the admin switched it off).
  if (appMode !== "home" && !access.canUse(appMode)) {
    return <NoAccessScreen app={appMode} onHome={() => setAppMode("home")} />;
  }

  if (appMode === "home") {
    return (
      <AppLauncher
        activeTasksCount={activeTasksCount}
        overdueCount={overdueCount}
        onSelectTasks={() => setAppMode("tasks")}
        onSelectKickboxing={() => setAppMode("kickboxing")}
        onSelectGames={() => setAppMode("games")}
        onSelectBooks={() => setAppMode("books")}
        onSelectSongs={() => setAppMode("songs")}
        onSelectLinks={() => setAppMode("links")}
        onSelectDrive={() => setAppMode("drive")}
        onOpenAdmin={() => setAppMode("admin")}
      />
    );
  }

  if (appMode === "games") {
    return <GamesApp onSwitchApp={setAppMode} />;
  }

  if (appMode === "books") {
    return <BooksApp onSwitchApp={setAppMode} />;
  }

  if (appMode === "links") {
    return <LinksApp onSwitchApp={setAppMode} />;
  }

  if (appMode === "songs") {
    return <TrendingApp onSwitchApp={setAppMode} />;
  }

  if (appMode === "drive") {
    return <MasterDriveApp onSwitchApp={setAppMode} />;
  }

  if (appMode === "kickboxing") {
    return <KickboxingApp onSwitchApp={setAppMode} />;
  }

  return (
    <div
      className="fixed inset-0 w-full flex bg-neutral-950 text-white selection:bg-red-500/30 selection:text-white overflow-hidden">
      {/* Desktop persistent sidebar + mobile drawer */}
      <DesktopSidebar onSwitchToKickboxing={access.canUse("kickboxing") ? () => setAppMode("kickboxing") : undefined} />
      <MobileSidebarDrawer onSwitchToKickboxing={access.canUse("kickboxing") ? () => setAppMode("kickboxing") : undefined} />

      <div className="flex-1 min-w-0 min-h-0 flex flex-col h-full">
      {/* Top Bar with View Mode Switcher */}
      <TopBar
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        onOpenSettings={() => setSettingsOpen(true)}
        onSearch={() => setSearchOpen(true)}
        onAddTask={() => setAddTaskOpen(true)}
        onSwitchApp={setAppMode}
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
                  onSetTime={(id, dueDate, dueTime) => updateTask(id, { dueDate, dueTime })}
                  onQuickSchedule={(dueDate, dueTime) => openAddTaskWithPrefill({ dueDate, dueTime })}
                  onMoveOverdue={rescheduleOverdueTasks}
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
                onMoveTask={(id, move) => updateTask(id, move)}
                onQuickSchedule={(dueDate, dueTime) => openAddTaskWithPrefill({ dueDate, dueTime })}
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

      {/* Modals & Drawers */}
      {/* 1. Quick Add Task Sheet */}
      <AddTaskSheet
        isOpen={addTaskOpen}
        projects={projects}
        prefill={addTaskPrefill}
        onClose={() => setAddTaskOpen(false)}
        onAddTask={addTask}
        onAddProject={addProject}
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

      {/* 6. Settings (account, Telegram, data) */}
      <SettingsSheet />

      {/* 7. Floating Undo Toast */}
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

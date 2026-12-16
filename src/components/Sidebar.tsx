"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Calendar,
  CalendarDays,
  FolderKanban,
  Table2,
  Search,
  Star,
  Plus,
  ChevronRight,
  X,
  FileText,
  Cloud,
  CloudOff,
  LogOut,
  RefreshCw,
  Flame,
  LayoutGrid,
  Settings,
} from "lucide-react";
import { useFlowState } from "@/context/FlowStateContext";
import { cn } from "@/lib/utils";
import { NavTab, Page } from "@/types/flowstate";
import { IOS_EASE } from "@/lib/animations";

function SectionLabel({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between px-3 mt-5 mb-1">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">{children}</span>
      {action}
    </div>
  );
}

function PageNode({ page, depth }: { page: Page; depth: number }) {
  const { pages, activePageId, activeTab, openPage, addPage } = useFlowState();
  const [open, setOpen] = useState(false);
  const children = pages.filter((p) => p.parentId === page.id);
  const active = activeTab === "page" && activePageId === page.id;

  return (
    <div>
      <div
        className={cn(
          "group flex items-center gap-1 rounded-lg pr-1 min-w-0",
          active ? "bg-neutral-800 text-white" : "text-neutral-300 hover:bg-neutral-900"
        )}
        style={{ paddingLeft: 6 + depth * 12 }}
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={cn("p-1 rounded text-neutral-500 hover:text-white flex-shrink-0", children.length === 0 && "invisible")}
          aria-label="Toggle subpages"
        >
          <ChevronRight className={cn("w-3 h-3 transition-transform", open && "rotate-90")} />
        </button>
        <button
          type="button"
          onClick={() => openPage(page.id)}
          className="flex-1 min-w-0 flex items-center gap-2 py-1.5 text-left"
        >
          <span className="text-sm flex-shrink-0">{page.icon}</span>
          <span className="text-xs font-medium truncate">{page.title || "Untitled"}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            addPage(page.id);
            setOpen(true);
          }}
          className="p-1 rounded text-neutral-500 hover:text-white lg:opacity-0 lg:group-hover:opacity-100 flex-shrink-0"
          aria-label="Add subpage"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
      {open && children.map((c) => <PageNode key={c.id} page={c} depth={depth + 1} />)}
    </div>
  );
}

function SidebarContent({
  onNavigate,
  onOpenLauncher,
  onSwitchToKickboxing,
}: {
  onNavigate?: () => void;
  onOpenLauncher?: () => void;
  onSwitchToKickboxing?: () => void;
}) {
  const {
    pages,
    projects,
    activeTab,
    setActiveTab,
    setSearchOpen,
    setAddTaskOpen,
    openPage,
    addPage,
    activePageId,
    cloudConfigured,
    user,
    syncStatus,
    syncError,
    setAuthOpen,
    signOut,
    syncNow,
    setSettingsOpen,
  } = useFlowState();

  const go = (tab: NavTab) => {
    setActiveTab(tab);
    onNavigate?.();
  };

  const nav: Array<{ tab: NavTab; label: string; icon: React.ElementType }> = [
    { tab: "today", label: "Today", icon: Calendar },
    { tab: "upcoming", label: "Upcoming", icon: CalendarDays },
    { tab: "database", label: "Tasks database", icon: Table2 },
    { tab: "browse", label: "Browse", icon: FolderKanban },
  ];

  const favPages = pages.filter((p) => p.isFavorite);
  const favProjects = projects.filter((p) => p.isFavorite);
  const rootPages = pages.filter((p) => !p.parentId);

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between gap-2 px-4 pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-red-600 to-red-400 flex items-center justify-center shadow-lg shadow-red-500/20 flex-shrink-0">
            <span className="text-white font-extrabold text-sm tracking-tighter">F</span>
          </div>
          <span className="font-bold text-white text-base tracking-tight truncate">FlowState</span>
        </div>
        {onOpenLauncher && (
          <button
            type="button"
            onClick={() => {
              onNavigate?.();
              onOpenLauncher();
            }}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-900 transition-colors"
            title="Switch App"
            aria-label="Open app launcher"
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 pb-6 min-h-0">
        <button
          type="button"
          onClick={() => {
            setAddTaskOpen(true);
            onNavigate?.();
          }}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 mb-2 rounded-xl bg-red-500 hover:bg-red-400 text-xs font-bold text-white shadow-lg shadow-red-500/20 transition-colors"
        >
          <span className="flex items-center gap-2">
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>New Task</span>
          </span>
          <kbd className="px-1.5 py-0.5 rounded bg-red-600/70 text-[10px] font-mono">N</kbd>
        </button>

        {onSwitchToKickboxing && (
          <button
            type="button"
            onClick={() => {
              onNavigate?.();
              onSwitchToKickboxing();
            }}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 mb-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors"
          >
            <span className="flex items-center gap-2">
              <Flame className="w-4 h-4 fill-current text-red-400" />
              <span>Kickboxing Dojo</span>
            </span>
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setSearchOpen(true);
            onNavigate?.();
          }}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-neutral-400 hover:bg-neutral-900 hover:text-white"
        >
          <Search className="w-4 h-4" />
          <span>Search</span>
        </button>

        {nav.map((n) => {
          const Icon = n.icon;
          const active = activeTab === n.tab;
          return (
            <button
              key={n.tab}
              type="button"
              onClick={() => go(n.tab)}
              className={cn(
                "w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-colors",
                active ? "bg-neutral-800 text-white" : "text-neutral-400 hover:bg-neutral-900 hover:text-white"
              )}
            >
              <Icon className={cn("w-4 h-4 flex-shrink-0", active && "text-red-500")} />
              <span className="truncate">{n.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => {
            setSettingsOpen(true);
            onNavigate?.();
          }}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-neutral-400 hover:bg-neutral-900 hover:text-white transition-colors"
        >
          <Settings className="w-4 h-4 flex-shrink-0" />
          <span className="truncate">Settings</span>
        </button>

        {(favPages.length > 0 || favProjects.length > 0) && (
          <>
            <SectionLabel>Favorites</SectionLabel>
            {favPages.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => openPage(p.id)}
                className={cn(
                  "w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs min-w-0",
                  activeTab === "page" && activePageId === p.id
                    ? "bg-neutral-800 text-white"
                    : "text-neutral-300 hover:bg-neutral-900"
                )}
              >
                <Star className="w-3 h-3 text-amber-400 fill-current flex-shrink-0" />
                <span className="text-sm flex-shrink-0">{p.icon}</span>
                <span className="truncate">{p.title || "Untitled"}</span>
              </button>
            ))}
            {favProjects.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => go("browse")}
                className="w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs text-neutral-300 hover:bg-neutral-900 min-w-0"
              >
                <Star className="w-3 h-3 text-amber-400 fill-current flex-shrink-0" />
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: p.color }} />
                <span className="truncate">{p.name}</span>
              </button>
            ))}
          </>
        )}

        <SectionLabel
          action={
            <button
              type="button"
              onClick={() => addPage()}
              className="p-1 rounded text-neutral-500 hover:text-white"
              aria-label="New page"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          }
        >
          Pages
        </SectionLabel>
        {rootPages.length === 0 ? (
          <button
            type="button"
            onClick={() => addPage()}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-neutral-500 hover:bg-neutral-900"
          >
            <FileText className="w-4 h-4" /> Create your first page
          </button>
        ) : (
          rootPages.map((p) => <PageNode key={p.id} page={p} depth={0} />)
        )}

        <SectionLabel>Projects</SectionLabel>
        {projects.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => go("browse")}
            className="w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs text-neutral-300 hover:bg-neutral-900 min-w-0"
          >
            {p.icon ? (
              <span className="text-sm flex-shrink-0">{p.icon}</span>
            ) : (
              <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: p.color }} />
            )}
            <span className="truncate">{p.name}</span>
          </button>
        ))}
      </div>

      {/* Account & cloud sync status */}
      <div className="flex-shrink-0 border-t border-neutral-900 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)]">
        {!cloudConfigured ? (
          <div className="flex items-center gap-2 text-[11px] text-neutral-500">
            <CloudOff className="w-4 h-4 flex-shrink-0" />
            <span>Local only: cloud sync not configured</span>
          </div>
        ) : !user ? (
          <button
            type="button"
            onClick={() => {
              setAuthOpen(true);
              onNavigate?.();
            }}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs font-semibold"
          >
            <Cloud className="w-4 h-4 flex-shrink-0" />
            <span className="truncate">Sign in to sync your data</span>
          </button>
        ) : (
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">{user.email}</p>
            <p
              className={cn(
                "text-[11px] mt-0.5 truncate",
                syncStatus === "error" ? "text-red-400" : syncStatus === "synced" ? "text-emerald-400" : "text-neutral-400"
              )}
              title={syncError || undefined}
            >
              {syncStatus === "synced" && "Synced to cloud"}
              {syncStatus === "syncing" && "Syncing..."}
              {syncStatus === "error" && (syncError ? "Sync error: " + syncError : "Sync error")}
              {syncStatus === "offline" && "Offline · syncs when back online"}
            </p>
            <div className="flex items-center gap-2 mt-2">
              <button
                type="button"
                onClick={() => void syncNow()}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-neutral-900 border border-neutral-800 text-[11px] text-neutral-300 hover:text-white"
              >
                <RefreshCw className="w-3 h-3" /> Sync now
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-neutral-900 border border-neutral-800 text-[11px] text-neutral-300 hover:text-red-400"
              >
                <LogOut className="w-3 h-3" /> Sign out
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Persistent sidebar for large screens. */
export function DesktopSidebar({
  onOpenLauncher,
  onSwitchToKickboxing,
}: {
  onOpenLauncher?: () => void;
  onSwitchToKickboxing?: () => void;
}) {
  return (
    <aside className="hidden lg:flex w-64 xl:w-72 flex-shrink-0 flex-col h-full bg-neutral-950 border-r border-neutral-900">
      <SidebarContent onOpenLauncher={onOpenLauncher} onSwitchToKickboxing={onSwitchToKickboxing} />
    </aside>
  );
}

/** Slide-in drawer for phones and tablets. */
export function MobileSidebarDrawer({
  onOpenLauncher,
  onSwitchToKickboxing,
}: {
  onOpenLauncher?: () => void;
  onSwitchToKickboxing?: () => void;
}) {
  const { sidebarOpen, setSidebarOpen } = useFlowState();
  return (
    <AnimatePresence>
      {sidebarOpen && (
        <>
          <motion.div
            key="sb-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="fixed inset-0 z-[55] bg-black/60 backdrop-blur-sm lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
          <motion.aside
            key="sb-panel"
            initial={{ x: "-100%" }}
            animate={{ x: 0 }}
            exit={{ x: "-100%" }}
            transition={{ duration: 0.38, ease: IOS_EASE }}
            className="fixed inset-y-0 left-0 z-[56] w-[82vw] max-w-xs bg-neutral-950 border-r border-neutral-800 shadow-2xl lg:hidden flex flex-col"
          >
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="absolute top-[calc(env(safe-area-inset-top,0px)+0.75rem)] right-3 p-2 rounded-full text-neutral-400 hover:bg-neutral-900 z-10"
              aria-label="Close menu"
            >
              <X className="w-4 h-4" />
            </button>
            <SidebarContent
              onNavigate={() => setSidebarOpen(false)}
              onOpenLauncher={onOpenLauncher}
              onSwitchToKickboxing={onSwitchToKickboxing}
            />
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

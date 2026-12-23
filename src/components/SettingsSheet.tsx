"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  X,
  User as UserIcon,
  Cloud,
  CloudOff,
  RefreshCw,
  LogOut,
  Send,
  Download,
  Upload,
  FileSpreadsheet,
  RotateCcw,
  Database,
  Keyboard,
  Bell,
} from "lucide-react";
import { useFlowState } from "@/context/FlowStateContext";
import { TelegramCard } from "@/components/TelegramCard";
import { PushCard } from "@/components/PushCard";
import { ChangePassword } from "@/components/ChangePassword";
import { DeleteAccount } from "@/components/DeleteAccount";
import { IOS_EASE, modalVariants } from "@/lib/animations";
import { cn } from "@/lib/utils";
import {
  useVisualViewportStyle,
  scrollFocusedIntoView,
} from "@/lib/useVisualViewport";

function downloadText(text: string, type: string, filename: string) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function SectionTitle({
  icon: Icon,
  children,
}: {
  icon: React.ElementType;
  children: React.ReactNode;
}) {
  return (
    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-2 px-1">
      <Icon className="w-3.5 h-3.5" />
      {children}
    </h3>
  );
}

const rowButton =
  "flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-neutral-800/70 border border-neutral-700/80 hover:border-neutral-600 text-xs font-medium text-white transition-colors disabled:opacity-50";

/** One place for account, phone notifications, Telegram reminders and data settings. Opens from the gear button. */
export function SettingsSheet() {
  const { settingsOpen } = useFlowState();
  return (
    <AnimatePresence>
      {settingsOpen && <SettingsPanel key="settings" />}
    </AnimatePresence>
  );
}

function SettingsPanel() {
  const {
    setSettingsOpen,
    cloudConfigured,
    user,
    syncStatus,
    syncError,
    setAuthOpen,
    signOut,
    syncNow,
    exportBackup,
    exportCsvBackup,
    importBackup,
    resetAllData,
  } = useFlowState();

  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  // Reset data asks twice: a panel that says what goes, then typing RESET.
  const [resetOpen, setResetOpen] = useState(false);
  const [resetWord, setResetWord] = useState("");
  const vvStyle = useVisualViewportStyle(true);

  const close = () => setSettingsOpen(false);

  const today = () => new Date().toISOString().split("T")[0];

  const handleImport = (e: React.FormEvent) => {
    e.preventDefault();
    if (!importText.trim()) return;
    if (
      !confirm(
        user
          ? "Replace your tasks, projects and pages with this backup?\n\nAnything that isn't in the backup is deleted from your account on every device. This can't be undone."
          : "Replace your tasks, projects and pages on this device with this backup?\n\nAnything that isn't in the backup is deleted. This can't be undone.",
      )
    ) {
      return;
    }
    if (importBackup(importText)) {
      setImportFeedback("Backup restored.");
      setImportText("");
      setTimeout(() => {
        setImportOpen(false);
        setImportFeedback(null);
      }, 1000);
    } else {
      setImportFeedback(
        "That isn't a valid FlowState backup. Check the text and try again.",
      );
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3, ease: IOS_EASE }}
      className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] sm:p-4 backdrop-blur-sm"
      style={vvStyle}
      onClick={close}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        variants={modalVariants}
        initial="hidden"
        animate="visible"
        exit="exit"
        onClick={(e) => e.stopPropagation()}
        onFocusCapture={scrollFocusedIntoView}
        className="relative w-full sm:max-w-lg max-h-full sm:max-h-[85vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-neutral-950 border border-neutral-800 shadow-2xl overflow-hidden gpu-accelerated"
      >
        {/* Header */}
        <div className="flex-shrink-0 flex items-center justify-between px-4 sm:px-5 pt-3 pb-3 border-b border-neutral-900">
          <div className="sm:hidden absolute left-1/2 -translate-x-1/2 top-1.5 w-10 h-1 rounded-full bg-neutral-700" />
          <h2 id="settings-title" className="text-lg font-bold text-white mt-1">
            Settings
          </h2>
          <button
            type="button"
            onClick={close}
            className="w-9 h-9 rounded-full bg-neutral-900 border border-neutral-800 flex items-center justify-center text-neutral-400 hover:text-white"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 space-y-6 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]">
          {/* Account */}
          <section>
            <SectionTitle icon={UserIcon}>Account</SectionTitle>
            <div className="p-3.5 rounded-2xl bg-neutral-900 border border-neutral-800">
              {!cloudConfigured ? (
                <div className="flex items-center gap-3 text-xs text-neutral-400">
                  <CloudOff className="w-4 h-4 flex-shrink-0" />
                  Local only. Cloud sync isn&apos;t set up, so your data stays
                  on this device.
                </div>
              ) : !user ? (
                <div className="space-y-3">
                  <p className="text-xs text-neutral-400">
                    Sign in to sync your tasks across devices and connect
                    Telegram.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      setAuthOpen(true);
                    }}
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-red-500 hover:bg-red-400 text-white text-xs font-semibold"
                  >
                    <Cloud className="w-3.5 h-3.5" /> Sign in
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-red-600 to-red-400 flex items-center justify-center text-white font-bold text-sm flex-shrink-0">
                      {(user.email || "?").charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">
                        {user.email}
                      </p>
                      <p
                        className={cn(
                          "text-[11px] mt-0.5 truncate",
                          syncStatus === "error"
                            ? "text-red-400"
                            : syncStatus === "synced"
                              ? "text-emerald-400"
                              : "text-neutral-400",
                        )}
                        title={syncError || undefined}
                      >
                        {syncStatus === "synced" && "Synced to cloud"}
                        {syncStatus === "syncing" && "Syncing…"}
                        {syncStatus === "error" &&
                          (syncError
                            ? "Sync error: " + syncError
                            : "Sync error")}
                        {syncStatus === "offline" && "Offline · saved on this phone, syncs when back online"}
                        {syncStatus === "off" && "Cloud sync"}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void syncNow()}
                      className={rowButton}
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Sync now
                    </button>
                    <button
                      type="button"
                      disabled={signingOut}
                      onClick={async () => {
                        setSigningOut(true);
                        try {
                          await signOut();
                          close();
                        } finally {
                          setSigningOut(false);
                        }
                      }}
                      className={cn(
                        rowButton,
                        "text-neutral-300 hover:text-red-400 hover:border-red-500/40",
                      )}
                    >
                      <LogOut className="w-3.5 h-3.5" />{" "}
                      {signingOut ? "Signing out…" : "Sign out"}
                    </button>
                  </div>
                  <ChangePassword email={user.email ?? ""} />
                  <DeleteAccount email={user.email ?? ""} onDeleted={close} />
                </div>
              )}
            </div>
          </section>

          {/* Phone notifications */}
          {cloudConfigured && (
            <section>
              <SectionTitle icon={Bell}>Phone notifications</SectionTitle>
              <PushCard />
            </section>
          )}

          {/* Telegram */}
          {cloudConfigured && (
            <section>
              <SectionTitle icon={Send}>Telegram reminders</SectionTitle>
              <TelegramCard />
              <p className="text-[11px] text-neutral-500 mt-2 px-1">
                Turn reminders on per project in Browse → edit project.
              </p>
            </section>
          )}

          {/* Data */}
          <section>
            <SectionTitle icon={Database}>Data & backup</SectionTitle>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadText(
                    exportBackup(),
                    "application/json",
                    `flowstate-backup-${today()}.json`,
                  )
                }
                className={rowButton}
              >
                <Download className="w-3.5 h-3.5 text-red-500" /> Export JSON
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadText(
                    exportCsvBackup(),
                    "text/csv;charset=utf-8;",
                    `flowstate-tasks-${today()}.csv`,
                  )
                }
                className={rowButton}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />{" "}
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportOpen((v) => !v);
                  setImportFeedback(null);
                }}
                className={cn(rowButton, importOpen && "border-blue-500/60")}
              >
                <Upload className="w-3.5 h-3.5 text-blue-400" /> Import JSON
              </button>
              <button
                type="button"
                onClick={() => {
                  setResetOpen((v) => !v);
                  setResetWord("");
                }}
                className={cn(
                  rowButton,
                  "text-neutral-400 hover:text-red-400 hover:border-red-500/40",
                  resetOpen && "border-red-500/60 text-red-400",
                )}
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset data
              </button>
            </div>

            {resetOpen && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (resetWord.trim().toUpperCase() !== "RESET") return;
                  resetAllData();
                  setResetOpen(false);
                  setResetWord("");
                }}
                className="mt-3 space-y-2 p-3 rounded-xl bg-red-500/5 border border-red-500/30"
              >
                <p className="text-xs font-semibold text-red-400">Delete all your tasks for good?</p>
                <p className="text-[11px] leading-snug text-neutral-400">
                  This deletes every task, project, page and task history
                  {user ? " from your account, on every phone and computer you're signed in on" : " on this device"}.
                  Kickboxing, games, books and links stay. It can&apos;t be undone, so use Export JSON first to keep a copy.
                </p>
                <input
                  value={resetWord}
                  onChange={(e) => setResetWord(e.target.value)}
                  placeholder="Type RESET to confirm"
                  aria-label="Type RESET to confirm"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  className="w-full bg-neutral-950/70 border border-neutral-800 rounded-xl px-3 py-2.5 text-base sm:text-xs text-white placeholder-neutral-500 outline-none focus:border-red-500"
                />
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setResetOpen(false);
                      setResetWord("");
                    }}
                    className="py-2.5 rounded-xl bg-neutral-800/70 border border-neutral-700/80 text-xs font-medium text-neutral-300 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={resetWord.trim().toUpperCase() !== "RESET"}
                    className="py-2.5 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-xs font-semibold text-white"
                  >
                    Delete everything
                  </button>
                </div>
              </form>
            )}

            {importOpen && (
              <form onSubmit={handleImport} className="mt-3 space-y-2">
                <textarea
                  rows={5}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="Paste your exported JSON here…"
                  name="import-json"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  className="w-full bg-neutral-900 border border-neutral-700 rounded-xl p-3 text-base sm:text-xs text-white placeholder-neutral-500 font-mono outline-none focus:border-blue-500"
                />
                {importFeedback && (
                  <p className="text-xs font-medium text-amber-400">
                    {importFeedback}
                  </p>
                )}
                <p className="text-[11px] leading-snug text-neutral-500">
                  Restoring replaces your tasks, projects and pages with the ones in the backup. Anything not in it is
                  deleted{user ? " on every device you're signed in on" : ""}.
                </p>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs text-white font-semibold"
                >
                  Restore backup
                </button>
              </form>
            )}
          </section>

          {/* Shortcuts (keyboard devices) */}
          <section className="hidden lg:block">
            <SectionTitle icon={Keyboard}>Keyboard shortcuts</SectionTitle>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 p-3.5 rounded-2xl bg-neutral-900 border border-neutral-800 text-xs text-neutral-400">
              {[
                ["Ctrl K", "Search"],
                ["N", "New task"],
                ["1–4", "Switch tabs"],
                ["Esc", "Close"],
              ].map(([k, label]) => (
                <div
                  key={k}
                  className="flex items-center justify-between gap-2"
                >
                  <span>{label}</span>
                  <kbd className="px-1.5 py-0.5 rounded bg-neutral-800 text-[10px] font-mono text-neutral-300">
                    {k}
                  </kbd>
                </div>
              ))}
            </div>
          </section>
        </div>
      </motion.div>
    </motion.div>
  );
}

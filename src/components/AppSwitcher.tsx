"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Activity, Check, ChevronDown, LayoutGrid, Users } from "lucide-react";
import { useAccess } from "@/context/AccessContext";
import { Portal } from "@/components/Portal";
import { SUB_APPS, getSubApp, type AppView, type SubApp } from "@/lib/subApps";
import { IOS_EASE } from "@/lib/animations";
import { cn } from "@/lib/utils";

interface AppSwitcherProps {
  current: SubApp;
  onSelect: (view: AppView) => void;
  className?: string;
}

const MENU_WIDTH = 256;

/**
 * The menu in the top-right corner that picks which part of Flow State is on screen.
 * The list is portalled to <body> with a fixed position, so no header, animation or
 * scroll area can clip it or paint over it.
 */
export function AppSwitcher({ current, onSelect, className }: AppSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; right: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const active = getSubApp(current);
  const ActiveIcon = active.icon;
  // Only the apps this account may use; the admin also gets the Users screen.
  const { canUse, isAdmin } = useAccess();
  const menuApps = SUB_APPS.filter((app) => canUse(app.id));

  const place = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPosition({
      top: rect.bottom + 8,
      right: Math.max(8, window.innerWidth - rect.right),
    });
  }, []);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    place();
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", place);
    };
  }, [open, place]);

  const choose = (view: AppView) => {
    setOpen(false);
    if (view !== current) onSelect(view);
  };

  return (
    <>
      <motion.button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        whileTap={{ scale: 0.95 }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Switch app (now ${active.label})`}
        title="Switch app"
        className={cn(
          "flex items-center gap-1.5 h-9 pl-1 pr-2 rounded-full bg-neutral-900/90 border border-neutral-800/90 glass text-neutral-200 hover:text-white hover:border-neutral-700 transition-colors flex-shrink-0",
          className
        )}
      >
        <span
          className={cn(
            "w-7 h-7 rounded-full bg-gradient-to-br flex items-center justify-center flex-shrink-0",
            active.tile
          )}
        >
          <ActiveIcon className={cn("w-3.5 h-3.5 text-white stroke-[2.4]", active.filledIcon && "fill-current")} />
        </span>
        <span className="hidden sm:inline text-xs font-semibold max-w-[8rem] truncate">{active.label}</span>
        <ChevronDown className={cn("w-3.5 h-3.5 text-neutral-400 transition-transform", open && "rotate-180")} />
      </motion.button>

      <Portal>
        <AnimatePresence>
          {open && position && (
            // Tap anywhere else to close
            <div key="backdrop" className="fixed inset-0 z-[60]" onClick={() => setOpen(false)} aria-hidden="true" />
          )}
          {open && position && (
              <motion.div
                key="menu"
                role="menu"
                aria-label="Switch app"
                initial={{ opacity: 0, y: -6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.97 }}
                transition={{ duration: 0.16, ease: IOS_EASE }}
                style={{ top: position.top, right: position.right, width: MENU_WIDTH }}
                className="fixed z-[61] origin-top-right max-w-[calc(100vw-16px)] p-1.5 rounded-2xl bg-neutral-900 border border-neutral-800 shadow-2xl shadow-black/60"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => choose("home")}
                  className="w-full flex items-center gap-2.5 px-2 py-2 rounded-xl text-left transition-colors hover:bg-neutral-800/60"
                >
                  <span className="w-8 h-8 rounded-lg bg-neutral-800 border border-neutral-700 flex items-center justify-center flex-shrink-0">
                    <LayoutGrid className="w-4 h-4 text-neutral-200" />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-xs font-bold text-white truncate">All apps</span>
                    <span className="block text-[10px] text-neutral-400 truncate">Back to the home screen</span>
                  </span>
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => choose("users")}
                    className="w-full flex items-center gap-2.5 px-2 py-2 rounded-xl text-left transition-colors hover:bg-neutral-800/60"
                  >
                    <span className="w-8 h-8 rounded-lg bg-neutral-800 border border-neutral-700 flex items-center justify-center flex-shrink-0">
                      <Users className="w-4 h-4 text-neutral-200" />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs font-bold text-white truncate">Users</span>
                      <span className="block text-[10px] text-neutral-400 truncate">Choose who can use which apps</span>
                    </span>
                  </button>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => choose("automations")}
                    className="w-full flex items-center gap-2.5 px-2 py-2 rounded-xl text-left transition-colors hover:bg-neutral-800/60"
                  >
                    <span className="w-8 h-8 rounded-lg bg-neutral-800 border border-neutral-700 flex items-center justify-center flex-shrink-0">
                      <Activity className="w-4 h-4 text-neutral-200" />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs font-bold text-white truncate">Automations</span>
                      <span className="block text-[10px] text-neutral-400 truncate">How the automated jobs ran</span>
                    </span>
                  </button>
                )}
                <div className="my-1 h-px bg-neutral-800" />
                <p className="px-2.5 pt-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                  Go to
                </p>
                {menuApps.map((app) => {
                  const Icon = app.icon;
                  const selected = app.id === current;
                  return (
                    <button
                      key={app.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => choose(app.id)}
                      className={cn(
                        "w-full flex items-center gap-2.5 px-2 py-2 rounded-xl text-left transition-colors",
                        selected ? "bg-neutral-800" : "hover:bg-neutral-800/60"
                      )}
                    >
                      <span
                        className={cn(
                          "w-8 h-8 rounded-lg bg-gradient-to-br flex items-center justify-center flex-shrink-0",
                          app.tile
                        )}
                      >
                        <Icon className={cn("w-4 h-4 text-white stroke-[2.2]", app.filledIcon && "fill-current")} />
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-xs font-bold text-white truncate">{app.label}</span>
                        <span className="block text-[10px] text-neutral-400 truncate">{app.description}</span>
                      </span>
                      {selected && <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />}
                    </button>
                  );
                })}
              </motion.div>
          )}
        </AnimatePresence>
      </Portal>
    </>
  );
}

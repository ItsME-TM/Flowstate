"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { ArrowDownUp, ArrowLeft, Loader2, RefreshCw, Search, ShieldCheck, Users, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { SHAREABLE_APPS, isSubApp, type AppView, type SubApp } from "@/lib/subApps";
import { IOS_EASE } from "@/lib/animations";
import { cn } from "@/lib/utils";

/**
 * The admin's screen: every account and the apps it may use. Each switch saves straight away;
 * the database (public.app_access) only lets the admin change it, and only the list of apps.
 */

interface AccessRow {
  user_id: string;
  email: string | null;
  role: "admin" | "user";
  apps: SubApp[];
  created_at: string;
}

/** Which accounts the list shows: everyone, admins, accounts with no apps, or accounts with one app. */
type AccessFilter = "all" | "admin" | "none" | SubApp;

const FILTERS: { id: AccessFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "admin", label: "Admins" },
  { id: "none", label: "No apps" },
  ...SHAREABLE_APPS.map((app) => ({ id: app.id as AccessFilter, label: app.label })),
];

function matchesFilter(row: AccessRow, filter: AccessFilter): boolean {
  if (filter === "all") return true;
  if (filter === "admin") return row.role === "admin";
  // The admin can use every app, so it counts for each app but never for "No apps".
  if (filter === "none") return row.role !== "admin" && row.apps.length === 0;
  return row.role === "admin" || row.apps.includes(filter);
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return (error as { message?: string } | null)?.message || "Something went wrong";
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function UsersAdmin({ onSwitchApp, tabs }: { onSwitchApp: (view: AppView) => void; tabs?: React.ReactNode }) {
  const [rows, setRows] = useState<AccessRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // "userId:app" while that switch is saving
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<AccessFilter>("all");
  const [newestFirst, setNewestFirst] = useState(false);

  const shown = useMemo(() => {
    if (!rows) return null;
    const needle = query.trim().toLowerCase();
    const list = rows.filter(
      (row) => matchesFilter(row, filter) && (!needle || (row.email ?? "").toLowerCase().includes(needle))
    );
    return newestFirst ? [...list].reverse() : list;
  }, [rows, query, filter, newestFirst]);

  const filtering = query.trim() !== "" || filter !== "all";

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const { data, error: loadError } = await supabase
      .from("app_access")
      .select("user_id,email,role,apps,created_at")
      .order("created_at", { ascending: true });
    setLoading(false);
    if (loadError) {
      setError(`Couldn't load the accounts: ${getErrorMessage(loadError)}`);
      return;
    }
    setError(null);
    setRows(
      (data ?? []).map((row): AccessRow => ({
        ...row,
        role: row.role === "admin" ? "admin" : "user",
        apps: (Array.isArray(row.apps) ? row.apps : []).filter(isSubApp),
      }))
    );
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const toggle = async (row: AccessRow, app: SubApp) => {
    if (!supabase || row.role === "admin") return;
    const key = `${row.user_id}:${app}`;
    if (saving.has(key)) return;
    const had = row.apps.includes(app);
    // Keep the menu order (Tasks, Kickboxing, Games, Books, Songs, Links).
    const nextApps = SHAREABLE_APPS.map((a) => a.id).filter((id) => (id === app ? !had : row.apps.includes(id)));

    const setApps = (apps: SubApp[]) =>
      setRows((current) => current?.map((r) => (r.user_id === row.user_id ? { ...r, apps } : r)) ?? current);

    setApps(nextApps);
    setSaving((current) => new Set(current).add(key));
    const { data, error: saveError } = await supabase
      .from("app_access")
      .update({ apps: nextApps })
      .eq("user_id", row.user_id)
      .select("apps")
      .maybeSingle();
    setSaving((current) => {
      const next = new Set(current);
      next.delete(key);
      return next;
    });
    if (saveError || !data) {
      setApps(row.apps);
      setError(`Couldn't save the change for ${row.email ?? "this account"}: ${saveError ? getErrorMessage(saveError) : "not allowed"}`);
      return;
    }
    setError(null);
    setApps((Array.isArray(data.apps) ? data.apps : []).filter(isSubApp));
  };

  return (
    <div className="fixed inset-0 w-full bg-neutral-950 text-white flex flex-col overflow-y-auto overscroll-y-contain">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(14,165,233,0.10),transparent_55%)]" />
      <div className="relative w-full max-w-2xl mx-auto px-4 sm:px-6 pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-[calc(env(safe-area-inset-bottom,0px)+2rem)]">
        <header className="flex items-center gap-3 mb-5">
          <button
            type="button"
            onClick={() => onSwitchApp("home")}
            aria-label="Back to all apps"
            className="w-9 h-9 rounded-full bg-neutral-900 border border-neutral-800 flex items-center justify-center text-neutral-300 hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 via-blue-500 to-indigo-600 flex items-center justify-center">
            {tabs ? <ShieldCheck className="w-4.5 h-4.5 text-white" /> : <Users className="w-4.5 h-4.5 text-white" />}
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-extrabold tracking-tight">{tabs ? "Admin" : "Users"}</h1>
            <p className="text-[11px] text-neutral-400">Choose which apps each account can use</p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Refresh"
            className="w-9 h-9 rounded-full bg-neutral-900 border border-neutral-800 flex items-center justify-center text-neutral-300 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} />
          </button>
        </header>
        {tabs}

        {error && (
          <p className="mb-4 px-4 py-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">{error}</p>
        )}

        {rows !== null && (
          <div className="mb-4 space-y-3">
            <div className="flex items-center gap-2">
              <label className="flex-1 min-w-0 flex items-center gap-2 h-10 px-3 rounded-2xl bg-neutral-900 border border-neutral-800 focus-within:border-sky-500/60">
                <Search className="w-4 h-4 text-neutral-500 flex-shrink-0" />
                <input
                  type="search"
                  inputMode="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by email"
                  aria-label="Search accounts by email"
                  className="flex-1 min-w-0 bg-transparent text-base sm:text-sm text-white placeholder:text-neutral-500 outline-none [&::-webkit-search-cancel-button]:hidden"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                    className="w-6 h-6 rounded-full flex items-center justify-center text-neutral-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </label>
              <button
                type="button"
                onClick={() => setNewestFirst((v) => !v)}
                aria-label={newestFirst ? "Showing newest first, tap for oldest first" : "Showing oldest first, tap for newest first"}
                className="h-10 px-3 rounded-2xl bg-neutral-900 border border-neutral-800 flex items-center gap-1.5 text-xs font-semibold text-neutral-300 hover:text-white flex-shrink-0"
              >
                <ArrowDownUp className="w-3.5 h-3.5" />
                {newestFirst ? "Newest" : "Oldest"}
              </button>
            </div>

            <div className="flex gap-2 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {FILTERS.map((f) => {
                const active = filter === f.id;
                const count = rows.filter((row) => matchesFilter(row, f.id)).length;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilter(f.id)}
                    aria-pressed={active}
                    className={cn(
                      "flex-shrink-0 h-8 px-3 rounded-full border text-xs font-semibold transition-colors",
                      active
                        ? "bg-sky-500/20 border-sky-500/50 text-sky-200"
                        : "bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white"
                    )}
                  >
                    {f.label} <span className={active ? "text-sky-300/80" : "text-neutral-600"}>{count}</span>
                  </button>
                );
              })}
            </div>

            {filtering && shown && (
              <p className="text-[11px] text-neutral-500">
                Showing {shown.length} of {rows.length} accounts
              </p>
            )}
          </div>
        )}

        {shown === null ? (
          <div className="flex justify-center py-16">
            <Loader2 className="w-5 h-5 text-neutral-500 animate-spin" aria-label="Loading accounts" />
          </div>
        ) : (
          <div className="space-y-3">
            {shown.length === 0 && (
              <div className="py-12 text-center">
                <p className="text-sm text-neutral-400">No accounts match.</p>
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setFilter("all");
                  }}
                  className="mt-3 text-xs font-semibold text-sky-300 hover:text-sky-200"
                >
                  Clear search and filters
                </button>
              </div>
            )}
            {shown.map((row) => (
              <motion.div
                key={row.user_id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, ease: IOS_EASE }}
                className="p-4 rounded-3xl bg-neutral-900/75 border border-neutral-800"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white truncate select-text">{row.email ?? "No email"}</p>
                    <p className="text-[11px] text-neutral-500">Joined {formatDate(row.created_at)}</p>
                  </div>
                  {row.role === "admin" && (
                    <span className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-500/30 text-[11px] font-semibold text-sky-300 flex-shrink-0">
                      <ShieldCheck className="w-3.5 h-3.5" /> Admin
                    </span>
                  )}
                </div>

                {row.role === "admin" ? (
                  <p className="mt-3 text-xs text-neutral-400">Can use every app.</p>
                ) : (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {SHAREABLE_APPS.map((app) => {
                      const Icon = app.icon;
                      const on = row.apps.includes(app.id);
                      const busy = saving.has(`${row.user_id}:${app.id}`);
                      return (
                        <button
                          key={app.id}
                          type="button"
                          role="switch"
                          aria-checked={on}
                          aria-label={`${app.label} for ${row.email ?? "this account"}`}
                          onClick={() => void toggle(row, app.id)}
                          disabled={busy}
                          className={cn(
                            "flex items-center gap-2 p-2 rounded-2xl border text-left transition-colors",
                            on ? "bg-neutral-800/80 border-neutral-700" : "bg-neutral-950/60 border-neutral-800"
                          )}
                        >
                          <span
                            className={cn(
                              "w-7 h-7 rounded-lg bg-gradient-to-br flex items-center justify-center flex-shrink-0 transition-opacity",
                              app.tile,
                              !on && "opacity-30"
                            )}
                          >
                            <Icon className={cn("w-3.5 h-3.5 text-white", app.filledIcon && "fill-current")} />
                          </span>
                          <span className={cn("flex-1 min-w-0 text-xs font-semibold truncate", on ? "text-white" : "text-neutral-500")}>
                            {app.label}
                          </span>
                          <span
                            className={cn(
                              "relative w-8 h-5 rounded-full flex-shrink-0 transition-colors",
                              on ? "bg-emerald-500" : "bg-neutral-700",
                              busy && "opacity-60"
                            )}
                          >
                            <span
                              className={cn(
                                "absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all",
                                on ? "left-3.5" : "left-0.5"
                              )}
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            ))}
          </div>
        )}

        <p className="mt-6 text-center text-[11px] text-neutral-600">
          New sign-ups get Tasks, Game Tracker, Book Collection and Links, and can ask for the others in Requests. A change shows on that person&apos;s phone the next time they open Flow State.
          Switching an app off hides its data; nothing is deleted.
        </p>
      </div>
    </div>
  );
}

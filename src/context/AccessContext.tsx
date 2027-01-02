"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { SHAREABLE_APPS, SUB_APPS, isSubApp, type SubApp } from "@/lib/subApps";
import { STARTER_APPS } from "@/lib/appRequests";

/**
 * Which apps this account may use (public.app_access, see "App access" in supabase/schema.sql).
 * The admin can use every app and picks the apps of everyone else in Admin > Users.
 * The database enforces it; this only decides what the app shows.
 *
 * The last answer is kept on the device, so the home screen shows the right apps straight away and
 * offline. New accounts and devices that have never asked yet get the starter apps, like a new
 * sign-up (Tasks, Game Tracker, Book Collection and Links; see supabase/app_requests.sql).
 */

export type AccessRole = "admin" | "user";

export interface AppAccess {
  role: AccessRole;
  apps: SubApp[];
}

interface AccessContextValue {
  /** False until the first answer (or a saved one) is known. */
  ready: boolean;
  isAdmin: boolean;
  /** Apps this account may open, in menu order. */
  apps: SubApp[];
  canUse: (app: SubApp) => boolean;
  /** Ask the server again (e.g. after the admin changed something). */
  refresh: () => Promise<void>;
}

const ALL_APPS: SubApp[] = SUB_APPS.map((app) => app.id);
// Admin-only apps (Master Drive) are never given to anyone else, whatever app_access says.
const SHAREABLE: SubApp[] = SHAREABLE_APPS.map((app) => app.id);
const DEFAULT_ACCESS: AppAccess = { role: "user", apps: [...STARTER_APPS] };
// No accounts at all (device-only): admin-only apps need the cloud, so they stay hidden.
const FULL_ACCESS: AppAccess = { role: "user", apps: SHAREABLE };

const CACHE_PREFIX = "flowstate_app_access_v1:";
// Used in offline mode, where nobody is signed in: the last account's apps on this device.
const LAST_KEY = "flowstate_app_access_last_v1";

function normalize(row: { role?: unknown; apps?: unknown } | null | undefined): AppAccess {
  const role: AccessRole = row?.role === "admin" ? "admin" : "user";
  if (role === "admin") return { role, apps: ALL_APPS };
  const raw = row?.apps;
  const list = Array.isArray(raw) ? raw.filter(isSubApp) : [];
  return { role, apps: SHAREABLE.filter((app) => list.includes(app)) };
}

function readCache(key: string): AppAccess | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? normalize(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeCache(userId: string, access: AppAccess) {
  try {
    const json = JSON.stringify(access);
    localStorage.setItem(CACHE_PREFIX + userId, json);
    localStorage.setItem(LAST_KEY, json);
  } catch {
    /* storage full or blocked: not critical */
  }
}

const AccessContext = createContext<AccessContextValue | undefined>(undefined);

export function AccessProvider({ children }: { children: React.ReactNode }) {
  const { cloudConfigured, user, sessionLive } = useAuth();
  const userId = user?.id ?? null;

  // undefined = not known yet
  const [fetched, setFetched] = useState<AppAccess | undefined>(undefined);
  const [cached, setCached] = useState<AppAccess | null | undefined>(undefined);

  // Saved answer for this account (or the last account, when offline).
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setCached(readCache(userId ? CACHE_PREFIX + userId : LAST_KEY));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [userId]);

  const refresh = useCallback(async () => {
    // Offline on a saved account (token not refreshed yet): keep the saved answer.
    if (!userId || !supabase || !sessionLive) return;
    const { data, error } = await supabase
      .from("app_access")
      .select("role,apps")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) {
      console.error("Could not load app access:", error);
      // Keep the saved answer; with none, fall back to what a new account gets.
      setFetched((current) => current ?? readCache(CACHE_PREFIX + userId) ?? DEFAULT_ACCESS);
      return;
    }
    // No row means the admin hasn't set this account up: no apps.
    const next = data ? normalize(data) : { role: "user" as const, apps: [] };
    writeCache(userId, next);
    setFetched(next);
  }, [userId, sessionLive]);

  useEffect(() => {
    if (!userId) return;
    const timer = window.setTimeout(() => void refresh(), 0);
    // Pick up the admin's changes when the app comes back to the front.
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [userId, refresh]);

  const value = useMemo<AccessContextValue>(() => {
    let access: AppAccess | null;
    if (!cloudConfigured) access = FULL_ACCESS; // no accounts at all: a device-only app
    else if (!userId) access = cached === undefined ? null : cached ?? DEFAULT_ACCESS;
    else access = fetched ?? (cached === undefined ? null : cached);

    const apps = access?.apps ?? [];
    return {
      ready: access !== null,
      isAdmin: access?.role === "admin" && !!userId,
      apps,
      canUse: (app: SubApp) => apps.includes(app),
      refresh,
    };
  }, [cloudConfigured, userId, cached, fetched, refresh]);

  return <AccessContext.Provider value={value}>{children}</AccessContext.Provider>;
}

export function useAccess(): AccessContextValue {
  const ctx = useContext(AccessContext);
  if (!ctx) throw new Error("useAccess must be used inside AccessProvider");
  return ctx;
}

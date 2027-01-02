"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { normalizeRequests, requestErrorMessage, type AppRequest, type RequestableApp } from "@/lib/appRequests";

const COLUMNS = "id,user_id,email,app,status,created_at,decided_at";

/** Ask again when the app comes back to the front (the admin may have answered meanwhile). */
function useRefreshOnFocus(refresh: () => void, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(refresh, 0);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [refresh, enabled]);
}

/** This account's own requests, and a way to ask for an app. */
export function useMyAppRequests(enabled: boolean) {
  const { user, sessionLive } = useAuth();
  const userId = user?.id ?? null;
  const [requests, setRequests] = useState<AppRequest[]>([]);
  // The app whose request is being sent, and the last error.
  const [asking, setAsking] = useState<RequestableApp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const live = enabled && !!userId && !!supabase && sessionLive;

  const refresh = useCallback(async () => {
    if (!live || !supabase || !userId) return;
    const { data, error: loadError } = await supabase
      .from("app_access_requests")
      .select(COLUMNS)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);
    // Not set up in the database yet, or offline: show the tiles as not asked.
    if (!loadError) setRequests(normalizeRequests(data));
  }, [live, userId]);

  useRefreshOnFocus(() => void refresh(), live);

  const ask = useCallback(
    async (app: RequestableApp) => {
      if (!supabase || !live) {
        setError("Sign in and go online to ask for an app.");
        return;
      }
      setAsking(app);
      setError(null);
      const { error: askError } = await supabase.rpc("request_app", { p_app: app });
      setAsking(null);
      if (askError) setError(requestErrorMessage(askError));
      await refresh();
    },
    [live, refresh]
  );

  return { requests, ask, asking, error, refresh };
}

/** The admin's view: every request, and approve or reject. */
export function useAllAppRequests(enabled: boolean) {
  const { sessionLive } = useAuth();
  const [requests, setRequests] = useState<AppRequest[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Request ids being answered.
  const [deciding, setDeciding] = useState<Set<string>>(new Set());
  const live = enabled && !!supabase && sessionLive;

  const refresh = useCallback(async () => {
    if (!live || !supabase) return;
    setLoading(true);
    const { data, error: loadError } = await supabase
      .from("app_access_requests")
      .select(COLUMNS)
      .order("created_at", { ascending: false })
      .limit(200);
    setLoading(false);
    if (loadError) {
      setError(requestErrorMessage(loadError.code === "42P01" ? { code: "PGRST202" } : loadError));
      setRequests((current) => current ?? []);
      return;
    }
    setError(null);
    setRequests(normalizeRequests(data));
  }, [live]);

  useRefreshOnFocus(() => void refresh(), live);

  const decide = useCallback(
    async (request: AppRequest, approve: boolean) => {
      if (!supabase || !live) return false;
      setDeciding((current) => new Set(current).add(request.id));
      const { error: decideError } = await supabase.rpc("decide_app_request", {
        p_request: request.id,
        p_approve: approve,
      });
      setDeciding((current) => {
        const next = new Set(current);
        next.delete(request.id);
        return next;
      });
      if (decideError) setError(requestErrorMessage(decideError));
      else setError(null);
      await refresh();
      return !decideError;
    },
    [live, refresh]
  );

  return { requests, loading, error, deciding, decide, refresh };
}

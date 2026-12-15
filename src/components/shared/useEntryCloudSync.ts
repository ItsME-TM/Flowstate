"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { mergeEntries, type RowSync, type SyncedEntry } from "@/lib/rowSync";

// Same delay the task and Dojo sync use: batches quick edits into one upload.
const PUSH_DELAY_MS = 1200;

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  const message = (error as { message?: string } | null)?.message;
  return message || "Cloud sync failed";
}

/**
 * Keeps a simple list (games, books) in sync with Supabase while signed in. Local storage stays
 * the instant cache. `label` only names the list in console errors.
 */
export function useEntryCloudSync<T extends SyncedEntry>(
  sync: RowSync<T>,
  label: string,
  entries: T[],
  setEntries: React.Dispatch<React.SetStateAction<T[]>>,
  isLoaded: boolean
) {
  const { user, registerSignOutHandler } = useAuth();
  const userId = user?.id ?? null;
  const [syncedUserId, setSyncedUserId] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const entriesRef = useRef(entries);
  const hasPendingPush = useRef(false);
  useEffect(() => {
    entriesRef.current = entries;
  });

  // Download once after sign-in (or when the list opens) and merge into the local list.
  useEffect(() => {
    if (!isLoaded || !userId) return;
    let cancelled = false;
    sync.reset();
    (async () => {
      try {
        const remote = await sync.pull();
        if (cancelled) return;
        setEntries((local) => mergeEntries(local, remote));
        setSyncError(null);
        setSyncedUserId(userId);
      } catch (error) {
        console.error(`${label} cloud load failed:`, error);
        if (!cancelled) setSyncError(getErrorMessage(error));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoaded, userId, setEntries, sync, label]);

  const isCloudReady = userId !== null && syncedUserId === userId;

  // Upload shortly after every change.
  useEffect(() => {
    if (!isCloudReady || !userId) return;
    hasPendingPush.current = true;
    const timer = window.setTimeout(() => {
      hasPendingPush.current = false;
      sync.push(entries, userId)
        .then(() => setSyncError(null))
        .catch((error) => {
          console.error(`${label} cloud push failed:`, error);
          hasPendingPush.current = true;
          setSyncError(getErrorMessage(error));
        });
    }, PUSH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [entries, isCloudReady, userId, sync, label]);

  // Don't lose a just-added entry when the tab is hidden or the list is closed.
  useEffect(() => {
    if (!isCloudReady || !userId) return;
    const flush = () => {
      if (!hasPendingPush.current) return;
      hasPendingPush.current = false;
      sync.push(entriesRef.current, userId).catch((error) => {
        console.error(`${label} cloud push failed:`, error);
        hasPendingPush.current = true;
      });
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      flush();
    };
  }, [isCloudReady, userId, sync, label]);

  // Upload unsaved changes before the account signs out.
  useEffect(() => {
    if (!isCloudReady || !userId) return;
    return registerSignOutHandler(async () => {
      if (!hasPendingPush.current) return;
      hasPendingPush.current = false;
      await sync.push(entriesRef.current, userId);
    });
  }, [isCloudReady, userId, registerSignOutHandler, sync]);

  return { isSignedIn: userId !== null, isCloudReady, syncError };
}

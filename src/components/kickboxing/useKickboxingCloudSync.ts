"use client";

import { useEffect, useRef, useState } from "react";
import type { KickboxingProgress } from "@/types/kickboxing";
import { useAuth } from "@/context/AuthContext";
import { isOnlineNow, useReconnectTick } from "@/lib/useOnline";
import {
  mergeKickboxingProgress,
  pullKickboxingProgress,
  pushKickboxingProgress,
  resetKickboxingSyncState,
} from "@/lib/kickboxingSync";

// Same delay the task sync uses: batches quick changes into one upload.
const PUSH_DELAY_MS = 1200;

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  const message = (error as { message?: string } | null)?.message;
  return message || "Cloud sync failed";
}

/**
 * Keeps the Dojo's progress in sync with Supabase while the user is signed in.
 * Local storage stays the instant cache; this downloads + merges once, then uploads changes.
 */
export function useKickboxingCloudSync(
  progress: KickboxingProgress,
  setProgress: React.Dispatch<React.SetStateAction<KickboxingProgress>>,
  isLoaded: boolean
) {
  const { user, sessionLive, registerSignOutHandler } = useAuth();
  // Only sync with a live session (not a saved one waiting for its token to refresh offline).
  const userId = sessionLive ? user?.id ?? null : null;
  // Goes up when the connection comes back, so a download that failed offline runs again.
  const reconnectTick = useReconnectTick();
  const [syncedUserId, setSyncedUserId] = useState<string | null>(null);
  const syncedUserIdRef = useRef<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const progressRef = useRef(progress);
  const hasPendingPush = useRef(false);
  useEffect(() => {
    progressRef.current = progress;
    syncedUserIdRef.current = syncedUserId;
  });

  // Download once after sign-in (or when the Dojo opens) and merge into local progress.
  useEffect(() => {
    if (!isLoaded || !userId) return;
    if (syncedUserIdRef.current === userId) return; // already synced; uploads retry on reconnect
    if (!isOnlineNow()) return;
    let cancelled = false;
    resetKickboxingSyncState();

    (async () => {
      try {
        const remote = await pullKickboxingProgress();
        if (cancelled) return;
        if (remote) setProgress((local) => mergeKickboxingProgress(local, remote));
        setSyncError(null);
        setSyncedUserId(userId);
      } catch (error) {
        console.error("Kickboxing cloud load failed:", error);
        if (!cancelled && isOnlineNow()) setSyncError(getErrorMessage(error));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isLoaded, userId, setProgress, reconnectTick]);

  const isCloudReady = userId !== null && syncedUserId === userId;

  // Upload shortly after every change.
  useEffect(() => {
    if (!isCloudReady || !userId) return;
    hasPendingPush.current = true;
    const timer = window.setTimeout(() => {
      hasPendingPush.current = false;
      pushKickboxingProgress(progress, userId)
        .then(() => setSyncError(null))
        .catch((error) => {
          console.error("Kickboxing cloud push failed:", error);
          hasPendingPush.current = true;
          if (isOnlineNow()) setSyncError(getErrorMessage(error));
        });
    }, PUSH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [progress, isCloudReady, userId]);

  // Don't lose a just-finished workout when the tab is hidden or the Dojo is closed.
  useEffect(() => {
    if (!isCloudReady || !userId) return;
    const flushPendingPush = () => {
      if (!hasPendingPush.current) return;
      hasPendingPush.current = false;
      pushKickboxingProgress(progressRef.current, userId).catch((error) => {
        console.error("Kickboxing cloud push failed:", error);
        hasPendingPush.current = true;
      });
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushPendingPush();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      flushPendingPush();
    };
  }, [isCloudReady, userId]);

  // Back online: upload workouts logged offline.
  const handledReconnect = useRef(reconnectTick);
  useEffect(() => {
    if (reconnectTick === handledReconnect.current) return;
    handledReconnect.current = reconnectTick;
    if (!isCloudReady || !userId || !hasPendingPush.current || !isOnlineNow()) return;
    hasPendingPush.current = false;
    pushKickboxingProgress(progressRef.current, userId)
      .then(() => setSyncError(null))
      .catch((error) => {
        console.error("Kickboxing cloud push failed:", error);
        hasPendingPush.current = true;
      });
  }, [reconnectTick, isCloudReady, userId]);

  // Upload a just-finished workout before the account signs out.
  useEffect(() => {
    if (!isCloudReady || !userId) return;
    return registerSignOutHandler({
      upload: async () => {
        if (!hasPendingPush.current) return;
        await pushKickboxingProgress(progressRef.current, userId);
        hasPendingPush.current = false;
      },
    });
  }, [isCloudReady, userId, registerSignOutHandler]);

  return { isSignedIn: userId !== null, isCloudReady, syncError };
}

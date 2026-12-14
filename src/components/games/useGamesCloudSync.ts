"use client";

import { useEffect, useRef, useState } from "react";
import type { GameEntry } from "@/types/games";
import { useAuth } from "@/context/AuthContext";
import { mergeGames, pullGames, pushGames, resetGamesSyncState } from "@/lib/gamesSync";

// Same delay the task and Dojo sync use: batches quick edits into one upload.
const PUSH_DELAY_MS = 1200;

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  const message = (error as { message?: string } | null)?.message;
  return message || "Cloud sync failed";
}

/** Keeps the game list in sync with Supabase while signed in. Local storage stays the instant cache. */
export function useGamesCloudSync(
  games: GameEntry[],
  setGames: React.Dispatch<React.SetStateAction<GameEntry[]>>,
  isLoaded: boolean
) {
  const { user, registerSignOutHandler } = useAuth();
  const userId = user?.id ?? null;
  const [syncedUserId, setSyncedUserId] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const gamesRef = useRef(games);
  const hasPendingPush = useRef(false);
  useEffect(() => {
    gamesRef.current = games;
  });

  // Download once after sign-in (or when the tracker opens) and merge into the local list.
  useEffect(() => {
    if (!isLoaded || !userId) return;
    let cancelled = false;
    resetGamesSyncState();
    (async () => {
      try {
        const remote = await pullGames();
        if (cancelled) return;
        setGames((local) => mergeGames(local, remote));
        setSyncError(null);
        setSyncedUserId(userId);
      } catch (error) {
        console.error("Games cloud load failed:", error);
        if (!cancelled) setSyncError(getErrorMessage(error));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoaded, userId, setGames]);

  const isCloudReady = userId !== null && syncedUserId === userId;

  // Upload shortly after every change.
  useEffect(() => {
    if (!isCloudReady || !userId) return;
    hasPendingPush.current = true;
    const timer = window.setTimeout(() => {
      hasPendingPush.current = false;
      pushGames(games, userId)
        .then(() => setSyncError(null))
        .catch((error) => {
          console.error("Games cloud push failed:", error);
          hasPendingPush.current = true;
          setSyncError(getErrorMessage(error));
        });
    }, PUSH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [games, isCloudReady, userId]);

  // Don't lose a just-added game when the tab is hidden or the tracker is closed.
  useEffect(() => {
    if (!isCloudReady || !userId) return;
    const flush = () => {
      if (!hasPendingPush.current) return;
      hasPendingPush.current = false;
      pushGames(gamesRef.current, userId).catch((error) => {
        console.error("Games cloud push failed:", error);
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
  }, [isCloudReady, userId]);

  // Upload unsaved changes before the account signs out.
  useEffect(() => {
    if (!isCloudReady || !userId) return;
    return registerSignOutHandler(async () => {
      if (!hasPendingPush.current) return;
      hasPendingPush.current = false;
      await pushGames(gamesRef.current, userId);
    });
  }, [isCloudReady, userId, registerSignOutHandler]);

  return { isSignedIn: userId !== null, isCloudReady, syncError };
}

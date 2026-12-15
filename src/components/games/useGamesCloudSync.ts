"use client";

import type { GameEntry } from "@/types/games";
import { gamesRowSync } from "@/lib/gamesSync";
import { useEntryCloudSync } from "@/components/shared/useEntryCloudSync";

/** Keeps the game list in sync with Supabase while signed in. Local storage stays the instant cache. */
export function useGamesCloudSync(
  games: GameEntry[],
  setGames: React.Dispatch<React.SetStateAction<GameEntry[]>>,
  isLoaded: boolean
) {
  return useEntryCloudSync(gamesRowSync, "Games", games, setGames, isLoaded);
}

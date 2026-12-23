// Server only: reads Epic's free games feed and GamerPower's giveaways (see lib/freeGames.ts).
import { mergeFreeGames, parseEpic, parseGamerPower, type FreeGame } from "@/lib/freeGames";

const TIMEOUT_MS = 10000;
const HEADERS = { "User-Agent": "FlowState free games (personal app)", Accept: "application/json" };

export const EPIC_FREE_URL =
  "https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US";
export const GAMERPOWER_URL = "https://www.gamerpower.com/api/giveaways?type=game&platform=pc";

async function getJson(url: string, revalidate: number): Promise<unknown | null> {
  try {
    const res = await fetch(url, {
      headers: HEADERS,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(revalidate > 0 ? { next: { revalidate } } : { cache: "no-store" as const }),
    });
    // GamerPower answers 201 when there are no giveaways; that's fine too.
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export interface FreeGamesResult {
  games: FreeGame[];
  /** Which sources answered; a source that didn't is shown on the tab and in the check's log. */
  sources: { epic: boolean; gamerPower: boolean };
  checkedAt: string;
}

/** revalidate: seconds to reuse a cached answer (0 = always fresh, for the scheduled check). */
export async function fetchFreeGames(revalidate = 0): Promise<FreeGamesResult> {
  const now = new Date();
  const [epicJson, gpJson] = await Promise.all([getJson(EPIC_FREE_URL, revalidate), getJson(GAMERPOWER_URL, revalidate)]);
  return {
    games: mergeFreeGames(parseEpic(epicJson, now), parseGamerPower(gpJson, now)),
    sources: { epic: epicJson !== null, gamerPower: gpJson !== null },
    checkedAt: now.toISOString(),
  };
}

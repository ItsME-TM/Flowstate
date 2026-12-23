// Game Tracker > Free now: what's free to keep right now on Epic, Steam, GOG and other PC stores.
// Read live from the two sources (lib/freeGamesFetch.ts) and cached for 30 minutes, so the tab
// works without the database part; the Telegram alerts use the saved list instead.
import { NextResponse } from "next/server";
import { fetchFreeGames } from "@/lib/freeGamesFetch";

export const revalidate = 1800;

export async function GET() {
  const result = await fetchFreeGames(1800);
  const failed = !result.sources.epic && !result.sources.gamerPower;
  return NextResponse.json(result, {
    status: failed ? 502 : 200,
    headers: { "Cache-Control": failed ? "no-store" : "public, s-maxage=1800, stale-while-revalidate=600" },
  });
}

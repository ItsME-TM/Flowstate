// Saves the games that are free now and sends one Telegram message about each new one.
// Called twice a day by .github/workflows/free-games.yml with "Authorization: Bearer <secret>"
// (the same repository secret as the UFC refresh). The database checks the secret itself
// (public.free_games_save in supabase/free_games.sql), so this route holds no key of its own,
// and it decides what is new: a game is sent once for each free period, never every day it stays free.
import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { offersToSave } from "@/lib/freeGames";
import { fetchFreeGames } from "@/lib/freeGamesFetch";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const secret = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!secret) return NextResponse.json({ error: "Missing secret" }, { status: 401 });
  if (!supabase) return NextResponse.json({ error: "Cloud sync isn't set up" }, { status: 503 });

  const { games, sources } = await fetchFreeGames(0);
  if (!sources.epic && !sources.gamerPower) {
    return NextResponse.json({ error: "Neither Epic nor GamerPower answered" }, { status: 502 });
  }
  const offers = offersToSave(games);
  const note = [!sources.epic && "Epic didn't answer", !sources.gamerPower && "GamerPower didn't answer"]
    .filter(Boolean)
    .join(", ");

  const { data, error } = await supabase.rpc("free_games_save", {
    p_secret: secret,
    p_offers: offers,
    p_note: note || null,
  });
  if (error) {
    const denied = error.code === "42501" || /not allowed/i.test(error.message);
    return NextResponse.json(
      { error: denied ? "Wrong secret" : `Couldn't save the free games: ${error.message}` },
      { status: denied ? 401 : 500 }
    );
  }
  return NextResponse.json({ result: data, sources, free: offers.map((o) => `${o.store}: ${o.title}`) });
}

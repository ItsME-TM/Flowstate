// Saves the upcoming UFC events and their fight cards for the Telegram reminders.
// Called twice a week by .github/workflows/ufc-refresh.yml with "Authorization: Bearer <secret>".
// The database checks the secret itself (public.ufc_save_events), so this route holds no key of its own.
import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { ufcEvent, ufcUpcoming } from "@/lib/ufc";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const secret = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!secret) return NextResponse.json({ error: "Missing secret" }, { status: 401 });
  if (!supabase) return NextResponse.json({ error: "Cloud sync isn't set up" }, { status: 503 });

  // Fresh pages every time: this runs only twice a week.
  const events = await ufcUpcoming(0);
  if (events.length === 0) return NextResponse.json({ error: "Couldn't read UFC's events page" }, { status: 502 });

  const full = await Promise.all(
    events.map(async (e) => {
      const card = await ufcEvent(e.slug, 0);
      return { ...e, headline: e.headline ?? card?.headline, venue: e.venue ?? card?.venue, cards: card?.cards ?? [], fights: card?.fights ?? [] };
    })
  );

  const { data, error } = await supabase.rpc("ufc_save_events", { p_secret: secret, p_events: full });
  if (error) {
    const denied = error.code === "42501" || /not allowed/i.test(error.message);
    return NextResponse.json({ error: denied ? "Wrong secret" : "Couldn't save the events" }, { status: denied ? 401 : 500 });
  }
  return NextResponse.json({ saved: data, events: full.map((e) => ({ slug: e.slug, startsAt: e.startsAt, fights: e.fights.length })) });
}

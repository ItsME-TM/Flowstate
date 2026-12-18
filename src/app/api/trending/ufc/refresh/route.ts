// Saves the upcoming UFC events and their fight cards for the Telegram reminders.
// Called three times a week (Mon, Wed, Fri) by .github/workflows/ufc-refresh.yml with "Authorization: Bearer <secret>".
// The database checks the secret itself (public.ufc_save_events), so this route holds no key of its own.
// Each run is logged for the admin's Automations screen (public.ufc_log_refresh in supabase/automation_runs.sql).
import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { ufcEvent, ufcUpcoming } from "@/lib/ufc";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Logs this run on the admin's Automations screen (public.ufc_log_refresh, same secret). Never fails the run. */
async function logRun(secret: string, ok: boolean, details: { saved?: number; note?: string; error?: string }) {
  if (!supabase) return;
  try {
    await supabase.rpc("ufc_log_refresh", {
      p_secret: secret,
      p_ok: ok,
      p_saved: details.saved ?? null,
      p_note: details.note ?? null,
      p_error: details.error ?? null,
    });
  } catch {
    // The log is a nice-to-have; the refresh itself already worked or failed.
  }
}

export async function POST(req: Request) {
  const secret = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!secret) return NextResponse.json({ error: "Missing secret" }, { status: 401 });
  if (!supabase) return NextResponse.json({ error: "Cloud sync isn't set up" }, { status: 503 });

  try {
    // Fresh pages every time (no cache): each run overwrites the saved events.
    const events = await ufcUpcoming(0);
    if (events.length === 0) {
      await logRun(secret, false, { error: "Couldn't read UFC's events page" });
      return NextResponse.json({ error: "Couldn't read UFC's events page" }, { status: 502 });
    }

    const full = await Promise.all(
      events.map(async (e) => {
        const card = await ufcEvent(e.slug, 0);
        return { ...e, headline: e.headline ?? card?.headline, venue: e.venue ?? card?.venue, cards: card?.cards ?? [], fights: card?.fights ?? [] };
      })
    );

    const { data, error } = await supabase.rpc("ufc_save_events", { p_secret: secret, p_events: full });
    if (error) {
      const denied = error.code === "42501" || /not allowed/i.test(error.message);
      // A wrong secret can't be logged (the log checks the same secret).
      if (!denied) await logRun(secret, false, { error: `Couldn't save the events: ${error.message}` });
      return NextResponse.json({ error: denied ? "Wrong secret" : "Couldn't save the events" }, { status: denied ? 401 : 500 });
    }
    const withoutCard = full.filter((e) => e.fights.length === 0).length;
    await logRun(secret, true, {
      saved: typeof data === "number" ? data : full.length,
      note: `Saved ${full.length} event${full.length === 1 ? "" : "s"}` + (withoutCard ? `, ${withoutCard} without a fight card yet` : ""),
    });
    return NextResponse.json({ saved: data, events: full.map((e) => ({ slug: e.slug, startsAt: e.startsAt, fights: e.fights.length })) });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await logRun(secret, false, { error: message });
    return NextResponse.json({ error: "The refresh failed" }, { status: 500 });
  }
}

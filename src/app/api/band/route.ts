// POST /api/band: receives the Huawei band's numbers from the iPhone (Huawei Health -> Apple Health -> an
// Apple Shortcut). The database checks the secret itself (public.band_ingest, supabase/band_data.sql), so
// this route holds no database key. It only takes data in: nothing stored can be read back here.
// Every answer has a "message" in plain words, because the Shortcut can show it on the phone.
import { NextResponse } from "next/server";
import { readBandData } from "@/lib/bandData";
import { supabase } from "@/lib/supabase";
import { bearerSecret } from "@/lib/wallpaper";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const PRIVATE = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
const MAX_BYTES = 1_000_000;

const reply = (status: number, message: string) =>
  NextResponse.json({ ok: status === 200, message }, { status, headers: PRIVATE });
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export async function POST(req: Request) {
  const secret = bearerSecret(req.headers.get("authorization"));
  if (!secret) return reply(401, "The key is missing or wrong. Copy it again into the Authorization header.");
  if (!supabase) return reply(503, "Flow State isn't connected to its database.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return reply(413, "Too much at once. Send fewer days.");

  const text = await req.text();
  if (text.length > MAX_BYTES) return reply(413, "Too much at once. Send fewer days.");
  let body: unknown;
  try { body = JSON.parse(text); } catch { return reply(400, "Set Request Body to JSON in the Shortcut."); }
  const band = readBandData(body);
  if (!band) return reply(400, "Nothing to save. The Shortcut should send workouts, steps, energy, heart, oxygen or sleep.");

  const { data, error } = await supabase.rpc("band_ingest", { p_secret: secret, p_workouts: band.workouts, p_days: band.days });
  if (error?.code === "42501") return reply(401, "The key is missing or wrong. Copy it again into the Authorization header.");
  if (error) {
    console.error("band ingest failed", error.code); // the message could quote health numbers, so only the code
    return reply(503, "Flow State couldn't save this. Try again later.");
  }
  const saved = data as { workouts: number; days: number };
  return reply(200, [
    `Saved ${count(saved.workouts, "workout")} and ${count(saved.days, "day")}.`,
    band.otherSource ? `Skipped ${count(band.otherSource, "workout")} not from Huawei Health.` : "",
    band.unreadable ? `Couldn't read ${count(band.unreadable, "line")}: check that dates are set to ISO 8601 with the time.` : "",
  ].filter(Boolean).join(" "));
}

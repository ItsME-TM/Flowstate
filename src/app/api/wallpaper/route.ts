// GET /api/wallpaper: the read-only feed for the Horizon desktop wallpaper.
// The database checks the secret itself (public.wallpaper_feed, supabase/wallpaper_feed.sql), so this
// route holds no database key and no secret.
import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { bearerSecret } from "@/lib/wallpaper";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

const PRIVATE = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };

export async function GET(req: Request) {
  const secret = bearerSecret(req.headers.get("authorization"));
  if (!secret) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: PRIVATE });
  if (!supabase) return NextResponse.json({ error: "unavailable" }, { status: 503, headers: PRIVATE });

  const { data, error } = await supabase.rpc("wallpaper_feed", { p_secret: secret });
  if (error?.code === "42501") return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: PRIVATE });
  if (error) {
    console.error("wallpaper feed failed", error.code, error.message); // details stay in the server log
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: PRIVATE });
  }
  return NextResponse.json(data, { headers: PRIVATE });
}

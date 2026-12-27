// Sends the day's top 3 tech stories to Telegram, for the accounts that switched it on (Trending > Tech).
// Called each morning by .github/workflows/tech-news.yml with "Authorization: Bearer <secret>" (the same
// repository secret as the UFC refresh). The database checks the secret itself (public.tech_news_send in
// supabase/tech_news.sql), so this route holds no key of its own, and it makes sure each account gets one
// message a day and never the same story twice.
import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { digestStories } from "@/lib/techNews";
import { fetchTechNews } from "@/lib/techNewsFetch";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const secret = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!secret) return NextResponse.json({ error: "Missing secret" }, { status: 401 });
  if (!supabase) return NextResponse.json({ error: "Cloud sync isn't set up" }, { status: 503 });

  const now = Date.now();
  const { stories, quiet } = await fetchTechNews(now, 600);
  if (stories.length === 0) return NextResponse.json({ error: "No news source answered" }, { status: 502 });

  const { data, error } = await supabase.rpc("tech_news_send", {
    p_secret: secret,
    p_stories: digestStories(stories, now),
    p_note: quiet.length ? `nothing from ${quiet.join(", ")}` : null,
  });
  if (error) {
    const denied = error.code === "42501" || /not allowed/i.test(error.message);
    return NextResponse.json({ error: denied ? "Wrong secret" : `Couldn't send the news: ${error.message}` }, { status: denied ? 401 : 500 });
  }
  return NextResponse.json({ result: data, quiet });
}

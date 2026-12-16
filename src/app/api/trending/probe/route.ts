// Temporary: checks candidate sources for the Trending app from Vercel. Removed before merge.
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const URLS: Record<string, string> = {
  movies: "https://itunes.apple.com/us/rss/topmovies/limit=50/json",
  tv: "https://api.tvmaze.com/schedule/web",
  tvus: "https://api.tvmaze.com/schedule?country=US",
  verge: "https://www.theverge.com/rss/index.xml",
  techcrunch: "https://techcrunch.com/feed/",
  engadget: "https://www.engadget.com/rss.xml",
  dfcc: "https://www.dfcc.lk/promotions-categories/dining",
  hsbc: "https://hsbc.lk/credit-cards/offers/live-plus-dining",
  peoples: "https://www.peoplesbank.lk/restaurants-credit-card",
  gnews: "https://news.google.com/rss/search?q=(offer%20OR%20discount%20OR%20deal)%20(restaurant%20OR%20food%20OR%20pizza%20OR%20burger)%20Sri%20Lanka%20when:30d&hl=en-LK&gl=LK&ceid=LK:en",
};

export async function GET(req: Request) {
  const u = new URL(req.url);
  const key = u.searchParams.get("k") ?? "movies";
  const from = Number(u.searchParams.get("from") ?? "0");
  const len = Number(u.searchParams.get("len") ?? "3000");
  const find = u.searchParams.get("find");
  const raw = u.searchParams.get("url");
  const ALLOWED = ["americanexpress.lk", "hsbc.lk", "peoplesbank.lk", "dfcc.lk", "seylan.lk", "sampath.lk", "combank.lk", "nationstrust.com", "dineandsave.visa.com", "hnb.lk", "ndbbank.com", "boc.lk"];
  const url = raw && ALLOWED.some((h) => new URL(raw).hostname === h || new URL(raw).hostname.endsWith(`.${h}`)) ? raw : URLS[key];
  if (!url) return NextResponse.json({ error: "unknown" }, { status: 400 });
  try {
    const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; FlowState/1.0)", Accept: "*/*" }, cache: "no-store" });
    const text = await res.text();
    const at = find ? Math.max(0, text.indexOf(find)) : from;
    return NextResponse.json({ status: res.status, type: res.headers.get("content-type"), length: text.length, at, slice: text.slice(at, at + len) });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}

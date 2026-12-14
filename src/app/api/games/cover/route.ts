import { NextResponse } from "next/server";
import {
  combineCoverOptions,
  type SteamSearchItem,
  type WikipediaPage,
} from "@/lib/gameCovers";

// Finds cover art for a game by its name. Both sources are free and need no key or account:
// - Steam store search (large tall library art for most PC games)
// - Wikipedia (the cover in a game's article; also covers console-only games)

const DAY_SECONDS = 60 * 60 * 24;
const TIMEOUT_MS = 6000;
const USER_AGENT = "FlowState game tracker (personal app)";

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      next: { revalidate: DAY_SECONDS },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function searchSteam(query: string): Promise<SteamSearchItem[]> {
  const url = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(query)}&cc=us&l=english`;
  const data = await fetchJson<{ items?: SteamSearchItem[] }>(url);
  return Array.isArray(data?.items) ? data.items : [];
}

async function searchWikipedia(query: string): Promise<WikipediaPage[]> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    generator: "search",
    gsrsearch: `${query} video game`,
    gsrlimit: "6",
    prop: "pageimages|description",
    piprop: "original|thumbnail",
    pithumbsize: "600",
    pilicense: "any", // game covers are non-free images; without this Wikipedia leaves them out
    origin: "*",
  });
  const data = await fetchJson<{ query?: { pages?: WikipediaPage[] } }>(
    `https://en.wikipedia.org/w/api.php?${params.toString()}`
  );
  return Array.isArray(data?.query?.pages) ? data.query.pages : [];
}

export async function GET(request: Request) {
  const query = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  if (query.length < 2) {
    return NextResponse.json({ covers: [] }, { status: 400 });
  }

  const [steamItems, wikiPages] = await Promise.all([searchSteam(query), searchWikipedia(query)]);
  const covers = combineCoverOptions(query, steamItems, wikiPages);

  return NextResponse.json(
    { covers },
    {
      headers: {
        // Same name, same answer: let Vercel's edge cache it for a day.
        "Cache-Control": covers.length
          ? `public, s-maxage=${DAY_SECONDS}, stale-while-revalidate=${DAY_SECONDS}`
          : "public, s-maxage=600",
      },
    }
  );
}

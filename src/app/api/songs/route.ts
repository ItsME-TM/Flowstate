import { NextResponse } from "next/server";
import {
  ENGLISH_SEEDS,
  SINHALA_SEEDS,
  pickSongs,
  songFromChart,
  songFromTrack,
  type AppleChartSong,
  type AppleTrack,
  type Song,
  type SongMood,
  type SongTab,
  type SongsResponse,
} from "@/lib/songs";

// New songs for the Songs app's two tabs (see src/lib/songs.ts for how they are picked).
// Apple's answers are kept for 6 hours, so the list refreshes a few times a day and Apple is
// asked only a handful of times (its free API allows about 20 calls a minute).

const SIX_HOURS = 60 * 60 * 6;
const TIMEOUT_MS = 8000;
// Ids per lookup call; each artist brings back its newest few songs.
// Apple returns at most about 200 results a call, so ids x songs stays under that.
const IDS_PER_CALL = 20;
const SONGS_PER_ARTIST = 10;

const STOREFRONT: Record<SongTab, string> = { english: "us", sinhala: "lk" };

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      next: { revalidate: SIX_HOURS },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function newestBySeeds(tab: SongTab): Promise<Song[]> {
  const seeds = tab === "english" ? ENGLISH_SEEDS : SINHALA_SEEDS;
  const seedMood = new Map<number, SongMood>(seeds.map((s) => [s.id, s.mood]));
  const chunks: number[][] = [];
  for (let i = 0; i < seeds.length; i += IDS_PER_CALL) chunks.push(seeds.slice(i, i + IDS_PER_CALL).map((s) => s.id));
  const results = await Promise.all(
    chunks.map((ids) => {
      const params = new URLSearchParams({
        id: ids.join(","),
        entity: "song",
        limit: String(SONGS_PER_ARTIST),
        sort: "recent",
        country: STOREFRONT[tab],
      });
      return fetchJson<{ results?: AppleTrack[] }>(`https://itunes.apple.com/lookup?${params.toString()}`);
    })
  );
  return results
    .flatMap((r) => (Array.isArray(r?.results) ? r.results : []))
    .map((t) => songFromTrack(t, tab, seedMood))
    .filter((s): s is Song => s !== null);
}

async function fromChart(tab: SongTab): Promise<Song[]> {
  const data = await fetchJson<{ feed?: { results?: AppleChartSong[] } }>(
    `https://rss.applemarketingtools.com/api/v2/${STOREFRONT[tab]}/music/most-played/100/songs.json`
  );
  const items = Array.isArray(data?.feed?.results) ? data.feed.results : [];
  const songs = items.map((item) => songFromChart(item, tab)).filter((s): s is Song => s !== null);
  // The chart has no previews; a chart song's id is its Apple track id, so one lookup adds them.
  const ids = songs.map((s) => s.id).filter((id) => /^\d+$/.test(id));
  if (ids.length) {
    const params = new URLSearchParams({ id: ids.join(","), entity: "song", country: STOREFRONT[tab] });
    const found = await fetchJson<{ results?: AppleTrack[] }>(`https://itunes.apple.com/lookup?${params.toString()}`);
    const previews = new Map<string, string>();
    for (const t of Array.isArray(found?.results) ? found.results : []) {
      if (t.trackId && t.previewUrl?.startsWith("https://")) previews.set(String(t.trackId), t.previewUrl);
    }
    return songs.map((s) => (previews.has(s.id) ? { ...s, previewUrl: previews.get(s.id) } : s));
  }
  return songs;
}

export async function GET(request: Request) {
  const tabParam = new URL(request.url).searchParams.get("tab");
  const tab: SongTab = tabParam === "sinhala" ? "sinhala" : "english";

  const [seeded, charted] = await Promise.all([newestBySeeds(tab), fromChart(tab)]);
  if (!seeded.length && !charted.length) {
    return NextResponse.json({ error: "Couldn't reach Apple Music just now. Try again in a minute." }, { status: 502 });
  }

  // Chart songs first, so a song on both keeps its Trending mark and the artist's genre group.
  const chartIds = new Set(charted.map((s) => `${s.artist.toLowerCase()}|${s.title.toLowerCase()}`));
  const candidates = [
    ...charted,
    ...seeded.map((s) => (chartIds.has(`${s.artist.toLowerCase()}|${s.title.toLowerCase()}`) ? { ...s, trending: true } : s)),
  ];
  const { songs, windowDays } = pickSongs(candidates);

  const body: SongsResponse = { tab, songs, updatedAt: new Date().toISOString(), windowDays };
  return NextResponse.json(body, {
    headers: { "Cache-Control": `public, s-maxage=${SIX_HOURS}, stale-while-revalidate=86400` },
  });
}

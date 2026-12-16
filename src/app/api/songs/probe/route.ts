import { NextResponse } from "next/server";

// TEMPORARY: used while building the Songs app to see what the music sources return.
// Only fixed hosts, no arbitrary URLs. Removed before merge.

export const dynamic = "force-dynamic";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get(url: string): Promise<unknown> {
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!res.ok) return { status: res.status };
    return await res.json();
  } catch (e) {
    return { error: String(e) };
  }
}

type R = Record<string, unknown>;

export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const p = sp.get("p");
  const cc = (sp.get("cc") ?? "us").replace(/[^a-z]/g, "").slice(0, 2);
  if (p === "chart") {
    const kind = sp.get("kind") === "albums" ? "albums" : "songs";
    const feed = (sp.get("feed") ?? "most-played").replace(/[^a-z-]/g, "");
    const d = (await get(`https://rss.applemarketingtools.com/api/v2/${cc}/music/${feed}/100/${kind}.json`)) as R;
    const results = ((d.feed as R | undefined)?.results as R[] | undefined) ?? [];
    return NextResponse.json({ raw: results.length ? undefined : d, items: results.map((r) => [r.name, r.artistName, r.releaseDate, ((r.genres as R[]) ?? []).map((g) => g.name).join("/"), r.contentAdvisoryRating]) });
  }
  if (p === "artists") {
    const terms = (sp.get("terms") ?? "").split("|").map((t) => t.trim()).filter(Boolean).slice(0, 40);
    const out: unknown[] = [];
    for (const term of terms) {
      const q = new URLSearchParams({ term, entity: "musicArtist", attribute: "artistTerm", country: cc, limit: "3" });
      const d = (await get(`https://itunes.apple.com/search?${q}`)) as R;
      out.push([term, ((d.results as R[]) ?? []).map((r) => [r.artistName, r.artistId, r.primaryGenreName]), d.status ?? null]);
      await sleep(250);
    }
    return NextResponse.json(out);
  }
  if (p === "search") {
    const q = new URLSearchParams({ term: sp.get("term") ?? "", entity: sp.get("entity") ?? "song", country: cc, limit: sp.get("limit") ?? "50" });
    const attr = sp.get("attribute");
    if (attr) q.set("attribute", attr);
    const d = (await get(`https://itunes.apple.com/search?${q}`)) as R;
    return NextResponse.json({ status: d.status, items: ((d.results as R[]) ?? []).map((r) => [r.trackName ?? r.collectionName, r.artistName, r.artistId, r.primaryGenreName, r.releaseDate]) });
  }
  if (p === "lookup") {
    const ids = (sp.get("ids") ?? "").replace(/[^0-9,]/g, "");
    const q = new URLSearchParams({ id: ids, entity: sp.get("entity") ?? "song", country: cc, limit: sp.get("limit") ?? "5", sort: "recent" });
    const d = (await get(`https://itunes.apple.com/lookup?${q}`)) as R;
    return NextResponse.json({ status: d.status, items: ((d.results as R[]) ?? []).filter((r) => r.wrapperType !== "artist").map((r) => [r.trackName ?? r.collectionName, r.artistName, r.primaryGenreName, r.releaseDate, r.previewUrl ? "preview" : "", r.trackViewUrl ?? r.collectionViewUrl]) });
  }
  if (p === "deezer") {
    const g = (sp.get("genre") ?? "0").replace(/[^0-9]/g, "");
    const d = (await get(`https://api.deezer.com/editorial/${g}/releases?limit=50`)) as R;
    return NextResponse.json(((d.data as R[]) ?? []).map((a) => [a.title, (a.artist as R)?.name, a.release_date, a.record_type, a.id]));
  }
  if (p === "deezer-search") {
    const q = new URLSearchParams({ q: sp.get("q") ?? "", limit: "50" });
    const d = (await get(`https://api.deezer.com/search?${q}`)) as R;
    return NextResponse.json(((d.data as R[]) ?? []).map((t) => [t.title, (t.artist as R)?.name, (t.album as R)?.title, t.rank]));
  }
  if (p === "deezer-album") {
    const id = (sp.get("id") ?? "").replace(/[^0-9]/g, "");
    const d = (await get(`https://api.deezer.com/album/${id}`)) as R;
    return NextResponse.json({ title: d.title, genres: d.genres, release: d.release_date });
  }
  return NextResponse.json({ error: "unknown probe" }, { status: 400 });
}

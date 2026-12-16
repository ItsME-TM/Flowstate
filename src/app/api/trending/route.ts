// Trending feeds for Movies, TV, Food deals and Tech (Music stays on /api/songs).
// Sources are free; Movies and TV use TMDB when TMDB_API_KEY is set, and Movies otherwise uses Wikipedia's most-read films. Answers are cached on Vercel for a few hours.
import { NextResponse } from "next/server";
import {
  blocks,
  decodeEntities,
  isFeedSection,
  plainText,
  safeUrl,
  tagAttr,
  tagText,
  toIso,
  youtubeSearch,
  type FeedSection,
  type TrendItem,
  type TrendResponse,
} from "@/lib/trending";

export const revalidate = 10800;

const UA = { "User-Agent": "Mozilla/5.0 (compatible; FlowState/1.0)", Accept: "*/*" };
const HOURS: Record<FeedSection, number> = { movies: 6, tv: 6, food: 6, tech: 2 };

async function getText(url: string, hours: number): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: UA, next: { revalidate: hours * 3600 } });
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  }
}

async function getJson<T>(url: string, hours: number): Promise<T | null> {
  const text = await getText(url, hours);
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

// ---------- TMDB: trending movies and shows from everywhere (cinema and every streaming service) ----------
// Used when TMDB_API_KEY is set in Vercel (a free key from themoviedb.org, either the short "API Key"
// or the long "API Read Access Token"). Without it, Movies falls back to Apple's chart and TV to TVmaze.
// TMDB asks apps to say: this product uses the TMDB API but is not endorsed or certified by TMDB.

const TMDB_KEY = process.env.TMDB_API_KEY?.trim();
const TMDB_IMG = "https://image.tmdb.org/t/p/w342";
/** Where-to-watch country: Sri Lanka first, the US when TMDB has nothing for Sri Lanka. */
const WATCH_REGIONS = ["LK", "US"];

async function tmdb<T>(path: string, params: Record<string, string> = {}): Promise<T | null> {
  if (!TMDB_KEY) return null;
  const bearer = TMDB_KEY.length > 40;
  const query = new URLSearchParams({ language: "en-US", ...params, ...(bearer ? {} : { api_key: TMDB_KEY }) });
  try {
    const res = await fetch(`https://api.themoviedb.org/3${path}?${query.toString()}`, {
      headers: { Accept: "application/json", ...(bearer ? { Authorization: `Bearer ${TMDB_KEY}` } : {}) },
      next: { revalidate: HOURS.movies * 3600 },
    });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

interface TmdbTitle {
  id: number;
  title?: string;
  name?: string;
  overview?: string;
  poster_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  genre_ids?: number[];
  vote_average?: number;
  vote_count?: number;
  original_language?: string;
}
interface TmdbProviders {
  results?: Record<string, { link?: string; flatrate?: Array<{ provider_name?: string }>; rent?: unknown[]; buy?: unknown[] }>;
}

async function tmdbGenres(kind: "movie" | "tv"): Promise<Map<number, string>> {
  const data = await tmdb<{ genres?: Array<{ id: number; name: string }> }>(`/genre/${kind}/list`);
  return new Map((data?.genres ?? []).map((g) => [g.id, g.name]));
}

/** "Netflix, Prime Video", "Rent or buy" or nothing, for the first watch region TMDB knows about. */
async function whereToWatch(kind: "movie" | "tv", id: number): Promise<{ services: string[]; rentOrBuy: boolean; link?: string }> {
  const data = await tmdb<TmdbProviders>(`/${kind}/${id}/watch/providers`, {});
  for (const region of WATCH_REGIONS) {
    const r = data?.results?.[region];
    if (!r) continue;
    const services = Array.from(new Set((r.flatrate ?? []).map((p) => p.provider_name ?? "").filter(Boolean))).slice(0, 3);
    const rentOrBuy = !!(r.rent?.length || r.buy?.length);
    if (services.length || rentOrBuy) return { services, rentOrBuy, link: r.link };
  }
  return { services: [], rentOrBuy: false };
}

async function tmdbTrending(kind: "movie" | "tv"): Promise<TrendItem[] | null> {
  if (!TMDB_KEY) return null;
  const [genres, page1, page2] = await Promise.all([
    tmdbGenres(kind),
    tmdb<{ results?: TmdbTitle[] }>(`/trending/${kind}/week`, { page: "1" }),
    tmdb<{ results?: TmdbTitle[] }>(`/trending/${kind}/week`, { page: "2" }),
  ]);
  if (!page1?.results?.length) return null;
  const today = new Date().toISOString().slice(0, 10);
  // Movies: out in the last year or coming soon. Shows: anything trending this week.
  const cutoff = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
  const titles = [...(page1.results ?? []), ...(page2?.results ?? [])].filter(
    (t) => t.poster_path && (kind === "tv" || (t.release_date ?? "") >= cutoff)
  );
  const watch = await Promise.all(titles.map((t) => whereToWatch(kind, t.id)));
  return titles.map((t, i): TrendItem => {
    const name = (kind === "movie" ? t.title : t.name) ?? "Untitled";
    const released = kind === "movie" ? t.release_date : t.first_air_date;
    const { services, rentOrBuy, link } = watch[i];
    const recent = !!released && released >= new Date(Date.now() - 75 * 86_400_000).toISOString().slice(0, 10);
    const where =
      released && released > today
        ? "Coming soon"
        : services[0] ?? (kind === "movie" && recent ? "In cinemas" : rentOrBuy ? "Rent or buy" : undefined);
    const page = `https://www.themoviedb.org/${kind}/${t.id}`;
    const rating = (t.vote_count ?? 0) >= 20 && t.vote_average ? `★ ${t.vote_average.toFixed(1)}` : undefined;
    return {
      id: `${kind === "movie" ? "movie" : "tv"}-tmdb-${t.id}`,
      section: kind === "movie" ? "movies" : "tv",
      title: name,
      subtitle: (t.genre_ids ?? []).map((g) => genres.get(g)).filter(Boolean).slice(0, 2).join(", ") || undefined,
      summary: plainText(t.overview, 200),
      image: safeUrl(`${TMDB_IMG}${t.poster_path}`),
      url: page,
      date: toIso(released),
      group: where,
      badge: rating ?? `#${i + 1}`,
      note:
        services.length > 0
          ? `On ${services.join(", ")}`
          : where === "In cinemas"
            ? "In cinemas now"
            : where === "Coming soon" && released
              ? `Out ${released}`
              : where === "Rent or buy"
                ? "Rent or buy online"
                : undefined,
      links: [
        { label: "Trailer", url: youtubeSearch(`${name} official trailer`) },
        { label: services.length || rentOrBuy ? "Where to watch" : "Details", url: safeUrl(link) ?? page },
      ],
    };
  });
}

// ---------- Movies without a key: the new films people are reading about most on Wikipedia ----------
// Wikipedia's daily most-read list covers every film, whether it's in cinemas or on Netflix, Prime Video,
// Disney+ or anywhere else. Wikidata adds the director, genres and who released it. Both are free with no key.

const WIKI_HEADERS = { "User-Agent": "FlowState/1.0 (personal trending page)", Accept: "application/json" };

async function wikiJson<T>(url: string): Promise<T | null> {
  // Wikimedia slows down busy callers, so a refused call is tried once more after a short pause.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { headers: WIKI_HEADERS, next: { revalidate: HOURS.movies * 3600 } });
      if (res.ok) return (await res.json()) as T;
      console.warn("wikimedia", res.status, url.slice(0, 140));
      if (res.status !== 429 && res.status < 500) return null;
    } catch (e) {
      console.warn("wikimedia failed", String(e), url.slice(0, 140));
    }
    await new Promise((r) => setTimeout(r, 900));
  }
  return null;
}

/** Runs the calls a few at a time rather than all at once. */
async function inTurns<T, R>(list: T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (const group of chunks(list, size)) out.push(...(await Promise.all(group.map(run))));
  return out;
}

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Views over the last three days for Wikipedia's most-read articles, keyed by title. */
async function wikiMostRead(): Promise<Map<string, number>> {
  const days = [1, 2, 3].map((back) => {
    const d = new Date(Date.now() - back * 86_400_000);
    return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}`;
  });
  const lists = await Promise.all(
    days.map((day) =>
      wikiJson<{ items?: Array<{ articles?: Array<{ article: string; views: number }> }> }>(
        `https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/${day}`
      )
    )
  );
  const views = new Map<string, number>();
  for (const list of lists) {
    for (const a of list?.items?.[0]?.articles ?? []) {
      if (a.article.includes(":") || a.article === "Main_Page") continue;
      const title = a.article.replace(/_/g, " ");
      views.set(title, (views.get(title) ?? 0) + a.views);
    }
  }
  return views;
}

interface WikiPage {
  pageid?: number;
  title: string;
  description?: string;
  extract?: string;
  thumbnail?: { source?: string };
  pageprops?: { wikibase_item?: string };
  missing?: boolean;
}
interface WikiQuery {
  query?: { pages?: WikiPage[]; redirects?: Array<{ from: string; to: string }>; normalized?: Array<{ from: string; to: string }> };
}

const WIKI_API = "https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1";

interface WikidataEntity {
  labels?: { en?: { value?: string } };
  claims?: Record<string, Array<{ mainsnak?: { datavalue?: { value?: { id?: string; time?: string } | string } } }>>;
}

async function wikidata(ids: string[], props: string): Promise<Record<string, WikidataEntity>> {
  const parts = await inTurns(chunks(Array.from(new Set(ids)), 50), 2, (group) =>
    wikiJson<{ entities?: Record<string, WikidataEntity> }>(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&languages=en&languagefallback=1&props=${props}&ids=${group.join("|")}`
    )
  );
  return Object.assign({}, ...parts.map((p) => p?.entities ?? {}));
}

function claimIds(entity: WikidataEntity | undefined, prop: string): string[] {
  return (entity?.claims?.[prop] ?? []).flatMap((c) => {
    const v = c.mainsnak?.datavalue?.value;
    return typeof v === "object" && v?.id ? [v.id] : [];
  });
}

function claimDate(entity: WikidataEntity | undefined, prop: string): string | undefined {
  const days = (entity?.claims?.[prop] ?? []).flatMap((c) => {
    const v = c.mainsnak?.datavalue?.value;
    const m = typeof v === "object" ? v?.time?.match(/^\+(\d{4})-(\d{2})-(\d{2})/) : null;
    return m && m[2] !== "00" && m[3] !== "00" ? [`${m[1]}-${m[2]}-${m[3]}`] : [];
  });
  return days.sort()[0];
}

/** "superhero film" -> "Superhero"; "science fiction film" -> "Science fiction". */
function genreName(label: string): string {
  const name = label.replace(/\s+(film|movie)s?$/i, "").trim();
  return name ? name[0].toUpperCase() + name.slice(1) : label;
}

const FILM = /^(\d{4})\b[^.]*\bfilm\b/i;
const NOT_A_FILM = /film series|franchise|filmmaker|film director|film producer|film festival|film award/i;

async function wikipediaMovies(): Promise<TrendItem[]> {
  const views = await wikiMostRead();
  if (views.size === 0) return [];
  const ranked = Array.from(views.entries()).sort((a, b) => b[1] - a[1]).slice(0, 500);

  // Short descriptions say "2026 American film by …", which picks out the films.
  const pages = (
    await inTurns(chunks(ranked.map(([t]) => t), 50), 3, (group) =>
      wikiJson<WikiQuery>(
        `${WIKI_API}&prop=description|pageimages|pageprops&ppprop=wikibase_item&piprop=thumbnail&pithumbsize=400&pilicense=any&titles=${encodeURIComponent(group.join("|"))}`
      )
    )
  ).flatMap((r) => {
    const back = new Map<string, string>();
    for (const n of [...(r?.query?.normalized ?? []), ...(r?.query?.redirects ?? [])]) back.set(n.to, back.get(n.from) ?? n.from);
    return (r?.query?.pages ?? []).map((p) => ({ page: p, asked: back.get(p.title) ?? p.title }));
  });

  const thisYear = new Date().getUTCFullYear();
  const seen = new Set<number>();
  const films = pages
    .filter(({ page }) => {
      const m = page.description?.match(FILM);
      if (!m || page.missing || !page.pageid || NOT_A_FILM.test(page.description ?? "")) return false;
      if (Number(m[1]) < thisYear - 1 || seen.has(page.pageid)) return false;
      seen.add(page.pageid);
      return true;
    })
    .map(({ page, asked }) => ({ page, views: views.get(asked) ?? views.get(page.title) ?? 0 }))
    .sort((a, b) => b.views - a.views)
    .slice(0, 40);
  if (films.length === 0) return [];

  // Two-sentence summaries, director, genres, release date and who released it.
  const intros = await inTurns(chunks(films.map((f) => f.page.pageid!), 20), 2, (group) =>
    wikiJson<WikiQuery>(`${WIKI_API}&prop=extracts&exintro=1&explaintext=1&exsentences=2&exlimit=20&pageids=${group.join("|")}`)
  );
  const entities = await wikidata(films.flatMap((f) => (f.page.pageprops?.wikibase_item ? [f.page.pageprops.wikibase_item] : [])), "claims");
  const summaries = new Map<number, string>();
  for (const r of intros) for (const p of r?.query?.pages ?? []) if (p.pageid && p.extract) summaries.set(p.pageid, p.extract);
  const linked = Object.values(entities).flatMap((e) => [...claimIds(e, "P57"), ...claimIds(e, "P136"), ...claimIds(e, "P750")]);
  const labels = await wikidata(linked, "labels");
  const label = (id: string) => labels[id]?.labels?.en?.value;

  return films.map(({ page }, i): TrendItem => {
    const entity = entities[page.pageprops?.wikibase_item ?? ""];
    const title = page.title.replace(/\s*\((?:\d{4} )?(?:[\w-]+ )?film\)$/i, "");
    const directors = claimIds(entity, "P57").map(label).filter(Boolean) as string[];
    const genres = Array.from(new Set(claimIds(entity, "P136").map(label).filter(Boolean).map((g) => genreName(g!))));
    const from = Array.from(new Set(claimIds(entity, "P750").map(label).filter(Boolean) as string[])).slice(0, 2);
    const released = claimDate(entity, "P577");
    const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}`;
    return {
      id: `movie-wiki-${page.pageid}`,
      section: "movies",
      title,
      subtitle: directors.length ? `Directed by ${directors.slice(0, 2).join(" & ")}` : page.description,
      summary: plainText(summaries.get(page.pageid!), 220),
      image: safeUrl(page.thumbnail?.source),
      url,
      date: toIso(released),
      group: genres[0],
      badge: `#${i + 1}`,
      note: from.length ? `From ${from.join(" and ")}` : undefined,
      links: [
        { label: "Trailer", url: youtubeSearch(`${title} official trailer`) },
        { label: "Where to watch", url: `https://www.justwatch.com/lk/search?q=${encodeURIComponent(title)}` },
      ],
    };
  });
}

// ---------- Movies: Apple's US top movies chart ----------

interface ItunesLabel {
  label?: string;
  attributes?: Record<string, string>;
}
interface ItunesMovie {
  "im:name"?: ItunesLabel;
  "im:image"?: ItunesLabel[];
  summary?: ItunesLabel;
  "im:artist"?: ItunesLabel;
  category?: ItunesLabel;
  "im:releaseDate"?: ItunesLabel;
  id?: ItunesLabel;
  link?: Array<{ attributes?: Record<string, string> }> | { attributes?: Record<string, string> };
}

async function appleMovies(): Promise<TrendItem[]> {
  const data = await getJson<{ feed?: { entry?: ItunesMovie[] } }>(
    "https://itunes.apple.com/us/rss/topmovies/limit=100/json",
    HOURS.movies
  );
  // The chart also holds old seasonal favourites (Home Alone in December); keep films from the last two years.
  const cutoff = Date.now() - 730 * 86400_000;
  const entries = (data?.feed?.entry ?? []).filter((e) => {
    const released = Date.parse(e["im:releaseDate"]?.label ?? "");
    return !Number.isFinite(released) || released >= cutoff;
  });
  return entries.flatMap((e, i): TrendItem[] => {
    const title = e["im:name"]?.label?.trim();
    const id = e.id?.attributes?.["im:id"];
    if (!title || !id) return [];
    const images = e["im:image"] ?? [];
    const poster = images[images.length - 1]?.label?.replace(/\/\d+x\d+bb\.(png|jpg)$/, "/300x450bb.jpg");
    const links = Array.isArray(e.link) ? e.link : e.link ? [e.link] : [];
    const page = links.find((l) => l.attributes?.rel === "alternate")?.attributes?.href ?? e.id?.label;
    const genre = e.category?.attributes?.label;
    return [
      {
        id: `movie-${id}`,
        section: "movies",
        title,
        subtitle:
          e["im:artist"]?.label && e["im:artist"].label !== "Unknown" ? `Directed by ${e["im:artist"].label}` : undefined,
        summary: plainText(e.summary?.label, 200),
        image: safeUrl(poster),
        url: safeUrl(page),
        date: toIso(e["im:releaseDate"]?.label),
        group: genre,
        badge: `#${i + 1}`,
        links: [
          { label: "Trailer", url: youtubeSearch(`${title} official trailer`) },
          ...(safeUrl(page) ? [{ label: "Apple TV", url: safeUrl(page)! }] : []),
        ],
      },
    ];
  });
}

// ---------- TV: shows with new episodes this week (TVmaze) ----------

interface MazeShow {
  id: number;
  url?: string;
  name?: string;
  type?: string;
  language?: string;
  genres?: string[];
  weight?: number;
  rating?: { average?: number | null };
  network?: { name?: string } | null;
  webChannel?: { name?: string } | null;
  image?: { medium?: string; original?: string } | null;
  summary?: string | null;
}
interface MazeEpisode {
  season?: number;
  number?: number | null;
  airdate?: string;
  airstamp?: string;
  show?: MazeShow;
  _embedded?: { show?: MazeShow };
}

const TV_TYPES = new Set(["Scripted", "Animation", "Documentary", "Reality"]);

function isoDay(offset: number): string {
  const d = new Date(Date.now() + offset * 86_400_000);
  return d.toISOString().slice(0, 10);
}

async function tvmazeShows(): Promise<TrendItem[]> {
  const urls = [
    ...[0, -1, -2, -3].map((o) => `https://api.tvmaze.com/schedule/web?date=${isoDay(o)}`),
    ...[0, -1, -2].map((o) => `https://api.tvmaze.com/schedule?country=US&date=${isoDay(o)}`),
  ];
  const lists = await Promise.all(urls.map((u) => getJson<MazeEpisode[]>(u, HOURS.tv)));
  const byShow = new Map<number, { show: MazeShow; ep: MazeEpisode }>();
  for (const list of lists) {
    for (const ep of list ?? []) {
      const show = ep._embedded?.show ?? ep.show;
      if (!show || show.language !== "English" || !TV_TYPES.has(show.type ?? "")) continue;
      if (!show.image?.medium) continue;
      // Daily soaps number their seasons by year (S2026 E245); they'd crowd out the real new shows.
      if ((ep.season ?? 0) > 1000) continue;
      const seen = byShow.get(show.id);
      if (!seen || (ep.airstamp ?? "") > (seen.ep.airstamp ?? "")) byShow.set(show.id, { show, ep });
    }
  }
  return [...byShow.values()]
    .sort((a, b) => (b.show.weight ?? 0) - (a.show.weight ?? 0) || (b.show.rating?.average ?? 0) - (a.show.rating?.average ?? 0))
    .slice(0, 40)
    .map(({ show, ep }): TrendItem => {
      const where = show.webChannel?.name ?? show.network?.name;
      const episode = ep.season && ep.number ? `S${ep.season} E${ep.number}` : "New episode";
      const rating = show.rating?.average;
      return {
        id: `tv-${show.id}`,
        section: "tv",
        title: show.name ?? "Untitled",
        subtitle: [where, (show.genres ?? []).slice(0, 2).join(", ")].filter(Boolean).join(" · ") || undefined,
        summary: plainText(show.summary ?? undefined, 200),
        image: safeUrl(show.image?.medium ?? undefined),
        url: safeUrl(show.url),
        date: toIso(ep.airstamp ?? ep.airdate),
        group: where,
        badge: rating ? `★ ${rating.toFixed(1)}` : undefined,
        note: episode,
        links: [
          { label: "Trailer", url: youtubeSearch(`${show.name} trailer`) },
          ...(safeUrl(show.url) ? [{ label: "Show info", url: safeUrl(show.url)! }] : []),
        ],
      };
    });
}

// ---------- Tech: The Verge, TechCrunch and Engadget ----------

const TECH_FEEDS = [
  { name: "The Verge", url: "https://www.theverge.com/rss/index.xml", atom: true },
  { name: "TechCrunch", url: "https://techcrunch.com/feed/", atom: false },
  { name: "Engadget", url: "https://www.engadget.com/rss.xml", atom: false },
];

function firstImg(html: string | undefined): string | undefined {
  if (!html) return undefined;
  const m = stripTags(html).match(/<img[^>]+src="([^"]+)"/i);
  return m ? decodeEntities(m[1]) : undefined;
}
function stripTags(html: string): string {
  return html.replace(/<!\[CDATA\[|\]\]>/g, "");
}

async function tech(): Promise<TrendItem[]> {
  const feeds = await Promise.all(
    TECH_FEEDS.map(async (feed) => {
      const xml = await getText(feed.url, HOURS.tech);
      if (!xml) return [] as TrendItem[];
      return blocks(xml, feed.atom ? "entry" : "item").flatMap((b): TrendItem[] => {
        const title = plainText(tagText(b, "title"), 200);
        const link = feed.atom ? tagAttr(b, "link", "href") : tagText(b, "link");
        if (!title || !link) return [];
        const content = feed.atom ? tagText(b, "content") : tagText(b, "content:encoded");
        const image =
          tagAttr(b, "media:thumbnail", "url") ??
          tagAttr(b, "media:content", "url") ??
          tagAttr(b, "enclosure", "url") ??
          firstImg(content);
        const summary = plainText(feed.atom ? tagText(b, "summary") : tagText(b, "description"), 180);
        return [
          {
            id: `tech-${link}`,
            section: "tech",
            title,
            subtitle: feed.name,
            summary,
            image: safeUrl(image),
            url: safeUrl(decodeEntities(link)),
            date: toIso(tagText(b, feed.atom ? "published" : "pubDate") ?? tagText(b, "updated")),
            group: feed.name,
            links: safeUrl(decodeEntities(link)) ? [{ label: "Read", url: safeUrl(decodeEntities(link))! }] : [],
          },
        ];
      });
    })
  );
  const seen = new Set<string>();
  return feeds
    .flat()
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
    .filter((item) => {
      const key = item.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 60);
}

// ---------- Food deals: Sri Lankan food chains (Pizza Hut, KFC, Burger King…) ----------
// Two kinds of deal, both kept to well-known chains:
// 1. The chain's own deals (combos, buy-one-get-one), as each chain posts them on MyPromo.lk.
// 2. Bank card discounts at those chains, from DFCC, American Express and Nations Trust Bank's own
//    offer pages, plus AnybanQ's list of dining card offers for the other banks (HNB, Seylan, BOC…).

interface Chain {
  name: string;
  match: RegExp;
}

const CHAINS: Chain[] = [
  { name: "Pizza Hut", match: /pizza\s*hut/i },
  { name: "KFC", match: /\bkfc\b/i },
  { name: "Burger King", match: /burger\s*king/i },
  { name: "Domino's", match: /domino/i },
  { name: "Subway", match: /\bsubway\b/i },
  { name: "Taco Bell", match: /taco\s*bell/i },
  { name: "Popeyes", match: /popeyes/i },
  { name: "Baskin Robbins", match: /baskin/i },
  { name: "McDonald's", match: /mc\s*donald/i },
  { name: "Harpo's", match: /harpo/i },
  { name: "Dunkin'", match: /dunkin/i },
  { name: "Java Lounge", match: /java\s*lounge/i },
  { name: "Chinese Dragon", match: /chinese\s*dragon/i },
  { name: "Perera & Sons", match: /perera\s*(?:&|and)\s*sons/i },
];

/** MyPromo.lk profile of each chain that posts its own deals there. */
const CHAIN_PROFILES: Array<{ slug: string; chain: string }> = [
  { slug: "pizzahut", chain: "Pizza Hut" },
  { slug: "kfc", chain: "KFC" },
  { slug: "burgerking", chain: "Burger King" },
  { slug: "dominossrilanka", chain: "Domino's" },
  { slug: "subway", chain: "Subway" },
  { slug: "tacobell", chain: "Taco Bell" },
  { slug: "harpospizza", chain: "Harpo's" },
];

function chainOf(...texts: Array<string | undefined>): string | undefined {
  const text = texts.filter(Boolean).join(" ");
  return CHAINS.find((c) => c.match.test(text))?.name;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Last date written in an offer's validity text ("1st to 31st December 2026", "31/12/2026"), if any. */
function offerEnds(text: string | undefined): number | null {
  if (!text) return null;
  let last: number | null = null;
  for (const m of text.matchAll(/(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]+)\s*,?\s*(\d{4})/gi)) {
    const month = MONTHS.findIndex((name) => name.startsWith(m[2].toLowerCase().slice(0, 3)));
    if (month >= 0) last = Date.UTC(Number(m[3]), month, Number(m[1]), 23, 59);
  }
  for (const m of text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)) {
    last = Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 23, 59);
  }
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    last = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59);
  }
  return last;
}

function shortDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "Rs. 4,190" or "Buy 1 get 1" or "25%" out of a deal's title, for the badge. */
function dealBadge(title: string): string | undefined {
  const pct = title.match(/(\d{1,2})\s*%/)?.[1];
  if (pct) return `${pct}% off`;
  if (/buy\s*(?:one|1)\s*,?\s*get\s*(?:one|1)/i.test(title)) return "Buy 1 get 1";
  if (/\bfree\b/i.test(title)) return "Free item";
  const rs = title.match(/Rs\.?\s*([\d,]+)/i)?.[1];
  if (rs) return `Rs ${rs}`;
  return undefined;
}

// 1. The chains' own deals.
async function chainOwnDeals(slug: string, chain: string): Promise<TrendItem[]> {
  const html = await getText(`https://www.mypromo.lk/${slug}/promotions`, HOURS.food);
  if (!html) return [];
  const seen = new Set<string>();
  return html
    .split(/<article class="related-promo-card"/)
    .slice(1)
    .flatMap((part): TrendItem[] => {
      const card = part.split("</article>")[0];
      const link = card.match(/<h3 class="related-promo-title[^"]*">\s*<a href="(\/[a-z0-9-]+\/promotion\/(\d+)\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/);
      if (!link || seen.has(link[2])) return [];
      seen.add(link[2]);
      const title = plainText(link[3], 120);
      if (!title) return [];
      const ends = plainText(card.match(/<span class="related-promo-date[^"]*">([\s\S]*?)<\/span>/)?.[1], 60);
      const image = card.match(/data-src="([^"]+)"/)?.[1] ?? card.match(/<img src="([^"]+\/promotions\/[^"]+)"/)?.[1];
      const url = `https://www.mypromo.lk${link[1]}`;
      return [
        {
          id: `food-own-${link[2]}`,
          section: "food",
          title: title.replace(/\s+at\s+[^|–-]*(?:sri lanka)?\s*$/i, "").trim() || title,
          subtitle: `${chain}${/s$|'s$/i.test(chain) ? "" : "'s"} own deal`,
          image: safeUrl(image),
          url,
          group: chain,
          badge: dealBadge(title),
          note: /unknown/i.test(ends ?? "") ? undefined : ends?.replace(/(\d{1,2})\/(\d{1,2})\/(\d{4})/, (_m, d, mo, y) => shortDay(`${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`)),
          links: [{ label: "Deal details", url }],
        },
      ];
    });
}

// 2. Bank card discounts at the chains.
async function dfccDining(): Promise<TrendItem[]> {
  const html = await getText("https://www.dfcc.lk/promotions-categories/dining", HOURS.food);
  if (!html) return [];
  const parts = html.split(/<div class="cardOfferItem[^"]*">/).slice(1);
  const seen = new Set<string>();
  return parts.flatMap((part): TrendItem[] => {
    const href = part.match(/<a href="(\/cards\/cards-promotions\/[^"]+)"/)?.[1];
    const text = plainText(part.match(/<p class="cardOfferText">([\s\S]*?)<\/p>/)?.[1], 240);
    if (!href || !text || seen.has(href)) return [];
    seen.add(href);
    const chain = chainOf(text, href);
    if (!chain) return [];
    const valid = plainText(part.match(/<p class="cardOfferValid">([\s\S]*?)<\/p>/)?.[1], 140);
    const percent = plainText(part.match(/<div class="Offerpercentage"><p>([\s\S]*?)<\/p>/)?.[1], 30);
    const image = part.match(/class="offerMainImage"[^>]*src="([^"]+)"/)?.[1];
    const minimum = text.match(/bills?\s+(?:over|above)\s+Rs\.?\s*([\d,]+)/i)?.[1];
    const validText = valid?.replace(/^valid\s+/i, "");
    const url = `https://www.dfcc.lk${href}`;
    return [
      {
        id: `food-dfcc-${href}`,
        section: "food",
        title: `${chain}: ${percent ? `${percent} off` : "card discount"}`,
        subtitle: "DFCC Bank cards",
        summary: text,
        image: safeUrl(image),
        url,
        group: chain,
        badge: percent ? `${percent} off` : undefined,
        note: [minimum ? `Bills over Rs ${minimum}` : undefined, validText ? `Valid ${validText}` : undefined]
          .filter(Boolean)
          .join(" · ") || undefined,
        links: [{ label: "Offer details", url }],
      },
    ];
  });
}

async function amexDining(): Promise<TrendItem[]> {
  const html = await getText("https://www.americanexpress.lk/en/offers/dining-offers", HOURS.food);
  if (!html) return [];
  const parts = html.split(/<a href="https:\/\/www\.americanexpress\.lk\/en\/offers\/dining-offers\//).slice(1);
  const seen = new Set<string>();
  return parts.flatMap((part): TrendItem[] => {
    const slug = part.match(/^([a-z0-9-]+)" class="alloffer-box-inner"/)?.[1];
    if (!slug || seen.has(slug)) return [];
    seen.add(slug);
    const body = part.split("</a>")[0];
    const name = plainText(body.match(/<div class="alloffer-heading">([\s\S]*?)<\/div>/)?.[1], 80);
    const chain = chainOf(name, slug);
    if (!name || !chain) return [];
    const value = plainText(body.match(/<div class="value-limit">\s*<span>([\s\S]*?)<\/span>/)?.[1], 40);
    const valid = plainText(body.match(/\.\.\.\s*<div>([\s\S]*?)<\/div>/)?.[1], 140);
    const image = body.match(/<div class="alloffer-image"><img src="([^"]+)"/)?.[1];
    const badge = value?.replace(/\s*Savings?$/i, " off");
    const url = `https://www.americanexpress.lk/en/offers/dining-offers/${slug}`;
    return [
      {
        id: `food-amex-${slug}`,
        section: "food",
        title: `${chain}: ${badge ?? "card discount"}`,
        subtitle: "American Express cards (Nations Trust Bank)",
        image: safeUrl(image),
        url,
        group: chain,
        badge,
        note: valid,
        links: [{ label: "Offer details", url }],
      },
    ];
  });
}

async function ntbDining(): Promise<TrendItem[]> {
  const html = await getText("https://www.nationstrust.com/promotions", HOURS.food);
  if (!html) return [];
  const seen = new Set<string>();
  return html
    .split(/<div class="promo-box">/)
    .slice(1)
    .flatMap((part): TrendItem[] => {
      const box = part.split(/<div class="col-lg-3/)[0];
      if (!/<div class="tag">\s*Dining\s*<\/div>/i.test(box)) return [];
      const name = plainText(box.match(/<h6>([\s\S]*?)<\/h6>/)?.[1], 80);
      const chain = chainOf(name);
      const url = box.match(/<a href="(https:\/\/www\.nationstrust\.com\/promotions\/[a-z0-9-]+)"/)?.[1];
      if (!chain || !url || seen.has(url)) return [];
      seen.add(url);
      const value = plainText(box.match(/<h5>([\s\S]*?)<\/h5>/)?.[1], 40);
      const valid = plainText(box.match(/<small>([\s\S]*?)<\/small>/)?.[1], 140);
      const image = box.match(/<img src="([^"]+)"/)?.[1];
      const badge = value?.replace(/\s*savings?$/i, " off");
      return [
        {
          id: `food-ntb-${url}`,
          section: "food",
          title: `${chain}: ${badge ?? "card discount"}`,
          subtitle: "Nations Trust Bank cards",
          image: safeUrl(image),
          url,
          group: chain,
          badge,
          note: valid,
          links: [{ label: "Offer details", url }],
        },
      ];
    });
}

/** The page's own data, which Next.js sites send as JSON strings inside self.__next_f.push(...). */
function nextFlightText(html: string): string {
  let out = "";
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
    try {
      out += JSON.parse(m[1]) as string;
    } catch {
      // skip a piece that isn't plain JSON
    }
  }
  return out;
}

function jsonString(raw: string): string {
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw;
  }
}

const OTHER_BANKS = /^(?:DFCC|American Express|Amex|Nations Trust|NTB)/i;

async function otherBanksDining(): Promise<TrendItem[]> {
  const html = await getText("https://anybanq.lk/offers/category/dining", HOURS.food);
  if (!html) return [];
  const data = nextFlightText(html);
  const re =
    /"id":(\d+),"name":"((?:[^"\\]|\\.)*)","path":"(\/offers\/[a-z0-9-]+)","discount":"((?:[^"\\]|\\.)*)","discountPct":(null|[\d.]+),"instalment":(?:true|false),"validFrom":(?:null|"([^"]*)"),"validUntil":(?:null|"([^"]*)"),"bank":\{"id":\d+,"name":"((?:[^"\\]|\\.)*)"/g;
  const seen = new Set<string>();
  const items: TrendItem[] = [];
  for (const m of data.matchAll(re)) {
    const [, id, rawName, path, rawDiscount, pct, from, until, rawBank] = m;
    if (seen.has(id)) continue;
    seen.add(id);
    const name = jsonString(rawName);
    const bank = jsonString(rawBank);
    const chain = chainOf(name);
    // DFCC, Amex and Nations Trust come straight from their own pages above.
    if (!chain || OTHER_BANKS.test(bank)) continue;
    const discount = plainText(jsonString(rawDiscount), 160);
    const badge = pct && pct !== "null" ? `${Math.round(Number(pct))}% off` : dealBadge(discount ?? "");
    const today = new Date().toISOString().slice(0, 10);
    const when =
      from && from > today ? `Starts ${shortDay(from)}${until && until !== from ? `, ends ${shortDay(until)}` : ""}` : until ? `Until ${shortDay(until)}` : undefined;
    const url = `https://anybanq.lk${path}`;
    items.push({
      id: `food-anybanq-${id}`,
      section: "food",
      title: `${chain}: ${badge ?? "card offer"}`,
      subtitle: `${bank} cards`,
      summary: discount,
      url,
      group: chain,
      badge,
      note: when,
      links: [{ label: "Offer details", url }],
    });
  }
  return items;
}

async function food(): Promise<TrendItem[]> {
  const [own, ...banks] = await Promise.all([
    Promise.all(CHAIN_PROFILES.map((p) => chainOwnDeals(p.slug, p.chain))).then((lists) => lists.flat()),
    dfccDining(),
    amexDining(),
    ntbDining(),
    otherBanksDining(),
  ]);
  const now = Date.now();
  const live = (item: TrendItem) => (offerEnds(item.note) ?? now) >= now;
  const order = new Map(CHAINS.map((c, i) => [c.name, i]));
  const rank = (item: TrendItem) => order.get(item.group ?? "") ?? 99;
  // The chains' own deals first, then card discounts, each grouped by chain in a fixed order.
  const byChain = (list: TrendItem[]) => list.filter(live).sort((a, b) => rank(a) - rank(b));
  return [...byChain(own), ...byChain(banks.flat())];
}

// ---------- route ----------

type Feed = { items: TrendItem[]; source: string };
const TMDB_NOTE = "TMDB (this app uses the TMDB API but is not endorsed or certified by TMDB)";

async function movies(): Promise<Feed> {
  const trending = await tmdbTrending("movie");
  if (trending?.length) return { items: trending, source: `${TMDB_NOTE}, trending this week` };
  const read = await wikipediaMovies();
  if (read.length >= 8) return { items: read, source: "New films people are reading about most on Wikipedia, with Wikidata" };
  return { items: await appleMovies(), source: "Apple TV top movies (US)" };
}

async function tv(): Promise<Feed> {
  const trending = await tmdbTrending("tv");
  if (trending?.length) return { items: trending, source: `${TMDB_NOTE}, trending this week` };
  return { items: await tvmazeShows(), source: "TVmaze, new episodes this week" };
}

const LOADERS: Record<FeedSection, () => Promise<Feed>> = {
  movies,
  tv,
  food: async () => ({
    items: await food(),
    source: "Chains' own deals from MyPromo.lk; card offers from DFCC, American Express, Nations Trust Bank and AnybanQ",
  }),
  tech: async () => ({ items: await tech(), source: "The Verge, TechCrunch and Engadget" }),
};

export async function GET(req: Request) {
  const section = new URL(req.url).searchParams.get("section");
  if (!isFeedSection(section)) {
    return NextResponse.json({ error: "Unknown section" }, { status: 400 });
  }
  const { items, source } = await LOADERS[section]();
  if (items.length === 0) {
    return NextResponse.json({ error: "Couldn't reach the source just now" }, { status: 502 });
  }
  const body: TrendResponse = { section, items, updatedAt: new Date().toISOString(), source };
  return NextResponse.json(body, {
    headers: { "Cache-Control": `public, s-maxage=${HOURS[section] * 3600}, stale-while-revalidate=86400` },
  });
}

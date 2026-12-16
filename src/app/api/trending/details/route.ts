// Full details for one Trending item, shown when it is pressed and held:
// plot, cast and where to watch for movies and shows, the full article for tech news,
// and the full terms for a food deal. Pages are read only from the sources the lists use.
import { NextResponse } from "next/server";
import { decodeEntities, isFeedSection, plainText, type DetailFact, type FeedSection, type TrendDetails } from "@/lib/trending";

export const revalidate = 21600;

const HOURS = 6;
const UA = { "User-Agent": "Mozilla/5.0 (compatible; FlowState/1.0)", Accept: "*/*" };

/** Only pages from the sites the lists come from are read. */
const ALLOWED_HOSTS: Record<FeedSection, RegExp> = {
  movies: /^$/,
  tv: /^$/,
  tech: /(^|\.)(theverge\.com|techcrunch\.com|engadget\.com)$/i,
  food: /(^|\.)(mypromo\.lk|dfcc\.lk|americanexpress\.lk|nationstrust\.com|anybanq\.lk)$/i,
};

async function getText(url: string, init: RequestInit = {}): Promise<string | null> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: { ...UA, ...(init.headers ?? {}) },
      next: { revalidate: HOURS * 3600 },
    });
    if (!res.ok) console.warn("details source", res.status, url.slice(0, 140));
    return res.ok ? await res.text() : null;
  } catch (e) {
    console.warn("details source failed", String(e), url.slice(0, 140));
    return null;
  }
}

async function getJson<T>(url: string, init?: RequestInit): Promise<T | null> {
  const text = await getText(url, init);
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function fact(label: string, value: string | number | undefined | null): DetailFact[] {
  if (value === undefined || value === null || value === "") return [];
  return [{ label, value: String(value) }];
}

function longDate(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return undefined;
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function runtime(minutes: number | undefined | null): string | undefined {
  if (!minutes) return undefined;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

// ---------- reading a web page as plain paragraphs ----------

const DROP = /<(script|style|noscript|svg|nav|header|footer|aside|form|figure|figcaption|button|template|iframe)\b[\s\S]*?<\/\1>/gi;
const BOILERPLATE = /^(advertisement|sign up|subscribe|share this|related|read more|most popular|newsletter|follow us|image:|photo:|credit:|please note|interested to know|one of our team members|get an early peek|this is the title for)/i;
/** A heading where the story ends and the site's own links begin. */
const STOP_HEADING = /^(more (promotions|from|stories|in)|latest in|related|you may also|most popular|business details|shared by|comments?\b|community discussion|report this|read next|recommended)/i;
/** A line that ends like a sentence, not a bare headline. */
const SENTENCE_END = /[.!?:;)"'”’…]$/;

function pageParagraphs(html: string): string[] {
  const body = html.replace(/<!--[\s\S]*?-->/g, " ").replace(DROP, " ");
  const scope =
    body.match(/<article\b[\s\S]*<\/article>/i)?.[0] ??
    body.match(/<main\b[\s\S]*<\/main>/i)?.[0] ??
    body;
  const out: string[] = [];
  const seen = new Set<string>();
  let total = 0;
  for (const m of scope.matchAll(/<(p|li|h2|h3|td)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const heading = /^h/i.test(m[1]);
    const text = plainText(m[2], 3000);
    if (heading && text && STOP_HEADING.test(text) && out.some((line) => !line.startsWith("## "))) break;
    if (!text || seen.has(text) || BOILERPLATE.test(text)) continue;
    if (!heading && text.length < (m[1].toLowerCase() === "p" ? 25 : 12)) continue;
    // Body text ends like a sentence; the site's own headline links don't.
    if (!heading && m[1].toLowerCase() === "p" && text.length < 90 && !SENTENCE_END.test(text)) continue;
    if (heading && text.length < 4) continue;
    seen.add(text);
    out.push(heading ? `## ${text}` : text);
    total += text.length;
    if (out.length >= 80 || total > 16000) break;
  }
  // Drop a heading left dangling at the end.
  while (out.length && out[out.length - 1].startsWith("## ")) out.pop();
  return out;
}

/** The page's own short description, used when its text can't be read. */
function metaDescription(html: string): string | undefined {
  const m =
    html.match(/<meta[^>]+(?:property|name)="(?:og:description|description)"[^>]+content="([^"]*)"/i) ??
    html.match(/<meta[^>]+content="([^"]*)"[^>]+(?:property|name)="(?:og:description|description)"/i);
  return m ? plainText(decodeEntities(m[1]), 600) : undefined;
}

async function pageDetails(section: FeedSection, url: string | null): Promise<TrendDetails | null> {
  if (!url) return null;
  let host: string;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    host = u.hostname;
  } catch {
    return null;
  }
  if (!ALLOWED_HOSTS[section].test(host)) return null;
  const html = await getText(url);
  if (!html) return null;
  let paragraphs = pageParagraphs(html);
  if (paragraphs.length === 0) {
    const description = metaDescription(html);
    paragraphs = description ? [description] : [];
  }
  return { paragraphs, facts: [], source: host.replace(/^www\./, "") };
}

// ---------- movies and shows ----------

const TMDB_KEY = process.env.TMDB_API_KEY?.trim();

async function tmdb<T>(path: string, params: Record<string, string> = {}): Promise<T | null> {
  if (!TMDB_KEY) return null;
  const bearer = TMDB_KEY.length > 40;
  const query = new URLSearchParams({ language: "en-US", ...params, ...(bearer ? {} : { api_key: TMDB_KEY }) });
  return getJson<T>(`https://api.themoviedb.org/3${path}?${query.toString()}`, {
    headers: { Accept: "application/json", ...(bearer ? { Authorization: `Bearer ${TMDB_KEY}` } : {}) },
  });
}

interface TmdbFull {
  title?: string;
  name?: string;
  tagline?: string;
  overview?: string;
  release_date?: string;
  first_air_date?: string;
  last_air_date?: string;
  runtime?: number;
  episode_run_time?: number[];
  number_of_seasons?: number;
  number_of_episodes?: number;
  status?: string;
  genres?: Array<{ name: string }>;
  vote_average?: number;
  vote_count?: number;
  original_language?: string;
  networks?: Array<{ name: string }>;
  created_by?: Array<{ name: string }>;
  credits?: {
    cast?: Array<{ name: string; character?: string }>;
    crew?: Array<{ name: string; job?: string }>;
  };
  "watch/providers"?: {
    results?: Record<string, { flatrate?: Array<{ provider_name?: string }>; rent?: Array<{ provider_name?: string }>; buy?: Array<{ provider_name?: string }> }>;
  };
}

function providerLine(full: TmdbFull): DetailFact[] {
  const results = full["watch/providers"]?.results ?? {};
  for (const region of ["LK", "US"]) {
    const r = results[region];
    if (!r) continue;
    const names = (list?: Array<{ provider_name?: string }>) =>
      Array.from(new Set((list ?? []).map((p) => p.provider_name ?? "").filter(Boolean))).slice(0, 5).join(", ");
    const where = region === "LK" ? "" : " (US)";
    const facts = [
      ...fact(`Stream${where}`, names(r.flatrate)),
      ...fact(`Rent${where}`, names(r.rent)),
      ...fact(`Buy${where}`, names(r.buy)),
    ];
    if (facts.length) return facts;
  }
  return [];
}

async function tmdbDetails(kind: "movie" | "tv", id: string): Promise<TrendDetails | null> {
  const full = await tmdb<TmdbFull>(`/${kind}/${id}`, { append_to_response: "credits,watch/providers" });
  if (!full) return null;
  const crew = full.credits?.crew ?? [];
  const directors = crew.filter((c) => c.job === "Director").map((c) => c.name).slice(0, 2).join(", ");
  const rating =
    full.vote_average && (full.vote_count ?? 0) > 0 ? `${full.vote_average.toFixed(1)} / 10 from ${full.vote_count?.toLocaleString("en-US")} votes` : undefined;
  return {
    paragraphs: [full.tagline ? `“${full.tagline}”` : "", full.overview ?? ""].filter(Boolean),
    facts: [
      ...fact(kind === "movie" ? "Released" : "First aired", longDate(kind === "movie" ? full.release_date : full.first_air_date)),
      ...fact("Runtime", runtime(kind === "movie" ? full.runtime : full.episode_run_time?.[0])),
      ...fact("Seasons", full.number_of_seasons ? `${full.number_of_seasons} (${full.number_of_episodes ?? "?"} episodes)` : undefined),
      ...fact("Status", kind === "tv" ? full.status : undefined),
      ...fact("Genres", full.genres?.map((g) => g.name).join(", ")),
      ...fact("Rating", rating),
      ...fact("Director", directors),
      ...fact("Created by", full.created_by?.map((c) => c.name).slice(0, 3).join(", ")),
      ...fact("Network", full.networks?.map((n) => n.name).slice(0, 3).join(", ")),
      ...providerLine(full),
    ],
    people: (full.credits?.cast ?? []).slice(0, 12).map((c) => (c.character ? `${c.name} as ${c.character}` : c.name)),
    source: "TMDB",
  };
}

interface ItunesLookup {
  results?: Array<{
    longDescription?: string;
    shortDescription?: string;
    artistName?: string;
    primaryGenreName?: string;
    contentAdvisoryRating?: string;
    releaseDate?: string;
    trackTimeMillis?: number;
    trackRentalPrice?: number;
    trackPrice?: number;
    currency?: string;
  }>;
}

async function appleDetails(id: string): Promise<TrendDetails | null> {
  const data = await getJson<ItunesLookup>(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&country=us`);
  const m = data?.results?.[0];
  if (!m) return null;
  const money = (n?: number) => (n ? `$${n.toFixed(2)}` : undefined);
  const prices = [money(m.trackRentalPrice) && `rent ${money(m.trackRentalPrice)}`, money(m.trackPrice) && `buy ${money(m.trackPrice)}`]
    .filter(Boolean)
    .join(", ");
  return {
    paragraphs: [m.longDescription ?? m.shortDescription ?? ""].filter(Boolean),
    facts: [
      ...fact("Released", longDate(m.releaseDate)),
      ...fact("Runtime", runtime(m.trackTimeMillis ? m.trackTimeMillis / 60000 : undefined)),
      ...fact("Genre", m.primaryGenreName),
      ...fact("Rated", m.contentAdvisoryRating),
      ...fact("Director", m.artistName),
      ...fact("Apple TV (US)", prices ? prices[0].toUpperCase() + prices.slice(1) : undefined),
    ],
    source: "Apple TV",
  };
}

interface MazeFull {
  summary?: string;
  genres?: string[];
  premiered?: string;
  status?: string;
  runtime?: number;
  averageRuntime?: number;
  rating?: { average?: number | null };
  network?: { name?: string } | null;
  webChannel?: { name?: string } | null;
  schedule?: { days?: string[]; time?: string };
  _embedded?: {
    cast?: Array<{ person?: { name?: string }; character?: { name?: string } }>;
    previousepisode?: { name?: string; season?: number; number?: number; airdate?: string; summary?: string };
    nextepisode?: { name?: string; season?: number; number?: number; airdate?: string };
  };
}

async function mazeDetails(id: string): Promise<TrendDetails | null> {
  const show = await getJson<MazeFull>(
    `https://api.tvmaze.com/shows/${encodeURIComponent(id)}?embed[]=cast&embed[]=previousepisode&embed[]=nextepisode`
  );
  if (!show) return null;
  const prev = show._embedded?.previousepisode;
  const next = show._embedded?.nextepisode;
  const ep = (e?: { name?: string; season?: number; number?: number; airdate?: string }) =>
    e ? `S${e.season ?? "?"} E${e.number ?? "?"}${e.name ? ` “${e.name}”` : ""}${e.airdate ? `, ${longDate(e.airdate)}` : ""}` : undefined;
  const latest = prev?.summary ? plainText(prev.summary, 1200) : undefined;
  return {
    paragraphs: [plainText(show.summary, 3000) ?? "", latest ? `## Latest episode\n${latest}` : ""]
      .flatMap((p) => p.split("\n"))
      .filter(Boolean),
    facts: [
      ...fact("Watch on", show.webChannel?.name ?? show.network?.name),
      ...fact("Latest", ep(prev)),
      ...fact("Next", ep(next)),
      ...fact("Premiered", longDate(show.premiered)),
      ...fact("Status", show.status),
      ...fact("Runtime", runtime(show.averageRuntime ?? show.runtime)),
      ...fact("Genres", show.genres?.join(", ")),
      ...fact("Rating", show.rating?.average ? `${show.rating.average} / 10` : undefined),
    ],
    people: (show._embedded?.cast ?? [])
      .slice(0, 12)
      .map((c) => (c.character?.name ? `${c.person?.name ?? "?"} as ${c.character.name}` : c.person?.name ?? ""))
      .filter(Boolean),
    source: "TVmaze",
  };
}

// ---------- route ----------

// ---------- films from Wikipedia ----------

const WIKI_HEADERS = { "User-Agent": "FlowState/1.0 (personal trending page)", Accept: "application/json" };

interface WikidataEntity {
  labels?: { en?: { value?: string } };
  claims?: Record<string, Array<{ mainsnak?: { datavalue?: { value?: { id?: string; time?: string; amount?: string } | string } } }>>;
}

async function wikidata(ids: string[], props: string): Promise<Record<string, WikidataEntity>> {
  const unique = Array.from(new Set(ids)).slice(0, 50);
  if (unique.length === 0) return {};
  const data = await getJson<{ entities?: Record<string, WikidataEntity> }>(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&languages=en&languagefallback=1&props=${props}&ids=${unique.join("|")}`,
    { headers: WIKI_HEADERS }
  );
  return data?.entities ?? {};
}

function claimValues(entity: WikidataEntity | undefined, prop: string) {
  return (entity?.claims?.[prop] ?? []).map((c) => c.mainsnak?.datavalue?.value).filter((v) => typeof v === "object" && v) as Array<{
    id?: string;
    time?: string;
    amount?: string;
  }>;
}

/** Sections worth reading in the sheet, in the order they appear in the article. */
const WIKI_SECTIONS = /^(premise|plot|synopsis|story|release|reception|critical response|box office)$/i;

async function wikipediaDetails(pageid: string): Promise<TrendDetails | null> {
  const data = await getJson<{
    query?: { pages?: Array<{ title?: string; extract?: string; pageprops?: { wikibase_item?: string } }> };
  }>(
    `https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&prop=extracts|pageprops&ppprop=wikibase_item&explaintext=1&exsectionformat=wiki&pageids=${encodeURIComponent(pageid)}`,
    { headers: WIKI_HEADERS }
  );
  const page = data?.query?.pages?.[0];
  if (!page?.extract) return null;

  // Split the article into its intro and its == sections ==.
  const paragraphs: string[] = [];
  const people: string[] = [];
  let section = "";
  let inSection = 0;
  let total = 0;
  for (const raw of page.extract.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const heading = line.match(/^(=+)\s*(.*?)\s*=+$/);
    if (heading) {
      if (heading[1].length === 2) {
        section = heading[2];
        inSection = 0;
        if (WIKI_SECTIONS.test(section)) paragraphs.push(`## ${section}`);
      }
      continue;
    }
    if (/^cast$/i.test(section)) {
      const person = line.split(/:\s/)[0].replace(/\s+/g, " ");
      if (people.length < 12 && / as /.test(person) && person.length <= 80) people.push(person);
      continue;
    }
    const keep = section === "" || (WIKI_SECTIONS.test(section) && (/^(premise|plot|synopsis|story)$/i.test(section) || inSection < 2));
    if (!keep || line.length < 40 || total > 9000) continue;
    paragraphs.push(line);
    inSection += 1;
    total += line.length;
  }
  while (paragraphs.length && paragraphs[paragraphs.length - 1].startsWith("## ")) paragraphs.pop();
  // Drop a heading left with nothing under it.
  const cleaned = paragraphs.filter((p, i) => !(p.startsWith("## ") && (paragraphs[i + 1] ?? "## ").startsWith("## ")));

  const entity = (await wikidata(page.pageprops?.wikibase_item ? [page.pageprops.wikibase_item] : [], "claims"))[
    page.pageprops?.wikibase_item ?? ""
  ];
  const ids = (prop: string) => claimValues(entity, prop).flatMap((v) => (v.id ? [v.id] : []));
  const labels = await wikidata([...ids("P57"), ...ids("P136"), ...ids("P750")], "labels");
  const names = (prop: string, n: number) =>
    Array.from(new Set(ids(prop).map((id) => labels[id]?.labels?.en?.value).filter(Boolean) as string[])).slice(0, n);
  const released = claimValues(entity, "P577")
    .flatMap((v) => {
      const m = v.time?.match(/^\+(\d{4})-(\d{2})-(\d{2})/);
      return m && m[2] !== "00" && m[3] !== "00" ? [`${m[1]}-${m[2]}-${m[3]}`] : [];
    })
    .sort()[0];
  const minutes = Number(claimValues(entity, "P2047")[0]?.amount ?? NaN);
  const genres = names("P136", 3).map((g) => g.replace(/\s+film$/i, "")).map((g) => g[0].toUpperCase() + g.slice(1));

  return {
    paragraphs: cleaned,
    facts: [
      ...fact("Released", longDate(released)),
      ...fact("Runtime", Number.isFinite(minutes) && minutes > 0 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : undefined),
      ...fact("Genres", genres.join(", ")),
      ...fact("Director", names("P57", 2).join(", ")),
      ...fact("From", names("P750", 3).join(", ")),
    ],
    people: people.length ? people : undefined,
    source: "Wikipedia and Wikidata",
  };
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const section = params.get("section");
  const id = params.get("id") ?? "";
  if (!isFeedSection(section)) return NextResponse.json({ error: "Unknown section" }, { status: 400 });

  let details: TrendDetails | null = null;
  const tmdbId = id.match(/^(movie|tv)-tmdb-(\d+)$/);
  if (tmdbId) details = await tmdbDetails(tmdbId[1] as "movie" | "tv", tmdbId[2]);
  else if (section === "movies" && /^movie-wiki-\d+$/.test(id)) details = await wikipediaDetails(id.slice(11));
  else if (section === "movies" && /^movie-\d+$/.test(id)) details = await appleDetails(id.slice(6));
  else if (section === "tv" && /^tv-\d+$/.test(id)) details = await mazeDetails(id.slice(3));
  else details = await pageDetails(section, params.get("url"));

  if (!details || (details.paragraphs.length === 0 && details.facts.length === 0)) {
    return NextResponse.json({ error: "Couldn't read the full details just now" }, { status: 502 });
  }
  return NextResponse.json(details, {
    headers: { "Cache-Control": `public, s-maxage=${HOURS * 3600}, stale-while-revalidate=86400` },
  });
}

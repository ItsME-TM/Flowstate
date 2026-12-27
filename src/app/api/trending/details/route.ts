// Full details for one Trending item, shown when it is pressed and held:
// plot, cast and where to watch for movies and shows, the full terms for a card offer,
// and the full terms for a food deal. Pages are read only from the sources the lists use.
import { NextResponse } from "next/server";
import { fightLine, ufcEvent } from "@/lib/ufc";
import { decodeEntities, isFeedSection, plainText, type DetailFact, type ItemSection, type TrendDetails } from "@/lib/trending";

export const revalidate = 21600;

const HOURS = 6;
const UA = { "User-Agent": "Mozilla/5.0 (compatible; FlowState/1.0)", Accept: "*/*" };

/** Only pages from the sites the lists come from are read. */
const ALLOWED_HOSTS: Record<ItemSection, RegExp> = {
  movies: /^$/,
  tv: /^$/,
  tech: /(^|\.)(anthropic\.com|openai\.com|deepmind\.google|blog\.google|huggingface\.co|simonwillison\.net|cursor\.com|code\.visualstudio\.com|github\.blog|devblogs\.microsoft\.com|nextjs\.org|blog\.rust-lang\.org|vercel\.com|technologyreview\.com)$|^github\.com$/i,
  cards: /^anybanq\.lk$/i,
  food: /(^|\.)(mypromo\.lk|dfcc\.lk|americanexpress\.lk|nationstrust\.com|anybanq\.lk)$/i,
  ufc: /(^|\.)ufc\.com$/i,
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

async function pageDetails(section: ItemSection, url: string | null): Promise<TrendDetails | null> {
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

const WIKI_HEADERS = { "User-Agent": "FlowState/1.0 (personal trending page)", Accept: "text/html" };

/** Sections worth reading in the sheet, in the order they appear in the article. */
const WIKI_SECTIONS = /^(premise|plot|synopsis|story|release|reception|critical response|box office)$/i;
const FULL_SECTIONS = /^(premise|plot|synopsis|story)$/i;

/** The article's title from its Wikipedia link. */
function wikiTitle(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.hostname !== "en.wikipedia.org" || !u.pathname.startsWith("/wiki/")) return null;
    const title = decodeURIComponent(u.pathname.slice(6));
    // Film titles can have a colon; Wikipedia's own pages (File:, Help: and so on) are skipped.
    const namespace = /^(file|image|special|talk|user|wikipedia|template|category|help|portal|draft|module|mediawiki)( talk)?:/i;
    return title && !namespace.test(title) ? title : null;
  } catch {
    return null;
  }
}

/** Removes the spaces left where links were, as in "Hindi -language" or "Utekar ,". */
function tidy(text: string | undefined): string | undefined {
  return text
    ?.replace(/\s+([,.;:!?)\]])/g, "$1")
    .replace(/([(\[])\s+/g, "$1")
    .replace(/(\w) -(\w)/g, "$1-$2");
}

/** Plain text of an infobox value, split into its list items. */
function infoboxValues(html: string): string[] {
  const marked = html
    .replace(/<br\s*\/?>/gi, "|")
    .replace(/<\/li>/gi, "|")
    .replace(/<\/div>/gi, "|");
  return (tidy(plainText(marked, 2000)) ?? "")
    .replace(/\(\s*\d{4}-\d{2}-\d{2}\s*\)/g, "")
    .split("|")
    .map((v) => v.replace(/\s+/g, " ").trim())
    .filter((v) => v.length > 0);
}

async function wikipediaDetails(url: string | null): Promise<TrendDetails | null> {
  const title = wikiTitle(url);
  if (!title) return null;
  const raw = await getText(`https://en.wikipedia.org/api/rest_v1/page/html/${encodeURIComponent(title.replace(/ /g, "_"))}`, {
    headers: WIKI_HEADERS,
  });
  if (!raw) return null;
  // Footnote markers, hidden text and styles are dropped before reading.
  const html = raw
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, " ")
    .replace(/<span[^>]*display:\s*none[^>]*>[\s\S]*?<\/span>/gi, " ");

  // The infobox: Directed by, Starring, Release date and the rest.
  const box: Record<string, string[]> = {};
  for (const m of html.matchAll(/<th[^>]*infobox-label[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*infobox-data[^>]*>([\s\S]*?)<\/td>/gi)) {
    const label = plainText(m[1], 60)?.toLowerCase();
    if (label && !box[label]) box[label] = infoboxValues(m[2]);
  }
  const pick = (...labels: string[]) => labels.map((l) => box[l]).find((v) => v?.length) ?? [];

  // The text: intro, then plot and a little on release and reception.
  const body = html.replace(/<table\b[\s\S]*?<\/table>/gi, " ").replace(/<div[^>]*role="navigation"[\s\S]*?<\/div>/gi, " ");
  const paragraphs: string[] = [];
  const cast: string[] = [];
  let section = "";
  let inSection = 0;
  let total = 0;
  for (const m of body.matchAll(/<(h2|p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const tag = m[1].toLowerCase();
    // A cast line keeps only its own text, not the list nested under it.
    const inner = tag === "li" ? m[2].split(/<ul\b/i)[0] : m[2];
    const text = tidy(plainText(inner, 3000));
    if (!text) continue;
    if (tag === "h2") {
      section = text;
      inSection = 0;
      if (WIKI_SECTIONS.test(section)) paragraphs.push(`## ${section}`);
      continue;
    }
    if (tag === "li") {
      if (/^cast$/i.test(section) && cast.length < 12) {
        const person = text.split(/[:,.] /)[0].trim();
        if (/ as /.test(person) && person.length <= 80) cast.push(person);
      }
      continue;
    }
    const keep = section === "" || (WIKI_SECTIONS.test(section) && (FULL_SECTIONS.test(section) || inSection < 2));
    if (!keep || text.length < 40 || total > 9000) continue;
    paragraphs.push(text);
    inSection += 1;
    total += text.length;
  }
  while (paragraphs.length && paragraphs[paragraphs.length - 1].startsWith("## ")) paragraphs.pop();
  const cleaned = paragraphs.filter((p, i) => !(p.startsWith("## ") && (paragraphs[i + 1] ?? "## ").startsWith("## ")));

  const starring = pick("starring");
  const released = pick("release date", "release dates")[0];
  return {
    paragraphs: cleaned,
    facts: [
      ...fact("Released", released),
      ...fact("Runtime", pick("running time")[0]),
      ...fact("Director", pick("directed by").slice(0, 2).join(", ")),
      ...fact("From", pick("distributed by", "production companies", "production company").slice(0, 3).join(", ")),
      ...fact("Country", pick("country", "countries").slice(0, 2).join(", ")),
      ...fact("Language", pick("language", "languages").slice(0, 2).join(", ")),
    ],
    people: cast.length ? cast : starring.length ? starring.slice(0, 12) : undefined,
    source: "Wikipedia",
  };
}

// ---------- UFC: the full fight card ----------

function validZone(tz: string | null): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

async function ufcDetails(id: string, tz: string): Promise<TrendDetails | null> {
  const event = await ufcEvent(id.slice(4), HOURS);
  if (!event) return null;
  const when = (at: string | undefined) =>
    at
      ? new Date(at).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz })
      : undefined;
  const paragraphs: string[] = [];
  const names = [...new Set(event.fights.map((f) => f.card))];
  for (const name of names) {
    const card = event.cards.find((c) => c.name === name);
    const time = when(card?.at);
    paragraphs.push(`## ${name}${time ? ` · ${time}` : ""}`);
    paragraphs.push(...event.fights.filter((f) => f.card === name).map(fightLine));
  }
  const on = [...new Set(event.cards.map((c) => c.on).filter(Boolean))].join(", ");
  return {
    paragraphs,
    facts: [...fact("Fights", event.fights.length || undefined), ...fact("Watch on", on)],
    source: "UFC.com",
  };
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const section = params.get("section");
  const id = params.get("id") ?? "";
  if (!isFeedSection(section) && section !== "cards") return NextResponse.json({ error: "Unknown section" }, { status: 400 });

  let details: TrendDetails | null = null;
  const tmdbId = id.match(/^(movie|tv)-tmdb-(\d+)$/);
  if (tmdbId) details = await tmdbDetails(tmdbId[1] as "movie" | "tv", tmdbId[2]);
  else if (section === "movies" && /^movie-wiki-\d+$/.test(id)) details = await wikipediaDetails(params.get("url"));
  else if (section === "movies" && /^movie-\d+$/.test(id)) details = await appleDetails(id.slice(6));
  else if (section === "tv" && /^tv-\d+$/.test(id)) details = await mazeDetails(id.slice(3));
  else if (section === "ufc" && /^ufc-[a-z0-9-]+$/.test(id)) details = await ufcDetails(id, validZone(params.get("tz")));
  else details = await pageDetails(section, params.get("url"));

  if (!details || (details.paragraphs.length === 0 && details.facts.length === 0)) {
    return NextResponse.json({ error: "Couldn't read the full details just now" }, { status: 502 });
  }
  return NextResponse.json(details, {
    headers: { "Cache-Control": `public, s-maxage=${HOURS * 3600}, stale-while-revalidate=86400` },
  });
}

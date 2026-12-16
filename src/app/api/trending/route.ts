// Trending feeds for Movies, TV, Food deals and Tech (Music stays on /api/songs).
// Every source is free and needs no key. Answers are cached on Vercel for a few hours.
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

async function movies(): Promise<TrendItem[]> {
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

async function tv(): Promise<TrendItem[]> {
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

// ---------- Food deals: Sri Lankan bank card dining offers ----------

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
    const valid = plainText(part.match(/<p class="cardOfferValid">([\s\S]*?)<\/p>/)?.[1], 140);
    const percent = plainText(part.match(/<div class="Offerpercentage"><p>([\s\S]*?)<\/p>/)?.[1], 30);
    const image = part.match(/class="offerMainImage"[^>]*src="([^"]+)"/)?.[1];
    const place = text
      .match(/(?:Savings?|off)(?: on [^.]*?)? at (.+?)(?:\.\s|\.$|$)/i)?.[1]
      ?.replace(/\s+(?:for|on)\s+(?:total\s+)?bills?\b[\s\S]*$/i, "")
      .trim();
    const minimum = text.match(/bills?\s+(?:over|above)\s+Rs\.?\s*([\d,]+)/i)?.[1];
    const validText = valid?.replace(/^valid\s+/i, "");
    const url = `https://www.dfcc.lk${href}`;
    return [
      {
        id: `food-dfcc-${href}`,
        section: "food",
        title: place ?? text.split(".")[0],
        subtitle: "DFCC Bank cards",
        summary: text,
        image: safeUrl(image),
        url,
        group: "DFCC",
        badge: percent,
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
    const title = plainText(body.match(/<div class="alloffer-heading">([\s\S]*?)<\/div>/)?.[1], 80);
    if (!title) return [];
    const value = plainText(body.match(/<div class="value-limit">\s*<span>([\s\S]*?)<\/span>/)?.[1], 40);
    const place = plainText(body.match(/fa-map-marker[^>]*><\/i>\s*<span>([\s\S]*?)<\/span>/)?.[1], 60);
    const valid = plainText(body.match(/\.\.\.\s*<div>([\s\S]*?)<\/div>/)?.[1], 140);
    const image = body.match(/<div class="alloffer-image"><img src="([^"]+)"/)?.[1];
    const url = `https://www.americanexpress.lk/en/offers/dining-offers/${slug}`;
    return [
      {
        id: `food-amex-${slug}`,
        section: "food",
        title,
        subtitle: ["American Express (Nations Trust Bank)", place].filter(Boolean).join(" · "),
        image: safeUrl(image),
        url,
        group: "Amex",
        badge: value?.replace(/\s*Savings?$/i, " off"),
        note: valid,
        links: [{ label: "Offer details", url }],
      },
    ];
  });
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Last date written in an offer's validity text ("1st to 31st December 2026"), if any. */
function offerEnds(text: string | undefined): number | null {
  if (!text) return null;
  const re = /(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]+)\s*,?\s*(\d{4})/gi;
  let last: number | null = null;
  for (const m of text.matchAll(re)) {
    const month = MONTHS.findIndex((name) => name.startsWith(m[2].toLowerCase().slice(0, 3)));
    if (month >= 0) last = Date.UTC(Number(m[3]), month, Number(m[1]), 23, 59);
  }
  return last;
}

async function food(): Promise<TrendItem[]> {
  const lists = await Promise.all([dfccDining(), amexDining()]);
  const now = Date.now();
  // Drop offers that have already ended, then mix the banks so one doesn't fill the top.
  const live = lists.map((list) => list.filter((item) => (offerEnds(item.note) ?? now) >= now));
  const mixed: TrendItem[] = [];
  for (let i = 0; i < Math.max(...live.map((l) => l.length)); i++) {
    for (const list of live) if (list[i]) mixed.push(list[i]);
  }
  return mixed;
}

// ---------- route ----------

const LOADERS: Record<FeedSection, () => Promise<TrendItem[]>> = { movies, tv, food, tech };
const SOURCES: Record<FeedSection, string> = {
  movies: "Apple TV top movies (US)",
  tv: "TVmaze, new episodes this week",
  food: "DFCC Bank and American Express (Nations Trust Bank) dining offers",
  tech: "The Verge, TechCrunch and Engadget",
};

export async function GET(req: Request) {
  const section = new URL(req.url).searchParams.get("section");
  if (!isFeedSection(section)) {
    return NextResponse.json({ error: "Unknown section" }, { status: 400 });
  }
  const items = await LOADERS[section]();
  if (items.length === 0) {
    return NextResponse.json({ error: "Couldn't reach the source just now" }, { status: 502 });
  }
  const body: TrendResponse = { section, items, updatedAt: new Date().toISOString(), source: SOURCES[section] };
  return NextResponse.json(body, {
    headers: { "Cache-Control": `public, s-maxage=${HOURS[section] * 3600}, stale-while-revalidate=86400` },
  });
}

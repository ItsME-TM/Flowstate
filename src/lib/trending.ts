// Trending: shared types and helpers for the Trending app (Music, Movies, TV, Food deals, My cards, Tech, UFC).
// Music keeps its own types in songs.ts; the other tabs share one simple item shape. My cards builds its items on the
// device from lib/cardDeals.ts; the rest come ready from /api/trending.

export type TrendSection = "music" | "movies" | "tv" | "food" | "cards" | "tech" | "ufc";
/** Tabs made of TrendItems. */
export type ItemSection = Exclude<TrendSection, "music">;
/** Tabs that /api/trending answers for. */
export type FeedSection = Exclude<ItemSection, "cards">;

export const FEED_SECTIONS: FeedSection[] = ["movies", "tv", "food", "tech", "ufc"];

export interface TrendLink {
  label: string;
  url: string;
}

export interface TrendItem {
  id: string;
  section: ItemSection;
  title: string;
  /** Director, network, bank, card or news source. */
  subtitle?: string;
  summary?: string;
  image?: string;
  /** Main link: the movie, show, offer or article page. */
  url?: string;
  /** ISO date: release, latest episode, published. */
  date?: string;
  /** Filter chip this item belongs to (genre, network, bank, kind of shop). */
  group?: string;
  /** Short highlight: chart place, rating or discount. */
  badge?: string;
  /** Plain-text note, such as when an offer is valid. */
  note?: string;
  /** Food and card deals: ISO time after which it is no longer shown (see lib/foodDeals.ts). */
  hideAfter?: string;
  links?: TrendLink[];
  /** UFC: when each part of the card starts (ISO), shown in the reader's own time zone. */
  times?: Array<{ label: string; at: string }>;
}

/** Full details shown when an item is pressed and held. */
export interface DetailFact {
  label: string;
  value: string;
}

export interface TrendDetails {
  /** Plain paragraphs; a line starting "## " is a heading. */
  paragraphs: string[];
  facts: DetailFact[];
  people?: string[];
  source?: string;
}

export interface TrendResponse {
  section: FeedSection;
  items: TrendItem[];
  updatedAt: string;
  /** Where the list comes from, shown under it. */
  source: string;
}

export function isFeedSection(value: string | null): value is FeedSection {
  return !!value && (FEED_SECTIONS as string[]).includes(value);
}

export function youtubeSearch(query: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
}

// ---------- tiny text helpers (feeds are XML/HTML; no parser library) ----------

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

export function stripCdata(text: string): string {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
}

/** Plain text from a bit of HTML, cut to a length. */
export function plainText(html: string | undefined, max = 220): string | undefined {
  if (!html) return undefined;
  const text = decodeEntities(stripCdata(html).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).trim()}…`;
}

/** Inner text of the first <tag>…</tag> in an XML block. */
export function tagText(block: string, tag: string): string | undefined {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
  return m ? stripCdata(m[1]).trim() : undefined;
}

/** An attribute of the first <tag …> in a block. */
export function tagAttr(block: string, tag: string, attr: string): string | undefined {
  const m = block.match(new RegExp(`<${tag}\\s[^>]*\\b${attr}="([^"]*)"`, "i"));
  return m ? decodeEntities(m[1]) : undefined;
}

export function blocks(xml: string, tag: string): string[] {
  return xml.match(new RegExp(`<${tag}[\\s>][\\s\\S]*?</${tag}>`, "gi")) ?? [];
}

export function toIso(date: string | undefined): string | undefined {
  if (!date) return undefined;
  const t = Date.parse(date);
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
}

/** Only http(s) links leave the server. */
export function safeUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

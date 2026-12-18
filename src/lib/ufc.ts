// Trending > UFC: upcoming events and their fight cards, read from UFC's own public event pages.
// Used on the server only: by the UFC list, the details popup and the three-times-a-week refresh that
// saves the events for the Telegram reminders.

import { decodeEntities, plainText } from "@/lib/trending";

export const UFC_SITE = "https://www.ufc.com";
const UA = { "User-Agent": "Mozilla/5.0 (compatible; FlowState/1.0)", Accept: "text/html" };

export interface UfcFight {
  card: string;
  weight?: string;
  red: string;
  blue: string;
  redRank?: string;
  blueRank?: string;
  redCountry?: string;
  blueCountry?: string;
}

export interface UfcCard {
  /** "Main Card", "Prelims", "Early Prelims". */
  name: string;
  /** ISO start time. */
  at?: string;
  /** Where to watch, as UFC lists it. */
  on?: string;
}

export interface UfcEvent {
  /** The event page's own path, e.g. "ufc-336" or "ufc-fight-night-january-16-2027". */
  slug: string;
  /** "UFC 336" or "UFC Fight Night". */
  name: string;
  /** The main event, e.g. "Rodriguez vs Garcia". */
  headline?: string;
  /** ISO: when the first fight of the night starts. */
  startsAt: string;
  /** ISO: when the main card starts. */
  mainCardAt?: string;
  venue?: string;
  url: string;
  image?: string;
  cards: UfcCard[];
  fights: UfcFight[];
}

async function page(path: string, revalidateHours: number): Promise<string | null> {
  try {
    const res = await fetch(`${UFC_SITE}${path}`, { headers: UA, next: { revalidate: revalidateHours * 3600 } });
    if (!res.ok) {
      console.warn("ufc.com", res.status, path);
      return null;
    }
    return await res.text();
  } catch (e) {
    console.warn("ufc.com failed", String(e), path);
    return null;
  }
}

function text(html: string | undefined): string | undefined {
  return plainText(html, 300);
}

function iso(seconds: string | undefined): string | undefined {
  const n = Number(seconds);
  return Number.isFinite(n) && n > 1_000_000_000 ? new Date(n * 1000).toISOString() : undefined;
}

function eventName(slug: string): string {
  const numbered = slug.match(/^ufc-(\d+)$/);
  if (numbered) return `UFC ${numbered[1]}`;
  if (slug.startsWith("ufc-fight-night")) return "UFC Fight Night";
  return slug
    .split("-")
    .map((w) => (w === "ufc" ? "UFC" : w[0].toUpperCase() + w.slice(1)))
    .join(" ");
}

/** Upcoming events from UFC's events page, soonest first. */
export async function ufcUpcoming(revalidateHours = 6): Promise<UfcEvent[]> {
  const html = await page("/events", revalidateHours);
  if (!html) return [];
  const now = Date.now();
  const seen = new Set<string>();
  const events: UfcEvent[] = [];
  for (const chunk of html.split(/class="c-card-event--result"/).slice(1)) {
    const slug = chunk.match(/href="\/event\/([a-z0-9-]+)/i)?.[1];
    if (!slug || seen.has(slug)) continue;
    const main = iso(chunk.match(/data-main-card-timestamp="(\d+)"/)?.[1]);
    const prelims = iso(chunk.match(/data-prelims-card-timestamp="(\d+)"/)?.[1]);
    const early = iso(chunk.match(/data-early-prelims-timestamp="(\d+)"/)?.[1]);
    const startsAt = [early, prelims, main].filter(Boolean).sort()[0];
    if (!startsAt || !main) continue;
    // Keep events until their main card has had a few hours to finish.
    if (Date.parse(main) + 6 * 3600_000 < now) continue;
    seen.add(slug);
    const headline =
      text(chunk.match(/c-card-event--result__headline[^>]*>([\s\S]*?)<\/h3>/)?.[1]) ??
      decodeEntities(chunk.match(/data-fight-label="([^"]+)"/)?.[1] ?? "") ??
      undefined;
    const venueRaw =
      text(chunk.match(/c-card-event--result__location[^>]*>([\s\S]*?)<\/div>\s*<\/div>/)?.[1]) ??
      text(chunk.match(/field--name-venue[^>]*>([\s\S]*?)<\/div>/)?.[1]);
    const venue = venueRaw?.replace(/\s+,/g, ",").replace(/\s+/g, " ").trim();
    const image = chunk.match(/<img[^>]+src="(https:\/\/ufc\.com\/images\/[^"]+)"/)?.[1];
    events.push({
      slug,
      name: eventName(slug),
      headline: headline && !/^TBD vs TBD$/i.test(headline) ? headline : undefined,
      startsAt,
      mainCardAt: main,
      venue: venue || undefined,
      url: `${UFC_SITE}/event/${slug}`,
      image: image ? decodeEntities(image) : undefined,
      cards: [],
      fights: [],
    });
  }
  return events.sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 12);
}

/** The full fight card of one event, with each part's start time when UFC has set it. */
export async function ufcEvent(slug: string, revalidateHours = 6): Promise<Pick<UfcEvent, "cards" | "fights" | "headline" | "venue"> | null> {
  if (!/^[a-z0-9-]+$/i.test(slug)) return null;
  const html = await page(`/event/${slug}`, revalidateHours);
  if (!html) return null;

  // Each part of the card (Main Card, Prelims, Early Prelims) opens with a broadcaster block that
  // carries its name and start time. Far-off events have one unnamed block for the whole card.
  const starts = [...html.matchAll(/class="c-event-fight-card-broadcaster__container"/g)].map((m) => {
    const at = m.index ?? 0;
    const head = html.slice(at, at + 2500);
    const name = text(head.match(/broadcaster__card-title[^>]*>([\s\S]*?)<\/div>/)?.[1]);
    return {
      at,
      name: name || "Fight card",
      time: iso(head.match(/broadcaster__time[^>]*data-timestamp="(\d+)"/)?.[1]),
      on: text(head.match(/broadcaster__name[^>]*>([\s\S]*?)<\/div>/)?.[1]),
    };
  });
  const cards: UfcCard[] = starts.map((s) => ({ name: s.name, at: s.time, on: s.on || undefined }));

  const fights: UfcFight[] = [];
  const blocks = html.split(/class="c-listing-fight"/).slice(1);
  let offset = html.indexOf('class="c-listing-fight"');
  for (const block of blocks) {
    const card = [...starts].reverse().find((s) => s.at <= offset)?.name ?? "Fight card";
    offset += block.length + 'class="c-listing-fight"'.length;
    const name = (side: "red" | "blue") => {
      const m = block.match(new RegExp(`c-listing-fight__corner-name--${side}"[^>]*>([\\s\\S]*?)<\\/div>`))?.[1];
      return text(m?.replace(/<\/span>/g, " </span>"))?.replace(/\s+/g, " ").trim();
    };
    const red = name("red");
    const blue = name("blue");
    if (!red || !blue) continue;
    const ranks = [...(block.match(/c-listing-fight__class--desktop[\s\S]*?<\/div>\s*<\/div>/)?.[0] ?? "").matchAll(
      /c-listing-fight__corner-rank[^>]*>\s*<span>([^<]*)<\/span>/g
    )].map((m) => m[1].trim());
    const countries = [...block.matchAll(/c-listing-fight__country-text[^>]*>([^<]*)</g)].map((m) => m[1].trim());
    fights.push({
      card,
      weight: text(block.match(/c-listing-fight__class-text[^>]*>([\s\S]*?)<\/div>/)?.[1])?.replace(/\s*Bout$/i, ""),
      red,
      blue,
      redRank: ranks[0] || undefined,
      blueRank: ranks[1] || undefined,
      redCountry: countries[0] || undefined,
      blueCountry: countries[1] || undefined,
    });
  }

  const headline = fights[0] ? `${fights[0].red.split(" ").slice(-1)[0]} vs ${fights[0].blue.split(" ").slice(-1)[0]}` : undefined;
  const venue = text(html.match(/field--name-venue[^>]*>([\s\S]*?)<\/div>/)?.[1]);
  return { cards, fights, headline, venue };
}

/** One line for a fight, e.g. "Yair Rodriguez (#8) vs Steve Garcia (#10) · Featherweight". */
export function fightLine(f: UfcFight): string {
  const side = (name: string, rank?: string) => (rank ? `${name} (${rank})` : name);
  return `${side(f.red, f.redRank)} vs ${side(f.blue, f.blueRank)}${f.weight ? ` · ${f.weight}` : ""}`;
}

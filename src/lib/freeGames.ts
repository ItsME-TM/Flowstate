// Game Tracker > Free now: PC games that are free to keep for a short time (Epic Games Store,
// Steam, GOG and other stores), read from two free sources that need no key or account:
// - Epic's own store feed of its weekly free games (also lists the next ones coming)
// - GamerPower's giveaways list, which covers Steam, GOG, Ubisoft, itch.io and the other stores
//   (its terms ask that GamerPower is named as the source, which the tab does)
//
// Pure functions only, so the tests can run them on sample data. The fetching is in
// lib/freeGamesFetch.ts, used by /api/games/free (the tab) and /api/games/free/refresh (the
// twice-daily check that saves new offers and sends one Telegram message for each new one).

export type FreeGameStore = "epic" | "steam" | "gog" | "ubisoft" | "itch" | "indiegala" | "ea" | "battlenet" | "other";

export interface FreeGame {
  /**
   * One free period of one game in one store: store, name and the day the offer started.
   * A Telegram alert goes once for each key, so a game that stays free for a week is sent once,
   * and the same game given away again later (a new start day) is sent again.
   */
  key: string;
  store: FreeGameStore;
  title: string;
  /** Where to claim it. */
  url: string;
  image?: string;
  /** ISO times. */
  startsAt?: string;
  endsAt?: string;
  /** The usual price, as the source shows it (e.g. "$19.99"). */
  worth?: string;
  /** Epic's next free games, not free yet. */
  upcoming?: boolean;
  source: "epic" | "gamerpower";
}

export const STORE_LABELS: Record<FreeGameStore, string> = {
  epic: "Epic Games",
  steam: "Steam",
  gog: "GOG",
  ubisoft: "Ubisoft",
  itch: "itch.io",
  indiegala: "IndieGala",
  ea: "EA app",
  battlenet: "Battle.net",
  other: "Other",
};

/** Lower-case letters and digits only, words joined by "-": the same game reads the same in both sources. */
export function titleSlug(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[™®©]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** The offer's key (see FreeGame.key). */
export function offerKey(store: FreeGameStore, title: string, startsAt?: string): string {
  const day = startsAt && !Number.isNaN(Date.parse(startsAt)) ? new Date(startsAt).toISOString().slice(0, 10) : "open";
  return `${store}:${titleSlug(title) || "game"}:${day}`;
}

function isoOrUndefined(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim() || /^n\/?a$/i.test(value.trim())) return undefined;
  // GamerPower writes "2026-12-31 23:59:00" (no zone; it's UTC). Epic writes full ISO times.
  const text = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(value.trim()) ? value.trim().replace(" ", "T") + "Z" : value;
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

/** The usual price, or nothing when the source has none ("N/A", "0", "$0.00"). */
function worthText(value: unknown): string | undefined {
  if (typeof value !== "string" || !/[1-9]/.test(value) || value.length > 20) return undefined;
  return value.trim();
}

function safeHttpsUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const u = new URL(value);
    return u.protocol === "https:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Epic Games Store (store-site-backend-static.ak.epicgames.com/freeGamesPromotions)
// ---------------------------------------------------------------------------

interface EpicOffer {
  startDate?: string;
  endDate?: string;
  discountSetting?: { discountType?: string; discountPercentage?: number };
}

interface EpicElement {
  title?: string;
  productSlug?: string | null;
  urlSlug?: string | null;
  offerType?: string;
  keyImages?: { type?: string; url?: string }[];
  catalogNs?: { mappings?: { pageSlug?: string; pageType?: string }[] | null };
  offerMappings?: { pageSlug?: string; pageType?: string }[] | null;
  price?: { totalPrice?: { discountPrice?: number; originalPrice?: number; fmtPrice?: { originalPrice?: string } } };
  promotions?: {
    promotionalOffers?: { promotionalOffers?: EpicOffer[] }[];
    upcomingPromotionalOffers?: { promotionalOffers?: EpicOffer[] }[];
  } | null;
}

/** A 100% discount (Epic writes it as "pay 0% of the price"). */
function isFreeOffer(o: EpicOffer): boolean {
  return o.discountSetting?.discountPercentage === 0;
}

function epicPageSlug(e: EpicElement): string | undefined {
  const mapped =
    e.catalogNs?.mappings?.find((m) => m.pageType === "productHome")?.pageSlug ??
    e.offerMappings?.find((m) => m.pageType === "productHome")?.pageSlug ??
    e.catalogNs?.mappings?.[0]?.pageSlug ??
    e.offerMappings?.[0]?.pageSlug;
  const slug = mapped || e.productSlug?.replace(/\/home$/, "") || undefined;
  return slug && /^[a-z0-9-]+$/i.test(slug) ? slug : undefined;
}

function epicImage(e: EpicElement): string | undefined {
  const order = ["OfferImageWide", "DieselStoreFrontWide", "Thumbnail", "OfferImageTall"];
  for (const type of order) {
    const url = safeHttpsUrl(e.keyImages?.find((k) => k.type === type)?.url);
    if (url) return url;
  }
  return safeHttpsUrl(e.keyImages?.[0]?.url);
}

/** Epic's free games now (and, with upcoming: true, the next ones). Mystery games without a page are left out. */
export function parseEpic(json: unknown, now: Date = new Date()): FreeGame[] {
  const elements = (json as { data?: { Catalog?: { searchStore?: { elements?: EpicElement[] } } } })?.data?.Catalog
    ?.searchStore?.elements;
  if (!Array.isArray(elements)) return [];
  const out: FreeGame[] = [];
  const t = now.getTime();
  for (const e of elements) {
    const title = typeof e?.title === "string" ? e.title.trim() : "";
    const slug = epicPageSlug(e);
    if (!title || !slug || /^mystery game/i.test(title)) continue;
    const live = (e.promotions?.promotionalOffers ?? []).flatMap((p) => p.promotionalOffers ?? []).find(
      (o) =>
        isFreeOffer(o) &&
        (!o.startDate || Date.parse(o.startDate) <= t) &&
        (!o.endDate || Date.parse(o.endDate) > t)
    );
    const next = (e.promotions?.upcomingPromotionalOffers ?? [])
      .flatMap((p) => p.promotionalOffers ?? [])
      .find((o) => isFreeOffer(o) && (!o.endDate || Date.parse(o.endDate) > t));
    const offer = live ?? next;
    if (!offer) continue;
    // A live offer must really cost nothing now (a 0% "discount setting" alone isn't proof).
    if (live && typeof e.price?.totalPrice?.discountPrice === "number" && e.price.totalPrice.discountPrice !== 0) continue;
    const startsAt = isoOrUndefined(offer.startDate);
    out.push({
      key: offerKey("epic", title, startsAt),
      store: "epic",
      title,
      url: `https://store.epicgames.com/en-US/p/${slug}`,
      image: epicImage(e),
      startsAt,
      endsAt: isoOrUndefined(offer.endDate),
      worth: worthText(e.price?.totalPrice?.fmtPrice?.originalPrice),
      upcoming: live ? undefined : true,
      source: "epic",
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// GamerPower (www.gamerpower.com/api/giveaways?type=game&platform=pc)
// ---------------------------------------------------------------------------

interface GamerPowerGiveaway {
  id?: number;
  title?: string;
  worth?: string;
  image?: string;
  thumbnail?: string;
  open_giveaway_url?: string;
  gamerpower_url?: string;
  published_date?: string;
  end_date?: string;
  type?: string;
  platforms?: string;
  status?: string;
}

/** Which store a GamerPower giveaway is for, from its platforms text (e.g. "PC, Steam"). */
export function storeFromPlatforms(platforms: string, title = ""): FreeGameStore | null {
  const p = platforms.toLowerCase();
  if (/epic/.test(p)) return "epic";
  if (/steam/.test(p)) return "steam";
  if (/\bgog\b/.test(p)) return "gog";
  if (/ubisoft|uplay/.test(p)) return "ubisoft";
  if (/itch/.test(p)) return "itch";
  if (/\bea\b|origin/.test(p)) return "ea";
  if (/battle\.?net/.test(p)) return "battlenet";
  if (/indiegala/.test(p) || /\(indiegala\)/i.test(title)) return "indiegala";
  // Console-only and phone giveaways are left out; this tab is for PC stores.
  if (/\bpc\b|drm-free/.test(p)) return "other";
  return null;
}

/** "Hades (Epic Games) Giveaway" -> "Hades"; "Free Hades (Steam)" -> "Hades". */
export function cleanGiveawayTitle(title: string): string {
  return title
    .replace(/\s*\((?:steam|epic games?(?: store)?|gog(?:\.com)?|ubisoft(?: connect)?|itch\.?io|indiegala|pc|drm-free|ea app|origin|battle\.net)\)\s*/gi, " ")
    .replace(/\s+(?:giveaway|key giveaway|free giveaway)$/i, "")
    .replace(/^free\s+/i, "")
    .replace(/\s+is\s+free\s*(?:to\s+keep)?\s*!?$/i, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** GamerPower's active full-game giveaways for PC stores. */
export function parseGamerPower(json: unknown, now: Date = new Date()): FreeGame[] {
  if (!Array.isArray(json)) return []; // no giveaways: GamerPower answers with an object instead
  const out: FreeGame[] = [];
  for (const g of json as GamerPowerGiveaway[]) {
    if (!g || typeof g.title !== "string") continue;
    if (g.type && !/^game$/i.test(g.type)) continue; // not DLC, loot or early access
    if (g.status && !/^active$/i.test(g.status)) continue;
    const store = storeFromPlatforms(g.platforms ?? "", g.title);
    if (!store) continue;
    const title = cleanGiveawayTitle(g.title);
    const url = safeHttpsUrl(g.open_giveaway_url) ?? safeHttpsUrl(g.gamerpower_url);
    if (!title || !url) continue;
    const endsAt = isoOrUndefined(g.end_date);
    if (endsAt && Date.parse(endsAt) <= now.getTime()) continue;
    const startsAt = isoOrUndefined(g.published_date);
    out.push({
      key: offerKey(store, title, startsAt),
      store,
      title,
      url,
      image: safeHttpsUrl(g.image) ?? safeHttpsUrl(g.thumbnail),
      startsAt,
      endsAt,
      worth: worthText(g.worth),
      source: "gamerpower",
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Both together
// ---------------------------------------------------------------------------

/**
 * One list without doubles: Epic's own feed wins for Epic games (GamerPower lists them too, with
 * a different start time), and the same game in the same store shows once. Free now first, the
 * ones ending soonest at the top; then Epic's upcoming ones by start.
 */
export function mergeFreeGames(epic: FreeGame[], gamerPower: FreeGame[]): FreeGame[] {
  const seen = new Set<string>();
  const out: FreeGame[] = [];
  for (const g of [...epic, ...gamerPower]) {
    const id = `${g.upcoming ? "next" : "now"}:${g.store}:${titleSlug(g.title)}`;
    if (seen.has(id)) continue;
    // GamerPower sometimes lists an Epic game that Epic's feed shows as coming next, not free yet.
    if (!g.upcoming && g.source === "gamerpower" && g.store === "epic" && seen.has(`next:epic:${titleSlug(g.title)}`)) continue;
    seen.add(id);
    out.push(g);
  }
  const end = (g: FreeGame) => (g.endsAt ? Date.parse(g.endsAt) : Number.MAX_SAFE_INTEGER);
  const start = (g: FreeGame) => (g.startsAt ? Date.parse(g.startsAt) : 0);
  return out.sort((a, b) =>
    a.upcoming === b.upcoming ? (a.upcoming ? start(a) - start(b) : end(a) - end(b)) : a.upcoming ? 1 : -1
  );
}

/** The free-now games only, trimmed to what the database saves (see supabase/free_games.sql). */
export function offersToSave(games: FreeGame[]): Pick<FreeGame, "key" | "store" | "title" | "url" | "image" | "startsAt" | "endsAt" | "worth">[] {
  return games
    .filter((g) => !g.upcoming)
    .slice(0, 100)
    .map(({ key, store, title, url, image, startsAt, endsAt, worth }) => ({ key, store, title, url, image, startsAt, endsAt, worth }));
}

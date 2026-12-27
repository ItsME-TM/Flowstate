// Card deals: which bank card offers the user can use today. The offers come from AnybanQ's public pages, one bank at a
// time (app/api/trending/cards). The cards someone picks are kept on their device and are never sent anywhere:
// only the bank's name goes to the server. We never ask for a card number.

export type CardType = "credit" | "debit";

export interface MyCard {
  bank: string;
  type: CardType;
  network?: string;
  level?: string;
}

export interface CardOffer {
  id: number;
  name: string;
  /** "20% off Credit Cards, 10% off Debit Cards · 5 & 27 Dec" */
  text: string;
  pct?: number;
  from?: string;
  until?: string;
  types: CardType[];
  /** Only for these networks or card levels; empty = every card of the bank. */
  networks: string[];
  levels: string[];
  categories: string[];
  logo?: string;
  path: string;
}

export interface CardDealsResponse {
  bank: string;
  offers: CardOffer[];
  updatedAt: string;
}

/** The banks AnybanQ lists, by the name in its addresses. */
export const BANKS: Array<{ slug: string; name: string }> = [
  { slug: "amana-bank", name: "Amãna Bank" },
  { slug: "bank-of-ceylon", name: "Bank of Ceylon" },
  { slug: "cargills-bank", name: "Cargills Bank" },
  { slug: "cdb-finance", name: "CDB Finance" },
  { slug: "commercial-bank", name: "Commercial Bank" },
  { slug: "dfcc-bank", name: "DFCC Bank" },
  { slug: "dialog-finance", name: "Dialog Finance" },
  { slug: "hnb-bank", name: "HNB" },
  { slug: "lolc-finance", name: "LOLC Finance" },
  { slug: "ndb-bank", name: "NDB Bank" },
  { slug: "ntb-bank", name: "Nations Trust Bank" },
  { slug: "pabc-bank", name: "Pan Asia Bank" },
  { slug: "peoples-bank", name: "People's Bank" },
  { slug: "sampath-bank", name: "Sampath Bank" },
  { slug: "seylan-bank", name: "Seylan Bank" },
  { slug: "union-bank", name: "Union Bank" },
];

export const NETWORKS = ["Visa", "Mastercard", "American Express", "UnionPay", "JCB", "LankaPay"];
export const LEVELS = ["Classic", "Gold", "Platinum", "Signature", "Infinite", "World"];

export function isBank(slug: string | null | undefined): slug is string {
  return !!slug && BANKS.some((b) => b.slug === slug);
}

export function bankName(slug: string): string {
  return BANKS.find((b) => b.slug === slug)?.name ?? slug;
}

export function cardLabel(card: MyCard): string {
  return [bankName(card.bank), card.network, card.level, card.type, "card"].filter(Boolean).join(" ");
}

/** Saved cards, checked before use (they come from the device's storage). */
export function readCards(value: unknown): MyCard[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v): MyCard[] => {
    if (!v || !isBank(v.bank) || (v.type !== "credit" && v.type !== "debit")) return [];
    return [
      {
        bank: v.bank,
        type: v.type,
        ...(NETWORKS.includes(v.network) ? { network: v.network } : {}),
        ...(LEVELS.includes(v.level) ? { level: v.level } : {}),
      },
    ];
  });
}

// ---------- reading AnybanQ's pages ----------

/** Every "offers":[…] list in the page's data. Brackets inside texts are skipped. */
function offerLists(data: string): unknown[] {
  const found: unknown[] = [];
  const mark = '"offers":[';
  for (let at = data.indexOf(mark); at >= 0; at = data.indexOf(mark, at + 1)) {
    const start = at + mark.length - 1;
    let depth = 0;
    let inText = false;
    for (let i = start; i < data.length; i++) {
      const c = data[i];
      if (inText) {
        if (c === "\\") i++;
        else if (c === '"') inText = false;
        continue;
      }
      if (c === '"') inText = true;
      else if (c === "[" || c === "{") depth++;
      else if (c === "]" || c === "}") {
        depth--;
        if (depth > 0) continue;
        try {
          const list = JSON.parse(data.slice(start, i + 1));
          if (Array.isArray(list)) found.push(...list);
        } catch {
          // not a plain list
        }
        break;
      }
    }
  }
  return found;
}

const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
const day = (value: unknown) => (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : undefined);

export function parseCardOffers(data: string, bank: string): CardOffer[] {
  const seen = new Set<number>();
  return offerLists(data).flatMap((raw): CardOffer[] => {
    const o = raw as Record<string, unknown>;
    const slug = (o?.bank as { slug?: unknown } | undefined)?.slug;
    if (!o || typeof o.id !== "number" || typeof o.name !== "string" || slug !== bank || seen.has(o.id)) return [];
    if (typeof o.path !== "string" || !/^\/offers\/[a-z0-9-]+$/.test(o.path)) return [];
    const text = typeof o.discount === "string" ? o.discount.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    const pct = typeof o.discountPct === "number" && o.discountPct > 0 ? o.discountPct : undefined;
    // Instalment plans aren't a deal for the day; there are hundreds of them.
    if (!/\d\s*%\s*(?:off|cash|bonus|weekly|savings?)/i.test(text) && /instal?lment|settlement plan/i.test(text)) return [];
    seen.add(o.id);
    const kinds = texts(o.cardTypes).join(" ");
    const logo = typeof o.merchantLogo === "string" ? o.merchantLogo : typeof o.image === "string" ? o.image : undefined;
    return [
      {
        id: o.id,
        name: o.name.trim().slice(0, 120),
        text,
        pct,
        from: day(o.validFrom),
        until: day(o.validUntil),
        types: [...(/credit/i.test(kinds) ? (["credit"] as const) : []), ...(/debit/i.test(kinds) ? (["debit"] as const) : [])],
        networks: texts(o.cardNetworks),
        levels: texts(o.cardTiers),
        categories: texts(o.categories).filter((c) => c !== "seasonal"),
        logo: logo?.startsWith("https://") ? logo : undefined,
        path: o.path,
      },
    ];
  });
}

// ---------- which day ----------

const LK_OFFSET_MS = 5.5 * 3_600_000;

/** Today in Sri Lanka, as 2026-12-27. */
export function lkToday(now: number): string {
  return new Date(now + LK_OFFSET_MS).toISOString().slice(0, 10);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTH_WORD = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DAY_WORD = "(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:days?)?";
const DATE_LIST = new RegExp(`^(?:only\\s+)?(?:on\\s+|until\\s+)?(?:\\d{1,2}(?:st|nd|rd|th)?|${MONTH_WORD}|20\\d\\d|to|and|[\\s,&–—-])+$`, "i");

/** "5–6 & 26–27 Dec", "25 - 30 Nov, 26 & 27 Dec 2026" → ["12-05", "12-06", …]; null when it isn't a list of dates. */
function listedDates(part: string): Set<string> | null {
  const text = part.replace(/\([^)]*\)/g, " ").trim();
  if (!DATE_LIST.test(text) || !new RegExp(MONTH_WORD, "i").test(text)) return null;
  const out = new Set<string>();
  const add = (month: number, from: number, to: number) => {
    for (let d = from; d <= to && d <= 31; d++) out.add(`${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  };
  const monthOf = (word: string) => MONTHS.indexOf(word.toLowerCase().slice(0, 3)) + 1;
  // "until 20 Dec …" and a range that crosses into another month: "28 Dec – 2 Jan", "25 Nov–5 & 28–31 Dec".
  let rest = text.replace(/\b20\d\d\b/g, " ").replace(/^until\s+(\d{1,2})/i, "1-$1");
  rest = rest.replace(new RegExp(`(\\d{1,2})\\s*(${MONTH_WORD})\\s*(?:-|–|—|to)\\s*(\\d{1,2})(?=[^a-z]*(${MONTH_WORD}))`, "gi"), (_m, d1, m1, d2, m2) => {
    const [a, b] = [monthOf(m1), monthOf(m2)];
    if (a === b) add(a, Number(d1), Number(d2));
    else {
      add(a, Number(d1), 31);
      for (let m = (a % 12) + 1; m !== b; m = (m % 12) + 1) add(m, 1, 31);
      add(b, 1, Number(d2));
    }
    return " ";
  });
  let waiting: Array<[number, number]> = [];
  for (const m of rest.matchAll(new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(?:-|–|—|to)\\s*(\\d{1,2})(?:st|nd|rd|th)?)?|(${MONTH_WORD})`, "gi"))) {
    if (m[3]) {
      for (const [from, to] of waiting) add(monthOf(m[3]), from, to);
      waiting = [];
    } else waiting.push([Number(m[1]), Number(m[2] ?? m[1])]);
  }
  return out.size ? out : null;
}

/** Weekdays an offer is limited to ("every Tuesday", "Friday to Sunday", "weekends"), 0 = Sunday; null when none are named. */
function namedWeekdays(text: string): Set<number> | null {
  const clean = text.replace(/black\s+friday|cyber\s+monday/gi, " ");
  const out = new Set<number>();
  const index = (word: string) => DAYS.indexOf(word.toLowerCase().slice(0, 3));
  const rest = clean.replace(new RegExp(`\\b(${DAY_WORD})\\s*(?:-|–|—|to)\\s*(${DAY_WORD})\\b`, "gi"), (_m, a: string, b: string) => {
    for (let d = index(a); ; d = (d + 1) % 7) {
      out.add(d);
      if (d === index(b)) break;
    }
    return " ";
  });
  for (const m of rest.matchAll(/\b(sun|mon|tues|wednes|thurs|fri|satur)days?\b/gi)) out.add(index(m[1]));
  if (/\bweekends?\b/i.test(rest)) [0, 6].forEach((d) => out.add(d));
  if (/\bweek\s?days?\b/i.test(rest)) [1, 2, 3, 4, 5].forEach((d) => out.add(d));
  return out.size ? out : null;
}

/** "special": only on certain days and this is one of them. "running": valid every day of its period. null: not that day. */
export function offerOn(offer: Pick<CardOffer, "name" | "text" | "from" | "until">, date: string): "special" | "running" | null {
  if ((offer.from && offer.from > date) || (offer.until && offer.until < date)) return null;
  let special = false;
  const lists = offer.text.split(/\s·\s/).map(listedDates).filter((d): d is Set<string> => d !== null);
  if (lists.length) {
    if (!lists.some((l) => l.has(date.slice(5)))) return null;
    special = true;
  }
  const weekdays = namedWeekdays(`${offer.name} · ${offer.text}`);
  if (weekdays) {
    if (!weekdays.has(new Date(`${date}T00:00:00Z`).getUTCDay())) return null;
    special = true;
  }
  // A deal that runs for a day or two is for today as well.
  if (offer.from && offer.until && Date.parse(offer.until) - Date.parse(offer.from) <= 2 * 86_400_000) special = true;
  return special ? "special" : "running";
}

// ---------- which card ----------

export function cardFits(offer: CardOffer, card: MyCard): boolean {
  if (offer.types.length && !offer.types.includes(card.type)) return false;
  // Company cards aren't something people pick here.
  if (/\bcorporate cards only\b/i.test(offer.text) || (offer.levels.length && offer.levels.every((l) => /corporate|business/i.test(l)))) return false;
  // Someone who didn't say their network or level still sees these; the row says what the deal needs.
  if (offer.networks.length && card.network && !offer.networks.includes(card.network)) return false;
  if (offer.levels.length && card.level && !offer.levels.includes(card.level)) return false;
  return true;
}

/** The discount for this kind of card: many offers give 20% on credit and 10% on debit. */
export function pctFor(offer: CardOffer, type: CardType): number | undefined {
  const own = offer.text.match(new RegExp(`(\\d{1,2}(?:\\.\\d)?)\\s*%(?:\\s+(?:off|savings?|cashback))?(?:\\s+(?:on|for|with))?\\s+${type}\\b`, "i"));
  return own ? Number(own[1]) : offer.pct;
}

export const CARD_GROUPS: Array<{ id: string; label: string; categories: string[] }> = [
  { id: "food", label: "Food", categories: ["dining", "cafes-restaurants"] },
  { id: "groceries", label: "Groceries", categories: ["supermarkets"] },
  { id: "fashion", label: "Fashion", categories: ["fashion", "jewellery"] },
  { id: "online", label: "Online", categories: ["online-shopping", "e-commerce"] },
  { id: "home", label: "Home & tech", categories: ["home-lifestyle", "electronics"] },
  { id: "health", label: "Health & beauty", categories: ["health-wellness", "beauty-salons"] },
  { id: "travel", label: "Hotels & travel", categories: ["hotels-leisure", "travel"] },
];

export interface CardDeal {
  offer: CardOffer;
  bank: string;
  card: MyCard;
  pct?: number;
  special: boolean;
}

/** Deals the user's cards can use on a day: the ones only for that day first, then the biggest discounts. */
export function dealsForDay(offersByBank: Record<string, CardOffer[] | undefined>, cards: MyCard[], date: string): CardDeal[] {
  const best = new Map<string, CardDeal>();
  for (const card of cards) {
    for (const offer of offersByBank[card.bank] ?? []) {
      const on = offerOn(offer, date);
      if (!on || !cardFits(offer, card)) continue;
      const deal: CardDeal = { offer, bank: card.bank, card, pct: pctFor(offer, card.type), special: on === "special" };
      const old = best.get(`${card.bank}/${offer.id}`);
      if (!old || (deal.pct ?? 0) > (old.pct ?? 0)) best.set(`${card.bank}/${offer.id}`, deal);
    }
  }
  // The same shop is sometimes listed twice with the same discount.
  const seen = new Set<string>();
  return [...best.values()]
    .sort((a, b) => Number(b.special) - Number(a.special) || (b.pct ?? 0) - (a.pct ?? 0) || a.offer.name.localeCompare(b.offer.name))
    .filter((d) => {
      const key = `${d.bank}/${d.offer.name.toLowerCase().replace(/[^a-z0-9]+/g, "")}/${d.pct ?? d.offer.text}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

// When a food deal is over. Used by the server when it builds the list and again on the phone every time the list is
// shown, because the list is kept for hours and a deal can end in between. Days are Sri Lankan days.

const DAY_MS = 86_400_000;
const LK_OFFSET_MS = 5.5 * 3_600_000;
/** Many deals are posted without an end date, and the site keeps them "active" for months. */
export const UNDATED_DAYS = 45;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?";

/** The last moment of a day in Sri Lanka, or null for a date that doesn't exist. */
function endOfDay(year: number, month: number, day: number): number | null {
  const start = Date.UTC(year, month - 1, day);
  const d = new Date(start);
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return start - LK_OFFSET_MS + DAY_MS - 1;
}

function endOfDayAt(time: number): number {
  const d = new Date(time + LK_OFFSET_MS);
  return endOfDay(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())!;
}

const monthNumber = (name: string) => MONTHS.indexOf(name.toLowerCase().slice(0, 3)) + 1;

/** The latest full date in a validity text ("1st to 31st December 2026", "Ends 31/12/2026"), as the end of that day. */
export function lastDateIn(text: string | undefined): number | null {
  if (!text) return null;
  const found: Array<number | null> = [];
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\s*,?\\s*(\\d{4})\\b`, "gi"))) {
    found.push(endOfDay(Number(m[3]), monthNumber(m[2]), Number(m[1])));
  }
  for (const m of text.matchAll(new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*,?\\s+(\\d{4})\\b`, "gi"))) {
    found.push(endOfDay(Number(m[3]), monthNumber(m[1]), Number(m[2])));
  }
  for (const m of text.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g)) found.push(endOfDay(Number(m[3]), Number(m[2]), Number(m[1])));
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) found.push(endOfDay(Number(m[1]), Number(m[2]), Number(m[3])));
  const times = found.filter((t): t is number => t !== null);
  return times.length ? Math.max(...times) : null;
}

/** When a deal was posted, from "9 days ago", "a month ago" or "yesterday". */
export function postedAt(text: string | undefined, now: number): number | null {
  if (!text) return null;
  if (/\byesterday\b/i.test(text)) return now - DAY_MS;
  const m = text.match(/\b(\d+|an?|one)\s+(second|minute|hour|day|week|month|year)s?\s+ago\b/i);
  if (!m) return null;
  const count = /^\d/.test(m[1]) ? Number(m[1]) : 1;
  const unit = { second: 1000, minute: 60_000, hour: 3_600_000, day: DAY_MS, week: 7 * DAY_MS, month: 30 * DAY_MS, year: 365 * DAY_MS }[m[2].toLowerCase()]!;
  return now - count * unit;
}

/** The first time a day of the year comes round on or after the deal was posted. */
function nextOccurrence(month: number, day: number, posted: number): number | null {
  const year = new Date(posted + LK_OFFSET_MS).getUTCFullYear();
  const thisYear = endOfDay(year, month, day);
  return thisYear !== null && thisYear >= posted ? thisYear : endOfDay(year + 1, month, day);
}

const WEEKDAY = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\b/i;
/** Deals named after a day are over once it has passed. */
const OCCASIONS: Array<{ match: RegExp; month: number; day: number }> = [
  { match: /\b(?:christmas|x-?mas)\b/i, month: 12, day: 25 },
  { match: /\bhalloween\b/i, month: 10, day: 31 },
  { match: /\bblack\s+friday\b/i, month: 11, day: 30 },
  { match: /\bvalentine/i, month: 2, day: 14 },
];

/** Best guess of when a deal posted without an end date is over: what its text says, else some weeks after posting. */
export function undatedDealEnds(text: string, posted: number): number {
  const limit = endOfDayAt(posted + UNDATED_DAYS * DAY_MS);
  const full = lastDateIn(text);
  if (full !== null) return full;
  const until = text.match(new RegExp(`\\b(?:until|till|ends?(?:\\s+on)?)\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}`, "i"));
  if (until) return nextOccurrence(monthNumber(until[2]), Number(until[1]), posted) ?? limit;
  // "Today only" on a named weekday comes back every week, so only the general limit applies to it.
  if (/\b(?:only\s+today|today\s+only)\b/i.test(text) && !WEEKDAY.test(text)) return endOfDayAt(posted);
  const occasion = OCCASIONS.find((o) => o.match.test(text));
  const day = occasion ? nextOccurrence(occasion.month, occasion.day, posted) : null;
  return day === null ? limit : Math.min(day, limit);
}

interface Deal {
  note?: string;
  hideAfter?: string;
}

/** When to stop showing a deal (ms), or null when nothing says so. Older saved deals only have the note. */
export function dealEnds(deal: Deal): number | null {
  const set = deal.hideAfter ? Date.parse(deal.hideAfter) : NaN;
  if (Number.isFinite(set)) return set;
  // "Starts 5 Jan 2027" alone is a start, not an end.
  if (/^starts\b(?!.*\bends\b)/i.test(deal.note ?? "")) return null;
  return lastDateIn(deal.note);
}

export function dealIsOver(deal: Deal, now: number): boolean {
  const ends = dealEnds(deal);
  return ends !== null && ends < now;
}

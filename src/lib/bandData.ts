// Reads what the "Send band" iPhone Shortcut posts. A Shortcut is built by hand on a phone, so the format is
// plain lines of text in a JSON object, one line per entry, with the parts separated by "|":
//   workouts:  start | end | type | calories | source
//   sleep:     start | end | stage
//   steps, energy, heart, oxygen:  start | value   (Find Health Samples, already limited to Huawei Health)
// Times are ISO 8601 (2026-12-24T18:05:00+05:30).

export interface BandWorkout {
  /** ISO time. One workout per start time: sending it again updates it. */
  start: string;
  end: string;
  name: string;
  minutes: number;
  kcal: number | null;
}

export interface BandDay {
  /** Calendar day on the phone (YYYY-MM-DD). */
  day: string;
  steps: number | null;
  activeKcal: number | null;
  avgHr: number | null;
  /** Average blood oxygen in percent. */
  avgSpo2: number | null;
  sleepMinutes: number | null;
}

export interface BandData {
  workouts: BandWorkout[];
  days: BandDay[];
  /** Workouts left out because another app or the phone recorded them, so nothing counts twice. */
  otherSource: number;
  /** Lines left out because they could not be read. */
  unreadable: number;
}

const KJ_PER_KCAL = 4.184;
const DAY_MS = 86_400_000;
const MAX_NAME = 60;
/** Sleep that ends this late already belongs to the next morning. */
const EVENING_HOUR = 18;
const FIELDS = ["workouts", "steps", "energy", "heart", "oxygen", "sleep"];
/** How Huawei Health signs its entries in Apple Health. */
const BAND_SOURCE = /huawei/i;
const NOT_ASLEEP = /awake|in ?bed/i;

/** "2026-12-24T18:05:00+05:30": the moment, and the calendar day and hour it was on the phone. */
export function parseTime(text: string | undefined): { ms: number; day: string; hour: number } | null {
  const m = text?.trim().match(/^(\d{4}-\d\d-\d\d)T(\d\d):\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$/);
  if (!m) return null;
  const ms = Date.parse(m[0].replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
  return Number.isNaN(ms) ? null : { ms, day: m[1], hour: Number(m[2]) };
}

/** "1,234.5", "301 kcal" or "12,5": the number in front, or null. */
export function parseAmount(text: string | undefined): number | null {
  const digits = text?.trim().match(/^\d[\d.,]*/)?.[0];
  if (!digits) return null;
  const value = Number(digits.replace(/,(?=\d{3}(\D|$))/g, "").replace(",", "."));
  return Number.isFinite(value) && value <= 200_000 ? value : null;
}

function parseKcal(text: string | undefined): number | null {
  const value = parseAmount(text);
  return value !== null && /kj/i.test(text ?? "") ? value / KJ_PER_KCAL : value;
}

/** Blood oxygen: Apple Health keeps 97% as 0.97, and a phone can show either. */
function parsePercent(text: string | undefined): number | null {
  const value = parseAmount(text);
  if (value === null) return null;
  const percent = value <= 1 ? value * 100 : value;
  return percent >= 50 && percent <= 100 ? percent : null;
}

/** A field's lines, split into parts. Shortcuts sends a list as text with line breaks, or as an array. */
function linesOf(value: unknown): string[][] {
  const text = Array.isArray(value) ? value.join("\n") : typeof value === "string" ? value : "";
  return text.split(/\r?\n/).filter((line) => line.trim()).map((line) => line.split("|").map((part) => part.trim()));
}

/** When it ended: a time, or how long it took as h:mm:ss. */
function endOf(start: number, text: string | undefined): number | null {
  const m = text?.match(/^(\d{1,2}):(\d\d):(\d\d)$/);
  const end = m ? start + (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000 : parseTime(text)?.ms;
  return end !== undefined && end > start && end - start <= DAY_MS ? end : null;
}

/** Null when the message has none of the Shortcut's fields. */
export function readBandData(body: unknown): BandData | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  // Phone keyboards like to start a word with a capital letter.
  const fields = new Map(Object.entries(body).map(([key, value]) => [key.trim().toLowerCase(), value]));
  if (!FIELDS.some((field) => fields.has(field))) return null;

  const out: BandData = { workouts: [], days: [], otherSource: 0, unreadable: 0 };

  const workouts = new Map<number, BandWorkout>();
  for (const [from, to, type, energy, source] of linesOf(fields.get("workouts"))) {
    const start = parseTime(from);
    const end = start && endOf(start.ms, to);
    if (!start || !end) { out.unreadable++; continue; }
    // A workout must say it came from Huawei: the phone and other apps can record the same one.
    if (!BAND_SOURCE.test(source ?? "")) { out.otherSource++; continue; }
    const kcal = parseKcal(energy);
    workouts.set(start.ms, {
      start: new Date(start.ms).toISOString(),
      end: new Date(end).toISOString(),
      name: type?.slice(0, MAX_NAME) || "Workout",
      minutes: Math.round((end - start.ms) / 60_000),
      // Zero means the calories weren't shared.
      kcal: kcal ? Math.round(kcal) : null,
    });
  }
  out.workouts = [...workouts.values()];

  const days = new Map<string, BandDay>();
  const dayRow = (day: string) => {
    const row = days.get(day) ?? { day, steps: null, activeKcal: null, avgHr: null, avgSpo2: null, sleepMinutes: null };
    days.set(day, row);
    return row;
  };
  const perDay = (field: string, read: (text: string | undefined) => number | null) => {
    const values = new Map<string, number[]>();
    for (const [from, amount] of linesOf(fields.get(field))) {
      const time = parseTime(from);
      const value = read(amount);
      if (!time || value === null) { out.unreadable++; continue; }
      values.set(time.day, [...(values.get(time.day) ?? []), value]);
    }
    return [...values].map(([day, list]) => ({ day, sum: list.reduce((a, b) => a + b, 0), count: list.length }));
  };
  for (const { day, sum } of perDay("steps", parseAmount)) dayRow(day).steps = Math.round(sum);
  for (const { day, sum } of perDay("energy", parseKcal)) dayRow(day).activeKcal = Math.round(sum);
  for (const { day, sum, count } of perDay("heart", parseAmount)) {
    const average = Math.round(sum / count);
    if (average > 0 && average <= 300) dayRow(day).avgHr = average;
    else out.unreadable++;
  }
  for (const { day, sum, count } of perDay("oxygen", parsePercent)) dayRow(day).avgSpo2 = Math.round((sum / count) * 10) / 10;

  // A night belongs to the morning it ends on, also its stages before midnight. Stages can overlap a plain "Asleep" entry, so time counts once.
  let asleepUntil = 0;
  const asleep = new Map<string, number>();
  const stages: { start: number; end: number; day: string }[] = [];
  for (const [from, to, stage] of linesOf(fields.get("sleep"))) {
    const start = parseTime(from);
    const end = parseTime(to);
    if (!start || !end || end.ms <= start.ms || end.ms - start.ms > DAY_MS) { out.unreadable++; continue; }
    if (NOT_ASLEEP.test(stage ?? "")) continue;
    const day = end.hour < EVENING_HOUR ? end.day : new Date(Date.parse(end.day) + DAY_MS).toISOString().slice(0, 10);
    stages.push({ start: start.ms, end: end.ms, day });
  }
  stages.sort((a, b) => a.start - b.start);
  for (const part of stages) {
    const counted = Math.max(0, part.end - Math.max(part.start, asleepUntil));
    asleep.set(part.day, (asleep.get(part.day) ?? 0) + counted);
    asleepUntil = Math.max(asleepUntil, part.end);
  }
  for (const [day, ms] of asleep) dayRow(day).sleepMinutes = Math.round(ms / 60_000);

  out.days = [...days.values()];
  return out;
}

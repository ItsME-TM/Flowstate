// Tech news for a software engineer: AI models, Claude Code and other coding tools, languages and frameworks, and big
// breakthroughs. Read from the makers' own feeds plus Hacker News, then scored so the few that matter come first.
// Pure functions only; app/api/trending/route.ts does the fetching.
import { blocks, decodeEntities, plainText, safeUrl, stripCdata, tagAttr, tagText, toIso, type TrendItem } from "./trending.ts";

export type TechGroup = "AI models" | "Coding tools" | "Languages & web" | "Research";

export interface TechSource {
  name: string;
  url: string;
  /** How much news from here usually matters to the reader. */
  weight: number;
  group: TechGroup;
  kind: "rss" | "atom" | "claude-code" | "anthropic" | "hacker-news";
  /** General sites: only stories about software, AI or computing are kept. */
  filter?: boolean;
}

export const TECH_SOURCES: TechSource[] = [
  { name: "Claude Code", url: "https://github.com/anthropics/claude-code/releases.atom", weight: 34, group: "Coding tools", kind: "claude-code" },
  { name: "Anthropic", url: "https://www.anthropic.com/news", weight: 48, group: "AI models", kind: "anthropic" },
  { name: "OpenAI", url: "https://openai.com/news/rss.xml", weight: 38, group: "AI models", kind: "rss", filter: true },
  { name: "Google DeepMind", url: "https://deepmind.google/blog/rss.xml", weight: 38, group: "AI models", kind: "rss" },
  { name: "Google for developers", url: "https://blog.google/technology/developers/rss/", weight: 30, group: "AI models", kind: "rss" },
  { name: "Hugging Face", url: "https://huggingface.co/blog/feed.xml", weight: 18, group: "AI models", kind: "rss" },
  { name: "Simon Willison", url: "https://simonwillison.net/atom/entries/", weight: 28, group: "AI models", kind: "atom" },
  { name: "Cursor", url: "https://cursor.com/changelog/rss.xml", weight: 34, group: "Coding tools", kind: "rss" },
  { name: "VS Code", url: "https://code.visualstudio.com/feed.xml", weight: 32, group: "Coding tools", kind: "atom" },
  { name: "GitHub changelog", url: "https://github.blog/changelog/feed/", weight: 18, group: "Coding tools", kind: "rss" },
  { name: "GitHub blog", url: "https://github.blog/feed/", weight: 22, group: "Coding tools", kind: "rss" },
  { name: "TypeScript", url: "https://devblogs.microsoft.com/typescript/feed/", weight: 42, group: "Languages & web", kind: "rss" },
  { name: "Next.js", url: "https://nextjs.org/feed.xml", weight: 40, group: "Languages & web", kind: "rss" },
  { name: "Rust", url: "https://blog.rust-lang.org/feed.xml", weight: 32, group: "Languages & web", kind: "atom" },
  { name: "Vercel", url: "https://vercel.com/atom", weight: 16, group: "Languages & web", kind: "atom" },
  { name: "MIT Technology Review", url: "https://www.technologyreview.com/feed/", weight: 16, group: "Research", kind: "rss", filter: true },
  // The week's most voted stories, not just the front page, so a big one stays after it drops off. {since} is filled in on each read.
  { name: "Hacker News", url: "https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=200&numericFilters=points%3E80,created_at_i%3E{since}", weight: 0, group: "Languages & web", kind: "hacker-news", filter: true },
];

/** The source's address now. The time in it moves once an hour, so the answer can still be cached. */
export function techSourceUrl(source: TechSource, now: number): string {
  const hour = Math.floor(now / 3_600_000) * 3600;
  return source.url.replace("{since}", String(hour - TECH_DAYS * 86_400));
}

/** One story before ranking. */
export interface TechStory {
  title: string;
  url: string;
  source: string;
  group: TechGroup;
  weight: number;
  date: string;
  summary?: string;
  image?: string;
  /** Hacker News points and discussion, when it was talked about there. */
  points?: number;
  discussion?: string;
}

// ---------- reading ----------

/** Plain text of a feed's HTML, which arrives escaped or in CDATA. */
function feedText(raw: string | undefined, max: number): string | undefined {
  if (!raw) return undefined;
  // Inline tags are dropped without a gap: "<a>Claude</a>, now" must not become "Claude , now".
  const html = decodeEntities(stripCdata(raw))
    .replace(/<(style|script|pre|figure|table)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/?(?:a|b|i|em|strong|code|span)\b[^>]*>/gi, "");
  return plainText(html, max);
}

function parseFeed(xml: string, source: TechSource): TechStory[] {
  const atom = source.kind === "atom";
  return blocks(xml, atom ? "entry" : "item").flatMap((b): TechStory[] => {
    const title = feedText(tagText(b, "title"), 160);
    const url = safeUrl(decodeEntities((atom ? tagAttr(b, "link", "href") : tagText(b, "link")) ?? ""));
    const date = toIso(tagText(b, atom ? "published" : "pubDate") ?? tagText(b, "updated"));
    if (!title || !url || !date) return [];
    const image = tagAttr(b, "media:content", "url") ?? tagAttr(b, "media:thumbnail", "url") ?? tagAttr(b, "enclosure", "url");
    const summary = feedText(tagText(b, "description") ?? tagText(b, "summary") ?? tagText(b, "content"), 260);
    return [{ title, url, date, source: source.name, group: source.group, weight: source.weight, summary, image: safeUrl(image) }];
  });
}

const BIG_CHANGE = /^(?:added|new\b|introduc|launch)/i;

/** Claude Code's releases, titled by their most interesting change. Releases with only fixes are left out. */
function parseClaudeCode(xml: string, source: TechSource): TechStory[] {
  return blocks(xml, "entry").flatMap((b): TechStory[] => {
    const version = tagText(b, "title")?.replace(/^v/, "");
    const url = safeUrl(tagAttr(b, "link", "href"));
    const date = toIso(tagText(b, "updated"));
    if (!version || !url || !date) return [];
    const changes = (decodeEntities(stripCdata(tagText(b, "content") ?? "")).match(/<li>[\s\S]*?<\/li>/gi) ?? [])
      .map((li) => feedText(li, 220))
      .filter((c): c is string => !!c && !/^(?:bug fixes|fixed\b|internal\b)/i.test(c));
    const added = changes.filter((c) => BIG_CHANGE.test(c));
    if (added.length === 0) return [];
    const [first, ...more] = [...added, ...changes.filter((c) => !added.includes(c))];
    return [
      {
        title: `Claude Code ${version}: ${first.length > 110 ? `${first.slice(0, 108).replace(/\s+\S*$/, "")}…` : first}`,
        url,
        date,
        source: source.name,
        group: source.group,
        weight: source.weight + Math.min(added.length, 6) * 3,
        summary: more.slice(0, 2).join(" · ") || undefined,
      },
    ];
  });
}

/** Anthropic has no feed, so its news page is read: a date, then the story's link, title and intro. */
function parseAnthropic(html: string, source: TechSource): TechStory[] {
  const re =
    /<time[^>]*>([^<]+)<\/time>(?:(?!<time)[\s\S]){0,9000}?<a\b[^>]*href="(\/[^"#]+)"[^>]*>\s*<h[2-4][^>]*>([\s\S]*?)<\/h[2-4]>(?:\s*<p[^>]*>([\s\S]*?)<\/p>)?/g;
  return [...html.matchAll(re)].flatMap((m): TechStory[] => {
    const date = toIso(`${m[1].trim()} 15:00 UTC`);
    const title = plainText(m[3], 160);
    if (!date || !title) return [];
    return [{ title, url: `https://www.anthropic.com${m[2]}`, date, source: source.name, group: source.group, weight: source.weight, summary: plainText(m[4], 260) }];
  });
}

interface HnHit {
  title?: string;
  url?: string;
  points?: number;
  created_at?: string;
  objectID?: string;
}

/** Discussion threads and personal posts, whoever they are about: talk, not news. */
const TALK = /^(?:(?:ask|tell|poll|launch) hn\b|(?:i|i['’](?:m|ve|d|ll)|my|we|why i)\s)/i;

function parseHackerNews(json: string, source: TechSource): TechStory[] {
  let hits: HnHit[] = [];
  try {
    hits = (JSON.parse(json) as { hits?: HnHit[] }).hits ?? [];
  } catch {
    return [];
  }
  return hits.flatMap((h): TechStory[] => {
    const date = toIso(h.created_at);
    // "The Grug Brained Developer (2022)": an old article posted again.
    const written = Number(h.title?.match(/\((\d{4})\)\s*$/)?.[1]);
    if (date && written && written < Number(date.slice(0, 4))) return [];
    if (!h.title || TALK.test(h.title) || !date || !/^\d+$/.test(h.objectID ?? "")) return [];
    const discussion = `https://news.ycombinator.com/item?id=${h.objectID}`;
    const points = h.points ?? 0;
    return [
      { title: h.title, url: safeUrl(h.url) ?? discussion, date, source: source.name, group: source.group, weight: Math.min(40, Math.round(points / 12)), points, discussion },
    ];
  });
}

export function parseTechSource(text: string, source: TechSource): TechStory[] {
  const read = { rss: parseFeed, atom: parseFeed, "claude-code": parseClaudeCode, anthropic: parseAnthropic, "hacker-news": parseHackerNews }[source.kind];
  const stories = read(text, source);
  return source.filter ? stories.filter((s) => aboutComputing(s.title)) : stories;
}

// ---------- what matters ----------

const AI = /\b(?:ai|a\.i\.|llms?|gpt[-\d. ]*\w*|chatgpt|codex|claude|anthropic|openai|gemini|gemma|deepmind|mistral|llama|qwen\d*|deepseek|kimi|glm|grok|agents?|agentic|mcp|open[- ](?:source|weights?) models?|language models?|neural|transformers?|inference|fine[- ]?tun\w+|rag)\b/i;
const SOFTWARE = /\b(?:programming|programmers?|software|developers?|engineers?|engineering|code|coding|compilers?|debug\w*|api|apis|sdk|framework|library|open source|github|git|linux|kernel|windows nt|database|postgres\w*|sqlite|sql|redis|docker|kubernetes|cloud|aws|serverless|rust|typescript|javascript|python|golang|java|c\+\+|c#|\.net|zig|wasm|webassembly|webgpu|react|next\.?js|node\.?js|deno|bun|css|html|browser|chrome|firefox|webkit|godot|unity|vim|emacs|vs ?code|terminal|shell|cli|algorithm|encryption|cryptograph\w*|vulnerabilit\w+|exploit|malware|zero[- ]day|security|testing|bug|gpu|cpu|chips?|semiconductor|quantum|robot\w*|nvidia|intel|apple silicon|sha-?\d+|cve-\d+)\b/i;

export function aboutComputing(title: string): boolean {
  return AI.test(title) || SOFTWARE.test(title);
}

const MODEL_NAME = /\b(?:claude\s+(?:opus|sonnet|haiku|fable|mythos|\d)|(?:opus|sonnet|haiku)\s+\d|gpt-?\s?\d|gemini\s+\d|gemma\s*\d|llama\s*\d|qwen\s?\d|deepseek[- ]?[vr]?\d|mistral\s+(?:large|medium|small)|kimi\s+k\d|glm[- ]?\d|grok\s*\d|o\d(?:-mini)?\b)/i;
const RELEASE = /\b(?:introducing|announcing|announces?|launch(?:es|ed|ing)?|releas(?:e|es|ed|ing)|now available|unveils?|ships?|is here|generally available)\b/i;
const BREAKTHROUGH = /\b(?:breakthrough|first (?:ever|time)|state[- ]of[- ]the[- ]art|record|beats?|solves?|solved|faster than|\d+x faster|collision attacks?|frontier)\b/i;
const SERIOUS = /\b(?:security release|zero[- ]day|critical (?:vulnerabilit\w+|flaw|bug)|supply[- ]chain|actively exploited|cve-\d+)\b/i;
const COMPANY = /\b(?:partner(?:s|ship|ing)?|teams? up|appoints?|joins? (?:the )?board|office in|hiring|funding|raises \$|customers? (?:story|stories)|how \S+(?: \S+)? uses|case study|policy|lawsuit|economic|education|nonprofits?|grant|foundation|for (?:financial services|government|healthcare|teachers|students)|podcast|webinar|recap|year in review|tips and prompts|gift|holiday|with (?:gpt|chatgpt|claude|gemini|codex)\S*)\b/i;
const SMALL = /\b(?:secret scanning|detectors?|available on (?:ai gateway|vercel)|private preview|webhook|token pass|docs|deprecat\w+ notice|\((?:insiders|rc|beta)\)|\brc\b|beta)\b/i;

/** Higher = more worth a software engineer's time. Age is handled when sorting. */
export function techScore(story: TechStory): number {
  const { title } = story;
  let score = story.weight;
  if (MODEL_NAME.test(title)) score += RELEASE.test(title) ? 26 : 10;
  else if (RELEASE.test(title)) score += 10;
  if (/\bclaude code\b/i.test(title) || (story.source !== "Hacker News" && /\bclaude\b/i.test(title))) score += 12;
  if (/\b(?:coding|code|developers?|sdk|agents?|agentic|mcp|codex|copilot|cursor)\b/i.test(title)) score += 7;
  if (BREAKTHROUGH.test(title)) score += 10;
  if (SERIOUS.test(title)) score += 16;
  if (COMPANY.test(title)) score -= 34;
  if (SMALL.test(title)) score -= 16;
  // A single post on X, not a report.
  if (/^https:\/\/(?:www\.|mobile\.)?(?:twitter|x)\.com\//i.test(story.url)) score -= 16;
  if (story.points && story.source !== "Hacker News") score += Math.min(24, Math.round(story.points / 25));
  return score;
}

export function techGroup(story: TechStory): TechGroup {
  if (story.source !== "Hacker News" && story.group !== "AI models") return story.group;
  const { title } = story;
  if (/\b(?:study|research(?:ers)?|scientists?|breakthrough|quantum|theorem|proof|collision attacks?|biology|physics|paper|evaluations?)\b/i.test(title)) return "Research";
  if (/\b(?:claude code|codex|copilot|cursor|sdk|coding agents?|vs ?code|ide|editor|debug\w*|git|terminal|cli|testing)\b/i.test(title)) return "Coding tools";
  if (story.group === "AI models" || AI.test(title)) return "AI models";
  return "Languages & web";
}

const pageKey = (url: string) => {
  const u = new URL(url);
  return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${u.hostname.includes("ycombinator") || u.hostname.includes("youtube") ? u.search : ""}`.toLowerCase();
};
const words = (title: string) =>
  new Set(title.toLowerCase().replace(/[^a-z0-9. ]+/g, " ").split(/\s+/).filter((w) => w.length > 1 && !/^(?:the|and|for|with|from|now|new|introducing|announcing|is|to|of|in|on|a)$/.test(w)));

function sameStory(a: Set<string>, b: Set<string>): boolean {
  const shared = [...a].filter((w) => b.has(w)).length;
  return shared >= 3 && shared / Math.min(a.size, b.size) >= 0.75;
}

export const TECH_DAYS = 7;
const DAY_MS = 86_400_000;
const MIN_SCORE = 20;
const FRESH_MS = 36 * 3_600_000;
/** Most stories from one source, counted apart for the last day and the days before. */
const PER_SOURCE = 5;
const PER_HACKER_NEWS = 10;
const MAX_STORIES = 50;

/** The week's stories, best first. The same story from two places becomes one, with its Hacker News talk attached. */
export function rankTech(stories: TechStory[], now: number): TechStory[] {
  const recent = stories.filter((s) => {
    const at = Date.parse(s.date);
    return at <= now + 3_600_000 && at >= now - TECH_DAYS * DAY_MS;
  });
  // The makers' own posts first, so a Hacker News link to one of them joins it instead of replacing it.
  recent.sort((a, b) => Number(a.source === "Hacker News") - Number(b.source === "Hacker News") || b.weight - a.weight);
  const kept: Array<{ story: TechStory; key: string; words: Set<string> }> = [];
  for (const story of recent) {
    const key = pageKey(story.url);
    const own = words(story.title);
    const twin = kept.find((k) => k.key === key || (k.story.source !== story.source && k.story.source !== "Claude Code" && story.source !== "Claude Code" && sameStory(k.words, own)));
    if (!twin) {
      kept.push({ story: { ...story }, key, words: own });
    } else if (story.points && story.points > (twin.story.points ?? 0)) {
      twin.story.points = story.points;
      twin.story.discussion = story.discussion;
    }
  }
  const fresh = (s: TechStory) => Date.parse(s.date) >= now - FRESH_MS;
  const perSource = new Map<string, number>();
  return kept
    .map(({ story }) => ({ story, score: techScore(story) + (fresh(story) ? 8 : 0) }))
    .filter(({ score }) => score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score || b.story.date.localeCompare(a.story.date))
    .filter(({ story }) => {
      const key = `${story.source} ${fresh(story)}`;
      const count = (perSource.get(key) ?? 0) + 1;
      perSource.set(key, count);
      return count <= (story.source === "Hacker News" ? PER_HACKER_NEWS : PER_SOURCE);
    })
    .slice(0, MAX_STORIES)
    .map(({ story }) => story);
}

export function techItem(story: TechStory): TrendItem {
  const own = story.source === "Hacker News";
  return {
    id: `tech-${pageKey(story.url)}`,
    section: "tech",
    title: story.title,
    subtitle: own ? `${new URL(story.url).hostname.replace(/^www\./, "")} · via Hacker News` : story.source,
    summary: story.summary && story.summary.toLowerCase() !== story.title.toLowerCase() ? story.summary : undefined,
    image: story.image,
    url: story.url,
    date: story.date,
    group: techGroup(story),
    badge: story.points && story.points >= 50 ? `▲ ${story.points}` : undefined,
    links: [
      { label: "Read", url: story.url },
      ...(story.discussion && story.discussion !== story.url ? [{ label: "Discussion", url: story.discussion }] : []),
    ],
  };
}

function shorten(text: string | undefined, max: number): string | null {
  if (!text) return null;
  return text.length <= max ? text : `${text.slice(0, max).replace(/\s+\S*$/, "").replace(/[,;:.]+$/, "")}…`;
}

/** One story as the morning Telegram message needs it (public.tech_news_send in supabase/tech_news.sql). */
export interface DigestStory {
  key: string;
  title: string;
  url: string;
  source: string;
  summary: string | null;
}

/**
 * The stories for the morning message, best first; the database sends the first 3 an account hasn't had.
 * Each day of age costs points, so today's news comes before a bigger story from last week, but on a
 * quiet day the best of the week fills the gap.
 */
export function digestStories(ranked: TechStory[], now: number): DigestStory[] {
  const value = (s: TechStory) => techScore(s) - (12 * Math.max(0, now - Date.parse(s.date))) / DAY_MS;
  return [...ranked]
    .sort((a, b) => value(b) - value(a))
    .slice(0, 30)
    .map((story) => {
      const item = techItem(story);
      return { key: pageKey(story.url), title: story.title, url: story.url, source: item.subtitle ?? story.source, summary: shorten(item.summary, 180) };
    });
}

/** "New since yesterday" or not, on the reader's own calendar. Keeps the server's best-first order in both parts. */
export function splitByNew(items: TrendItem[], now: number): { fresh: TrendItem[]; earlier: TrendItem[] } {
  const d = new Date(now);
  const since = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1).getTime();
  const isFresh = (i: TrendItem) => !!i.date && Date.parse(i.date) >= since;
  return { fresh: items.filter(isFresh), earlier: items.filter((i) => !isFresh(i)) };
}

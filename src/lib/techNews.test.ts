import { test } from "node:test";
import assert from "node:assert/strict";
import { TECH_SOURCES, aboutComputing, digestStories, parseTechSource, rankTech, splitByNew, techGroup, techItem, techScore, type TechStory } from "./techNews.ts";

const source = (name: string) => TECH_SOURCES.find((s) => s.name === name)!;
const NOW = Date.parse("2026-12-27T11:30:00Z");
const story = (title: string, from: string, more: Partial<TechStory> = {}): TechStory => ({
  title, url: `https://x.test/${encodeURIComponent(title)}`, source: from, group: source(from).group, weight: source(from).weight, date: "2026-12-26T12:00:00Z", ...more,
});

test("Claude Code: titled by its best new thing, and releases with only fixes are left out", () => {
  const entry = (v: string, items: string[]) =>
    `<entry><updated>2026-12-21T19:35:06Z</updated><link rel="alternate" href="https://github.com/anthropics/claude-code/releases/tag/v${v}"/><title>v${v}</title><content type="html">&lt;ul&gt;${items
      .map((i) => `&lt;li&gt;${i}&lt;/li&gt;`)
      .join("")}&lt;/ul&gt;</content></entry>`;
  const got = parseTechSource(
    `<feed>${entry("2.1.357", ["Bug fixes and reliability improvements"])}${entry("2.1.356", ["Fixed a crash", "Improved startup"])}${entry("2.1.354", [
      "Fixed a hang",
      "Added Claude Opus 5.6 (&lt;code&gt;claude-opus-5-6&lt;/code&gt;)",
      "Changed effort to start at medium",
    ])}</feed>`,
    source("Claude Code")
  );
  assert.equal(got.length, 1);
  assert.match(got[0].title, /^Claude Code 2\.1\.354: Added Claude Opus 5\.6 \(claude-opus-5-6\)$/);
  assert.equal(got[0].summary, "Changed effort to start at medium");
});

test("Anthropic's page: each date goes with its own story", () => {
  const got = parseTechSource(
    `<header><time>Dec 21, 2026</time></header><figure><a href="/claude-opus-5-6"><img></a></figure><a class="t" href="/claude-opus-5-6"><h2 class="x">Introducing Claude Opus 5.6</h2><p class="y">More intelligent.</p></a>
     <time>Dec 18, 2026</time><p>no link here</p>
     <time>Dec 17, 2026</time><a href="/conjectures"><h3>Introducing Claude Conjectures</h3></a>`,
    source("Anthropic")
  );
  assert.deepEqual(got.map((s) => [s.title, s.url, s.date.slice(0, 10), s.summary]), [
    ["Introducing Claude Opus 5.6", "https://www.anthropic.com/claude-opus-5-6", "2026-12-21", "More intelligent."],
    ["Introducing Claude Conjectures", "https://www.anthropic.com/conjectures", "2026-12-17", undefined],
  ]);
});

test("feeds: escaped HTML and CDATA become plain text, unsafe links are dropped", () => {
  const got = parseTechSource(
    `<rss><item><title><![CDATA[Announcing TypeScript 7.1]]></title><link>https://devblogs.microsoft.com/typescript/7-1/</link><pubDate>Thu, 17 Dec 2026 21:19:39 +0000</pubDate><description>&lt;p&gt;Today we&#8217;re &lt;b&gt;excited&lt;/b&gt;&lt;/p&gt;</description></item>
     <item><title>Bad</title><link>javascript:alert(1)</link><pubDate>Thu, 17 Dec 2026 21:19:39 +0000</pubDate></item></rss>`,
    source("TypeScript")
  );
  assert.equal(got.length, 1);
  assert.equal(got[0].title, "Announcing TypeScript 7.1");
  assert.equal(got[0].summary, "Today we’re excited");
});

test("Hacker News: only stories about computing", () => {
  const hits = [
    ["Frontier AI arrives in laptop-sized open models", 1059],
    ["Pebble mosaic found at the school where Aristotle taught Alexander the Great", 233],
    ["The Grug Brained Developer (2022)", 737],
    ["Tell HN: Claude is stopping my everything", 1648],
    ["I'm canceling my OpenAI subscription", 1313],
    ["C/C++: Faster Than Light Compiler", 171],
    ["Pill designed to remove radioactive metals well tolerated in first human trial", 327],
  ].map(([title, points], i) => ({ title, points, url: `https://a.test/${i}`, created_at: "2026-12-26T16:00:00Z", objectID: String(i + 1) }));
  assert.deepEqual(parseTechSource(JSON.stringify({ hits }), source("Hacker News")).map((s) => s.points), [1059, 171]);
  assert.deepEqual(parseTechSource("<html>down</html>", source("Hacker News")), []);
  assert.equal(aboutComputing("He said the rain in Spain"), false);
});

test("a new model or a Claude Code feature beats company news and small changes", () => {
  const score = (title: string, from: string) => techScore(story(title, from));
  const model = score("Introducing Claude Opus 5.6 and Claude Sonnet 5.6", "Anthropic");
  const feature = score("Claude Code 2.1.354: Added background agents", "Claude Code");
  const typescript = score("Announcing TypeScript 7.1", "TypeScript");
  for (const [title, from] of [
    ["Opening an OpenAI Office in Canada", "OpenAI"],
    ["Hebbia gets the right answer in 40% fewer steps with GPT-6.3", "OpenAI"],
    ["The new ChatGPT for Financial Services gets smarter with GPT-6.3 Astra", "OpenAI"],
    ["Secret scanning adds CrowdStrike and GoDaddy detectors", "GitHub changelog"],
    ["70 of our most helpful tips and prompts of 2026", "Google for developers"],
  ]) {
    for (const good of [model, feature, typescript]) assert.ok(good > score(title, from) + 10, title);
  }
  assert.ok(model > feature);
});

test("ranking: a week back, nothing from the future, one row per story with its discussion", () => {
  const ranked = rankTech(
    [
      story("Visual Studio Code 1.152", "VS Code", { date: "2027-01-06T17:00:00Z" }),
      story("Announcing Rust 1.90", "Rust", { date: "2026-12-10T00:00:00Z" }),
      story("Announcing Rust 1.101.0", "Rust", { url: "https://blog.rust-lang.org/2026/12/24/Rust-1.101.0/" }),
      story("Rust 1.101 is out", "Hacker News", { url: "https://blog.rust-lang.org/2026/12/24/Rust-1.101.0", weight: 40, points: 480, discussion: "https://news.ycombinator.com/item?id=9" }),
      story("Introducing Claude Opus 5.6 and Claude Sonnet 5.6", "Anthropic"),
      story("Claude Opus 5.6 and Sonnet 5.6", "Hacker News", { weight: 46, points: 1200, discussion: "https://news.ycombinator.com/item?id=10" }),
      story("Claude Code 2.1.354: Added Claude Opus 5.6, now the default Opus model", "Claude Code", { weight: 52 }),
      story("Opening an OpenAI Office in Canada", "OpenAI"),
    ],
    NOW
  );
  assert.deepEqual(ranked.map((s) => [s.title, s.points]), [
    ["Introducing Claude Opus 5.6 and Claude Sonnet 5.6", 1200],
    ["Claude Code 2.1.354: Added Claude Opus 5.6, now the default Opus model", undefined],
    ["Announcing Rust 1.101.0", 480],
  ]);
  const item = techItem(ranked[2]);
  assert.deepEqual(item.links?.map((l) => l.label), ["Read", "Discussion"]);
  assert.equal(item.badge, "▲ 480");
});

test("one busy source can't fill the list, and two different versions stay apart", () => {
  const many = Array.from({ length: 12 }, (_, i) => story(`Announcing tool number${i} for agents`, "Cursor"));
  assert.equal(rankTech(many, NOW).length, 5);
  assert.equal(rankTech([story("Announcing Rust 1.101.0", "Rust"), story("Announcing Rust 1.100.1", "Rust")], NOW).length, 2);
});

test("morning message: today's news before last week's bigger story, which still fills a quiet day", () => {
  const big = story("Introducing Claude Opus 5.6", "Anthropic", { date: "2026-12-21T15:00:00Z", summary: "More intelligent." });
  const today = story("Announcing Rust 1.101.0", "Rust", { date: "2026-12-27T02:00:00Z" });
  const digest = digestStories([big, today], NOW);
  assert.deepEqual(digest.map((d) => d.title), [today.title, big.title]);
  assert.equal(digest[1].summary, "More intelligent.");
  assert.equal(digest[0].summary, null);
  const long = digestStories([{ ...today, summary: "word ".repeat(80).trim() }], NOW)[0].summary!;
  assert.ok(long.length <= 181 && long.endsWith("word…"));
});

test("topics", () => {
  assert.equal(techGroup(story("Introducing Claude Opus 5.6", "Anthropic")), "AI models");
  assert.equal(techGroup(story("New Collision Attacks on SHA-512", "Hacker News")), "Research");
  assert.equal(techGroup(story("C/C++: Faster Than Light Compiler", "Hacker News")), "Languages & web");
  assert.equal(techGroup(story("What is mutation testing?", "Hacker News")), "Coding tools");
});

test("new since yesterday, on the reader's own calendar", () => {
  const now = new Date(2026, 11, 27, 9).getTime();
  const at = (d: number, h: number) => ({ ...techItem(story(`S${d}`, "Rust")), date: new Date(2026, 11, d, h).toISOString() });
  const { fresh, earlier } = splitByNew([at(25, 23), at(26, 1), at(27, 8)], now);
  assert.deepEqual([fresh.length, earlier.length], [2, 1]);
});

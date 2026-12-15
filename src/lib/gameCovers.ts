import type { CoverOption } from "@/types/games";

// Pure helpers for finding a game's cover by name. Used by the /api/games/cover route
// (Steam store search + Wikipedia, neither needs an API key or an account).

export interface SteamSearchItem {
  id: number;
  name: string;
  type?: string;
  tiny_image?: string;
}

export interface WikipediaPage {
  title: string;
  index?: number;
  description?: string;
  original?: { source: string; width?: number; height?: number };
  thumbnail?: { source: string; width?: number; height?: number };
}

const STEAM_CDN = "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps";

/** Lower-case, drop trademark signs, accents and punctuation, so "ELDEN RING™" matches "Elden Ring". */
export function normalizeGameTitle(title: string): string {
  return title
    .replace(/[™®©]/g, "") // before NFKD, which would turn ™ into "TM"
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|a|an)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** 0 to 100: how well a store's game name matches what the user typed. */
export function titleMatchScore(query: string, candidate: string): number {
  const q = normalizeGameTitle(query);
  const c = normalizeGameTitle(candidate);
  if (!q || !c) return 0;
  if (q === c) return 100;
  const qWords = q.split(" ");
  const cWords = new Set(c.split(" "));
  const shared = qWords.filter((w) => cWords.has(w)).length;
  const coverage = shared / qWords.length; // how much of the typed name is in the candidate
  const extra = Math.max(0, cWords.size - shared); // words the candidate adds (DLC, soundtrack, ...)
  let score = coverage * 80 - extra * 4;
  if (c.startsWith(q)) score += 15;
  return Math.max(0, Math.min(99, Math.round(score)));
}

const NOT_A_GAME = /\b(soundtrack|ost|artbook|art book|demo|dlc|season pass|expansion pass|bundle|upgrade|playtest|dedicated server|sdk)\b/i;

/** Cover image URLs for a Steam game: tall library art first, then wider store art. */
export function steamCoverUrls(item: SteamSearchItem): string[] {
  const base = `${STEAM_CDN}/${item.id}`;
  const urls = [`${base}/library_600x900_2x.jpg`, `${base}/library_600x900.jpg`, `${base}/header.jpg`];
  // The search result's own small image always exists; keep it as the last resort.
  if (item.tiny_image) {
    const tiny = item.tiny_image.split("?")[0];
    urls.push(tiny.replace("capsule_231x87", "capsule_616x353"), tiny);
  }
  return [...new Set(urls)];
}

/** Steam results that look like the game itself, best match first. */
export function rankSteamResults(query: string, items: SteamSearchItem[]): Array<{ item: SteamSearchItem; score: number }> {
  const wantsExtra = NOT_A_GAME.test(query);
  return items
    .filter((item) => (item.type ?? "app") === "app" && typeof item.id === "number" && item.name)
    .filter((item) => wantsExtra || !NOT_A_GAME.test(item.name))
    .map((item) => ({ item, score: titleMatchScore(query, item.name) }))
    .filter((entry) => entry.score >= 35)
    .sort((a, b) => b.score - a.score);
}

/** Wikipedia articles about a game that have a picture, in search order. */
export function rankWikipediaPages(query: string, pages: WikipediaPage[]): Array<{ page: WikipediaPage; score: number }> {
  return pages
    .filter((page) => page.original?.source || page.thumbnail?.source)
    .map((page) => {
      const isGame = /video game|game\b/i.test(page.description ?? "");
      const name = page.title.replace(/\s*\((?:[^)]*video game[^)]*|video game)\)\s*$/i, "");
      const score = titleMatchScore(query, name) + (isGame ? 10 : -30);
      return { page, score };
    })
    .filter((entry) => entry.score >= 35)
    .sort((a, b) => b.score - a.score || (a.page.index ?? 0) - (b.page.index ?? 0));
}

export function wikipediaCoverUrls(page: WikipediaPage): string[] {
  const urls = [page.original?.source, page.thumbnail?.source].filter((u): u is string => !!u);
  return [...new Set(urls)];
}

/**
 * Join both sources into one list of choices, best first:
 * an exact-ish Steam match beats Wikipedia (Steam art is larger), otherwise the higher score wins.
 */
export function combineCoverOptions(
  query: string,
  steamItems: SteamSearchItem[],
  wikiPages: WikipediaPage[],
  limit = 6
): CoverOption[] {
  const steam = rankSteamResults(query, steamItems).map(({ item, score }) => ({
    score: score + 15, // Steam's tall library art is bigger than Wikipedia's covers
    option: { urls: steamCoverUrls(item), source: "steam" as const, label: item.name },
  }));
  const wiki = rankWikipediaPages(query, wikiPages).map(({ page, score }) => ({
    score,
    option: { urls: wikipediaCoverUrls(page), source: "wikipedia" as const, label: page.title },
  }));
  const seen = new Set<string>();
  return [...steam, ...wiki]
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.option)
    .filter((option) => {
      const key = option.urls[0];
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}

/** Hosts our proxy route will fetch covers from (the two places covers are found). */
export function isAllowedCoverHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "upload.wikimedia.org" || host.endsWith(".steamstatic.com") || host === "steamcdn-a.akamaihd.net";
}

export function isAllowedCoverUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && isAllowedCoverHost(url.hostname);
  } catch {
    return false;
  }
}

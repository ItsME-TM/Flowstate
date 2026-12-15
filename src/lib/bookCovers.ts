import type { CoverOption } from "@/types/games";
import { normalizeGameTitle, titleMatchScore } from "./gameCovers";

// Pure helpers for finding a book's cover by its title (and author, when given). Used by the
// /api/books/cover route. Both sources are free and need no key or account:
// - Open Library (search.json + covers.openlibrary.org)
// - Google Books (volumes search; its thumbnails), used when Open Library has nothing

export interface OpenLibraryDoc {
  key?: string;
  title?: string;
  author_name?: string[];
  cover_i?: number;
  edition_count?: number;
  first_publish_year?: number;
}

export interface GoogleBooksVolume {
  id?: string;
  volumeInfo?: {
    title?: string;
    subtitle?: string;
    authors?: string[];
    imageLinks?: { thumbnail?: string; smallThumbnail?: string };
  };
}

const OPEN_LIBRARY_COVERS = "https://covers.openlibrary.org/b/id";

/** 0 to 100: how well a found author matches the typed one (any word of the surname counts). */
export function authorMatchScore(typed: string | undefined, found: string[] | undefined): number {
  const want = normalizeGameTitle(typed ?? "");
  if (!want) return 50; // nothing typed: neutral
  if (!found?.length) return 0;
  const wantWords = want.split(" ").filter((w) => w.length > 1);
  let best = 0;
  for (const name of found) {
    const have = new Set(normalizeGameTitle(name).split(" "));
    const shared = wantWords.filter((w) => have.has(w)).length;
    best = Math.max(best, wantWords.length ? Math.round((shared / wantWords.length) * 100) : 0);
  }
  return best;
}

/** Book title with its subtitle dropped ("Dune: Deluxe Edition" -> "Dune"), for matching. */
function mainTitle(title: string): string {
  return title.split(/[:(]/)[0].trim() || title;
}

function bookScore(queryTitle: string, author: string | undefined, foundTitle: string, foundAuthors?: string[]) {
  const title = Math.max(titleMatchScore(queryTitle, foundTitle), titleMatchScore(queryTitle, mainTitle(foundTitle)));
  const writer = authorMatchScore(author, foundAuthors);
  // A typed author that doesn't match at all is a strong sign of the wrong book.
  return Math.round(title * 0.75 + writer * 0.25) - (author && writer === 0 ? 20 : 0);
}

export function openLibraryCoverUrls(doc: OpenLibraryDoc): string[] {
  if (typeof doc.cover_i !== "number" || doc.cover_i <= 0) return [];
  return [`${OPEN_LIBRARY_COVERS}/${doc.cover_i}-L.jpg`, `${OPEN_LIBRARY_COVERS}/${doc.cover_i}-M.jpg`];
}

/** Google's thumbnail links come as http with a page-curl effect; make them https and plain. */
export function googleBooksCoverUrls(volume: GoogleBooksVolume): string[] {
  const links = volume.volumeInfo?.imageLinks;
  const raw = [links?.thumbnail, links?.smallThumbnail].filter((u): u is string => !!u);
  const urls: string[] = [];
  for (const link of raw) {
    try {
      const url = new URL(link.replace(/^http:\/\//i, "https://"));
      url.searchParams.delete("edge");
      urls.push(url.href);
    } catch {
      /* skip a broken link */
    }
  }
  return [...new Set(urls)].filter(isAllowedBookCoverUrl);
}

/**
 * Join both sources into one list of choices, best first. Open Library covers are larger, so
 * they win a tie; a book that many editions share (the well-known one) gets a small lift.
 */
export function combineBookCoverOptions(
  title: string,
  author: string | undefined,
  openLibrary: OpenLibraryDoc[],
  google: GoogleBooksVolume[],
  limit = 6
): CoverOption[] {
  const fromOpenLibrary = openLibrary
    .filter((doc) => doc.title && openLibraryCoverUrls(doc).length)
    .map((doc) => {
      const editions = Math.min(10, Math.log2((doc.edition_count ?? 1) + 1) * 2);
      const label = doc.author_name?.[0] ? `${doc.title} · ${doc.author_name[0]}` : (doc.title as string);
      return {
        score: bookScore(title, author, doc.title as string, doc.author_name) + 8 + editions,
        option: { urls: openLibraryCoverUrls(doc), source: "openlibrary" as const, label },
      };
    });
  const fromGoogle = google
    .filter((v) => v.volumeInfo?.title && googleBooksCoverUrls(v).length)
    .map((v) => {
      const info = v.volumeInfo!;
      const label = info.authors?.[0] ? `${info.title} · ${info.authors[0]}` : (info.title as string);
      return {
        score: bookScore(title, author, info.title as string, info.authors),
        option: { urls: googleBooksCoverUrls(v), source: "googlebooks" as const, label },
      };
    });

  const seen = new Set<string>();
  return [...fromOpenLibrary, ...fromGoogle]
    .filter((entry) => entry.score >= 35)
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

/**
 * Hosts our book cover proxy will fetch from. covers.openlibrary.org sends its large images on
 * to the Internet Archive (archive.org), so that host is allowed too.
 */
export function isAllowedBookCoverHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === "covers.openlibrary.org" ||
    host === "archive.org" ||
    host.endsWith(".archive.org") ||
    host === "books.google.com" ||
    host === "books.googleusercontent.com"
  );
}

export function isAllowedBookCoverUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && isAllowedBookCoverHost(url.hostname);
  } catch {
    return false;
  }
}

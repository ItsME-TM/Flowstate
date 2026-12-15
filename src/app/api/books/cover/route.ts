import { NextResponse } from "next/server";
import {
  combineBookCoverOptions,
  type GoogleBooksVolume,
  type OpenLibraryDoc,
} from "@/lib/bookCovers";

// Finds cover art for a book by its title (and author, when typed). Both sources are free and
// need no key or account:
// - Open Library search (large covers for most books)
// - Google Books (fills in where Open Library has no cover)

const DAY_SECONDS = 60 * 60 * 24;
const TIMEOUT_MS = 6000;
const USER_AGENT = "FlowState book collection (personal app)";

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      next: { revalidate: DAY_SECONDS },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function searchOpenLibrary(title: string, author: string): Promise<OpenLibraryDoc[]> {
  const params = new URLSearchParams({
    title,
    limit: "8",
    fields: "key,title,author_name,cover_i,edition_count,first_publish_year",
  });
  if (author) params.set("author", author);
  const data = await fetchJson<{ docs?: OpenLibraryDoc[] }>(`https://openlibrary.org/search.json?${params.toString()}`);
  return Array.isArray(data?.docs) ? data.docs : [];
}

async function searchGoogleBooks(title: string, author: string): Promise<GoogleBooksVolume[]> {
  const q = author ? `intitle:${title} inauthor:${author}` : `intitle:${title}`;
  const params = new URLSearchParams({
    q,
    maxResults: "8",
    printType: "books",
    fields: "items(id,volumeInfo(title,subtitle,authors,imageLinks))",
  });
  const data = await fetchJson<{ items?: GoogleBooksVolume[] }>(
    `https://www.googleapis.com/books/v1/volumes?${params.toString()}`
  );
  return Array.isArray(data?.items) ? data.items : [];
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const title = (params.get("q") ?? "").trim().slice(0, 120);
  const author = (params.get("author") ?? "").trim().slice(0, 80);
  if (title.length < 2) {
    return NextResponse.json({ covers: [] }, { status: 400 });
  }

  const [openLibrary, google] = await Promise.all([
    searchOpenLibrary(title, author),
    searchGoogleBooks(title, author),
  ]);
  let covers = combineBookCoverOptions(title, author || undefined, openLibrary, google);

  // A misspelt or extra author can hide the book: try once more by the title alone.
  if (!covers.length && author) {
    const [olAgain, googleAgain] = await Promise.all([searchOpenLibrary(title, ""), searchGoogleBooks(title, "")]);
    covers = combineBookCoverOptions(title, undefined, olAgain, googleAgain);
  }

  return NextResponse.json(
    { covers },
    {
      headers: {
        // Same title, same answer: let Vercel's edge cache it for a day.
        "Cache-Control": covers.length
          ? `public, s-maxage=${DAY_SECONDS}, stale-while-revalidate=${DAY_SECONDS}`
          : "public, s-maxage=600",
      },
    }
  );
}

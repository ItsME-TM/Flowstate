import { isAllowedBookCoverUrl } from "@/lib/bookCovers";
import { proxyCoverImage } from "@/lib/coverProxy";

// Passes a book cover through from Open Library (and the Internet Archive, where its large
// images live) or Google Books, so the browser can save its own copy (src/lib/coverCache.ts).

export async function GET(request: Request) {
  return proxyCoverImage(request, isAllowedBookCoverUrl);
}

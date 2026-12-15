import { isAllowedCoverUrl } from "./gameCovers";
import { isAllowedBookCoverUrl } from "./bookCovers";

// Covers for the Game Tracker and the Book Collection, saved on this device.
//
// Covers live on other sites (Steam and Wikipedia for games, Open Library and Google Books for
// books). The first time a cover shows, the app saves a
// copy (shrunk to phone size) in the browser's Cache Storage, keyed by the cover's own URL. After
// that the copy is shown straight from the device, with no download, also offline.
//
// - A copy is kept for as long as some game still uses that cover URL. When a game is removed or
//   gets another cover, its old copy is deleted (pruneCoverCache), so the cache doesn't grow.
// - Images on other sites can only be read back if the site allows it (CORS). When it doesn't,
//   the copy is fetched through our own /api/games/cover-image (or /api/books/cover-image) route.
// - Games and books each have their own store (own Cache Storage bucket), so pruning one list
//   never deletes the other's covers.
// - Anything that fails here (old browser, private mode, storage full) just falls back to loading
//   the image from the web as before.

export const COVER_CACHE_NAME = "flowstate-game-covers-v1";
export const BOOK_COVER_CACHE_NAME = "flowstate-book-covers-v1";

/** Longest side of a saved copy. Cards are about 180 px wide, so this stays sharp on a 3x screen. */
const MAX_SAVED_WIDTH = 600;
const MAX_SAVED_HEIGHT = 900;
const SAVED_JPEG_QUALITY = 0.85;
/** Covers downloaded at the same time, so a long list doesn't hold up the rest of the app. */
const MAX_PARALLEL_SAVES = 2;
/** Keep a shown copy's object URL a little after it leaves the screen, so switching tabs is instant. */
const RELEASE_DELAY_MS = 30_000;

// ---------------------------------------------------------------------------
// Pure helpers (tested without a browser)
// ---------------------------------------------------------------------------

/** Size to save a cover at: fits inside 600x900, keeps the shape, never enlarges. */
export function savedCoverSize(width: number, height: number): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, MAX_SAVED_WIDTH / width, MAX_SAVED_HEIGHT / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** A cover URL written the way Cache Storage writes its keys, so the two always compare equal. */
export function coverKey(url: string): string {
  try {
    return new URL(url).href;
  } catch {
    return url;
  }
}

/** Every cover URL that some entry (game or book) still uses; saved copies of anything else can go. */
export function coverUrlsInUse(entries: Array<{ cover?: { urls?: string[] } }>): Set<string> {
  const keep = new Set<string>();
  for (const entry of entries) for (const url of entry.cover?.urls ?? []) if (url) keep.add(coverKey(url));
  return keep;
}

/** What a cover should show right now, if that is already known without waiting. */
export type CoverLookup =
  | { kind: "saved"; url: string; objectUrl: string }
  | { kind: "web" }
  | { kind: "unknown" };

export interface CoverStore {
  lookupCoverNow(urls: string[] | undefined): CoverLookup;
  openSavedCover(urls: string[] | undefined): Promise<{ url: string; objectUrl: string } | null>;
  releaseCover(raw: string): void;
  dropSavedCover(raw: string): Promise<void>;
  saveCoverInBackground(raw: string): void;
  pruneCoverCache(keep: Set<string>): Promise<void>;
}

interface CoverStoreOptions {
  cacheName: string;
  /** Our own route that passes an image through when the image site doesn't allow CORS reads. */
  proxyPath: string;
  /** Hosts that proxy route accepts. */
  isAllowedUrl: (url: string) => boolean;
}

/** One cover store: its own Cache Storage bucket, shown copies and download queue. */
export function createCoverStore(options: CoverStoreOptions): CoverStore {
  // ---------------------------------------------------------------------------
  // Cache Storage access
  // ---------------------------------------------------------------------------

  let cachePromise: Promise<Cache | null> | null = null;

  function openCoverCache(): Promise<Cache | null> {
    if (!cachePromise) {
      cachePromise =
        typeof window === "undefined" || typeof caches === "undefined"
          ? Promise.resolve(null)
          : caches.open(options.cacheName).catch(() => null);
    }
    return cachePromise;
  }

  /** URLs that have a saved copy. Loaded once, then kept up to date as copies are added and removed. */
  let savedIndex: Set<string> | null = null;
  let savedIndexPromise: Promise<Set<string>> | null = null;

  function loadSavedIndex(): Promise<Set<string>> {
    if (!savedIndexPromise) {
      savedIndexPromise = openCoverCache()
        .then(async (cache) => {
          if (!cache) return new Set<string>();
          const keys = await cache.keys();
          return new Set(keys.map((req) => req.url));
        })
        .catch(() => new Set<string>())
        .then((set) => {
          savedIndex = set;
          return set;
        });
    }
    return savedIndexPromise;
  }

  // ---------------------------------------------------------------------------
  // Showing a saved copy: object URLs shared between cards, released when no card shows them
  // ---------------------------------------------------------------------------

  interface ShownCopy {
    objectUrl: string;
    refs: number;
    releaseTimer?: ReturnType<typeof setTimeout>;
  }

  const shown = new Map<string, ShownCopy>();
  const opening = new Map<string, Promise<string | null>>();

  function lookupCoverNow(urls: string[] | undefined): CoverLookup {
    if (!urls?.length) return { kind: "web" };
    const keys = urls.map(coverKey);
    for (const url of keys) {
      const copy = shown.get(url);
      if (copy) return { kind: "saved", url, objectUrl: copy.objectUrl };
    }
    if (savedIndex && !keys.some((url) => savedIndex!.has(url))) return { kind: "web" };
    return { kind: "unknown" };
  }

  /** Find the first of these URLs with a saved copy and make an object URL for it (call releaseCover after). */
  async function openSavedCover(urls: string[] | undefined): Promise<{ url: string; objectUrl: string } | null> {
    if (!urls?.length) return null;
    const index = await loadSavedIndex();
    for (const url of urls.map(coverKey)) {
      const copy = shown.get(url);
      if (copy) {
        retain(url, copy);
        return { url, objectUrl: copy.objectUrl };
      }
      if (!index.has(url)) continue;
      const objectUrl = await openOne(url);
      if (objectUrl) {
        const now = shown.get(url);
        if (now) {
          retain(url, now);
          return { url, objectUrl: now.objectUrl };
        }
      }
    }
    return null;
  }

  function retain(url: string, copy: ShownCopy) {
    copy.refs += 1;
    if (copy.releaseTimer) {
      clearTimeout(copy.releaseTimer);
      copy.releaseTimer = undefined;
    }
    shown.set(url, copy);
  }

  function openOne(url: string): Promise<string | null> {
    let pending = opening.get(url);
    if (!pending) {
      pending = (async () => {
        try {
          const cache = await openCoverCache();
          const res = await cache?.match(url);
          if (!res) {
            savedIndex?.delete(url);
            return null;
          }
          const blob = await res.blob();
          if (!blob.size) return null;
          const objectUrl = URL.createObjectURL(blob);
          shown.set(url, { objectUrl, refs: 0 });
          return objectUrl;
        } catch {
          return null;
        } finally {
          opening.delete(url);
        }
      })();
      opening.set(url, pending);
    }
    return pending;
  }

  /** A card stopped showing this saved copy. */
  function releaseCover(raw: string) {
    const url = coverKey(raw);
    const copy = shown.get(url);
    if (!copy) return;
    copy.refs = Math.max(0, copy.refs - 1);
    if (copy.refs > 0 || copy.releaseTimer) return;
    copy.releaseTimer = setTimeout(() => {
      const current = shown.get(url);
      if (current !== copy || copy.refs > 0) return;
      shown.delete(url);
      URL.revokeObjectURL(copy.objectUrl);
    }, RELEASE_DELAY_MS);
  }

  /** The saved copy didn't display (damaged file): forget it so the cover loads from the web again. */
  async function dropSavedCover(raw: string) {
    const url = coverKey(raw);
    const copy = shown.get(url);
    if (copy) {
      shown.delete(url);
      if (copy.releaseTimer) clearTimeout(copy.releaseTimer);
      URL.revokeObjectURL(copy.objectUrl);
    }
    savedIndex?.delete(url);
    try {
      await (await openCoverCache())?.delete(url);
    } catch {
      /* nothing to clean up */
    }
  }

  // ---------------------------------------------------------------------------
  // Saving a copy
  // ---------------------------------------------------------------------------

  /** Hosts that refused a direct read this session, so we go through our proxy for them straight away. */
  const noDirectRead = new Set<string>();

  async function downloadCover(url: string): Promise<Blob | null> {
    let host = "";
    try {
      host = new URL(url).hostname;
    } catch {
      return null;
    }

    if (!noDirectRead.has(host)) {
      try {
        const res = await fetch(url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" });
        const blob = res.ok ? await res.blob() : null;
        if (blob && blob.size && blob.type.startsWith("image/")) return blob;
        if (res.ok) return null; // the site answered, but not with an image
      } catch {
        noDirectRead.add(host); // most likely the site doesn't allow reading it from another site (CORS)
      }
    }

    if (!options.isAllowedUrl(url)) return null;
    try {
      const res = await fetch(`${options.proxyPath}?url=${encodeURIComponent(url)}`);
      const blob = res.ok ? await res.blob() : null;
      return blob && blob.size && blob.type.startsWith("image/") ? blob : null;
    } catch {
      return null;
    }
  }

  /** Shrink big covers to phone size; small ones (and anything that can't be redrawn) are kept as they are. */
  async function shrinkCover(blob: Blob): Promise<Blob> {
    if (typeof createImageBitmap !== "function" || typeof document === "undefined") return blob;
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(blob);
      const size = savedCoverSize(bitmap.width, bitmap.height);
      if (!size.width || (size.width === bitmap.width && size.height === bitmap.height)) return blob;
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return blob;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, size.width, size.height);
      const smaller = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", SAVED_JPEG_QUALITY)
      );
      canvas.width = 0;
      canvas.height = 0;
      return smaller && smaller.size && smaller.size < blob.size ? smaller : blob;
    } catch {
      return blob;
    } finally {
      bitmap?.close();
    }
  }

  const queue: string[] = [];
  const queued = new Set<string>();
  let running = 0;

  /** Save a copy of a cover that just showed from the web. Does nothing if one is saved already. */
  function saveCoverInBackground(raw: string) {
    if (!raw) return;
    const url = coverKey(raw);
    if (queued.has(url) || savedIndex?.has(url)) return;
    if (typeof window === "undefined" || typeof caches === "undefined") return;
    queued.add(url);
    queue.push(url);
    pump();
  }

  function pump() {
    while (running < MAX_PARALLEL_SAVES && queue.length) {
      const url = queue.shift()!;
      running += 1;
      saveOne(url).finally(() => {
        running -= 1;
        queued.delete(url);
        pump();
      });
    }
  }

  async function saveOne(url: string) {
    try {
      const index = await loadSavedIndex();
      if (index.has(url) || !wanted(url)) return;
      const cache = await openCoverCache();
      if (!cache) return;
      const original = await downloadCover(url);
      if (!original || !wanted(url)) return;
      const blob = await shrinkCover(original);
      await cache.put(
        url,
        new Response(blob, {
          headers: { "Content-Type": blob.type || "image/jpeg", "Content-Length": String(blob.size) },
        })
      );
      index.add(url);
    } catch {
      /* storage full or blocked: the cover keeps loading from the web */
    }
  }

  // ---------------------------------------------------------------------------
  // Pruning
  // ---------------------------------------------------------------------------

  /** URLs games use right now; null until the tracker has loaded its list. */
  let inUse: Set<string> | null = null;

  function wanted(url: string) {
    return !inUse || inUse.has(url);
  }

  /** Delete saved copies no game uses any more (game removed, or its cover changed). */
  async function pruneCoverCache(keep: Set<string>) {
    inUse = keep;
    try {
      const cache = await openCoverCache();
      if (!cache) return;
      const index = await loadSavedIndex();
      const keys = await cache.keys();
      await Promise.all(
        keys
          .filter((req) => !keep.has(req.url))
          .map(async (req) => {
            index.delete(req.url);
            const copy = shown.get(req.url);
            if (copy && copy.refs === 0) {
              shown.delete(req.url);
              if (copy.releaseTimer) clearTimeout(copy.releaseTimer);
              URL.revokeObjectURL(copy.objectUrl);
            }
            await cache.delete(req);
          })
      );
    } catch {
      /* try again next time */
    }
  }

  return {
    lookupCoverNow,
    openSavedCover,
    releaseCover,
    dropSavedCover,
    saveCoverInBackground,
    pruneCoverCache,
  };
}

// ---------------------------------------------------------------------------
// The two stores
// ---------------------------------------------------------------------------

export const gameCoverStore = createCoverStore({
  cacheName: COVER_CACHE_NAME,
  proxyPath: "/api/games/cover-image",
  isAllowedUrl: isAllowedCoverUrl,
});

export const bookCoverStore = createCoverStore({
  cacheName: BOOK_COVER_CACHE_NAME,
  proxyPath: "/api/books/cover-image",
  isAllowedUrl: isAllowedBookCoverUrl,
});

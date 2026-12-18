/* FlowState service worker: lets the installed app open and run with no connection.
 *
 * - App pages (/, /kickboxing, /games, /books, /songs): network first, so updates show straight
 *   away; with no connection (or a very slow one) the last saved copy opens instead.
 * - Build files (/_next/static/...): their names change with every build, so a saved copy is
 *   always right. Served from the cache, saved the first time they load.
 * - Icons, manifest and other files from /public: the saved copy at once, refreshed in the background.
 * - Supabase, the app's /api routes, fighter models and anything on other sites are not touched:
 *   the app has its own offline handling for those (local storage, cover and model caches).
 *
 * Only caches named "flowstate-sw-*" belong to this file; the game/book cover and fighter model
 * caches are managed by the app.
 */

const VERSION = "v2"; // v2: new icons and the launch intro
const PAGES_CACHE = `flowstate-sw-pages-${VERSION}`;
const STATIC_CACHE = `flowstate-sw-static-${VERSION}`;
const ASSETS_CACHE = `flowstate-sw-assets-${VERSION}`;
const OWN_CACHES = [PAGES_CACHE, STATIC_CACHE, ASSETS_CACHE];

const APP_PAGES = ["/", "/kickboxing", "/games", "/books", "/songs", "/links"];
const APP_FILES = ["/manifest.json", "/icon-192.png", "/icon-512.png", "/icon.svg", "/apple-touch-icon.png"];

// Wait this long for the network before opening the saved page (bad signal shouldn't mean a blank screen).
const NAVIGATION_TIMEOUT_MS = 3500;
// Keep about this many build files; older builds' files are dropped first.
const MAX_STATIC_ENTRIES = 600;

const OFFLINE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>FlowState</title><style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0a0a0a;color:#e5e5e5;font-family:-apple-system,system-ui,sans-serif;text-align:center;padding:24px;box-sizing:border-box}
h1{font-size:18px;margin:0 0 8px}p{font-size:14px;color:#a3a3a3;margin:0 0 20px;line-height:1.5}
button{background:#ef4444;color:#fff;border:0;border-radius:12px;padding:10px 18px;font-size:14px;font-weight:600}
</style></head><body><div><h1>You're offline</h1>
<p>This screen hasn't been saved on this phone yet.<br>Open FlowState once with a connection and it will work offline after that.</p>
<button onclick="location.reload()">Try again</button></div></body></html>`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      await precachePages();
      const assets = await caches.open(ASSETS_CACHE);
      await Promise.all(APP_FILES.map((url) => assets.add(url).catch(() => undefined)));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith("flowstate-sw-") && !OWN_CACHES.includes(name))
          .map((name) => caches.delete(name))
      );
      await self.clients.claim();
    })()
  );
});

// The page sends the build files it already loaded before this worker took over.
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "CACHE_URLS" || !Array.isArray(data.urls)) return;
  event.waitUntil(cacheStaticUrls(data.urls));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Supabase, covers, fonts from elsewhere: untouched

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(event));
    return;
  }

  // React Server Component data for in-app navigation: let it fail offline, Next.js then loads
  // the page the normal way, which the navigation handler above serves from the cache.
  if (request.headers.get("RSC") === "1" || url.searchParams.has("_rsc")) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/models/") ||
    url.pathname.startsWith("/_next/") ||
    url.pathname === "/sw.js"
  ) {
    return;
  }

  event.respondWith(staleWhileRevalidate(request, ASSETS_CACHE));
});

function pageKey(url) {
  const path = new URL(url, self.location.origin).pathname.replace(/\/+$/, "");
  return path || "/";
}

async function precachePages() {
  const cache = await caches.open(PAGES_CACHE);
  const staticUrls = new Set();
  await Promise.all(
    APP_PAGES.map(async (path) => {
      try {
        const response = await fetch(path, { cache: "no-store", credentials: "same-origin" });
        if (!isCacheablePage(response)) return;
        const html = await response.clone().text();
        await cache.put(path, response);
        findStaticUrls(html).forEach((u) => staticUrls.add(u));
      } catch {
        /* offline while installing: pages get saved when they are next opened */
      }
    })
  );
  await cacheStaticUrls([...staticUrls]);
}

function findStaticUrls(html) {
  const found = new Set();
  const pattern = /\/_next\/static\/[^"'\s)\\]+/g;
  let match;
  while ((match = pattern.exec(html))) found.add(match[0]);
  return [...found];
}

async function cacheStaticUrls(urls) {
  const cache = await caches.open(STATIC_CACHE);
  await Promise.all(
    urls
      .map((u) => {
        try {
          return new URL(u, self.location.origin);
        } catch {
          return null;
        }
      })
      .filter((u) => u && u.origin === self.location.origin && u.pathname.startsWith("/_next/static/"))
      .map(async (u) => {
        if (await cache.match(u.href)) return;
        try {
          const response = await fetch(u.href);
          if (response.ok) await cache.put(u.href, response);
        } catch {
          /* best effort */
        }
      })
  );
  await trimCache(STATIC_CACHE, MAX_STATIC_ENTRIES);
}

function isCacheablePage(response) {
  if (!response || !response.ok || response.redirected || response.type !== "basic") return false;
  const type = response.headers.get("content-type") || "";
  return type.includes("text/html");
}

async function handleNavigation(event) {
  const request = event.request;
  const cache = await caches.open(PAGES_CACHE);
  const key = pageKey(request.url);

  const network = fetch(request)
    .then(async (response) => {
      if (isCacheablePage(response)) await cache.put(key, response.clone());
      return response;
    });
  // Saving the fresh copy finishes even if the saved one was shown first.
  event.waitUntil(network.then(() => undefined, () => undefined));

  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), NAVIGATION_TIMEOUT_MS));
  try {
    const first = await Promise.race([network, timeout]);
    if (first) return first;
  } catch {
    /* no connection: fall through to the saved copy */
  }

  const saved = (await cache.match(key)) || (await cache.match("/"));
  if (saved) return saved;

  // Nothing saved yet: keep waiting for the network, else a friendly offline screen.
  try {
    return await network;
  } catch {
    return new Response(OFFLINE_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    void trimCache(cacheName, MAX_STATIC_ENTRIES);
  }
  return response;
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const saved = await cache.match(request);
  const network = fetch(request)
    .then(async (response) => {
      if (response.ok && response.type === "basic") await cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);
  if (saved) return saved;
  const response = await network;
  return response || Response.error();
}

async function trimCache(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    await Promise.all(keys.slice(0, keys.length - maxEntries).map((key) => cache.delete(key)));
  } catch {
    /* best effort */
  }
}

// ── Phone notifications ─────────────────────────────────────────────────
// The server sends {title, body, url, tag}. Only paths inside Flow State are opened.

function safePath(url) {
  return typeof url === "string" && url.startsWith("/") && !url.startsWith("//") ? url : "/";
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = typeof data.title === "string" && data.title ? data.title : "Flow State";
  const options = {
    body: typeof data.body === "string" ? data.body : "",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    data: { url: safePath(data.url) },
  };
  if (typeof data.tag === "string" && data.tag) options.tag = data.tag;
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = safePath(event.notification.data && event.notification.data.url);
  const target = new URL(path, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        await client.focus();
        if ("navigate" in client && client.url !== target) {
          try {
            await client.navigate(target);
          } catch {
            /* the page may not allow it; focusing is enough */
          }
        }
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});

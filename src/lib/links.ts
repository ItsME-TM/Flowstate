// Saved Links: what kind of link something is (YouTube channel, Facebook page, ...) and how to
// open it in the matching phone app. Pure functions, so they can be tested without a browser
// (src/lib/links.test.ts).
//
// How a link opens:
// - Android: an intent:// address names the app's package. Android opens the app when it is
//   installed and otherwise loads the normal web address (S.browser_fallback_url).
// - iPhone/iPad: the app's own address scheme (youtube://, instagram://, ...) when it has one; the
//   screen falls back to the web address when the app doesn't open (see LinksApp).
//   Facebook is different: its app ignores the old fb://facewebmodal address and only opens its
//   home feed. So a Facebook link opens with the address Facebook itself gives for that page or
//   group (its al:ios:url, found with the title), or else as a normal facebook.com link, which
//   iOS hands to the Facebook app when it's installed (a "universal link").
// - Computers, and links with no app: the web address in a new tab.

export type LinkPlatform =
  | "youtube"
  | "facebook"
  | "instagram"
  | "tiktok"
  | "x"
  | "telegram"
  | "whatsapp"
  | "spotify"
  | "linkedin"
  | "reddit"
  | "twitch"
  | "github"
  | "website";

export type LinkKind = "channel" | "page" | "profile" | "group" | "video" | "post" | "playlist" | "chat" | "music" | "link";

export type DeviceOs = "ios" | "android" | "desktop";

export interface PlatformInfo {
  id: LinkPlatform;
  label: string;
  /** Tailwind gradient for the icon tile. */
  tile: string;
  /** Tailwind text colour for chips and accents. */
  accent: string;
  /** Android app package, for intent:// links. */
  androidPackage?: string;
}

export const PLATFORMS: PlatformInfo[] = [
  { id: "youtube", label: "YouTube", tile: "from-red-500 to-red-700", accent: "text-red-400", androidPackage: "com.google.android.youtube" },
  { id: "facebook", label: "Facebook", tile: "from-blue-500 to-blue-700", accent: "text-blue-400", androidPackage: "com.facebook.katana" },
  { id: "instagram", label: "Instagram", tile: "from-fuchsia-500 via-pink-500 to-amber-400", accent: "text-pink-400", androidPackage: "com.instagram.android" },
  { id: "tiktok", label: "TikTok", tile: "from-neutral-800 via-cyan-600 to-rose-500", accent: "text-cyan-300", androidPackage: "com.zhiliaoapp.musically" },
  { id: "x", label: "X", tile: "from-neutral-700 to-neutral-900", accent: "text-neutral-200", androidPackage: "com.twitter.android" },
  { id: "telegram", label: "Telegram", tile: "from-sky-400 to-sky-600", accent: "text-sky-400", androidPackage: "org.telegram.messenger" },
  { id: "whatsapp", label: "WhatsApp", tile: "from-green-500 to-emerald-600", accent: "text-green-400", androidPackage: "com.whatsapp" },
  { id: "spotify", label: "Spotify", tile: "from-green-500 to-green-700", accent: "text-green-400", androidPackage: "com.spotify.music" },
  { id: "linkedin", label: "LinkedIn", tile: "from-sky-600 to-blue-800", accent: "text-sky-300", androidPackage: "com.linkedin.android" },
  { id: "reddit", label: "Reddit", tile: "from-orange-500 to-orange-700", accent: "text-orange-400", androidPackage: "com.reddit.frontpage" },
  { id: "twitch", label: "Twitch", tile: "from-violet-500 to-purple-700", accent: "text-violet-400", androidPackage: "tv.twitch.android.app" },
  { id: "github", label: "GitHub", tile: "from-neutral-600 to-neutral-800", accent: "text-neutral-200" },
  { id: "website", label: "Website", tile: "from-indigo-500 via-violet-500 to-cyan-500", accent: "text-indigo-300" },
];

export function getPlatform(id: LinkPlatform): PlatformInfo {
  return PLATFORMS.find((p) => p.id === id) ?? PLATFORMS[PLATFORMS.length - 1];
}

const HOSTS: Array<[LinkPlatform, string[]]> = [
  ["youtube", ["youtube.com", "youtu.be", "youtube-nocookie.com"]],
  ["facebook", ["facebook.com", "fb.com", "fb.watch", "fb.me"]],
  ["instagram", ["instagram.com", "instagr.am"]],
  ["tiktok", ["tiktok.com"]],
  ["x", ["twitter.com", "x.com"]],
  ["telegram", ["t.me", "telegram.me", "telegram.dog"]],
  ["whatsapp", ["wa.me", "whatsapp.com"]],
  ["spotify", ["spotify.com", "spotify.link"]],
  ["linkedin", ["linkedin.com", "lnkd.in"]],
  ["reddit", ["reddit.com", "redd.it"]],
  ["twitch", ["twitch.tv"]],
  ["github", ["github.com"]],
];

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/**
 * Turn what was typed or pasted into a full https address, or null when it isn't a web link.
 * Accepts "youtube.com/@name", "www.facebook.com/page", text with a link inside it (a shared
 * post often comes as "Watch this! https://..."), and leaves http(s) addresses as they are.
 */
export function normalizeUrl(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  const found = text.match(/https?:\/\/[^\s<>"']+/i);
  let candidate = found ? found[0] : text.split(/\s+/)[0];
  candidate = candidate.replace(/[),.;!?]+$/, "");
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(candidate) && !/^[^/]+\.[a-z]{2,}(:\d+)?(\/|$)/i.test(candidate)) return null;
    candidate = `https://${candidate.replace(/^\/+/, "")}`;
  }
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  // Needs a real-looking host name (a dot and a 2+ letter ending), not "localhost" or "hello".
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) && !/^\d+\.\d+\.\d+\.\d+$/.test(host)) return null;
  url.hostname = host;
  url.hash = url.hash === "#" ? "" : url.hash;
  return url.toString();
}

export function detectPlatform(url: string): LinkPlatform {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return "website";
  }
  for (const [platform, domains] of HOSTS) {
    if (domains.some((d) => hostMatches(host, d))) {
      // open.spotify.com and friends; plain spotify.com is the company site but still Spotify.
      return platform;
    }
  }
  return "website";
}

function pathParts(url: URL): string[] {
  return url.pathname.split("/").filter(Boolean).map((p) => decodeURIComponent(p));
}

/** What the link points at: a channel, a page, a video, a post... */
export function detectKind(url: string, platform: LinkPlatform = detectPlatform(url)): LinkKind {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "link";
  }
  const parts = pathParts(u);
  const first = (parts[0] ?? "").toLowerCase();
  const host = u.hostname.toLowerCase();
  switch (platform) {
    case "youtube":
      if (host === "youtu.be" || first === "watch" || first === "shorts" || first === "live" || first === "embed") return "video";
      if (first === "playlist") return "playlist";
      if (first.startsWith("@") || first === "channel" || first === "c" || first === "user") return "channel";
      return parts.length ? "channel" : "link";
    case "facebook":
      if (host === "fb.watch" || first === "watch" || first === "reel" || first === "videos" || parts.includes("videos")) return "video";
      if (first === "groups") return "group";
      // Links copied with the app's Share button: /share/g/… is a group, /share/v/ and /share/r/
      // a video or reel, /share/p/ a post, and /share/<code>/ alone a page or profile.
      if (first === "share" && parts[1]?.toLowerCase() === "g") return "group";
      if (first === "share" && /^(v|r)$/i.test(parts[1] ?? "")) return "video";
      if (first === "share" && parts.length === 2 && parts[1].length > 1) return "page";
      if (first === "share" || first === "permalink.php" || first === "story.php" || parts.includes("posts")) return "post";
      return parts.length ? "page" : "link";
    case "instagram":
      if (first === "p") return "post";
      if (first === "reel" || first === "reels" || first === "tv") return "video";
      return parts.length ? "profile" : "link";
    case "tiktok":
      if (parts.includes("video")) return "video";
      return first.startsWith("@") ? "profile" : "link";
    case "x":
      if (parts.includes("status")) return "post";
      return parts.length ? "profile" : "link";
    case "telegram":
    case "whatsapp":
      if (platform === "whatsapp" && first === "channel") return "channel";
      return parts.length ? "chat" : "link";
    case "spotify":
      return parts.length ? "music" : "link";
    case "linkedin":
      if (first === "company" || first === "school") return "page";
      if (first === "in") return "profile";
      if (first === "posts" || first === "feed") return "post";
      return "link";
    case "reddit":
      if (parts.includes("comments")) return "post";
      if (first === "r") return "group";
      if (first === "u" || first === "user") return "profile";
      return "link";
    case "twitch":
      if (first === "videos") return "video";
      return parts.length ? "channel" : "link";
    case "github":
      return parts.length ? "page" : "link";
    default:
      return "link";
  }
}

export const KIND_LABELS: Record<LinkKind, string> = {
  channel: "Channel",
  page: "Page",
  profile: "Profile",
  group: "Group",
  video: "Video",
  post: "Post",
  playlist: "Playlist",
  chat: "Chat",
  music: "Music",
  link: "Link",
};

/** Host without "www." and "m.", for showing under a title. */
export function displayHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^(www|m|mobile|web)\./i, "");
  } catch {
    return url;
  }
}

/**
 * A readable name from the address alone, used until the real title is found (or when it
 * can't be): "@mkbhd" for a YouTube handle, "NASA" for facebook.com/NASA, "example.com" for a site.
 */
export function suggestTitle(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  const platform = detectPlatform(url);
  const parts = pathParts(u);
  const first = parts[0] ?? "";
  const label = getPlatform(platform).label;
  const tidy = (s: string) => s.replace(/[-_.]+/g, " ").replace(/\s+/g, " ").trim();
  switch (platform) {
    case "youtube":
      if (first.startsWith("@")) return first;
      if ((first === "c" || first === "user") && parts[1]) return parts[1];
      if (first === "playlist") return "YouTube playlist";
      if (detectKind(url, platform) === "video") return "YouTube video";
      return label;
    case "facebook":
      if (first === "groups" && parts[1]) return /^\d+$/.test(parts[1]) ? "Facebook group" : tidy(parts[1]);
      if (detectKind(url, platform) === "group") return "Facebook group";
      if (detectKind(url, platform) === "video") return "Facebook video";
      if (first === "profile.php" || first === "share" || !first) return label;
      if (first === "people" && parts[1]) return tidy(parts[1]);
      return detectKind(url, platform) === "page" ? tidy(first) : "Facebook post";
    case "instagram":
    case "x":
      if (detectKind(url, platform) === "profile") return `@${first}`;
      return `${label} post`;
    case "tiktok":
      return first.startsWith("@") ? first : `${label} video`;
    case "telegram":
      return first ? `@${first}` : label;
    case "twitch":
      return first && first !== "videos" ? first : label;
    case "reddit":
      if ((first === "r" || first === "u" || first === "user") && parts[1]) return `${first === "r" ? "r" : "u"}/${parts[1]}`;
      return label;
    case "linkedin":
      if ((first === "company" || first === "in" || first === "school") && parts[1]) return tidy(parts[1]);
      return label;
    case "github":
      return parts.slice(0, 2).join("/") || label;
    case "spotify":
      return `Spotify ${parts.find((p) => ["artist", "album", "track", "playlist", "show", "episode"].includes(p)) ?? "link"}`;
    default:
      return displayHost(url);
  }
}

function androidIntent(u: URL, pkg: string): string {
  const scheme = u.protocol.replace(":", "");
  const rest = `${u.host}${u.pathname}${u.search}`;
  return `intent://${rest}#Intent;scheme=${scheme};package=${pkg};S.browser_fallback_url=${encodeURIComponent(u.toString())};end`;
}

/** An app address like fb://page/123 as an Android intent for that app, with the web page as fallback. */
function androidSchemeIntent(appUrl: string, pkg: string, webUrl: string): string | undefined {
  const m = appUrl.match(/^([a-z][a-z0-9+.-]*):(?:\/\/)?(.*)$/i);
  if (!m) return undefined;
  return `intent://${m[2]}#Intent;scheme=${m[1].toLowerCase()};package=${pkg};S.browser_fallback_url=${encodeURIComponent(webUrl)};end`;
}

/** The address schemes each app answers to. An app address saved with a link must use one of these. */
const APP_SCHEMES: Partial<Record<LinkPlatform, string[]>> = {
  youtube: ["youtube", "vnd.youtube"],
  facebook: ["fb"],
  instagram: ["instagram"],
  tiktok: ["snssdk1233", "tiktok"],
  x: ["twitter"],
  telegram: ["tg"],
  whatsapp: ["whatsapp"],
  spotify: ["spotify"],
  linkedin: ["linkedin"],
  reddit: ["reddit"],
  twitch: ["twitch"],
};

/**
 * An app address that a page names for itself (al:ios:url / al:android:url, such as
 * "fb://page/?id=20531316728"), kept only when it opens that platform's own app: the scheme must be
 * one of the app's, with no spaces or control characters, and not too long.
 */
export function safeAppUrl(raw: string | undefined | null, platform: LinkPlatform): string | undefined {
  if (typeof raw !== "string") return undefined;
  const value = raw.trim();
  if (!value || value.length > 300 || /[\s\u0000-\u001f\u007f<>"'`\\]/.test(value)) return undefined;
  const m = value.match(/^([a-z][a-z0-9+.-]*):(.+)$/i);
  if (!m) return undefined;
  const allowed = APP_SCHEMES[platform] ?? [];
  if (!allowed.includes(m[1].toLowerCase())) return undefined;
  return `${m[1].toLowerCase()}:${m[2]}`;
}

/** facebook.com links written for phones or old browsers (m., mbasic., web., touch.) as www.facebook.com. */
function facebookWebUrl(u: URL): URL {
  const out = new URL(u.toString());
  if (/^(facebook\.com|(m|mbasic|web|touch|mobile|business)\.facebook\.com)$/i.test(out.hostname)) out.hostname = "www.facebook.com";
  if (/^(fb\.com|www\.fb\.com)$/i.test(out.hostname)) out.hostname = "www.facebook.com";
  return out;
}

function iosAppUrl(u: URL, platform: LinkPlatform): string | undefined {
  const parts = pathParts(u);
  const first = parts[0] ?? "";
  switch (platform) {
    case "youtube": {
      if (u.hostname === "youtu.be" && first) return `youtube://www.youtube.com/watch?v=${encodeURIComponent(first)}`;
      return `youtube://www.youtube.com${u.pathname}${u.search}`;
    }
    case "facebook":
      // No made-up address: see the note at the top of this file.
      return undefined;
    case "instagram":
      if (detectKind(u.toString(), platform) === "profile") return `instagram://user?username=${encodeURIComponent(first)}`;
      return undefined;
    case "x": {
      const statusAt = parts.indexOf("status");
      if (statusAt >= 0 && parts[statusAt + 1]) return `twitter://status?id=${encodeURIComponent(parts[statusAt + 1])}`;
      if (first) return `twitter://user?screen_name=${encodeURIComponent(first)}`;
      return undefined;
    }
    case "telegram":
      if (first && first !== "joinchat" && !first.startsWith("+")) return `tg://resolve?domain=${encodeURIComponent(first)}`;
      return undefined;
    case "whatsapp":
      if (u.hostname === "wa.me" && /^\d+$/.test(first)) {
        const text = u.searchParams.get("text");
        return `whatsapp://send?phone=${first}${text ? `&text=${encodeURIComponent(text)}` : ""}`;
      }
      return undefined;
    case "spotify": {
      const type = parts.find((p) => ["artist", "album", "track", "playlist", "show", "episode"].includes(p));
      const id = type ? parts[parts.indexOf(type) + 1] : undefined;
      return type && id ? `spotify:${type}:${id}` : undefined;
    }
    case "twitch":
      return first && first !== "videos" ? `twitch://stream/${encodeURIComponent(first)}` : undefined;
    default:
      return undefined;
  }
}

export interface OpenTarget {
  /** Address that opens the phone app, when there is one for this device. */
  appUrl?: string;
  /** The normal web address (always set). */
  webUrl: string;
  /**
   * iPhone/iPad: open webUrl as a normal link tap. iOS gives it to the app when the app is
   * installed (a universal link) and shows the web page when it isn't.
   */
  universal?: boolean;
}

/** App addresses the page named for itself, saved with the link (see safeAppUrl). */
export interface AppLinkHints {
  iosAppUrl?: string;
  androidAppUrl?: string;
}

/** Where to send a tap on a saved link, for this kind of device. */
export function openTarget(
  url: string,
  os: DeviceOs,
  platform: LinkPlatform = detectPlatform(url),
  hints: AppLinkHints = {}
): OpenTarget {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { webUrl: url };
  }
  if (platform === "facebook") u = facebookWebUrl(u);
  const webUrl = u.toString();
  if (os === "desktop" || platform === "website" || platform === "github") return { webUrl };
  if (os === "android") {
    const pkg = getPlatform(platform).androidPackage;
    if (!pkg) return { webUrl };
    const named = safeAppUrl(hints.androidAppUrl, platform);
    const fromPage = named ? androidSchemeIntent(named, pkg, webUrl) : undefined;
    return { appUrl: fromPage ?? androidIntent(u, pkg), webUrl };
  }
  const named = safeAppUrl(hints.iosAppUrl, platform);
  if (named) return { appUrl: named, webUrl };
  if (platform === "facebook") return { webUrl, universal: true };
  return { appUrl: iosAppUrl(u, platform), webUrl };
}

/** iPhone, iPad (including iPadOS that reports itself as a Mac), Android, or anything else. */
export function detectOs(userAgent: string, maxTouchPoints = 0): DeviceOs {
  if (/android/i.test(userAgent)) return "android";
  if (/iphone|ipad|ipod/i.test(userAgent)) return "ios";
  if (/macintosh/i.test(userAgent) && maxTouchPoints > 1) return "ios";
  return "desktop";
}

/** Same address, written differently (http/https, www., trailing slash): used to spot duplicates. */
export function sameLink(a: string, b: string): boolean {
  const key = (s: string) => {
    try {
      const u = new URL(s);
      const host = u.hostname.toLowerCase().replace(/^(www|m|mobile|web)\./, "");
      return `${host}${u.pathname.replace(/\/+$/, "").toLowerCase()}${u.search}`;
    } catch {
      return s.trim().toLowerCase();
    }
  };
  return key(a) === key(b);
}

/**
 * How a tap on a saved link should be carried out. Flow State itself never moves to the link:
 * - "newTab": open the web address in a new tab (iOS hands it to the app when one claims it,
 *   as GitHub, Facebook and most sites with an app do). Done with a plain link click, because
 *   window.open(..., "noopener") always returns null, so a "did it open?" check can't work.
 * - "intent": Android app link; Chrome opens the app or falls back to the web page by itself.
 * - "appScheme": iPhone app address (youtube://, instagram://), with the web page as a fallback
 *   only when the app didn't take over.
 */
export type OpenPlan =
  | { kind: "newTab"; url: string }
  | { kind: "intent"; url: string }
  | { kind: "appScheme"; appUrl: string; webUrl: string };

export function planOpen(target: OpenTarget, os: DeviceOs, preferBrowser = false): OpenPlan {
  if (preferBrowser || target.universal || !target.appUrl || os === "desktop") {
    return { kind: "newTab", url: target.webUrl };
  }
  if (os === "android") return { kind: "intent", url: target.appUrl };
  return { kind: "appScheme", appUrl: target.appUrl, webUrl: target.webUrl };
}

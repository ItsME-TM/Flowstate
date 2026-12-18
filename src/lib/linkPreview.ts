// Saved Links: reading a page's title and picture from its HTML, and deciding which addresses the
// server may fetch. Pure functions (tested in src/lib/linkPreview.test.ts); the fetching itself is
// in src/app/api/links/preview/route.ts.

export interface LinkPreview {
  title?: string;
  image?: string;
  /** App Links (al:ios:url / al:android:url): the address the site gives for opening this page in its app. */
  iosAppUrl?: string;
  androidAppUrl?: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

function attr(tag: string, name: string): string | undefined {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  if (!m) return undefined;
  return m[2] ?? m[3] ?? m[4];
}

function clean(text: string | undefined, max = 140): string | undefined {
  if (!text) return undefined;
  const out = decodeEntities(text).replace(/\s+/g, " ").trim();
  if (!out) return undefined;
  return out.length > max ? `${out.slice(0, max - 1).trimEnd()}…` : out;
}

// Titles sites give pages that aren't a real name (login walls, error pages).
const USELESS_TITLES = /^(facebook|instagram|log ?in|sign ?in|login • instagram|youtube|x|tiktok - make your day|error|page not found|404.*|just a moment\.*)$/i;
const SIGN_IN_WALL = /^(log ?in(to)?|sign ?in(to)?|sign ?up)\b/i;

/** True for a name that is really a sign-in or error page ("Log into Facebook"), not the page's own. */
export function isPlaceholderTitle(title: string): boolean {
  const t = title.trim();
  return USELESS_TITLES.test(t) || SIGN_IN_WALL.test(t);
}

/** og:title / twitter:title / <title>, and og:image / twitter:image, from a page's HTML. */
export function parsePreview(html: string, pageUrl: string): LinkPreview {
  const head = html.slice(0, 300_000);
  const metas = head.match(/<meta\b[^>]*>/gi) ?? [];
  const meta = (keys: string[]) => {
    for (const key of keys) {
      for (const tag of metas) {
        const k = (attr(tag, "property") ?? attr(tag, "name") ?? "").toLowerCase();
        if (k === key) {
          const content = attr(tag, "content");
          if (content && content.trim()) return content;
        }
      }
    }
    return undefined;
  };

  let title = clean(meta(["og:title", "twitter:title"]));
  if (!title) {
    const t = head.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    title = clean(t?.[1]);
  }
  if (title) {
    // "Channel name - YouTube" → "Channel name"
    title = title.replace(/\s+[-|–·]\s+(YouTube|Facebook|Instagram|TikTok|X|Twitter|LinkedIn|Reddit|Twitch)$/i, "").trim();
    if (!title || USELESS_TITLES.test(title) || SIGN_IN_WALL.test(title)) title = undefined;
  }

  let image: string | undefined;
  const rawImage = meta(["og:image:secure_url", "og:image", "twitter:image", "twitter:image:src"]);
  if (rawImage) {
    try {
      const u = new URL(decodeEntities(rawImage.trim()), pageUrl);
      if (u.protocol === "https:") image = u.toString();
    } catch {
      /* not an address */
    }
  }
  const preview: LinkPreview = {};
  if (title) preview.title = title;
  if (image) preview.image = image;
  // The app checks these against the platform's own schemes before using them (safeAppUrl).
  const appUrl = (key: string) => {
    const raw = meta([key]);
    if (!raw) return undefined;
    const value = decodeEntities(raw).trim();
    return value.length <= 300 && /^[a-z][a-z0-9+.-]*:\S+$/i.test(value) ? value : undefined;
  };
  const ios = appUrl("al:ios:url") ?? appUrl("al:iphone:url");
  const android = appUrl("al:android:url");
  if (ios) preview.iosAppUrl = ios;
  if (android) preview.androidAppUrl = android;
  return preview;
}

/** False for loopback, private, link-local, carrier-grade NAT, multicast and reserved addresses. */
export function isPublicIp(ip: string): boolean {
  const v4 = ip.match(/^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/i);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if ([a, b, Number(v4[3]), Number(v4[4])].some((n) => n > 255)) return false;
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 192 && b === 0) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    if (a >= 224) return false;
    return true;
  }
  const v6 = ip.toLowerCase();
  if (!v6.includes(":")) return false;
  if (v6 === "::" || v6 === "::1") return false;
  if (v6.startsWith("::ffff:")) return false; // mapped forms not written as dotted IPv4
  if (/^f[cd]/.test(v6)) return false; // unique local
  if (/^fe[89ab]/.test(v6)) return false; // link-local
  if (v6.startsWith("ff")) return false; // multicast
  if (v6.startsWith("64:ff9b:") || v6.startsWith("2001:db8") || v6.startsWith("100::")) return false;
  return true;
}

/** Only plain web pages on the normal ports, with a real host name, may be fetched. */
export function isFetchableUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "80" && u.port !== "443") return null;
  const host = u.hostname.toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return null; // names only; no bare IPs
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) return null;
  return u;
}

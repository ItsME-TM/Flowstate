import type { CoverOption } from "../types/games";

// A cover the user pastes as a picture link, for books the cover search can't find.
// Pure helpers, so they can be tested without a browser.

export const COVER_LINK_MAX_LENGTH = 2000;

export type CoverLinkResult = { ok: true; url: string } | { ok: false; error: string };

/** Check a pasted link and tidy it. Only plain web links to a picture are taken. */
export function parseCoverLink(input: string): CoverLinkResult {
  const text = input.trim();
  if (!text) return { ok: false, error: "Paste a link to the cover picture." };
  if (text.length > COVER_LINK_MAX_LENGTH) return { ok: false, error: "That link is too long." };

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return { ok: false, error: "That doesn't look like a web link." };
  }

  if (url.protocol === "http:") url.protocol = "https:";
  if (url.protocol !== "https:") return { ok: false, error: "Use a web link that starts with https://" };
  if (url.username || url.password) return { ok: false, error: "Use a link without a user name or password in it." };
  if (!url.hostname.includes(".")) return { ok: false, error: "That doesn't look like a web link." };

  return { ok: true, url: url.toString() };
}

/** The cover saved for a pasted link. */
export function coverFromLink(url: string): CoverOption {
  return { urls: [url], source: "link", label: "Your link" };
}

/** True when this cover came from a link the user pasted. */
export function isLinkCover(cover: CoverOption | undefined): boolean {
  return cover?.source === "link";
}

import { NextResponse } from "next/server";
import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import type { LookupFunction } from "node:net";
import { isFetchableUrl, isPublicIp, parsePreview, type LinkPreview } from "@/lib/linkPreview";

// Saved Links: finds the title and picture of a link the user saves (og:title / og:image), so a
// YouTube channel shows as its real name. Best effort: sites that hide behind a sign-in page
// (often Facebook and Instagram) just return nothing, and the app keeps its own name for it.
//
// Safety: only public web pages are read. Every connection, redirects included, checks the
// address it actually connects to (the lookup below), so a name can't point the server at its own
// network. At most 1.5 MB (up to the end of <head>) is read, for at most 6 seconds.

export const runtime = "nodejs";

const TIMEOUT_MS = 6000;
// YouTube puts its page name after ~0.5-1 MB of inline scripts, so allow 1.5 MB, but stop as
// soon as the page's <head> has ended (the name and picture are always in it).
const MAX_BYTES = 1536 * 1024;
const MAX_REDIRECTS = 4;
const DAY_SECONDS = 60 * 60 * 24;
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; FlowState/1.0; link preview)",
  Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
  "Accept-Language": "en",
};

class BlockedAddress extends Error {}

const safeLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { all: true }, (error, addresses) => {
    if (error) return callback(error, "", 4);
    const list = Array.isArray(addresses) ? addresses : [];
    if (!list.length || list.some((a) => !isPublicIp(a.address))) {
      return callback(new BlockedAddress("Not a public address"), "", 4);
    }
    if ((options as { all?: boolean }).all) {
      (callback as unknown as (e: null, a: typeof list) => void)(null, list);
    } else {
      callback(null, list[0].address, list[0].family);
    }
  });
};

interface Page {
  url: string;
  html: string;
}

function getOnce(url: URL, wantJson = false): Promise<{ status: number; location?: string; html?: string }> {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.get(url, { headers: HEADERS, lookup: safeLookup, timeout: TIMEOUT_MS }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        resolve({ status, location: res.headers.location });
        return;
      }
      const type = String(res.headers["content-type"] ?? "");
      if (status !== 200 || !(wantJson ? /json/i : /html|xml/i).test(type)) {
        if (status !== 200) console.warn("link preview: page answered", status, url.hostname);
        res.resume();
        resolve({ status });
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      let carry = "";
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        chunks.push(chunk);
        // Look for </head> in this chunk (plus a little of the one before, in case it was split).
        const tail = chunk.toString("latin1");
        if (size >= MAX_BYTES || /<\/head>/i.test(tail) || /<\/head>/i.test(carry + tail.slice(0, 8))) res.destroy();
        carry = tail.slice(-8);
      });
      const done = () => resolve({ status, html: Buffer.concat(chunks).toString("utf8").slice(0, MAX_BYTES) });
      res.on("end", done);
      res.on("close", done);
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("Timed out")));
    req.on("error", reject);
  });
}

async function fetchPage(start: URL, wantJson = false): Promise<Page | null> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const res = await getOnce(url, wantJson);
    if (res.location) {
      const next = isFetchableUrl(new URL(res.location, url).toString());
      if (!next) return null;
      url = next;
      continue;
    }
    return res.html ? { url: url.toString(), html: res.html } : null;
  }
  return null;
}

/**
 * YouTube often answers servers with a page that has no name in it. Its oEmbed address gives the
 * name and thumbnail of a video or playlist (not of a channel, which keeps its @handle).
 */
async function youtubeOembed(target: URL): Promise<LinkPreview> {
  const host = target.hostname.replace(/^(www|m|music)\./, "");
  if (host !== "youtube.com" && host !== "youtu.be") return {};
  const api = new URL("https://www.youtube.com/oembed");
  api.searchParams.set("url", target.toString());
  api.searchParams.set("format", "json");
  const page = await fetchPage(api, true);
  if (!page) return {};
  try {
    const data = JSON.parse(page.html) as { title?: unknown; thumbnail_url?: unknown };
    const preview: LinkPreview = {};
    if (typeof data.title === "string" && data.title.trim()) preview.title = data.title.trim().slice(0, 140);
    if (typeof data.thumbnail_url === "string" && data.thumbnail_url.startsWith("https://")) preview.image = data.thumbnail_url;
    return preview;
  } catch {
    return {};
  }
}

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("url") ?? "";
  const target = raw.length <= 2048 ? isFetchableUrl(raw) : null;
  if (!target) return NextResponse.json({ error: "Not a web link" }, { status: 400 });

  let preview: LinkPreview = {};
  try {
    const page = await Promise.race([
      fetchPage(target),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), TIMEOUT_MS + 1000)),
    ]);
    if (page) preview = parsePreview(page.html, page.url);
    if (!preview.title) {
      const fromOembed = await Promise.race([
        youtubeOembed(target),
        new Promise<LinkPreview>((resolve) => setTimeout(() => resolve({}), TIMEOUT_MS)),
      ]);
      preview = { ...preview, ...fromOembed };
    }
  } catch (error) {
    if (!(error instanceof BlockedAddress)) console.warn("link preview failed", target.hostname, String(error).slice(0, 120));
  }

  return NextResponse.json(preview, {
    headers: { "Cache-Control": `public, s-maxage=${DAY_SECONDS}, stale-while-revalidate=${DAY_SECONDS}` },
  });
}

import { isAllowedCoverUrl } from "@/lib/gameCovers";

// Passes a game cover through from Steam or Wikipedia, so the browser can save its own copy
// (src/lib/coverCache.ts). Only used when the image site doesn't let another site read its
// images directly (CORS). Only Steam's and Wikipedia's image hosts are allowed, and only images.

const TIMEOUT_MS = 8000;
const MAX_BYTES = 8 * 1024 * 1024;
const USER_AGENT = "FlowState game tracker (personal app)";
// A cover URL always shows the same picture, so browsers and Vercel's edge can keep it a long time.
const BROWSER_SECONDS = 60 * 60 * 24 * 7;
const EDGE_SECONDS = 60 * 60 * 24 * 30;

function fail(status: number) {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  const target = new URL(request.url).searchParams.get("url") ?? "";
  if (target.length > 2000 || !isAllowedCoverUrl(target)) return fail(400);

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      headers: { "User-Agent": USER_AGENT, Accept: "image/*" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    return fail(502);
  }

  // A redirect must stay on an allowed image host.
  if (upstream.url && !isAllowedCoverUrl(upstream.url)) return fail(502);
  if (!upstream.ok) return fail(upstream.status === 404 ? 404 : 502);

  const type = (upstream.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!type.startsWith("image/") || type.includes("svg")) return fail(415);
  const declared = Number(upstream.headers.get("content-length") ?? "0");
  if (declared > MAX_BYTES) return fail(413);

  const body = await upstream.arrayBuffer();
  if (!body.byteLength) return fail(502);
  if (body.byteLength > MAX_BYTES) return fail(413);

  return new Response(body, {
    headers: {
      "Content-Type": type,
      "Content-Length": String(body.byteLength),
      "Cache-Control": `public, max-age=${BROWSER_SECONDS}, s-maxage=${EDGE_SECONDS}, immutable`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

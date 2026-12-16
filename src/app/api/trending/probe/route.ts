// Temporary: checks how Wikipedia and Wikidata answer from Vercel. Removed before merging.
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const URLS = [
  "https://en.wikipedia.org/api/rest_v1/feed/featured/2026/12/14",
  "https://en.wikipedia.org/api/rest_v1/page/html/Project_Hail_Mary_(film)",
];

export async function GET() {
  const out = await Promise.all(
    URLS.map(async (url) => {
      try {
        const res = await fetch(url, {
          headers: { "User-Agent": "FlowState/1.0 (personal trending page)", Accept: "application/json" },
          cache: "no-store",
        });
        const text = await res.text();
        return { url, status: res.status, body: url.includes('featured') ? JSON.stringify((JSON.parse(text).mostread?.articles ?? []).slice(0, 40).map((a: Record<string, unknown>) => [a.title, a.description, (a.thumbnail as {source?: string} | undefined)?.source, a.views])) : text.slice(text.indexOf('infobox'), text.indexOf('infobox') + 3000) };
      } catch (e) {
        return { url, error: String(e) };
      }
    })
  );
  return NextResponse.json(out);
}

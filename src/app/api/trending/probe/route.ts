// Temporary: checks how Wikipedia and Wikidata answer from Vercel. Removed before merging.
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const URLS = [
  "https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&prop=extracts|pageprops&ppprop=wikibase_item&explaintext=1&exsectionformat=wiki&pageids=67687922",
  "https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=extracts&exintro=1&explaintext=1&exsentences=2&exlimit=20&pageids=67687922|80887313",
  "https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&languages=en&languagefallback=1&props=labels|claims&ids=Q105549519",
  "https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&prop=pageimages&piprop=thumbnail|name&pithumbsize=400&pilicense=any&pageids=67687922",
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
        return { url, status: res.status, body: text.slice(0, 600) };
      } catch (e) {
        return { url, error: String(e) };
      }
    })
  );
  return NextResponse.json(out);
}

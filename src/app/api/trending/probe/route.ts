// Temporary: checks which UFC sources answer from Vercel. Removed before merging.
import { NextResponse } from "next/server";

function clean(h: string) {
  return h
    .replace(/<svg[\s\S]*?<\/svg>/g, "")
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, "")
    .replace(/\n\s*/g, "\n")
    .replace(/(<\/?(?:div|span|a|img|p|h\d)[^>]*>)\n+/g, "$1");
}

export const dynamic = "force-dynamic";

const UA = { "User-Agent": "Mozilla/5.0 (compatible; FlowState/1.0)", Accept: "text/html,*/*" };

export async function GET() {
  const out: Record<string, unknown> = {};
  try {
    const res = await fetch("https://www.ufc.com/events", { headers: UA, cache: "no-store" });
    const html = await res.text();
    const i = html.indexOf("c-card-event--result");
    out.ufcEvents = {
      status: res.status,
      length: html.length,
      stamps: (html.match(/data-[a-z-]*timestamp="\d+"/g) ?? []).slice(0, 12),
      links: Array.from(new Set(html.match(/href="\/event\/[^"]+"/g) ?? [])).slice(0, 12),
      sample: clean(html.slice(i, i + 12000)).slice(0, 3500),
      count: (html.match(/c-card-event--result"/g) ?? []).length,
    };
    const first = (html.match(/href="(\/event\/[^"#?]+)"/) ?? [])[1];
    if (first) {
      const ev = await fetch(`https://www.ufc.com${first}`, { headers: UA, cache: "no-store" });
      const eh = await ev.text();
      const j = eh.indexOf("c-listing-fight");
      out.ufcEvent = {
        url: first,
        status: ev.status,
        length: eh.length,
        stamps: (eh.match(/data-[a-z-]*timestamp="\d+"/g) ?? []).slice(0, 12),
        og: (eh.match(/<meta property="og:image" content="[^"]+"/) ?? [])[0],
        sample: clean(eh.slice(j, j + 20000)).slice(0, 5000),
        sections: (eh.match(/<(div|section|h3|h2)[^>]*(main-card|prelims-card|early-prelims|c-event-fight-card-broadcaster)[^>]*>/g) ?? []).slice(0, 12),
        hero: clean(eh.slice(eh.indexOf("c-hero"), eh.indexOf("c-hero") + 6000)).slice(0, 2500),
      };
    }
  } catch (e) {
    out.ufcError = String(e);
  }
  try {
    const res = await fetch("https://en.wikipedia.org/api/rest_v1/page/html/List_of_UFC_events", {
      headers: { "User-Agent": "FlowState/1.0 (personal trending page)" },
      cache: "no-store",
    });
    const html = await res.text();
    const i = html.indexOf("Scheduled_events");
    out.wiki = { status: res.status, sample: html.slice(i, i + 2500) };
  } catch (e) {
    out.wikiError = String(e);
  }
  return NextResponse.json(out);
}

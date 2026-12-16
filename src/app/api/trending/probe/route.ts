// Temporary: reads one UFC event page's structure. Removed before merging.
import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";
const UA = { "User-Agent": "Mozilla/5.0 (compatible; FlowState/1.0)", Accept: "text/html,*/*" };
export async function GET() {
  const res = await fetch("https://www.ufc.com/event/ufc-336", { headers: UA, cache: "no-store" });
  const h = (await res.text()).replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<(script|style)[\s\S]*?<\/\1>/g, "");
  const tags = [...h.matchAll(/<[^>]*(main-card|prelims|broadcaster|fight-card-tab|card-title)[^>]*>/gi)].map((m) => ({ at: m.index, tag: m[0].slice(0, 220) })).slice(0, 40);
  const fights = [...h.matchAll(/class="c-listing-fight"/g)].map((m) => m.index);
  const b = h.indexOf("broadcaster__time");
  const n = h.indexOf("corner-name--red");
  return NextResponse.json({ status: res.status, len: h.length, tags, fights, bctx: h.slice(b - 600, b + 900).replace(/\s+/g, " "), nctx: h.slice(n - 100, n + 900).replace(/\s+/g, " ") });
}

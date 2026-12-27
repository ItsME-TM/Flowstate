// Card offers of one Sri Lankan bank, read from AnybanQ's public pages (?bank=hnb-bank).
// A bank page lists at most 150 offers, so for a bigger bank its category pages are read too.
// Which offers fit today and which card is worked out on the phone (lib/cardDeals.ts).
import { NextResponse } from "next/server";
import { isBank, parseCardOffers, type CardDealsResponse, type CardOffer } from "@/lib/cardDeals";
import { nextFlightText } from "@/lib/nextFlight";

const SITE = "https://anybanq.lk";
const CACHE_SECONDS = 6 * 3600;
const PAGES_AT_ONCE = 4;
const UA = { "User-Agent": "Mozilla/5.0 (compatible; FlowState/1.0)", Accept: "text/html" };

async function page(path: string): Promise<string | null> {
  try {
    const res = await fetch(`${SITE}${path}`, { headers: UA, next: { revalidate: CACHE_SECONDS } });
    if (!res.ok) console.warn("card offers", res.status, path);
    return res.ok ? await res.text() : null;
  } catch (e) {
    console.warn("card offers failed", String(e), path);
    return null;
  }
}

export async function GET(req: Request) {
  const bank = new URL(req.url).searchParams.get("bank");
  if (!isBank(bank)) return NextResponse.json({ error: "Unknown bank" }, { status: 400 });

  const html = await page(`/offers/bank/${bank}`);
  const offers = new Map<number, CardOffer>();
  const add = (text: string | null) => {
    if (text) for (const offer of parseCardOffers(nextFlightText(text), bank)) offers.set(offer.id, offer);
  };
  add(html);

  const categories = [...new Set([...(html ?? "").matchAll(new RegExp(`href="(/offers/bank/${bank}/[a-z-]+)"`, "g"))].map((m) => m[1]))];
  for (let i = 0; i < categories.length; i += PAGES_AT_ONCE) {
    (await Promise.all(categories.slice(i, i + PAGES_AT_ONCE).map(page))).forEach(add);
  }

  if (offers.size === 0) return NextResponse.json({ error: "Couldn't read this bank's offers just now" }, { status: 502 });
  const body: CardDealsResponse = { bank, offers: [...offers.values()], updatedAt: new Date().toISOString() };
  return NextResponse.json(body, {
    headers: { "Cache-Control": `public, s-maxage=${CACHE_SECONDS}, stale-while-revalidate=86400` },
  });
}

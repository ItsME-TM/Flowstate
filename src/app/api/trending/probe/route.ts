// Temporary probe: which Sri Lankan food chain and offer pages can the server read? Deleted before merge.
import { NextResponse } from "next/server";

const UA = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36",
  Accept: "text/html,application/json,*/*",
};

const URLS = [
  "https://www.pizzahut.lk/",
  "https://www.pizzahut.lk/deals",
  "https://www.dominos.lk/",
  "https://www.dominos.lk/deals",
  "https://www.kfc.lk/",
  "https://www.kfc.lk/deals",
  "https://www.burgerking.lk/",
  "https://www.ubereats.com/lk/brand/kfc",
  "https://pickme.lk/",
  "https://www.combank.lk/rewards-promotions/dining",
  "https://www.sampath.lk/en/promotions/card-promotions",
  "https://www.hnb.lk/personal/promotions/card-promotions/dining",
  "https://www.unionb.com/offers/",
  "https://www.nationstrust.com/promotions",
  "https://www.seylan.lk/promotions/cards/dining",
  "https://www.boc.lk/personal-banking/card-offers/dining",
  "https://www.ndbbank.com/cards/card-offers",
  "https://www.dfcc.lk/promotions-categories/dining",
];

export async function GET(req: Request) {
  const only = new URL(req.url).searchParams.get("u");
  const show = new URL(req.url).searchParams.get("show");
  const find = new URL(req.url).searchParams.get("find");
  const ctx = Number(new URL(req.url).searchParams.get("ctx") ?? 250);
  const list = only ? [only] : URLS;
  const out = await Promise.all(
    list.map(async (url) => {
      try {
        const res = await fetch(url, { headers: UA, redirect: "follow", cache: "no-store" });
        const text = await res.text();
        const title = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim().slice(0, 120);
        const lower = text.toLowerCase();
        const count = (w: string) => lower.split(w).length - 1;
        const apis = Array.from(new Set(text.match(/https?:\/\/[a-z0-9.-]+\/[a-z0-9/_.-]*api[a-z0-9/_.?=&-]*/gi) ?? [])).slice(0, 15);
        return {
          url,
          final: res.url,
          status: res.status,
          len: text.length,
          title,
          counts: {
            pizza: count("pizza hut"), kfc: count("kfc"), burger: count("burger king"), dominos: count("domino"),
            offer: count("offer"), deal: count("deal"), pct: count("%"), rs: count("rs."), next: count("__next_data__"),
          },
          apis,
          hits: find
            ? Array.from(text.matchAll(new RegExp(find, "gi"))).slice(0, 40).map((m) => text.slice(Math.max(0, (m.index ?? 0) - ctx), (m.index ?? 0) + ctx))
            : undefined,
          sample: show ? text.slice(Number(show) || 0, (Number(show) || 0) + 6000) : undefined,
        };
      } catch (e) {
        return { url, error: String(e).slice(0, 200) };
      }
    }),
  );
  return NextResponse.json(out);
}

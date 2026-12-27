import { test } from "node:test";
import assert from "node:assert/strict";
import { cardFits, dealsForDay, lkToday, offerOn, parseCardOffers, pctFor, readCards, type CardOffer, type MyCard } from "./cardDeals.ts";

const offer = (text: string, more: Partial<CardOffer> = {}): CardOffer => ({
  id: 1, name: "Shop", text, types: ["credit"], networks: [], levels: [], categories: [], path: "/offers/1-shop", ...more,
});
// 27 December 2026 is a Sunday.
const SUN = "2026-12-27";
const MON = "2026-12-28";
const TUE = "2026-12-29";
const on = (text: string, date: string, more: Partial<CardOffer> = {}) => offerOn(offer(text, more), date);

test("today follows Sri Lanka's clock", () => {
  assert.equal(lkToday(Date.parse("2026-12-27T18:29:00Z")), "2026-12-27");
  assert.equal(lkToday(Date.parse("2026-12-27T18:31:00Z")), "2026-12-28");
});

test("only between its first and last day", () => {
  const range = { from: "2026-12-01", until: "2026-12-27" };
  assert.equal(on("20% off", SUN, range), "running");
  assert.equal(on("20% off", MON, range), null);
  assert.equal(on("20% off", "2026-11-30", range), null);
});

test("lists of dates, the ways the banks write them", () => {
  for (const [text, yes, no] of [
    ["27.5% off Credit Cards, 15% off Debit Cards · 28 Nov, 12 & 27 Dec", SUN, MON],
    ["15% off · 12–13 & 23–27 Dec", "2026-12-25", MON],
    ["Up to 25% off · 22-25 Nov, 5-10 & 25-30 Dec 2026 · Selected items", TUE, "2026-12-12"],
    ["Up to 45% off · 25 - 30 Nov, 26 & 27 Dec 2026", "2026-11-28", MON],
    ["20% off · 15 & 16 Dec, 30 & 31 Dec 2026 (listed twice: p15 and p16)", "2026-12-31", TUE],
    ["10% off · 28 Dec – 2 Jan", "2027-01-01", SUN],
    ["15% off · 25 Nov–5 & 28–31 Dec", "2026-12-03", SUN],
    ["15% off · 15–26 Nov, 28 Nov–17 & 19–31 Dec", "2026-11-30", "2026-12-18"],
    ["25% off · until 20 Dec and 1 Jan – 10 Apr", "2027-02-20", SUN],
    ["20% off · On 26 & 27 Dec", SUN, MON],
  ] as const) {
    assert.equal(on(text, yes), "special", text);
    assert.equal(on(text, no), null, text);
  }
});

test("numbers that aren't dates don't limit a deal", () => {
  for (const text of [
    "Up to 60% off + 3, 6 & 12 months 0% instalments",
    "20% off · Min. bill LKR 15,000",
    "35% off · Reservations 077 3 138 844",
    "30% off stays (30% to 20 Dec, 15% 21-31 Dec)",
    "20% off · Black Friday price",
  ]) assert.equal(on(text, TUE), "running", text);
});

test("weekday deals", () => {
  assert.equal(on("20% off · Every Tuesday", TUE), "special");
  assert.equal(on("20% off · Every Tuesday", SUN), null);
  assert.equal(on("25% off fresh produce · every Sunday", SUN), "special");
  assert.equal(on("20% off · Friday to Sunday & Poya days", SUN), "special");
  assert.equal(on("20% off · Friday to Sunday & Poya days", TUE), null);
  assert.equal(on("15% off · Sun to Thu", TUE), "special");
  assert.equal(on("30% off", MON, { name: "Weekend High Tea" }), null);
  assert.equal(on("20% off on weekdays", MON), "special");
  // Dates and a weekday: both have to match.
  assert.equal(on("20% off · 7 & 28 Dec 2026 · Mondays", MON), "special");
  assert.equal(on("20% off · 7 & 28 Dec 2026 · Mondays", "2026-12-21"), null);
});

test("matches the kind of card, network and level", () => {
  const card: MyCard = { bank: "hnb-bank", type: "credit" };
  assert.equal(cardFits(offer("", { types: ["debit"] }), card), false);
  assert.equal(cardFits(offer("", { networks: ["Visa"] }), { ...card, network: "Mastercard" }), false);
  assert.equal(cardFits(offer("", { networks: ["Visa"] }), card), true); // network not given: still shown
  assert.equal(cardFits(offer("", { levels: ["Infinite", "Signature"] }), { ...card, level: "Gold" }), false);
  assert.equal(cardFits(offer("", { levels: ["Infinite", "Signature"] }), { ...card, level: "Infinite" }), true);
  assert.equal(cardFits(offer("20% off · NTB Amex Corporate Cards only"), card), false);
  assert.equal(cardFits(offer("20% off · Also valid on NTB Amex Corporate Cards"), card), true);
});

test("the discount for your kind of card", () => {
  const both = offer("20% off Credit Cards, 10% off Debit Cards · 5 & 27 Dec", { pct: 20 });
  assert.equal(pctFor(both, "credit"), 20);
  assert.equal(pctFor(both, "debit"), 10);
  assert.equal(pctFor(offer("15% off Credit & Debit Cards", { pct: 15 }), "debit"), 15);
  assert.equal(pctFor(offer("20% off for Seylan Credit Cards & 10% Debit Cards", { pct: 20 }), "debit"), 10);
});

test("today's own deals come first, then the biggest discount; doubles are dropped", () => {
  const offers = [
    offer("50% off", { id: 1, name: "Big", pct: 50 }),
    offer("10% off · every Sunday", { id: 2, name: "Sunday", pct: 10 }),
    offer("20% off · every Monday", { id: 3, name: "Monday", pct: 20 }),
    offer("50% off", { id: 4, name: "BIG!", pct: 50 }),
    offer("15% off", { id: 5, name: "Debit only", pct: 15, types: ["debit"] }),
  ];
  const deals = dealsForDay({ "hnb-bank": offers }, [{ bank: "hnb-bank", type: "credit" }], SUN);
  assert.deepEqual(deals.map((d) => [d.offer.name, d.special]), [["Sunday", true], ["Big", false]]);
  assert.deepEqual(dealsForDay({}, [{ bank: "hnb-bank", type: "credit" }], SUN), []);
});

test("saved cards are checked", () => {
  assert.deepEqual(readCards("x"), []);
  assert.deepEqual(readCards([null, { bank: "nope", type: "credit" }, { bank: "hnb-bank", type: "credit", network: "Visa", level: "Odd" }]), [
    { bank: "hnb-bank", type: "credit", network: "Visa" },
  ]);
});

test("reads a page's offers: right bank only, once each, no instalment plans", () => {
  const raw = (id: number, discount: string, slug = "hnb-bank", more = {}) => ({
    id, name: 'A "quoted" [shop]', path: `/offers/${id}-a-shop`, discount, discountPct: 20, validFrom: null, validUntil: "2026-12-27",
    bank: { id: 1, slug }, categories: ["fashion", "seasonal"], cardTypes: ["Credit Cards", "Debit Cards"], cardNetworks: ["Visa"], cardTiers: [], image: null, merchantLogo: "https://x.test/l.png", ...more,
  });
  const page = `1:["$",{"offers":${JSON.stringify([
    raw(1, "20% off"), raw(1, "20% off"), raw(2, "20% off", "ntb-bank"),
    raw(3, "Up to 24 months 0% installments at Solar"), raw(4, "Up to 60% off + 3 months 0% instalments"),
    raw(5, "20% off", "hnb-bank", { path: "//evil.test" }),
  ])},"x":1}] 2:{"offers":[broken`;
  const got = parseCardOffers(page, "hnb-bank");
  assert.deepEqual(got.map((o) => o.id), [1, 4]);
  assert.deepEqual(got[0], {
    id: 1, name: 'A "quoted" [shop]', text: "20% off", pct: 20, from: undefined, until: "2026-12-27", types: ["credit", "debit"],
    networks: ["Visa"], levels: [], categories: ["fashion"], logo: "https://x.test/l.png", path: "/offers/1-a-shop",
  });
});

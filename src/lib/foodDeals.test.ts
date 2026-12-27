import { test } from "node:test";
import assert from "node:assert/strict";
import { dealIsOver, lastDateIn, postedAt, undatedDealEnds } from "./foodDeals.ts";

// Sri Lankan time, so the tests read like the calendar on the wall.
const lk = (text: string) => Date.parse(`${text}+05:30`);
const NOW = lk("2026-12-27T16:20:00");
const DAY = 86_400_000;
const over = (text: string, daysAgo: number) => undatedDealEnds(text, NOW - daysAgo * DAY) < NOW;

test("a deal is shown to the end of its last day in Sri Lanka, and gone the next morning", () => {
  const deal = { note: "Ends 26 Dec 2026" };
  assert.equal(dealIsOver(deal, lk("2026-12-26T23:59:00")), false);
  assert.equal(dealIsOver(deal, lk("2026-12-27T00:01:00")), true);
});

test("reads the ways the banks and chains write dates", () => {
  const end = lk("2026-12-31T23:59:59.999");
  for (const text of [
    "Ends 31 Dec 2026",
    "Valid Every Thursday from 19th November to 31st December 2026",
    "Valid from 1st November 2026 to 31st December 2026",
    "Valid till 31st of December, 2026",
    "Valid until December 31, 2026",
    "Ends 31/12/2026",
    "Until 2026-12-31",
  ]) assert.equal(lastDateIn(text), end, text);
  assert.equal(lastDateIn("Bills over Rs 5,000"), null);
  assert.equal(lastDateIn("Ends 31/02/2026"), null);
  assert.equal(lastDateIn(undefined), null);
});

test("a deal that only says when it starts is not over", () => {
  assert.equal(dealIsOver({ note: "Starts 20 Dec 2026" }, NOW), false);
  assert.equal(dealIsOver({ note: "Starts 1 Dec 2026, ends 20 Dec 2026" }, NOW), true);
  assert.equal(dealIsOver({}, NOW), false);
});

test("the server's own end wins over the note", () => {
  assert.equal(dealIsOver({ note: "Posted 3 Dec 2026", hideAfter: "2027-01-17T18:29:59.999Z" }, NOW), false);
});

test("reads when a deal was posted", () => {
  assert.equal(postedAt("Pizza 9 days ago 643", NOW), NOW - 9 * DAY);
  assert.equal(postedAt("a month ago", NOW), NOW - 30 * DAY);
  assert.equal(postedAt("Yesterday", NOW), NOW - DAY);
  assert.equal(postedAt("643 views", NOW), null);
});

test("deals without an end date: Christmas is over, so are old ones and yesterday's 'today only'", () => {
  assert.equal(over("Christmas Pizza Bundle for Rs. 4,190", 25), true);
  assert.equal(over("Buy 1 Get 1 on Tuesday. The offer is valid only today.", 90), true);
  assert.equal(over("8-Piece Bucket. Valid only today.", 1), true);
  assert.equal(over("8-Piece Bucket. Valid only today.", 0), false);
  assert.equal(over("Rs. 6,000 Family Bundle", 60), true);
  assert.equal(over("Rs. 6,000 Family Bundle", 24), false);
  assert.equal(over("Buy 1 Get 1 on Tuesday. Valid only today.", 5), false); // comes back every Tuesday
});

test("deals without an end date: uses a day written without a year, also across New Year", () => {
  assert.equal(over("Meal for 4. Available until 31 December.", 9), false);
  assert.equal(over("Meal for 4. Available until 20 December.", 15), true);
  assert.equal(undatedDealEnds("Available until 5 January", NOW), lk("2027-01-05T23:59:59.999"));
  assert.equal(undatedDealEnds("Valentine's box", NOW), undatedDealEnds("Any box", NOW)); // the general limit comes first
});

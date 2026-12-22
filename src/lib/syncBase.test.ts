import { test } from "node:test";
import assert from "node:assert/strict";
import { countUnsynced, fingerprint, isNewer, mergeWithBase, stableStringify, stampEdits } from "./syncBase.ts";

type Row = { id: string; title: string; updatedAt?: string };
const baseOf = (rows: Row[]) => new Map(rows.map((r) => [r.id, fingerprint(stableStringify(r))]));
const early = "2026-01-01T08:00:00.000Z";
const late = "2026-01-01T09:00:00.000Z";

test("only added and edited rows get an edit time", () => {
  const a = { id: "a", title: "A" };
  const b = { id: "b", title: "B" };
  const next = stampEdits<Row>([a, b], [a, { ...b, title: "B2" }, { id: "c", title: "C" }], late);
  assert.equal(next[0], a);
  assert.equal(next[1].updatedAt, late);
  assert.equal(next[2].updatedAt, late);
});

test("a copy with the same contents isn't an edit", () => {
  const a = { id: "a", title: "A", updatedAt: early };
  assert.equal(stampEdits<Row>([a], [{ ...a }], late)[0].updatedAt, early);
});

test("when two devices edit the same row, the newer edit wins either way round", () => {
  const base = baseOf([{ id: "a", title: "A" }]);
  const older = { id: "a", title: "older", updatedAt: early };
  const newer = { id: "a", title: "newer", updatedAt: late };
  assert.equal(mergeWithBase<Row>(base, [older], [newer]).rows[0].title, "newer");
  assert.equal(mergeWithBase<Row>(base, [newer], [older]).rows[0].title, "newer");
});

test("isNewer needs both times", () => {
  assert.equal(isNewer({ updatedAt: late }, { updatedAt: early }), true);
  assert.equal(isNewer({ updatedAt: early }, { updatedAt: late }), false);
  assert.equal(isNewer({ updatedAt: late }, {}), false);
});

test("unsynced changes: edits, additions and deletions count; the same data doesn't", () => {
  const rows: Row[] = [{ id: "a", title: "A" }, { id: "b", title: "B" }];
  const base = baseOf(rows);
  assert.equal(countUnsynced(base, rows), 0);
  assert.equal(countUnsynced(base, [{ id: "a", title: "A2" } as Row, { id: "c", title: "C" } as Row]), 3);
});

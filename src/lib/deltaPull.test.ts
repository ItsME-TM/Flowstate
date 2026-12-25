import assert from "node:assert/strict";
import { test } from "node:test";
import { applyChanges, changedIds, toCache } from "./deltaPull.ts";

const row = (id: string, updated_at: string, data = `${id}@${updated_at}`) => ({ id, updated_at, data });
const cache = toCache([row("a", "1"), row("b", "1"), row("c", "1")]);

test("nothing changed: nothing to download", () => {
  const listed = [row("a", "1"), row("b", "1"), row("c", "1")];
  assert.deepEqual(changedIds(cache, listed), []);
  assert.deepEqual([...applyChanges(cache, listed, []).keys()], ["a", "b", "c"]);
});

test("edited and new rows are downloaded, deleted ones go away", () => {
  const listed = [row("a", "1"), row("b", "2"), row("d", "1")];
  assert.deepEqual(changedIds(cache, listed), ["b", "d"]);
  const next = applyChanges(cache, listed, [row("b", "2"), row("d", "1")]);
  assert.deepEqual([...next.values()].map((r) => r.data), ["a@1", "b@2", "d@1"]);
});

test("a row edited again while downloading keeps its newest copy and time", () => {
  const next = applyChanges(cache, [row("b", "2")], [row("b", "3")]);
  assert.deepEqual(next.get("b"), { stamp: "3", data: "b@3" });
  assert.deepEqual(changedIds(next, [row("b", "3")]), []);
});

test("a changed row that was deleted before the download never shows its old copy", () => {
  assert.equal(applyChanges(cache, [row("b", "2")], []).has("b"), false);
});

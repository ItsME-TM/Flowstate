import { test } from "node:test";
import assert from "node:assert/strict";
import {
  answeredRequests,
  canApprove,
  normalizeRequests,
  pendingRequests,
  requestErrorMessage,
  tileState,
  type AppRequest,
} from "./appRequests.ts";

const req = (over: Partial<AppRequest>): AppRequest => ({
  id: over.id ?? Math.random().toString(36).slice(2),
  user_id: "u1",
  email: "a@example.com",
  app: "songs",
  status: "pending",
  created_at: "2027-01-02T10:00:00Z",
  decided_at: null,
  ...over,
});

test("a tile with no requests can be asked for", () => {
  assert.equal(tileState("songs", []), "none");
  assert.equal(tileState("songs", [req({ app: "kickboxing" })]), "none");
});

test("a waiting request shows as pending, even after an older rejection", () => {
  assert.equal(tileState("songs", [req({})]), "pending");
  assert.equal(
    tileState("songs", [
      req({ status: "rejected", created_at: "2027-01-01T00:00:00Z", decided_at: "2027-01-01T01:00:00Z" }),
      req({ created_at: "2027-01-02T00:00:00Z" }),
    ]),
    "pending"
  );
});

test("only the newest answer counts", () => {
  const old = req({ status: "rejected", created_at: "2026-12-30T00:00:00Z" });
  const approved = req({ status: "approved", created_at: "2027-01-01T00:00:00Z" });
  assert.equal(tileState("songs", [old]), "rejected");
  // Approved but later switched off in Users: they can ask again.
  assert.equal(tileState("songs", [old, approved]), "none");
  assert.equal(tileState("songs", [approved, old]), "none");
});

test("the admin's lists", () => {
  const a = req({ id: "a", created_at: "2027-01-02T09:00:00Z" });
  const b = req({ id: "b", created_at: "2027-01-01T09:00:00Z" });
  const c = req({ id: "c", status: "rejected", created_at: "2026-12-01T00:00:00Z", decided_at: "2027-01-02T08:00:00Z" });
  const d = req({ id: "d", status: "approved", created_at: "2026-12-05T00:00:00Z", decided_at: "2026-12-06T00:00:00Z" });
  assert.deepEqual(pendingRequests([a, c, b, d]).map((r) => r.id), ["b", "a"]);
  assert.deepEqual(answeredRequests([a, d, c, b]).map((r) => r.id), ["c", "d"]);
  assert.deepEqual(answeredRequests([c, d], 1).map((r) => r.id), ["c"]);
});

test("Master Drive can't be approved for someone else", () => {
  assert.equal(canApprove("drive"), false);
  assert.equal(canApprove("songs"), true);
  assert.equal(canApprove("kickboxing"), true);
});

test("rows from the database are checked", () => {
  const rows = normalizeRequests([
    { id: "1", user_id: "u", email: null, app: "kickboxing", status: "pending", created_at: "2027-01-02T00:00:00Z", decided_at: null },
    { id: "2", user_id: "u", app: "tasks", status: "pending", created_at: "2027-01-02T00:00:00Z" },
    { id: "3", user_id: "u", app: "songs", status: "maybe", created_at: "2027-01-02T00:00:00Z" },
    null,
  ]);
  assert.deepEqual(rows.map((r) => r.id), ["1"]);
  assert.deepEqual(normalizeRequests(null), []);
});

test("error messages", () => {
  assert.match(requestErrorMessage({ code: "54000" }), /tomorrow/);
  assert.match(requestErrorMessage({ code: "0A000" }), /Master Drive/);
  assert.match(requestErrorMessage({ code: "PGRST202", message: "x" }), /aren't set up/);
  assert.equal(requestErrorMessage({ message: "boom" }), "boom");
  assert.match(requestErrorMessage(null), /Try again/);
});

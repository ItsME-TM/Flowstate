import assert from "node:assert/strict";
import { test } from "node:test";
import { bearerSecret } from "./wallpaper.ts";

const SECRET = "a1".repeat(32);

test("reads the secret from the Authorization header", () => {
  assert.equal(bearerSecret(`Bearer ${SECRET}`), SECRET);
  assert.equal(bearerSecret(`bearer ${SECRET}`), SECRET);
});

test("refuses anything that can't be the secret", () => {
  for (const header of [null, "", SECRET, "Bearer ", "Bearer short", `Basic ${SECRET}`, `Bearer ${SECRET} extra`, `Bearer ${"x".repeat(201)}`]) {
    assert.equal(bearerSecret(header), null);
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { canHover, fireConfetti, fireConfettiFrom, prefersReducedMotion, shake } from "./effects.ts";

// The effects run in the browser only. On the server (no window/document) they must do nothing
// and never throw, so a page that imports them still renders there.
test("effects are safe no-ops without a browser", () => {
  assert.equal(prefersReducedMotion(), false);
  assert.equal(canHover(), false);
  assert.doesNotThrow(() => shake(null));
  assert.doesNotThrow(() => shake(undefined));
  assert.doesNotThrow(() => fireConfetti());
  assert.doesNotThrow(() => fireConfettiFrom(null));
});

test("shake skips elements that can't animate", () => {
  assert.doesNotThrow(() => shake({} as Element));
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { coverFromLink, isLinkCover, parseCoverLink } from "./coverLink.ts";

test("takes an https picture link as it is", () => {
  const r = parseCoverLink("  https://res.cloudinary.com/demo/image/upload/v1/book.png  ");
  assert.deepEqual(r, { ok: true, url: "https://res.cloudinary.com/demo/image/upload/v1/book.png" });
});

test("turns http and bare links into https", () => {
  assert.deepEqual(parseCoverLink("http://example.com/a.jpg"), { ok: true, url: "https://example.com/a.jpg" });
  assert.deepEqual(parseCoverLink("example.com/a.jpg"), { ok: true, url: "https://example.com/a.jpg" });
});

test("refuses links that aren't web pictures", () => {
  for (const bad of ["", "   ", "javascript:alert(1)", "data:image/png;base64,AAAA", "ftp://x.com/a.png", "file:///etc/passwd", "not a link", "https://localhost/a.png"]) {
    const r = parseCoverLink(bad);
    assert.equal(r.ok, false, bad);
  }
});

test("refuses links with a user name or password", () => {
  assert.equal(parseCoverLink("https://me:secret@example.com/a.png").ok, false);
});

test("refuses very long links", () => {
  assert.equal(parseCoverLink(`https://example.com/${"a".repeat(2100)}`).ok, false);
});

test("a pasted link becomes a link cover", () => {
  const cover = coverFromLink("https://example.com/a.png");
  assert.deepEqual(cover, { urls: ["https://example.com/a.png"], source: "link", label: "Your link" });
  assert.equal(isLinkCover(cover), true);
  assert.equal(isLinkCover({ urls: ["x"], source: "openlibrary", label: "" }), false);
  assert.equal(isLinkCover(undefined), false);
});

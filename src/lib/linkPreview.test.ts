import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeEntities, isFetchableUrl, isPlaceholderTitle, isPublicIp, parsePreview } from "./linkPreview.ts";

test("parsePreview reads the page's name and picture", () => {
  const html = `<html><head>
    <meta property="og:title" content="Veritasium &amp; Friends">
    <meta property="og:image" content="/img/avatar.jpg">
    <title>Veritasium - YouTube</title>
  </head></html>`;
  assert.deepEqual(parsePreview(html, "https://www.youtube.com/@veritasium"), {
    title: "Veritasium & Friends",
    image: "https://www.youtube.com/img/avatar.jpg",
  });
});

test("parsePreview falls back to <title> and trims the site's name", () => {
  const html = "<title>Lofi Girl - YouTube</title>";
  assert.deepEqual(parsePreview(html, "https://www.youtube.com/@LofiGirl"), { title: "Lofi Girl" });
});

test("parsePreview reads attributes in either order", () => {
  const html = `<meta content="NASA" property="og:title"><meta content="https://cdn.example.com/n.png" name="twitter:image">`;
  assert.deepEqual(parsePreview(html, "https://www.facebook.com/NASA"), {
    title: "NASA",
    image: "https://cdn.example.com/n.png",
  });
});

test("parsePreview ignores sign-in walls and non-https pictures", () => {
  const html = `<title>Log in or sign up to view</title><meta property="og:image" content="http://insecure.example.com/a.png">`;
  assert.deepEqual(parsePreview(html, "https://www.facebook.com/x"), {});
  assert.deepEqual(parsePreview("<title>Facebook</title>", "https://www.facebook.com/x"), {});
  assert.deepEqual(parsePreview(`<meta property="og:image" content="javascript:alert(1)">`, "https://a.com/"), {});
});

test("decodeEntities handles named and numbered entities", () => {
  assert.equal(decodeEntities("Tom &amp; Jerry &#39;s &#x27;show&#x27; &quot;x&quot;"), `Tom & Jerry 's 'show' "x"`);
});

test("isPublicIp blocks private, local and reserved addresses", () => {
  for (const ip of [
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "::",
    "fc00::1",
    "fd12::1",
    "fe80::1",
    "::ffff:127.0.0.1",
  ]) {
    assert.equal(isPublicIp(ip), false, ip);
  }
  for (const ip of ["8.8.8.8", "142.250.190.78", "172.32.0.1", "2607:f8b0:4004:800::200e"]) {
    assert.equal(isPublicIp(ip), true, ip);
  }
});

test("isFetchableUrl only allows public web pages on normal ports", () => {
  assert.ok(isFetchableUrl("https://www.youtube.com/@x"));
  assert.ok(isFetchableUrl("http://example.lk/"));
  assert.equal(isFetchableUrl("ftp://example.com/"), null);
  assert.equal(isFetchableUrl("file:///etc/passwd"), null);
  assert.equal(isFetchableUrl("https://user:pass@example.com/"), null);
  assert.equal(isFetchableUrl("https://example.com:8080/"), null);
  assert.equal(isFetchableUrl("https://127.0.0.1/"), null);
  assert.equal(isFetchableUrl("https://[::1]/"), null);
  assert.equal(isFetchableUrl("http://localhost/"), null);
  assert.equal(isFetchableUrl("http://printer.local/"), null);
  assert.equal(isFetchableUrl("not a url"), null);
});

test("parsePreview reads the app address a page gives for itself (App Links)", () => {
  const html = `<head>
    <meta property="og:title" content="NASA">
    <meta property="al:ios:url" content="fb://page/?id=54971236771&amp;ref=1">
    <meta property="al:android:url" content="fb://page/54971236771">
    <meta property="al:ios:app_name" content="Facebook">
  </head>`;
  assert.deepEqual(parsePreview(html, "https://www.facebook.com/NASA"), {
    title: "NASA",
    iosAppUrl: "fb://page/?id=54971236771&ref=1",
    androidAppUrl: "fb://page/54971236771",
  });
  // Spaces or a missing scheme: not an app address.
  const bad = `<meta property="al:ios:url" content="fb://page/ x"><meta property="al:android:url" content="page/1">`;
  assert.deepEqual(parsePreview(bad, "https://www.facebook.com/x"), {});
});

test("a sign-in page's name is never used as the link's name", () => {
  assert.deepEqual(parsePreview("<title>Log into Facebook</title>", "https://www.facebook.com/groups/x"), {});
  assert.deepEqual(parsePreview('<meta property="og:title" content="Sign into your account">', "https://example.com/"), {});
  assert.ok(isPlaceholderTitle("Log into Facebook"));
  assert.ok(isPlaceholderTitle("Facebook"));
  assert.ok(!isPlaceholderTitle("Logistics Lanka"));
  assert.ok(!isPlaceholderTitle("Sri Lanka Developers"));
});

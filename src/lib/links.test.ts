import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectKind,
  detectOs,
  detectPlatform,
  displayHost,
  normalizeUrl,
  openTarget,
  sameLink,
  suggestTitle,
} from "./links.ts";

test("normalizeUrl adds https, pulls the link out of shared text and refuses non-web links", () => {
  assert.equal(normalizeUrl("youtube.com/@MrBeast"), "https://youtube.com/@MrBeast");
  assert.equal(normalizeUrl("  https://WWW.Facebook.com/NASA  "), "https://www.facebook.com/NASA");
  assert.equal(
    normalizeUrl("Check out this video https://youtu.be/dQw4w9WgXcQ?si=abc shared from YouTube"),
    "https://youtu.be/dQw4w9WgXcQ?si=abc"
  );
  assert.equal(normalizeUrl("javascript:alert(1)"), null);
  assert.equal(normalizeUrl("hello world"), null);
  assert.equal(normalizeUrl("localhost"), null);
  assert.equal(normalizeUrl(""), null);
});

test("detectPlatform knows the apps and their short links", () => {
  const cases: Array<[string, string]> = [
    ["https://www.youtube.com/@veritasium", "youtube"],
    ["https://m.youtube.com/watch?v=abc", "youtube"],
    ["https://youtu.be/abc", "youtube"],
    ["https://www.facebook.com/NASA", "facebook"],
    ["https://web.facebook.com/groups/123", "facebook"],
    ["https://fb.watch/abc/", "facebook"],
    ["https://www.instagram.com/natgeo/", "instagram"],
    ["https://www.tiktok.com/@khaby.lame", "tiktok"],
    ["https://x.com/nasa", "x"],
    ["https://twitter.com/nasa", "x"],
    ["https://t.me/durov", "telegram"],
    ["https://wa.me/94771234567", "whatsapp"],
    ["https://open.spotify.com/artist/abc", "spotify"],
    ["https://www.linkedin.com/company/anthropic", "linkedin"],
    ["https://www.reddit.com/r/lofi/", "reddit"],
    ["https://www.twitch.tv/shroud", "twitch"],
    ["https://github.com/vercel/next.js", "github"],
    ["https://www.example.lk/menu", "website"],
    ["https://notyoutube.com/@x", "website"],
  ];
  for (const [url, platform] of cases) assert.equal(detectPlatform(url), platform, url);
});

test("detectKind tells channels, pages, groups, videos and posts apart", () => {
  assert.equal(detectKind("https://www.youtube.com/@veritasium"), "channel");
  assert.equal(detectKind("https://www.youtube.com/channel/UC123"), "channel");
  assert.equal(detectKind("https://www.youtube.com/watch?v=abc"), "video");
  assert.equal(detectKind("https://www.youtube.com/shorts/abc"), "video");
  assert.equal(detectKind("https://youtu.be/abc"), "video");
  assert.equal(detectKind("https://www.youtube.com/playlist?list=PL1"), "playlist");
  assert.equal(detectKind("https://www.facebook.com/NASA"), "page");
  assert.equal(detectKind("https://www.facebook.com/groups/srilankadevs"), "group");
  assert.equal(detectKind("https://www.facebook.com/watch?v=1"), "video");
  assert.equal(detectKind("https://www.facebook.com/share/p/abc/"), "post");
  assert.equal(detectKind("https://www.instagram.com/natgeo/"), "profile");
  assert.equal(detectKind("https://www.instagram.com/p/abc/"), "post");
  assert.equal(detectKind("https://www.instagram.com/reel/abc/"), "video");
  assert.equal(detectKind("https://x.com/nasa/status/1"), "post");
  assert.equal(detectKind("https://www.example.lk/menu"), "link");
});

test("suggestTitle gives a readable name before the real one is found", () => {
  assert.equal(suggestTitle("https://www.youtube.com/@veritasium"), "@veritasium");
  assert.equal(suggestTitle("https://www.youtube.com/c/LofiGirl"), "LofiGirl");
  assert.equal(suggestTitle("https://youtu.be/abc"), "YouTube video");
  assert.equal(suggestTitle("https://www.facebook.com/Daraz.lk"), "Daraz lk");
  assert.equal(suggestTitle("https://www.facebook.com/groups/123456"), "Facebook group");
  assert.equal(suggestTitle("https://www.facebook.com/profile.php?id=1"), "Facebook");
  assert.equal(suggestTitle("https://www.instagram.com/natgeo/"), "@natgeo");
  assert.equal(suggestTitle("https://x.com/nasa"), "@nasa");
  assert.equal(suggestTitle("https://www.tiktok.com/@khaby.lame"), "@khaby.lame");
  assert.equal(suggestTitle("https://www.reddit.com/r/lofi/"), "r/lofi");
  assert.equal(suggestTitle("https://github.com/vercel/next.js/tree/canary"), "vercel/next.js");
  assert.equal(suggestTitle("https://open.spotify.com/artist/abc"), "Spotify artist");
  assert.equal(suggestTitle("https://www.example.lk/menu"), "example.lk");
});

test("displayHost drops www., m. and web.", () => {
  assert.equal(displayHost("https://www.youtube.com/@x"), "youtube.com");
  assert.equal(displayHost("https://m.facebook.com/x"), "facebook.com");
  assert.equal(displayHost("https://web.facebook.com/x"), "facebook.com");
  assert.equal(displayHost("https://t.me/x"), "t.me");
});

test("openTarget opens the app on phones and the web page on computers", () => {
  const yt = "https://www.youtube.com/@veritasium";
  assert.deepEqual(openTarget(yt, "desktop"), { webUrl: yt });

  const android = openTarget(yt, "android");
  assert.equal(android.webUrl, yt);
  assert.equal(
    android.appUrl,
    `intent://www.youtube.com/@veritasium#Intent;scheme=https;package=com.google.android.youtube;S.browser_fallback_url=${encodeURIComponent(yt)};end`
  );

  assert.equal(openTarget(yt, "ios").appUrl, "youtube://www.youtube.com/@veritasium");
  assert.equal(openTarget("https://youtu.be/abc123", "ios").appUrl, "youtube://www.youtube.com/watch?v=abc123");

  const fb = "https://www.facebook.com/NASA";
  assert.equal(openTarget(fb, "ios").appUrl, `fb://facewebmodal/f?href=${encodeURIComponent(fb)}`);
  assert.match(openTarget(fb, "android").appUrl ?? "", /package=com\.facebook\.katana;/);

  assert.equal(openTarget("https://www.instagram.com/natgeo/", "ios").appUrl, "instagram://user?username=natgeo");
  assert.equal(openTarget("https://x.com/nasa", "ios").appUrl, "twitter://user?screen_name=nasa");
  assert.equal(openTarget("https://x.com/nasa/status/42", "ios").appUrl, "twitter://status?id=42");
  assert.equal(openTarget("https://t.me/durov", "ios").appUrl, "tg://resolve?domain=durov");
  assert.equal(openTarget("https://wa.me/94771234567", "ios").appUrl, "whatsapp://send?phone=94771234567");
  assert.equal(openTarget("https://open.spotify.com/artist/abc", "ios").appUrl, "spotify:artist:abc");

  // No app for plain websites: the browser opens them everywhere.
  const site = "https://www.example.lk/menu";
  assert.deepEqual(openTarget(site, "android"), { webUrl: site });
  assert.deepEqual(openTarget(site, "ios"), { webUrl: site });
  // An Instagram post has no iPhone link scheme: the web page (which iOS may hand to the app) opens.
  assert.equal(openTarget("https://www.instagram.com/p/abc/", "ios").appUrl, undefined);
});

test("openTarget keeps query strings in the Android intent", () => {
  const url = "https://www.youtube.com/watch?v=abc&t=30";
  assert.equal(
    openTarget(url, "android").appUrl,
    `intent://www.youtube.com/watch?v=abc&t=30#Intent;scheme=https;package=com.google.android.youtube;S.browser_fallback_url=${encodeURIComponent(url)};end`
  );
});

test("detectOs spots iPhones, iPads that say Mac, Android and computers", () => {
  assert.equal(detectOs("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"), "ios");
  assert.equal(detectOs("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5), "ios");
  assert.equal(detectOs("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0), "desktop");
  assert.equal(detectOs("Mozilla/5.0 (Linux; Android 14; Pixel 8)"), "android");
  assert.equal(detectOs("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "desktop");
});

test("sameLink spots the same link written differently", () => {
  assert.ok(sameLink("https://www.youtube.com/@x", "http://youtube.com/@x/"));
  assert.ok(sameLink("https://m.facebook.com/NASA", "https://www.facebook.com/nasa"));
  assert.ok(!sameLink("https://www.youtube.com/@x", "https://www.youtube.com/@y"));
  assert.ok(!sameLink("https://www.youtube.com/watch?v=a", "https://www.youtube.com/watch?v=b"));
});

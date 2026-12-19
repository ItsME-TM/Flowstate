import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectKind,
  detectOs,
  detectPlatform,
  displayHost,
  normalizeUrl,
  openTarget,
  planOpen,
  safeAppUrl,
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

test("Facebook on iPhone never uses the old fb://facewebmodal address, which only opens the app's home", () => {
  for (const url of [
    "https://www.facebook.com/NASA",
    "https://www.facebook.com/groups/srilankadevs",
    "https://www.facebook.com/share/g/1AbCdEf/",
    "https://www.facebook.com/profile.php?id=100064",
  ]) {
    const target = openTarget(url, "ios");
    assert.equal(target.appUrl, undefined, url);
    assert.equal(target.universal, true, url);
    assert.equal(target.webUrl, url);
  }
  // Phone and old-browser addresses become www.facebook.com, the address the app answers to.
  assert.equal(openTarget("https://m.facebook.com/groups/123/", "ios").webUrl, "https://www.facebook.com/groups/123/");
  assert.equal(openTarget("https://web.facebook.com/NASA", "ios").webUrl, "https://www.facebook.com/NASA");
  assert.equal(openTarget("https://facebook.com/NASA", "ios").webUrl, "https://www.facebook.com/NASA");
  assert.equal(openTarget("https://fb.watch/abc/", "ios").webUrl, "https://fb.watch/abc/");
});

test("the app address Facebook gives for a page or group opens it directly", () => {
  const page = "https://www.facebook.com/NASA";
  const ios = openTarget(page, "ios", "facebook", { iosAppUrl: "fb://page/?id=54971236771" });
  assert.deepEqual(ios, { appUrl: "fb://page/?id=54971236771", webUrl: page });

  const android = openTarget(page, "android", "facebook", { androidAppUrl: "fb://page/54971236771" });
  assert.equal(
    android.appUrl,
    `intent://page/54971236771#Intent;scheme=fb;package=com.facebook.katana;S.browser_fallback_url=${encodeURIComponent(page)};end`
  );

  // An address for another app, or a web or script address, is ignored.
  assert.equal(openTarget(page, "ios", "facebook", { iosAppUrl: "javascript:alert(1)" }).universal, true);
  assert.equal(openTarget(page, "ios", "facebook", { iosAppUrl: "https://evil.example/x" }).universal, true);
  assert.equal(openTarget(page, "ios", "facebook", { iosAppUrl: "instagram://user?username=x" }).universal, true);
});

test("safeAppUrl keeps only the platform's own app addresses", () => {
  assert.equal(safeAppUrl("fb://group/?id=123", "facebook"), "fb://group/?id=123");
  assert.equal(safeAppUrl("FB://page/?id=1", "facebook"), "fb://page/?id=1");
  assert.equal(safeAppUrl("instagram://media?id=99", "instagram"), "instagram://media?id=99");
  assert.equal(safeAppUrl("fb://page/?id=1", "instagram"), undefined);
  assert.equal(safeAppUrl("fb://page/ ?id=1", "facebook"), undefined);
  assert.equal(safeAppUrl("fb://page/\"onload=x", "facebook"), undefined);
  assert.equal(safeAppUrl("fb://" + "a".repeat(400), "facebook"), undefined);
  assert.equal(safeAppUrl("fb://page/?id=1", "website"), undefined);
  assert.equal(safeAppUrl(undefined, "facebook"), undefined);
});

test("Facebook links copied with the Share button get the right kind and name", () => {
  assert.equal(detectKind("https://www.facebook.com/share/g/1AbCdEf/"), "group");
  assert.equal(suggestTitle("https://www.facebook.com/share/g/1AbCdEf/"), "Facebook group");
  assert.equal(detectKind("https://www.facebook.com/share/v/1AbC/"), "video");
  assert.equal(detectKind("https://www.facebook.com/share/r/1AbC/"), "video");
  assert.equal(detectKind("https://www.facebook.com/share/p/1AbC/"), "post");
  assert.equal(detectKind("https://www.facebook.com/share/1AbCdEfGh/"), "page");
});

test("planOpen: GitHub and other plain sites open in a new tab and never move Flow State itself", () => {
  for (const os of ["ios", "android", "desktop"] as const) {
    for (const url of [
      "https://github.com/ItsME-TM/Flowstate",
      "https://github.com/vercel/next.js/tree/canary",
      "https://example.com/some/page",
      "https://en.wikipedia.org/wiki/Kickboxing",
    ]) {
      const plan = planOpen(openTarget(url, os), os);
      assert.equal(plan.kind, "newTab", `${os} ${url}`);
      assert.ok(plan.kind === "newTab" && plan.url.startsWith("https://"));
    }
  }
});

test("planOpen: Open in browser always uses a new tab, even for apps", () => {
  for (const os of ["ios", "android", "desktop"] as const) {
    const plan = planOpen(openTarget("https://www.youtube.com/watch?v=dQw4w9WgXcQ", os), os, true);
    assert.equal(plan.kind, "newTab");
  }
});

test("planOpen: Facebook on iPhone keeps the universal-link new tab", () => {
  const plan = planOpen(openTarget("https://www.facebook.com/groups/123456", "ios"), "ios");
  assert.equal(plan.kind, "newTab");
});

test("planOpen: YouTube and Instagram on iPhone still try the app first, with the web page as fallback", () => {
  for (const url of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://www.instagram.com/nasa/"]) {
    const target = openTarget(url, "ios");
    const plan = planOpen(target, "ios");
    assert.equal(plan.kind, "appScheme", url);
    assert.ok(plan.kind === "appScheme" && plan.appUrl === target.appUrl && plan.webUrl === target.webUrl);
  }
});

test("planOpen: Android apps use their intent link", () => {
  const target = openTarget("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "android");
  const plan = planOpen(target, "android");
  assert.equal(plan.kind, "intent");
  assert.ok(plan.kind === "intent" && plan.url.startsWith("intent:"));
});

// Run: node --experimental-strip-types --test src/lib/masterDrive.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DRIVE_SCOPES,
  FULL_DRIVE_SCOPE,
  REQUIRED_DRIVE_SCOPES,
  canManage,
  cleanFileName,
  decodeCursor,
  driveQueryText,
  encodeCursor,
  fileKind,
  formatBytes,
  googleThumbSize,
  freeBytes,
  isDriveId,
  missingScopes,
  pickDriveForUpload,
  assignDrives,
  sortForBrowser,
  sortNewestFirst,
  DEFAULT_FILTERS,
  activeFilterCount,
  buildDriveQuery,
  combineQuota,
  filtersToParams,
  groupDuplicates,
  hasSearch,
  keysBetween,
  orderByFor,
  parseFilters,
  passesSize,
  sortItems,
  groupByMonth,
  sortForFolder,
} from "./masterDrive.ts";

const GB = 1024 ** 3;
const acct = (id: string, usage: number | null, limit: number | null, extra: Partial<{ status: string; error: string | null }> = {}) => ({
  id,
  status: "ok",
  error: null,
  quota: { usage, limit },
  ...extra,
});

test("asks for the full Drive scope (rename, move, delete) and nothing wider", () => {
  assert.equal(FULL_DRIVE_SCOPE, "https://www.googleapis.com/auth/drive");
  assert.deepEqual([...REQUIRED_DRIVE_SCOPES], [FULL_DRIVE_SCOPE]);
  assert.deepEqual([...DRIVE_SCOPES], ["openid", "email", "profile", FULL_DRIVE_SCOPE]);
});

test("missingScopes lists what Google didn't grant", () => {
  assert.deepEqual(missingScopes(`openid email ${FULL_DRIVE_SCOPE}`), []);
  // Old sign-in (see + add only) isn't enough for a new link.
  assert.deepEqual(missingScopes("openid https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file"), [FULL_DRIVE_SCOPE]);
  assert.deepEqual(missingScopes(null), [FULL_DRIVE_SCOPE]);
});

test("canManage is on only for accounts linked with the full Drive scope", () => {
  assert.equal(canManage(["openid", FULL_DRIVE_SCOPE]), true);
  assert.equal(canManage(["https://www.googleapis.com/auth/drive.readonly", "https://www.googleapis.com/auth/drive.file"]), false);
  assert.equal(canManage([]), false);
  assert.equal(canManage(null), false);
});

test("cleanFileName trims, drops control characters and slashes, and refuses empty names", () => {
  assert.equal(cleanFileName("  Holiday 2026.jpg  "), "Holiday 2026.jpg");
  assert.equal(cleanFileName("a/b\\c"), "a-b-c");
  assert.equal(cleanFileName("line\nbreak\u0007"), "linebreak");
  assert.equal(cleanFileName("x".repeat(400))?.length, 250);
  assert.equal(cleanFileName("   "), null);
  assert.equal(cleanFileName(".."), null);
  assert.equal(cleanFileName(42), null);
});

test("freeBytes handles no limit and unknown usage", () => {
  assert.equal(freeBytes({ usage: 5 * GB, limit: 15 * GB }), 10 * GB);
  assert.equal(freeBytes({ usage: 20 * GB, limit: 15 * GB }), 0);
  assert.equal(freeBytes({ usage: 1, limit: null }), Infinity);
  assert.equal(freeBytes({ usage: null, limit: 15 * GB }), null);
  assert.equal(freeBytes(null), null);
});

test("pickDriveForUpload picks the most free space that fits", () => {
  const accounts = [acct("a", 14 * GB, 15 * GB), acct("b", 2 * GB, 15 * GB), acct("c", 8 * GB, 15 * GB)];
  assert.equal(pickDriveForUpload(accounts, 1000)?.id, "b");
  assert.equal(pickDriveForUpload(accounts, 14 * GB), null);
});

test("pickDriveForUpload skips accounts that need reconnecting or failed", () => {
  const accounts = [
    acct("a", 0, 15 * GB, { status: "reconnect" }),
    acct("b", 0, 15 * GB, { error: "Drive said no" }),
    acct("c", 10 * GB, 15 * GB),
    { id: "d", status: "ok", error: null, quota: null },
  ];
  assert.equal(pickDriveForUpload(accounts, 10)?.id, "c");
});

test("cursor round-trips and drops keys that aren't account ids", () => {
  const id = "123e4567-e89b-12d3-a456-426614174000";
  const text = encodeCursor({ [id]: "token/with+chars=", other: "" });
  assert.ok(text && /^[A-Za-z0-9_-]+$/.test(text));
  assert.deepEqual(decodeCursor(text), { [id]: "token/with+chars=" });
  assert.equal(encodeCursor({ [id]: "" }), null);
  const bad = Buffer.from(JSON.stringify({ "not-an-id": "x", [id]: 5 })).toString("base64url");
  assert.deepEqual(decodeCursor(bad), {});
  assert.equal(decodeCursor("%%%"), null);
  assert.equal(decodeCursor(null), null);
});

test("driveQueryText escapes quotes and backslashes", () => {
  assert.equal(driveQueryText("it's"), "it\\'s");
  assert.equal(driveQueryText("a\\b"), "a\\\\b");
  assert.equal(driveQueryText("x".repeat(300)).length, 100);
});

test("isDriveId accepts Drive ids only", () => {
  assert.ok(isDriveId("1AbC_d-9"));
  assert.ok(isDriveId("root"));
  assert.ok(!isDriveId("a' or 'b"));
  assert.ok(!isDriveId(""));
  assert.ok(!isDriveId(42));
});

test("fileKind groups mime types", () => {
  assert.equal(fileKind("application/vnd.google-apps.folder"), "folder");
  assert.equal(fileKind("image/heic"), "image");
  assert.equal(fileKind("video/quicktime"), "video");
  assert.equal(fileKind("application/pdf"), "pdf");
  assert.equal(fileKind("application/x-weird"), "other");
});

test("sorting: newest first, folders before files", () => {
  const items = [
    { name: "b", time: "2026-01-01T00:00:00Z", kind: "image" as const },
    { name: "a", time: "2026-03-01T00:00:00Z", kind: "folder" as const },
    { name: "c", time: null, kind: "pdf" as const },
  ];
  assert.deepEqual(sortNewestFirst(items).map((i) => i.name), ["a", "b", "c"]);
  assert.equal(sortForBrowser(items)[0].name, "a");
});

test("formatBytes", () => {
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(15 * GB), "15 GB");
  assert.equal(formatBytes(null), "");
  assert.equal(formatBytes(Infinity), "");
});

// ---- Storage across every Drive ----

test("combineQuota adds up working Drives and skips broken ones", () => {
  const total = combineQuota([acct("a", 5 * GB, 15 * GB), acct("b", 10 * GB, 100 * GB), acct("c", 1 * GB, 15 * GB, { status: "reconnect" }), acct("d", 1 * GB, 15 * GB, { error: "no" })]);
  assert.deepEqual(total, { usage: 15 * GB, limit: 115 * GB, free: 100 * GB, trash: 0, counted: 2 });
  const withTrash = combineQuota([{ status: "ok", quota: { usage: 3, limit: 10, trash: 2 } }, { status: "ok", quota: { usage: 1, limit: 10, trash: null } }]);
  assert.equal(withTrash?.trash, 2);
});

test("combineQuota has no limit when one Drive has none, and is null with nothing known", () => {
  const total = combineQuota([acct("a", 5 * GB, 15 * GB), acct("b", 2 * GB, null)]);
  assert.equal(total?.limit, null);
  assert.equal(total?.free, null);
  assert.equal(total?.usage, 7 * GB);
  assert.equal(combineQuota([]), null);
  assert.equal(combineQuota([{ status: "ok", quota: null }]), null);
});

// ---- Filters ----

test("parseFilters keeps good values and drops odd ones", () => {
  const f = parseFilters(new URLSearchParams("q=  beach  &type=videos&account=11111111-2222-3333-4444-555555555555&after=2025-01-31&before=2025-02-30&minSize=1048576&sort=largest"));
  assert.deepEqual(f, { text: "beach", type: "videos", accountId: "11111111-2222-3333-4444-555555555555", after: "2025-01-31", before: null, minSize: 1048576, sort: "largest" });
  assert.deepEqual(parseFilters(new URLSearchParams("type=evil&sort=x&account=root&minSize=-5")), DEFAULT_FILTERS);
});

test("filtersToParams round-trips through parseFilters", () => {
  const f = { ...DEFAULT_FILTERS, text: "trip", type: "photos" as const, after: "2024-06-01", minSize: 10, sort: "oldest" as const };
  assert.deepEqual(parseFilters(filtersToParams(f)), f);
  assert.equal(filtersToParams(DEFAULT_FILTERS).toString(), "");
});

test("activeFilterCount and hasSearch", () => {
  assert.equal(activeFilterCount(DEFAULT_FILTERS), 0);
  assert.equal(hasSearch(DEFAULT_FILTERS), false);
  assert.equal(hasSearch({ ...DEFAULT_FILTERS, text: "a" }), false);
  assert.equal(hasSearch({ ...DEFAULT_FILTERS, text: "ab" }), true);
  assert.equal(hasSearch({ ...DEFAULT_FILTERS, sort: "largest" }), true);
  assert.equal(activeFilterCount({ ...DEFAULT_FILTERS, type: "docs", after: "2024-01-01", before: "2024-02-01", minSize: 5 }), 3);
});

test("buildDriveQuery covers name, type, dates and size", () => {
  assert.equal(buildDriveQuery(DEFAULT_FILTERS), "trashed=false");
  const q = buildDriveQuery({ ...DEFAULT_FILTERS, text: "Mom's", type: "photos", after: "2024-01-01", before: "2024-12-31", minSize: 5 });
  assert.equal(
    q,
    "trashed=false and name contains 'Mom\\'s' and mimeType contains 'image/' and mimeType != 'application/vnd.google-apps.folder' and createdTime >= '2024-01-01T00:00:00' and createdTime < '2025-01-01T00:00:00'"
  );
  const other = buildDriveQuery({ ...DEFAULT_FILTERS, type: "other" });
  assert.match(other, /not mimeType contains 'image\/'/);
  assert.match(other, /not \(mimeType = 'application\/pdf'/);
  assert.match(buildDriveQuery({ ...DEFAULT_FILTERS, type: "docs" }), /^trashed=false and \(mimeType = 'application\/pdf' or /);
  // Folders have no size, so they're left out when sorting by size; and the folder rule appears once.
  const largest = buildDriveQuery({ ...DEFAULT_FILTERS, sort: "largest", minSize: 1 });
  assert.equal(largest.split("vnd.google-apps.folder").length - 1, 1);
});

test("orderByFor maps each sort to Google's order", () => {
  assert.equal(orderByFor("newest"), "createdTime desc");
  assert.equal(orderByFor("oldest"), "createdTime");
  assert.equal(orderByFor("largest"), "quotaBytesUsed desc");
  assert.equal(orderByFor("name"), "name_natural");
});

test("sortItems merges Drives in the chosen order", () => {
  const items = [
    { name: "b", time: "2024-03-01T00:00:00Z", size: 5 },
    { name: "a10", time: null, size: null },
    { name: "a2", time: "2024-01-01T00:00:00Z", size: 50 },
  ];
  assert.deepEqual(sortItems(items, "newest").map((i) => i.name), ["b", "a2", "a10"]);
  assert.deepEqual(sortItems(items, "oldest").map((i) => i.name), ["a2", "b", "a10"]);
  assert.deepEqual(sortItems(items, "largest").map((i) => i.name), ["a2", "b", "a10"]);
  assert.deepEqual(sortItems(items, "name").map((i) => i.name), ["a2", "a10", "b"]);
});

test("passesSize", () => {
  assert.equal(passesSize({ size: null }, null), true);
  assert.equal(passesSize({ size: null }, 1), false);
  assert.equal(passesSize({ size: 10 }, 10), true);
  assert.equal(passesSize({ size: 9 }, 10), false);
});

// ---- Duplicates and selection ----

test("groupDuplicates matches by fingerprint, then by name and size, oldest copy first", () => {
  const f = (name: string, size: number | null, md5: string | null, time: string, kind = "image" as const) => ({ name, size, md5, time, kind });
  const groups = groupDuplicates([
    f("IMG_1.jpg", 100, "aa", "2024-05-01T00:00:00Z"),
    f("IMG_1 (1).jpg", 100, "aa", "2023-05-01T00:00:00Z"),
    f("video.mp4", 1000, null, "2024-01-01T00:00:00Z"),
    f("VIDEO.mp4", 1000, null, "2022-01-01T00:00:00Z"),
    f("VIDEO.mp4", 1000, null, "2023-01-01T00:00:00Z"),
    f("alone.png", 5, "bb", "2024-01-01T00:00:00Z"),
    f("empty.txt", 0, "cc", "2024-01-01T00:00:00Z"),
    f("empty2.txt", 0, "cc", "2024-01-01T00:00:00Z"),
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].wasted, 2000);
  assert.deepEqual(groups[0].items.map((i) => i.time.slice(0, 4)), ["2022", "2023", "2024"]);
  assert.deepEqual(groups[1].items.map((i) => i.name), ["IMG_1 (1).jpg", "IMG_1.jpg"]);
  assert.equal(groups[1].wasted, 100);
});

test("keysBetween picks a range either way", () => {
  const keys = ["a", "b", "c", "d"];
  assert.deepEqual(keysBetween(keys, "b", "d"), ["b", "c", "d"]);
  assert.deepEqual(keysBetween(keys, "d", "b"), ["b", "c", "d"]);
  assert.deepEqual(keysBetween(keys, "x", "c"), ["c"]);
  assert.deepEqual(keysBetween(keys, "a", "x"), []);
});

test("groupByMonth keeps list order and puts undated photos together", () => {
  const groups = groupByMonth(
    [{ time: "2024-12-31T23:00:00Z" }, { time: "2024-12-01T00:00:00Z" }, { time: null }, { time: "2024-11-05T00:00:00Z" }, { time: "bad" }],
    "en-US"
  );
  assert.deepEqual(groups.map((g) => [g.key, g.label, g.items.length]), [
    ["2024-12", "December 2024", 2],
    ["unknown", "No date", 2],
    ["2024-11", "November 2024", 1],
  ]);
});

test("sortForFolder keeps folders first and sorts files", () => {
  const items = [
    { kind: "image" as const, name: "b.jpg", time: "2024-01-02T00:00:00Z", size: 1 },
    { kind: "folder" as const, name: "Zed", time: null, size: null },
    { kind: "image" as const, name: "a.jpg", time: "2024-01-01T00:00:00Z", size: 9 },
    { kind: "folder" as const, name: "Alpha", time: null, size: null },
  ];
  assert.deepEqual(sortForFolder(items, "name").map((i) => i.name), ["Alpha", "Zed", "a.jpg", "b.jpg"]);
  assert.deepEqual(sortForFolder(items, "newest").map((i) => i.name), ["Alpha", "Zed", "b.jpg", "a.jpg"]);
  assert.deepEqual(sortForFolder(items, "largest").map((i) => i.name), ["Alpha", "Zed", "a.jpg", "b.jpg"]);
});

test("googleThumbSize resizes Google picture links and rejects anything else", () => {
  const link = "https://lh3.googleusercontent.com/drive-storage/AJQWtBabc123=s220";
  assert.equal(googleThumbSize(link, 480), "https://lh3.googleusercontent.com/drive-storage/AJQWtBabc123=s480");
  assert.equal(googleThumbSize(link, 1600), "https://lh3.googleusercontent.com/drive-storage/AJQWtBabc123=s1600");
  assert.equal(googleThumbSize(null, 480), null);
  assert.equal(googleThumbSize(undefined, 480), null);
  assert.equal(googleThumbSize("not a url", 480), null);
  assert.equal(googleThumbSize("http://lh3.googleusercontent.com/x=s220", 480), null);
  assert.equal(googleThumbSize("https://evil.example.com/x=s220", 480), null);
  assert.equal(googleThumbSize("https://googleusercontent.com.evil.com/x=s220", 480), null);
  assert.equal(googleThumbSize("https://user:pw@lh3.googleusercontent.com/x=s220", 480), null);
  assert.equal(googleThumbSize("https://lh3.googleusercontent.com/x", 480), null);
  assert.equal(googleThumbSize("https://lh3.googleusercontent.com/x", 480, { server: true }), "https://lh3.googleusercontent.com/x");
  assert.equal(googleThumbSize(link, 0), null);
  assert.equal(googleThumbSize(link, 99999), null);
  const docs = "https://docs.google.com/feeds/vt?gd=true&id=abc&v=1&sz=s220";
  assert.equal(googleThumbSize(docs, 480), null);
  assert.equal(googleThumbSize(docs, 480, { server: true }), "https://docs.google.com/feeds/vt?gd=true&id=abc&v=1&sz=s480");
  assert.equal(googleThumbSize("https://google.com.evil.com/x=s220", 480, { server: true }), null);
});

test("assignDrives spreads a batch over the Drives with the most room left", () => {
  const accounts = [acct("a", 10 * GB, 15 * GB), acct("b", 9 * GB, 15 * GB)];
  // b has 6 GB, a has 5 GB: the first 3 GB file goes to b (3 left), the next to a (2 left).
  assert.deepEqual(assignDrives(accounts, [3 * GB, 3 * GB, 2 * GB, 4 * GB]), ["b", "a", "b", null]);
});

test("assignDrives skips Drives that need reconnecting and treats no limit as always fitting", () => {
  const accounts = [acct("a", 0, 15 * GB, { status: "reconnect" }), acct("b", 1, null), acct("c", 0, 1)];
  assert.deepEqual(assignDrives(accounts, [100 * GB, 10]), ["b", "b"]);
  assert.deepEqual(assignDrives([acct("a", 0, 15 * GB, { error: "no" })], [1]), [null]);
  assert.deepEqual(assignDrives(accounts, []), []);
});

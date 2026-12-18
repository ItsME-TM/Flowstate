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
  freeBytes,
  isDriveId,
  missingScopes,
  pickDriveForUpload,
  sortForBrowser,
  sortNewestFirst,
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

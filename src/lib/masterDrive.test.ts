// Run: node --experimental-strip-types --test src/lib/masterDrive.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  REQUIRED_DRIVE_SCOPES,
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

test("never asks for the full Drive scope", () => {
  assert.ok(REQUIRED_DRIVE_SCOPES.every((s) => !s.endsWith("/auth/drive")));
  assert.ok(REQUIRED_DRIVE_SCOPES.some((s) => s.endsWith("drive.readonly")));
  assert.ok(REQUIRED_DRIVE_SCOPES.some((s) => s.endsWith("drive.file")));
});

test("missingScopes lists what Google didn't grant", () => {
  assert.deepEqual(missingScopes(REQUIRED_DRIVE_SCOPES.join(" ")), []);
  assert.deepEqual(missingScopes(`openid ${REQUIRED_DRIVE_SCOPES[0]}`), REQUIRED_DRIVE_SCOPES.slice(1));
  assert.deepEqual(missingScopes(null), REQUIRED_DRIVE_SCOPES);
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

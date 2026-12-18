// Run: node --experimental-strip-types --test src/lib/masterDriveCrypto.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { dbProof, decryptToken, encryptToken, pkceChallenge, proofHash, readMasterKey, sameText, sign, verify } from "./masterDriveCrypto.ts";

const master = randomBytes(32);
const other = randomBytes(32);

test("readMasterKey wants exactly 32 bytes of base64", () => {
  assert.ok(Buffer.isBuffer(readMasterKey({ MASTER_DRIVE_KEY: master.toString("base64") })));
  assert.ok(Buffer.isBuffer(readMasterKey({ MASTER_DRIVE_KEY: master.toString("base64url") })));
  assert.ok(Buffer.isBuffer(readMasterKey({ MASTER_DRIVE_KEY: ` "${master.toString("base64")}" ` })));
  assert.ok("error" in (readMasterKey({}) as object));
  assert.ok("error" in (readMasterKey({ MASTER_DRIVE_KEY: randomBytes(16).toString("base64") }) as object));
  assert.ok("error" in (readMasterKey({ MASTER_DRIVE_KEY: "not base64!!" }) as object));
});

test("tokens round-trip and never appear in the sealed text", () => {
  const sealed = encryptToken(master, "1//refresh-token", "google-sub-1");
  assert.ok(sealed.startsWith("v1."));
  assert.ok(!sealed.includes("refresh"));
  assert.equal(decryptToken(master, sealed, "google-sub-1"), "1//refresh-token");
  assert.notEqual(encryptToken(master, "1//refresh-token", "google-sub-1"), sealed);
});

test("a sealed token only opens with the same key and account", () => {
  const sealed = encryptToken(master, "secret", "sub-a");
  assert.throws(() => decryptToken(other, sealed, "sub-a"));
  assert.throws(() => decryptToken(master, sealed, "sub-b"));
  const parts = sealed.split(".");
  const body = Buffer.from(parts[3], "base64url");
  body[0] ^= 1;
  parts[3] = body.toString("base64url");
  assert.throws(() => decryptToken(master, parts.join("."), "sub-a"));
  assert.throws(() => decryptToken(master, "v2.a.b.c", "sub-a"));
});

test("signed links check purpose, key, tampering and expiry", () => {
  const now = 1_800_000_000;
  const token = sign(master, "media", { f: "file1", exp: now + 60 });
  assert.deepEqual(verify(master, "media", token, now), { f: "file1", exp: now + 60 });
  assert.equal(verify(master, "state", token, now), null);
  assert.equal(verify(other, "media", token, now), null);
  assert.equal(verify(master, "media", token, now + 61), null);
  const [body, mac] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ f: "file2", exp: now + 60 })).toString("base64url");
  assert.equal(verify(master, "media", `${forged}.${mac}`, now), null);
  assert.equal(verify(master, "media", `${body}.${mac}.x`, now), null);
  assert.equal(verify(master, "media", null, now), null);
});

test("db proof is stable for a key and differs between keys", () => {
  assert.equal(dbProof(master), dbProof(master));
  assert.notEqual(dbProof(master), dbProof(other));
  assert.ok(dbProof(master).length >= 32);
  assert.equal(proofHash(dbProof(master)).length, 32);
});

test("pkce challenge is base64url sha256", () => {
  // RFC 7636 appendix B example
  assert.equal(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
});

test("sameText", () => {
  assert.ok(sameText("abc", "abc"));
  assert.ok(!sameText("abc", "abd"));
  assert.ok(!sameText("abc", "abcd"));
});

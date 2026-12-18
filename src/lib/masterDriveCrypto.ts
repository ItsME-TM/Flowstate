// Server-only secrets for Master Drive (supabase/master_drive.sql). Everything here comes from one
// value, MASTER_DRIVE_KEY (32 random bytes, base64), saved only in Vercel:
// - Google refresh tokens are encrypted with AES-256-GCM before they reach the database.
// - The sign-in "state" sent to Google, and the short-lived links for thumbnails and files, are signed.
// - The proof the database asks for (it keeps only its SHA-256 hash).
// Each use gets its own key, derived with HKDF, so one can't stand in for another.
// Never import this from a "use client" file.
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

export const MASTER_DRIVE_KEY_ENV = "MASTER_DRIVE_KEY";

function b64url(buf: Buffer): string {
  return buf.toString("base64url");
}

function fromB64url(text: string): Buffer {
  return Buffer.from(text, "base64url");
}

/** Reads MASTER_DRIVE_KEY: base64 or base64url of exactly 32 bytes. */
export function readMasterKey(env: Record<string, string | undefined>): Buffer | { error: string } {
  const raw = env[MASTER_DRIVE_KEY_ENV]?.trim().replace(/^["']+|["']+$/g, "");
  if (!raw) return { error: `${MASTER_DRIVE_KEY_ENV} is missing` };
  const normal = raw.replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(normal)) return { error: `${MASTER_DRIVE_KEY_ENV} isn't base64` };
  const key = Buffer.from(normal, "base64");
  if (key.length !== 32) return { error: `${MASTER_DRIVE_KEY_ENV} must be 32 bytes (openssl rand -base64 32)` };
  return key;
}

function subkey(master: Buffer, label: string): Buffer {
  return Buffer.from(hkdfSync("sha256", master, Buffer.alloc(0), `flowstate-master-drive:${label}`, 32));
}

/** Encrypts a refresh token. `context` (the Google account id) must match when decrypting. */
export function encryptToken(master: Buffer, plain: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", subkey(master, "token"), iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", b64url(iv), b64url(cipher.getAuthTag()), b64url(body)].join(".");
}

/** Decrypts encryptToken's output; throws if it was changed, the key differs or the context differs. */
export function decryptToken(master: Buffer, sealed: string, context: string): string {
  const parts = sealed.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") throw new Error("Unknown token format");
  const decipher = createDecipheriv("aes-256-gcm", subkey(master, "token"), fromB64url(parts[1]));
  decipher.setAAD(Buffer.from(context, "utf8"));
  decipher.setAuthTag(fromB64url(parts[2]));
  return Buffer.concat([decipher.update(fromB64url(parts[3])), decipher.final()]).toString("utf8");
}

/** The value the database checks before it hands over tokens (it stores only its SHA-256). */
export function dbProof(master: Buffer): string {
  return b64url(createHmac("sha256", subkey(master, "db-proof")).update("master-drive-db-proof-v1").digest());
}

/** What the database stores for dbProof (for tests and checks). */
export function proofHash(proof: string): Buffer {
  return createHash("sha256").update(proof, "utf8").digest();
}

/**
 * Signs a small JSON payload for one purpose (e.g. "state", "media"). `exp` is seconds since 1970;
 * verify() refuses it after that, or if the purpose differs.
 */
export function sign(master: Buffer, purpose: string, payload: Record<string, unknown> & { exp: number }): string {
  const body = b64url(Buffer.from(JSON.stringify(payload), "utf8"));
  const mac = createHmac("sha256", subkey(master, `sign:${purpose}`)).update(body).digest();
  return `${body}.${b64url(mac)}`;
}

export function verify<T extends { exp: number }>(master: Buffer, purpose: string, token: string | null | undefined, nowSeconds = Date.now() / 1000): T | null {
  if (!token || token.length > 2000) return null;
  const dot = token.indexOf(".");
  if (dot <= 0 || dot !== token.lastIndexOf(".")) return null;
  const body = token.slice(0, dot);
  const given = fromB64url(token.slice(dot + 1));
  const expected = createHmac("sha256", subkey(master, `sign:${purpose}`)).update(body).digest();
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(fromB64url(body).toString("utf8")) as T;
    if (typeof payload?.exp !== "number" || payload.exp < nowSeconds) return null;
    return payload;
  } catch {
    return null;
  }
}

/** A random value for PKCE and the state nonce. */
export function randomToken(bytes = 32): string {
  return b64url(randomBytes(bytes));
}

/** PKCE S256 challenge for a verifier. */
export function pkceChallenge(verifier: string): string {
  return b64url(createHash("sha256").update(verifier, "ascii").digest());
}

/** Constant-time compare of two short strings. */
export function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

// Google sends the owner back here after they pick an account and allow access. This request carries
// no Flow State sign-in, so it trusts only: the state we signed (owner, nonce, expiry), the cookie set
// by ../connect in the same browser (nonce + PKCE verifier), and Google's own answer. The refresh
// token is encrypted before it's saved; the database also checks the server's proof.
import { NextResponse } from "next/server";
import { missingScopes } from "@/lib/masterDrive";
import { encryptToken, sameText, verify } from "@/lib/masterDriveCrypto";
import { GOOGLE_REVOKE_URL, GOOGLE_TOKEN_URL, OAUTH_COOKIE, dbClient, readConfig } from "@/lib/masterDriveServer";

export const dynamic = "force-dynamic";

interface StatePayload {
  o: string;
  n: string;
  r: string;
  exp: number;
}

function back(req: Request, result: string): NextResponse {
  const res = NextResponse.redirect(new URL(`/?mode=drive&linked=${encodeURIComponent(result)}`, req.url), 303);
  res.cookies.set(OAUTH_COOKIE, "", { path: "/api/master-drive", maxAge: 0 });
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

/** The id_token came straight from Google over HTTPS in the code exchange, so its claims can be read as is. */
function readIdToken(idToken: string | undefined): { sub: string; email: string; name: string | null; verified: boolean } | null {
  if (!idToken) return null;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8"));
    if (typeof payload.sub !== "string" || typeof payload.email !== "string") return null;
    return { sub: payload.sub, email: payload.email, name: typeof payload.name === "string" ? payload.name : null, verified: payload.email_verified === true };
  } catch {
    return null;
  }
}

async function revoke(token: string) {
  await fetch(GOOGLE_REVOKE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
  }).catch(() => undefined);
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const config = readConfig();
  if ("missing" in config) return back(req, "not_configured");

  const state = verify<StatePayload>(config.master, "state", params.get("state"));
  const cookie = readCookie(req, OAUTH_COOKIE);
  const [nonce, verifier] = (cookie ?? "").split(".");
  if (!state || !nonce || !verifier || !sameText(nonce, state.n)) return back(req, "expired");
  if (params.get("error")) return back(req, params.get("error") === "access_denied" ? "denied" : "google_error");
  const code = params.get("code");
  if (!code) return back(req, "google_error");

  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: state.r,
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
    cache: "no-store",
  });
  const tokens = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    scope?: string;
    id_token?: string;
    error?: string;
  };
  if (!tokenRes.ok || !tokens.access_token) return back(req, "google_error");

  const person = readIdToken(tokens.id_token);
  if (!person || !person.verified) {
    if (tokens.refresh_token) await revoke(tokens.refresh_token);
    return back(req, "google_error");
  }
  if (missingScopes(tokens.scope).length > 0) {
    // They unticked a Drive box on Google's screen: don't keep a half sign-in.
    await revoke(tokens.refresh_token ?? tokens.access_token);
    return back(req, "scopes");
  }
  if (!tokens.refresh_token) return back(req, "no_refresh");

  const db = dbClient();
  if (!db) return back(req, "not_configured");
  const { error } = await db.rpc("master_drive_save_account", {
    p_proof: config.proof,
    p_owner: state.o,
    p_sub: person.sub,
    p_email: person.email,
    p_name: person.name ?? "",
    p_token: encryptToken(config.master, tokens.refresh_token, person.sub),
    p_scopes: (tokens.scope ?? "").split(/\s+/).filter(Boolean),
  });
  if (error) {
    await revoke(tokens.refresh_token);
    console.error("Master Drive: couldn't save the account:", error.message);
    return back(req, /up to 8/.test(error.message) ? "too_many" : "save_failed");
  }
  return back(req, "ok");
}

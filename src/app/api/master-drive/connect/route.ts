// Starts linking a Google account to Master Drive (owner only). Answers with Google's sign-in
// address; the screen then goes there. The PKCE verifier and a nonce go in a short-lived cookie that
// only /api/master-drive can read, and the signed state names the owner, so the return trip
// (../callback) can't be started or finished by anyone else.
import { DRIVE_SCOPES } from "@/lib/masterDrive";
import { pkceChallenge, randomToken, sign } from "@/lib/masterDriveCrypto";
import { GOOGLE_AUTH_URL, OAUTH_COOKIE, errorResponse, json, redirectUriFor, registerProof, requireOwner } from "@/lib/masterDriveServer";

export const dynamic = "force-dynamic";

const STATE_SECONDS = 10 * 60;

export async function POST(req: Request) {
  const ctx = await requireOwner(req);
  if (!("db" in ctx)) return ctx;
  try {
    if ((await registerProof(ctx)) === "mismatch") {
      return json({ error: "MASTER_DRIVE_KEY changed since your accounts were linked. Use Forget all accounts first.", code: "key_mismatch" }, 409);
    }
    const body = (await req.json().catch(() => ({}))) as { loginHint?: unknown };
    const loginHint = typeof body.loginHint === "string" && /^[^\s@]{1,100}@[^\s@]{1,200}$/.test(body.loginHint) ? body.loginHint : undefined;

    const redirectUri = redirectUriFor(req);
    const nonce = randomToken(18);
    const verifier = randomToken(48);
    const state = sign(ctx.config.master, "state", {
      o: ctx.userId,
      n: nonce,
      r: redirectUri,
      exp: Math.floor(Date.now() / 1000) + STATE_SECONDS,
    });

    const url = new URL(GOOGLE_AUTH_URL);
    url.search = new URLSearchParams({
      client_id: ctx.config.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: DRIVE_SCOPES.join(" "),
      access_type: "offline",
      // consent: Google always sends a refresh token; select_account: pick which of the accounts.
      prompt: "consent select_account",
      include_granted_scopes: "false",
      state,
      code_challenge: pkceChallenge(verifier),
      code_challenge_method: "S256",
      ...(loginHint ? { login_hint: loginHint } : {}),
    }).toString();

    const res = json({ url: url.toString() });
    res.cookies.set(OAUTH_COOKIE, `${nonce}.${verifier}`, {
      httpOnly: true,
      secure: new URL(req.url).protocol === "https:",
      sameSite: "lax",
      path: "/api/master-drive",
      maxAge: STATE_SECONDS,
    });
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}

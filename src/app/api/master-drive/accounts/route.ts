// The owner's linked Google accounts with their storage (GET), and unlinking one (DELETE ?id=).
// Never sends a token to the browser.
import { decryptToken } from "@/lib/masterDriveCrypto";
import {
  GOOGLE_REVOKE_URL,
  errorResponse,
  json,
  loadAccounts,
  redirectUriFor,
  requireOwner,
  summarizeAccounts,
} from "@/lib/masterDriveServer";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await requireOwner(req);
  if (!("db" in ctx)) return ctx;
  try {
    const accounts = await summarizeAccounts(ctx, await loadAccounts(ctx));
    return json({ accounts, redirectUri: redirectUriFor(req) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: Request) {
  const ctx = await requireOwner(req);
  if (!("db" in ctx)) return ctx;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Which account?" }, 400);
  try {
    const accounts = await loadAccounts(ctx);
    const account = accounts.find((a) => a.id === id);
    if (!account) return json({ error: "That account isn't linked." }, 404);
    const { data: sealed, error } = await ctx.db.rpc("master_drive_delete_account", { p_proof: ctx.config.proof, p_id: id });
    if (error) return json({ error: `Couldn't unlink it: ${error.message}` }, 500);
    // Also cancel the sign-in at Google, so the token is useless even if it were ever copied.
    let revoked = false;
    if (typeof sealed === "string") {
      try {
        const token = decryptToken(ctx.config.master, sealed, account.googleSub);
        const res = await fetch(GOOGLE_REVOKE_URL, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token }),
        });
        revoked = res.ok;
      } catch {
        revoked = false;
      }
    }
    return json({ ok: true, revoked });
  } catch (e) {
    return errorResponse(e);
  }
}

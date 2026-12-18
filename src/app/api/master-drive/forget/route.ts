// "Forget all accounts": for when MASTER_DRIVE_KEY was changed and the saved sign-ins can't be read.
// Drops every linked account and the old proof. The old sign-ins can't be cancelled at Google from
// here (they can't be decrypted), so the screen points to Google's own "Third-party connections" page.
import { json, requireOwner } from "@/lib/masterDriveServer";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const ctx = await requireOwner(req);
  if (!("db" in ctx)) return ctx;
  const { data, error } = await ctx.db.rpc("master_drive_forget_all");
  if (error) return json({ error: `Couldn't forget them: ${error.message}` }, 500);
  return json({ removed: data ?? 0 });
}

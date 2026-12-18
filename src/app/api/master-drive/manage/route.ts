// Tidies one file in one linked Drive (owner only): rename, move to another folder in the same
// Drive, move to Drive's trash, or bring back from the trash. Nothing here deletes a file for good:
// Google keeps trashed files for 30 days. Needs the account to be linked with the full Drive scope;
// accounts linked before that are asked to reconnect.
import { cleanFileName, isDriveId, type ManageAction } from "@/lib/masterDrive";
import { errorResponse, json, loadAccounts, manageFile, requireOwner } from "@/lib/masterDriveServer";

export const dynamic = "force-dynamic";

const ACTIONS: ManageAction[] = ["trash", "restore", "rename", "move"];

export async function POST(req: Request) {
  const ctx = await requireOwner(req);
  if (!("db" in ctx)) return ctx;
  const body = (await req.json().catch(() => ({}))) as { action?: unknown; accountId?: unknown; fileId?: unknown; name?: unknown; folderId?: unknown };
  const action = ACTIONS.find((a) => a === body.action);
  if (!action) return json({ error: "What should happen to the file?" }, 400);
  if (typeof body.accountId !== "string" || !isDriveId(body.fileId) || body.fileId === "root") return json({ error: "Which file?" }, 400);
  const fileId = body.fileId;

  let change: Parameters<typeof manageFile>[3];
  if (action === "rename") {
    const name = cleanFileName(body.name);
    if (!name) return json({ error: "The new name can't be empty." }, 400);
    change = { action, name };
  } else if (action === "move") {
    if (!isDriveId(body.folderId)) return json({ error: "Which folder?" }, 400);
    change = { action, folderId: body.folderId };
  } else {
    change = { action };
  }

  try {
    const account = (await loadAccounts(ctx)).find((a) => a.id === body.accountId && a.status === "ok");
    if (!account) return json({ error: "That Drive isn't linked, or needs reconnecting." }, 404);
    const item = await manageFile(ctx, account, fileId, change);
    return json({ item });
  } catch (e) {
    return errorResponse(e);
  }
}

// Tidies files in one linked Drive (owner only): rename, move to another folder in the same Drive,
// move to Drive's trash, bring back from the trash, delete for good (only a file already in the
// trash), or empty one Drive's trash. The screen asks for a clear confirm before the last two.
// Needs the account to be linked with the full Drive scope; older links are asked to reconnect.
import { cleanFileName, isDriveId, type ManageAction } from "@/lib/masterDrive";
import { emptyTrash, errorResponse, json, loadAccounts, manageFile, requireOwner } from "@/lib/masterDriveServer";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const ACTIONS: (ManageAction | "emptyTrash")[] = ["trash", "restore", "delete", "rename", "move", "emptyTrash"];

export async function POST(req: Request) {
  const ctx = await requireOwner(req);
  if (!("db" in ctx)) return ctx;
  const body = (await req.json().catch(() => ({}))) as { action?: unknown; accountId?: unknown; fileId?: unknown; name?: unknown; folderId?: unknown };
  const action = ACTIONS.find((a) => a === body.action);
  if (!action) return json({ error: "What should happen to the file?" }, 400);
  if (typeof body.accountId !== "string") return json({ error: "Which Drive?" }, 400);

  try {
    const account = (await loadAccounts(ctx)).find((a) => a.id === body.accountId && a.status === "ok");
    if (!account) return json({ error: "That Drive isn't linked, or needs reconnecting." }, 404);

    if (action === "emptyTrash") {
      await emptyTrash(ctx, account);
      return json({ emptied: true });
    }

    if (!isDriveId(body.fileId) || body.fileId === "root") return json({ error: "Which file?" }, 400);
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
    const item = await manageFile(ctx, account, fileId, change);
    return json({ item });
  } catch (e) {
    return errorResponse(e);
  }
}

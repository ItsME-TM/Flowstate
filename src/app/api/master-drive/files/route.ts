// Files across the linked Drives.
//   view=gallery            photos and videos you own, newest first, from every Drive (or ?account=)
//   view=folder&account=&folder=   one folder of one Drive ("root" = My Drive), folders first
//                                  (&foldersOnly=1 for just its folders)
//   view=search&q=          names containing q, in every Drive
// "Load more" sends back the cursor from the last answer. Links to thumbnails and files are signed
// and short-lived; no Google token reaches the browser.
import {
  decodeCursor,
  driveQueryText,
  encodeCursor,
  isDriveId,
  sortForBrowser,
  sortNewestFirst,
  type DriveCursor,
  type DriveItem,
} from "@/lib/masterDrive";
import { KeyMismatchError, ReconnectNeeded, errorResponse, json, listFiles, loadAccounts, requireOwner } from "@/lib/masterDriveServer";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: Request) {
  const ctx = await requireOwner(req);
  if (!("db" in ctx)) return ctx;
  const params = new URL(req.url).searchParams;
  const view = params.get("view") ?? "gallery";
  const onlyAccount = params.get("account");
  const cursorIn = decodeCursor(params.get("cursor"));

  try {
    let accounts = (await loadAccounts(ctx)).filter((a) => a.status === "ok");
    if (onlyAccount) accounts = accounts.filter((a) => a.id === onlyAccount);
    // Load more: only the Drives that still have pages.
    if (cursorIn) accounts = accounts.filter((a) => cursorIn[a.id]);

    let q: string;
    let orderBy: string;
    let pageSize: number;
    if (view === "folder") {
      const folder = params.get("folder") ?? "root";
      if (!onlyAccount || accounts.length !== 1 || !isDriveId(folder)) return json({ error: "Which folder?" }, 400);
      // foldersOnly=1: just the folders, for picking where to move a file.
      const foldersOnly = params.get("foldersOnly") === "1";
      q = `'${folder}' in parents and trashed=false${foldersOnly ? " and mimeType='application/vnd.google-apps.folder'" : ""}`;
      orderBy = "folder,name_natural";
      pageSize = 100;
    } else if (view === "search") {
      const text = (params.get("q") ?? "").trim();
      if (text.length < 2) return json({ items: [], cursor: null, problems: [] });
      q = `name contains '${driveQueryText(text)}' and trashed=false`;
      orderBy = "modifiedTime desc";
      pageSize = 30;
    } else {
      q = "trashed=false and 'me' in owners and (mimeType contains 'image/' or mimeType contains 'video/')";
      orderBy = "createdTime desc";
      pageSize = accounts.length > 1 ? 40 : 80;
    }

    const problems: { accountId: string; error: string }[] = [];
    const cursorOut: DriveCursor = {};
    const pages = await Promise.all(
      accounts.map(async (account) => {
        try {
          const page = await listFiles(ctx, account, { q, orderBy, pageSize, pageToken: cursorIn?.[account.id] });
          if (page.nextPageToken) cursorOut[account.id] = page.nextPageToken;
          return page.items;
        } catch (e) {
          if (e instanceof KeyMismatchError) throw e;
          problems.push({ accountId: account.id, error: e instanceof ReconnectNeeded ? "Reconnect this account" : e instanceof Error ? e.message : "Couldn't read this Drive" });
          return [] as DriveItem[];
        }
      })
    );
    const all = pages.flat();
    const items = view === "folder" ? sortForBrowser(all) : sortNewestFirst(all);
    return json({ items, cursor: encodeCursor(cursorOut), problems });
  } catch (e) {
    return errorResponse(e);
  }
}

// Files across the linked Drives.
//   view=gallery&type=photos|videos&sort=newest|oldest   photos and videos you own, from every Drive
//   view=folder&account=&folder=   one folder of one Drive ("root" = My Drive), folders first
//                                  (&foldersOnly=1 for just its folders)
//   view=find&q=&type=&account=&after=&before=&minSize=&sort=   search with filters, every Drive
//                                  (view=search is the same, kept for older screens)
//   view=largest                   your biggest files, every Drive
//   view=trash                     what's in each Drive's trash
//   view=duplicates                looks through every Drive for the same file kept more than once
// "Load more" sends back the cursor from the last answer. Links to thumbnails and files are signed
// and short-lived; no Google token reaches the browser.
import {
  buildDriveQuery,
  decodeCursor,
  encodeCursor,
  groupDuplicates,
  isDriveId,
  orderByFor,
  parseFilters,
  passesSize,
  sortForBrowser,
  sortItems,
  type DriveCursor,
  type DriveItem,
  type SortOrder,
} from "@/lib/masterDrive";
import { KeyMismatchError, ReconnectNeeded, errorResponse, json, listFiles, loadAccounts, requireOwner, type LinkedAccount, type OwnerContext } from "@/lib/masterDriveServer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Problems = { accountId: string; error: string }[];

const OWNED_FILES = "trashed=false and 'me' in owners and mimeType != 'application/vnd.google-apps.folder' and not mimeType contains 'application/vnd.google-apps.'";

function problemText(e: unknown): string {
  return e instanceof ReconnectNeeded ? "Reconnect this account" : e instanceof Error ? e.message : "Couldn't read this Drive";
}

export async function GET(req: Request) {
  const ctx = await requireOwner(req);
  if (!("db" in ctx)) return ctx;
  const params = new URL(req.url).searchParams;
  const view = params.get("view") ?? "gallery";
  const filters = parseFilters(params);
  const onlyAccount = filters.accountId;
  const cursorIn = decodeCursor(params.get("cursor"));

  try {
    let accounts = (await loadAccounts(ctx)).filter((a) => a.status === "ok");
    if (onlyAccount) accounts = accounts.filter((a) => a.id === onlyAccount);

    if (view === "duplicates") return json(await findDuplicates(ctx, accounts));

    // Load more: only the Drives that still have pages.
    if (cursorIn) accounts = accounts.filter((a) => cursorIn[a.id]);

    let q: string;
    let orderBy: string;
    let pageSize: number;
    let sort: SortOrder | "browser" | "trash" = "newest";
    let onlyExplicitlyTrashed = false;
    if (view === "folder") {
      const folder = params.get("folder") ?? "root";
      if (!onlyAccount || accounts.length !== 1 || !isDriveId(folder)) return json({ error: "Which folder?" }, 400);
      // foldersOnly=1: just the folders, for picking where to move a file.
      const foldersOnly = params.get("foldersOnly") === "1";
      q = `'${folder}' in parents and trashed=false${foldersOnly ? " and mimeType='application/vnd.google-apps.folder'" : ""}`;
      orderBy = "folder,name_natural";
      pageSize = 100;
      sort = "browser";
    } else if (view === "find" || view === "search") {
      q = buildDriveQuery(filters);
      orderBy = orderByFor(filters.sort);
      sort = filters.sort;
      // Drive can't filter by size, so ask for more per page when a size is set.
      pageSize = filters.minSize ? 100 : 30;
    } else if (view === "largest") {
      q = OWNED_FILES;
      orderBy = "quotaBytesUsed desc";
      sort = "largest";
      pageSize = 25;
    } else if (view === "trash") {
      q = "trashed=true and 'me' in owners";
      orderBy = "modifiedTime desc";
      sort = "trash";
      pageSize = 100;
      onlyExplicitlyTrashed = true;
    } else {
      const kind = filters.type === "photos" ? "mimeType contains 'image/'" : filters.type === "videos" ? "mimeType contains 'video/'" : "(mimeType contains 'image/' or mimeType contains 'video/')";
      q = `trashed=false and 'me' in owners and ${kind}`;
      sort = filters.sort === "oldest" ? "oldest" : "newest";
      orderBy = orderByFor(sort);
      pageSize = accounts.length > 1 ? 40 : 80;
    }

    const problems: Problems = [];
    const cursorOut: DriveCursor = {};
    const pages = await Promise.all(
      accounts.map(async (account) => {
        try {
          const page = await listFiles(ctx, account, { q, orderBy, pageSize, pageToken: cursorIn?.[account.id], onlyExplicitlyTrashed });
          if (page.nextPageToken) cursorOut[account.id] = page.nextPageToken;
          return page.items;
        } catch (e) {
          if (e instanceof KeyMismatchError) throw e;
          problems.push({ accountId: account.id, error: problemText(e) });
          return [] as DriveItem[];
        }
      })
    );
    let all = pages.flat();
    if (view === "find" || view === "search") all = all.filter((i) => passesSize(i, filters.minSize));
    const items =
      sort === "browser" ? sortForBrowser(all)
      : sort === "trash" ? [...all].sort((a, b) => Date.parse(b.trashedTime ?? "") - Date.parse(a.trashedTime ?? "") || a.name.localeCompare(b.name))
      : sortItems(all, sort);
    return json({ items, cursor: encodeCursor(cursorOut), problems });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Most files looked at per Drive, and how long to look, so the answer comes back in time. */
const DUPLICATE_SCAN_LIMIT = 10_000;
const DUPLICATE_SCAN_MS = 40_000;

async function findDuplicates(ctx: OwnerContext, accounts: LinkedAccount[]) {
  const started = Date.now();
  const problems: Problems = [];
  let partial = false;
  const lists = await Promise.all(
    accounts.map(async (account) => {
      const found: DriveItem[] = [];
      let pageToken: string | undefined;
      try {
        do {
          const page = await listFiles(ctx, account, { q: OWNED_FILES, orderBy: "quotaBytesUsed desc", pageSize: 1000, pageToken });
          found.push(...page.items);
          pageToken = page.nextPageToken ?? undefined;
          if (pageToken && (found.length >= DUPLICATE_SCAN_LIMIT || Date.now() - started > DUPLICATE_SCAN_MS)) {
            partial = true;
            break;
          }
        } while (pageToken);
      } catch (e) {
        if (e instanceof KeyMismatchError) throw e;
        problems.push({ accountId: account.id, error: problemText(e) });
      }
      return found;
    })
  );
  const all = lists.flat();
  const groups = groupDuplicates(all).slice(0, 200);
  return { groups, scanned: all.length, partial, problems };
}
